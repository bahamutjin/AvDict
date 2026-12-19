import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 서명 키 위치와 비밀번호는 커밋하지 않는 android/keystore.properties에서 읽는다(README 참고). 없으면 서명 없이 빌드한다.
val keystoreFile = rootProject.file("keystore.properties")
val keystore = Properties().apply {
    if (keystoreFile.exists()) keystoreFile.inputStream().use { load(it) }
}

android {
    namespace = "local.javer.portal"
    compileSdk = 36

    defaultConfig {
        applicationId = "local.javer.portal"
        minSdk = 26
        targetSdk = 36
        versionCode = 4        // 새로 배포할 때마다 1씩 올린다.
        versionName = "1.3"
    }

    // 화면(HTML·JS·CSS)은 AvDict 페이지의 /javer와 같이 쓰는 web/javer/에 있다. 빌드할 때 build/ 아래로 복사해 APK의 assets에 넣는다.
    sourceSets["main"].assets.srcDir(rootProject.file("../web/javer"))

    signingConfigs {
        if (keystoreFile.exists()) {
            create("release") {
                storeFile = file(keystore.getProperty("storeFile"))
                storePassword = keystore.getProperty("storePassword")
                keyAlias = keystore.getProperty("keyAlias")
                keyPassword = keystore.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
}
