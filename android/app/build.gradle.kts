import com.android.build.api.instrumentation.*
import org.objectweb.asm.ClassVisitor
import org.objectweb.asm.MethodVisitor
import org.objectweb.asm.Opcodes

plugins { id("com.android.application"); kotlin("plugin.compose") }

/** O JGit grava cada arquivo com InputStream.transferTo, que o Android só tem do 13 em diante. Aqui a chamada vira a nossa (Antigo.kt); sem isto, baixar um repositório derruba o app em aparelhos mais velhos. */
abstract class TrocaTransferTo : AsmClassVisitorFactory<InstrumentationParameters.None> {
    override fun isInstrumentable(classData: ClassData) = classData.className.startsWith("org.eclipse.jgit.")
    override fun createClassVisitor(classContext: ClassContext, nextClassVisitor: ClassVisitor): ClassVisitor = object : ClassVisitor(Opcodes.ASM9, nextClassVisitor) {
        override fun visitMethod(access: Int, name: String?, descriptor: String?, signature: String?, exceptions: Array<out String>?): MethodVisitor = object : MethodVisitor(Opcodes.ASM9, super.visitMethod(access, name, descriptor, signature, exceptions)) {
            override fun visitMethodInsn(opcode: Int, owner: String, name: String, descriptor: String, isInterface: Boolean) {
                if (opcode == Opcodes.INVOKEVIRTUAL && name == "transferTo" && descriptor == "(Ljava/io/OutputStream;)J") super.visitMethodInsn(Opcodes.INVOKESTATIC, "dev/newcodex/nucleo/Antigo", "transferTo", "(Ljava/io/InputStream;Ljava/io/OutputStream;)J", false)
                else super.visitMethodInsn(opcode, owner, name, descriptor, isInterface)
            }
        }
    }
}
androidComponents { onVariants { it.instrumentation.transformClassesWith(TrocaTransferTo::class.java, InstrumentationScope.ALL) {} } }

// A assinatura nunca entra no repositório: quem a tem pode publicar atualizações do app. Sem ela, sai um APK assinado para teste.
val chave: String? = System.getenv("NEWCODEX_CHAVE")

android {
    namespace = "dev.newcodex.app"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "dev.newcodex.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "0.3.0"
    }
    signingConfigs {
        if (chave != null) create("nossa") {
            storeFile = file(chave); storePassword = System.getenv("NEWCODEX_SENHA"); keyAlias = "newcodex"; keyPassword = System.getenv("NEWCODEX_SENHA")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "regras.pro")
            signingConfig = signingConfigs.findByName("nossa") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    androidResources { localeFilters += listOf("pt", "en", "es") }
    packaging { resources.excludes += setOf("META-INF/*.version", "META-INF/versions/9/OSGI-INF/**", "kotlin/**", "DebugProbesKt.bin") }
}

dependencies {
    implementation(project(":nucleo"))
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
}
