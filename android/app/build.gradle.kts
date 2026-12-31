plugins { id("com.android.application"); kotlin("plugin.compose") }

// A assinatura nunca entra no repositório: quem a tem pode publicar atualizações do app. Sem ela, sai um APK assinado para teste.
val chave: String? = System.getenv("NEWCODEX_CHAVE")

android {
    namespace = "dev.newcodex.app"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "dev.newcodex.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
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
