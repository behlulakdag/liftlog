import java.util.Properties

// The Android app with the web app inside it: it opens without Chrome, a server or a connection. Build the web files
// first with `npm run build:android` in web/. A change to the web app needs a new APK. Same key as :app.
plugins {
    alias(libs.plugins.android.application)
}

val keystoreProperties = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use(::load)
}

val webFiles = rootProject.file("../web/dist-android")

android {
    namespace = "com.behlul.liftlog.web"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.behlul.liftlog.web"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "2.0"
    }

    sourceSets["main"].assets.directories.add(webFiles.path)

    signingConfigs {
        if (!keystoreProperties.isEmpty) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

dependencies {
    implementation(libs.androidx.activity)
    implementation(libs.androidx.core.ktx)
    testImplementation(libs.junit)
}

// An APK without the web files would open to a blank page
tasks.matching { it.name == "assembleRelease" }.configureEach {
    val index = webFiles.resolve("index.html")
    doFirst { check(index.exists()) { "Run `npm run build:android` in web/ first" } }
}
