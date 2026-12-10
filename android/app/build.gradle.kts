plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.jetbrains.kotlin.android)
}

android {
    namespace = "io.github.corilo.inkpagespen"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.corilo.inkpagespen"
        minSdk = 28
        targetSdk = 34
        versionCode = 12
        versionName = "0.6.6"
        ndk {
            abiFilters += setOf("armeabi-v7a", "arm64-v8a")
        }
    }

    // Release builds are signed with a key kept outside the repository:
    // set INKPAGES_PEN_KEYSTORE / _STOREPASS / _KEYALIAS / _KEYPASS.
    signingConfigs {
        create("release") {
            val ks = System.getenv("INKPAGES_PEN_KEYSTORE")
            if (ks != null) {
                storeFile = file(ks)
                storePassword = System.getenv("INKPAGES_PEN_STOREPASS")
                keyAlias = System.getenv("INKPAGES_PEN_KEYALIAS")
                keyPassword = System.getenv("INKPAGES_PEN_KEYPASS")
            }
        }
    }
    buildTypes {
        release {
            // the BOOX SDK uses reflection: no shrinking
            isMinifyEnabled = false
            if (System.getenv("INKPAGES_PEN_KEYSTORE") != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
    }
    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
        jniLibs {
            pickFirsts += "lib/*/libc++_shared.so"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.bundles.onyx)
    implementation(libs.hiddenapibypass)
    testImplementation("junit:junit:4.13.2")
}
