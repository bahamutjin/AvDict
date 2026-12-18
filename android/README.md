# javer.com 안드로이드 앱

휴대폰의 Syncthing 폴더에서 자료(`_portal/portal.json`)와 사진을 바로 읽어 JAV 포털을 보여 주는 개인용 앱입니다.
파일을 읽기만 하고 인터넷 권한이 없습니다. 원문 링크는 외부 브라우저로 엽니다.

## 준비물

| 항목 | 버전 |
| --- | --- |
| JDK | 17 (21도 가능) |
| Android SDK | `platform-tools`, `platforms;android-36`, `build-tools;35.0.0` |
| Gradle | 8.13 |
| Android Gradle Plugin / Kotlin | 8.13.0 / 2.2.20 (Gradle이 받음) |
| 라이브러리 | activity-ktx 1.10.1, core-ktx 1.16.0, webkit 1.14.0 (Gradle이 받음) |

`gradlew`와 `gradle-wrapper.jar`는 넣지 않았습니다. Gradle을 설치한 뒤 한 번 만듭니다.

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME="$HOME/Library/Android/sdk"     # SDK를 둔 곳
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platform-tools" "platforms;android-36" "build-tools;35.0.0"
cd android
gradle wrapper --gradle-version 8.13
```

## 서명 키 만들기(처음 한 번)

같은 키로 서명해야 앱을 지우지 않고 업데이트할 수 있습니다. 키와 비밀번호를 잃으면 앱을 지우고 다시 설치해야 하니 따로 보관합니다.

```bash
mkdir -p ~/.android-javer && chmod 700 ~/.android-javer
"$JAVA_HOME/bin/keytool" -genkeypair -keystore ~/.android-javer/javer.jks -alias javer -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=javer"
```

`android/keystore.properties`를 만듭니다(git 제외). `storeFile`은 `~` 없이 전체 경로로 적습니다.

```properties
storeFile=/Users/<사용자>/.android-javer/javer.jks
storePassword=<비밀번호>
keyAlias=javer
keyPassword=<비밀번호>
```

## 빌드

새로 배포할 때마다 `app/build.gradle.kts`의 `versionCode`를 1 올립니다.

```bash
cd android
./gradlew assembleRelease
```

결과는 `app/build/outputs/apk/release/app-release.apk`입니다.
이름이 `app-release-unsigned.apk`이면 `keystore.properties`가 없는 것이며, 이 파일은 설치되지 않습니다.

## 휴대폰에 설치

1. APK를 실제 자료 폴더의 `data/feed/_portal/javer.apk`로 복사합니다. Syncthing이 휴대폰 `/storage/emulated/0/.imgback/_portal/`로 옮깁니다.
2. 파일 앱에서 숨김 파일 보기를 켜고 `javer.apk`를 엽니다.
3. 「출처를 알 수 없는 앱」 설치를 그 파일 앱에 허락하고 설치합니다.
4. 앱을 열어 「허락하러 가기」를 누르고 모든 파일 접근을 켠 뒤 돌아옵니다.
5. 받은 폴더가 `/storage/emulated/0/.imgback`이 아니면 설정 탭에서 기준 경로를 바꿉니다.

## 구조

- `MainActivity.kt`: WebView, 권한, 뒤로 가기, `/assets/`·`/data/portal.json`·`/img/<상대 경로>` 응답
- `PortalFiles.kt`: 기준 경로 안의 파일 찾기, 파일 종류, Range 해석
- `assets/logic.js`: 정렬·거르기·찾기·비교 등 순수 함수(`test/android-portal.test.js`)
- `assets/app.js`, `index.html`, `style.css`: 화면

자료 열의 뜻은 `web/portal-sheet.js`의 `*_HEADER`와 `GUIDE`에 있습니다. `portal.json`의 `format`이 1이 아니면 앱이 읽지 않습니다.

## 첫 빌드 뒤 휴대폰에서 확인할 것

- 사진과 움짤이 보이는지(움짤은 Range 요청을 WebView가 처리하는 방식에 기대고 있음)
- 이름에 `%`나 한글·일본어가 든 사진
- 원문 링크가 외부 브라우저로 열리는지
- 뒤로 가기 차례와 상태 표시줄·내비게이션 바 여백
