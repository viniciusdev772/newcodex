plugins { kotlin("jvm") }

// Só Kotlin e JVM, sem Android: o laço inteiro é testado aqui, sem emulador.
kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17; allWarningsAsErrors = true } }
java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }

dependencies {
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("com.google.re2j:re2j:1.9")
    implementation("com.gallatinapps.syntaxmp:syntaxmp-tokenizer:0.3.0") // as cores do código: leitores prontos de 39 linguagens, só Kotlin
    implementation("org.eclipse.jgit:org.eclipse.jgit:6.4.0.202211300538-r") // não suba sem rodar confere-api.py: as seguintes chamam o que só existe do Android 13 em diante; o que esta chama, app/build.gradle.kts troca
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
    testImplementation("org.ow2.asm:asm-commons:9.8")
}

// Os prompts e as ferramentas saem de src/ a cada build: nunca uma cópia à mão. Precisa do Node 24 e de `npm ci` na raiz.
val exporta = tasks.register<Exec>("exporta") {
    val raiz = rootDir.parentFile
    val (dados, provas) = listOf("dados/dados.json", "provas/igualdade.json").map { layout.buildDirectory.file("exportado/$it") }
    inputs.dir(raiz.resolve("src")); inputs.file(rootDir.resolve("exporta.mjs")); inputs.file(raiz.resolve("package.json"))
    outputs.dir(layout.buildDirectory.dir("exportado"))
    workingDir = raiz
    commandLine("node", "android/exporta.mjs", dados.get().asFile.path, provas.get().asFile.path)
}
// O código de src/ que roda no Node do Linux do celular (oficina.mjs), num arquivo só.
val oficina = tasks.register<Exec>("oficina") {
    val raiz = rootDir.parentFile; val saida = layout.buildDirectory.file("exportado-oficina/oficina.json")
    inputs.dir(raiz.resolve("src")); inputs.files(rootDir.resolve("oficina.mjs"), rootDir.resolve("comandos.mjs"), rootDir.resolve("olha.mjs"),rootDir.resolve("empacota-oficina.mjs"), raiz.resolve("package.json"), raiz.resolve("package-lock.json"))
    outputs.dir(layout.buildDirectory.dir("exportado-oficina"))
    workingDir = raiz
    commandLine("node", "android/empacota-oficina.mjs", saida.get().asFile.path)
}
sourceSets {
    main { resources.srcDir(files(layout.buildDirectory.dir("exportado/dados")).builtBy(exporta)); resources.srcDir(files(layout.buildDirectory.dir("exportado-oficina")).builtBy(oficina)) }
    test { resources.srcDir(files(layout.buildDirectory.dir("exportado/provas")).builtBy(exporta)) }
}
tasks.test {
    // O que os testes usam e o Gradle não vê. Sem dizer, o cache do CI daria por passado um teste que precisa rodar de novo.
    inputs.files(listOf("testes/acp", "src", "package-lock.json").map { rootDir.parentFile.resolve(it) }).withPathSensitivity(PathSensitivity.RELATIVE)
    for (v in listOf("CLAUDE", "COMANDOS", "LINUX", "MCP", "MUSICA", "PROOT").map { "NEWCODEX_$it" }) inputs.property(v, providers.environmentVariable(v)).optional(true)
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL; showStandardStreams = true } }
