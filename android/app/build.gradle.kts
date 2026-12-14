plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Le site (racine du dépôt) est recopié dans l'application à chaque compilation : rien n'est dupliqué dans android/.
val copierSite by tasks.registering(Sync::class) {
    from(rootDir.parentFile) {
        include("index.html", "manifest.webmanifest", "synthese_par_route.csv", "js/**", "styles/*.css", "styles/*.json", "styles/*.png", "assets/**")
    }
    into(layout.buildDirectory.dir("site"))
}

android {
    namespace = "fr.lawatture.auto"
    compileSdk = 36
    defaultConfig {
        applicationId = "fr.lawatture.auto"
        minSdk = 28
        targetSdk = 36
        // numéro croissant exigé par Google Play : celui de l'exécution GitHub, 1 en local
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0"
    }
    signingConfigs {
        // clé d'envoi Google Play, fournie par les secrets du dépôt (voir android/README.md)
        val cle = System.getenv("LW_KEYSTORE")
        if (!cle.isNullOrEmpty()) create("envoi") {
            storeFile = file(cle); storePassword = System.getenv("LW_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("LW_KEY_ALIAS"); keyPassword = System.getenv("LW_KEY_PASSWORD")
        }
    }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.findByName("envoi") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    lint { abortOnError = false }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].assets.srcDir(copierSite.map { it.destinationDir })
}
tasks.named("preBuild") { dependsOn(copierSite) }

dependencies {
    implementation("androidx.car.app:app:1.7.0")
    implementation("androidx.car.app:app-projected:1.7.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")          // org.json est vide dans les tests hors téléphone
}
