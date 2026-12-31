plugins { kotlin("jvm") }

// Só Kotlin e JVM, sem Android: o laço inteiro é testado aqui, sem emulador.
kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17; allWarningsAsErrors = true } }
java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }

dependencies {
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("com.google.re2j:re2j:1.9")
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
sourceSets {
    main { resources.srcDir(files(layout.buildDirectory.dir("exportado/dados")).builtBy(exporta)) }
    test { resources.srcDir(files(layout.buildDirectory.dir("exportado/provas")).builtBy(exporta)) }
}
tasks.test { testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL; showStandardStreams = true } }
