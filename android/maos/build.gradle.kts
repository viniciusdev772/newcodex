// O ajudante "NewCodex Mãos": a acessibilidade e as notificações, num APK à parte e opcional. Sem internet e sem dependência nenhuma: só o que o Android traz.
// À parte porque o Play Protect recusa instalar um APK baixado que declare uma das duas: no app principal, elas impediriam a instalação de quem nem as usa.
plugins { id("com.android.application") }

val chave: String? = System.getenv("NEWCODEX_CHAVE")?.ifEmpty { null }
val senha: String = System.getenv("NEWCODEX_SENHA").orEmpty()

android {
    namespace = "dev.newcodex.maos"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "dev.newcodex.maos"
        minSdk = 26
        targetSdk = 36
        // Publicado só quando este número sobe (android.yml): quem já o ligou não precisa religar a cada versão do app.
        versionCode = 2
        versionName = "2.0"
    }
    signingConfigs { if (chave != null) create("nossa") { storeFile = file(chave); storePassword = senha; keyAlias = "newcodex"; keyPassword = senha } }
    buildTypes { release { isMinifyEnabled = true; isShrinkResources = true; proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "regras.pro"); signingConfig = signingConfigs.getByName(if (chave != null) "nossa" else "debug") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    androidResources { localeFilters += listOf("pt", "en", "es") }
}
