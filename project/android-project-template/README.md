# {{PRODUCT_NAME}} — Android project

This is the editable Android Studio / Gradle project exported by NarraLeaf Studio v{{VERSION}}.
Studio generated a snapshot from the official NarraLeaf Studio-Shell Android sources and the
project's compiled web content. Native changes you make here are yours; re-exporting from Studio
does not merge them back.

## Requirements

- Android Studio, or JDK 17 and Android SDK Platform 34
- A first Gradle sync/build with network access (or an already populated Gradle cache)

The project uses the Gradle 8.7 wrapper checked by Studio when the template was staged. It does
not need Node.js, Electron, NarraLeaf Studio, or the prebuilt shells Studio uses to make APK/AAB
packages.

## Build

From this folder:

    ./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. Open the folder in Android
Studio to run, debug, and edit the native Kotlin code. The debug build uses your own Android debug
signing identity.

The release build type is unsigned by default. To sign release builds locally, copy
`keystore.properties.example` to `keystore.properties` and fill in your own keystore. That file is
ignored by Git and is never part of the export. Keep the application ID and signing identity stable
if you want a new build to install over an older one.

## Layout

- `app/src/main/kotlin/com/narraleaf/shell/` — the official Studio-Shell Android implementation
- `app/src/main/assets/www/` — the compiled game content served to the WebView
- `app/src/main/assets/shell-config.json` — orientation and pre-boot background colour
- `app/src/main/res/` — launcher name, theme and icons
- `app/build.gradle.kts` — application ID, version and optional release signing configuration
- `gradle/wrapper/` — the pinned Gradle 8.7 wrapper

## Runtime notes

The shell serves the game only from `https://appassets.androidplatform.net/`, with HTTP byte
ranges so audio and video can seek. Saves stay in the WebView's storage for the application's
package name and signing identity; they survive app restarts and content updates, but not
uninstalling the app or changing its signing key. The official shell intentionally ignores the
Android Back key and back gesture, so a game cannot be exited by accident. Orientation follows
`shell-config.json`. WebView state is restored after the activity is recreated.

Bundled content loads without a network connection. The official shell manifest declares no
`INTERNET` permission, so the WebView cannot reach external hosts; add and test that permission
in your copy if your native additions require network access.

The game content is not encrypted in this project. Anyone with the APK can extract it. Change the
files in `app/src/main/assets/www/` to ship different content, or export again from Studio.
