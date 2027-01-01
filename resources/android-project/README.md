# {{PRODUCT_NAME}} — Android project

This is the editable Android Studio / Gradle project exported by NarraLeaf Studio v{{VERSION}}.
Studio generated a snapshot: native changes you make here are yours, and re-exporting from Studio
does not merge them back.

## Requirements

- Android Studio, or JDK 17 and Android SDK Platform 35
- A first Gradle sync/build with network access (or an already populated Gradle cache)

The project does not need Node.js, Electron, NarraLeaf Studio, or the shells Studio uses to make
APK/AAB packages.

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

- `app/src/main/java/com/narraleaf/studio/shell/` — the editable WebView shell
- `app/src/main/assets/game.zip` — the compiled game content, unpacked by the app on first launch
- `app/src/main/assets/game-info.json` — content digest and display configuration
- `app/src/main/res/` — launcher name, colors and icons
- `gradle.properties` — application ID and version written by Studio

## Runtime notes

The game is served only from `https://appassets.androidplatform.net/`. The shell supports HTTP byte
ranges so audio and video can seek. Saves stay in the WebView's storage for the app's package name and
signing identity; they survive app restarts and content updates, but not uninstalling the app or
changing its signing key. Back always leaves the game. Orientation follows `game-info.json`.

Bundled content loads without a network connection, but the shell does not block the game from using
the network. Game code can still request external HTTPS resources and make fetch, XHR, or WebSocket
connections; links opened by the player leave the WebView for the system browser. The manifest keeps
the `INTERNET` permission for those requests. If your build must be unable to reach external hosts,
add and test that restriction in your copy of the shell.

Game content is not encrypted in this project. Anyone with the APK can extract it. Replace
`game.zip` and update `contentId` in `game-info.json` to ship different content, or export again
from Studio.
