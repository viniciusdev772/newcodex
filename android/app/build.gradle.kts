import com.android.build.api.instrumentation.*
import org.objectweb.asm.ClassVisitor
import org.objectweb.asm.MethodVisitor
import org.objectweb.asm.Opcodes
import org.objectweb.asm.commons.ClassRemapper
import org.objectweb.asm.commons.SimpleRemapper

plugins { id("com.android.application"); kotlin("plugin.compose") }

/** O JGit foi escrito para o Java do computador. Aqui, o que no Android falta ou se comporta diferente passa a ser o nosso (Antigo.kt); sem isto, baixar um repositório falha. */
abstract class AjustaJGit : AsmClassVisitorFactory<InstrumentationParameters.None> {
    override fun isInstrumentable(classData: ClassData) = classData.className.startsWith("org.eclipse.jgit.")
    override fun createClassVisitor(classContext: ClassContext, nextClassVisitor: ClassVisitor): ClassVisitor {
        val leitor = ClassRemapper(nextClassVisitor, SimpleRemapper(mapOf("java/util/zip/InflaterInputStream" to "dev/newcodex/nucleo/LeitorQuePoupa")))
        return object : ClassVisitor(Opcodes.ASM9, leitor) {
            override fun visitMethod(access: Int, name: String?, descriptor: String?, signature: String?, exceptions: Array<out String>?): MethodVisitor = object : MethodVisitor(Opcodes.ASM9, super.visitMethod(access, name, descriptor, signature, exceptions)) {
                override fun visitMethodInsn(opcode: Int, owner: String, name: String, descriptor: String, isInterface: Boolean) {
                    if (opcode == Opcodes.INVOKEVIRTUAL && name == "transferTo" && descriptor == "(Ljava/io/OutputStream;)J") super.visitMethodInsn(Opcodes.INVOKESTATIC, "dev/newcodex/nucleo/Antigo", "transferTo", "(Ljava/io/InputStream;Ljava/io/OutputStream;)J", false)
                    else super.visitMethodInsn(opcode, owner, name, descriptor, isInterface)
                }
            }
        }
    }
}
androidComponents { onVariants { it.instrumentation.transformClassesWith(AjustaJGit::class.java, InstrumentationScope.ALL) {} } }

// A chave do app fica nos segredos do GitHub, e só o CI da main assina com ela. Trocá-la obriga quem usa o app a desinstalá-lo.
// Sem NEWCODEX_CHAVE (o arquivo) e NEWCODEX_SENHA, o APK sai com a chave de debug desta máquina: serve para testar, não para publicar.
val chave: String? = System.getenv("NEWCODEX_CHAVE")?.ifEmpty { null }
val senha: String = System.getenv("NEWCODEX_SENHA").orEmpty()

android {
    namespace = "dev.newcodex.app"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "dev.newcodex.app"
        minSdk = 26
        targetSdk = 36
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        // O GitHub Actions numera pelos commits da main (sempre crescente), e assim cada APK publicado é mais novo que o anterior. O número daqui vale para um APK feito à mão.
        versionCode = System.getenv("NEWCODEX_BUILD")?.toInt() ?: 25
        versionName = "0.35.0"
    }
    signingConfigs {
        if (chave != null) create("nossa") {
            storeFile = file(chave); storePassword = senha; keyAlias = "newcodex"; keyPassword = senha
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "regras.pro")
            signingConfig = signingConfigs.getByName(if (chave != null) "nossa" else "debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    androidResources { localeFilters += listOf("pt", "en", "es") }
    // O Android só executa o proot se ele for extraído do APK ao instalar.
    packaging { jniLibs { useLegacyPackaging = true; keepDebugSymbols += "**/*.so" } }
    packaging { resources.excludes += setOf("META-INF/*.version", "META-INF/versions/9/OSGI-INF/**", "kotlin/**", "DebugProbesKt.bin") }
}

dependencies {
    implementation(project(":nucleo"))
    // O emulador de terminal do Termux, trazido por traz-terminal.py.
    implementation(files("libs/terminal-emulator.jar", "libs/terminal-view.aar"))
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-session:1.11.2")
}
