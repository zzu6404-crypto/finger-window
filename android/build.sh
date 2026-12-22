#!/usr/bin/env bash
# Build the Android APK without Gradle: aapt2 + javac + d8 + zipalign + apksigner.
# Needs: JDK 17, Android SDK with platforms;android-34 and build-tools;34.0.0.
#   ANDROID_SDK_ROOT=/path/to/sdk ./android/build.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Android/Sdk}}"
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
PKG="com.freebuff.fingerwindow"
APP_NAME="finger-window"
DIST="$ROOT/dist/$APP_NAME.apk"
BUILD="$ROOT/android/build"

for f in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$JAR"; do
  [ -x "$f" ] || [ -f "$f" ] || { echo "Fehlt: $f (ANDROID_SDK_ROOT=$SDK)"; exit 1; }
done

rm -rf "$BUILD"
mkdir -p "$BUILD/assets" "$BUILD/classes" "$BUILD/dex" "$ROOT/dist"
# web app + mediapipe libs become the APK assets (served from /android_asset)
cp -r "$ROOT/app/." "$BUILD/assets/"

# 1) resources + manifest -> base apk, and compile Java
"$BT/aapt2" link -o "$BUILD/base.apk" -I "$JAR" \
  --manifest "$ROOT/android/AndroidManifest.xml" \
  -A "$BUILD/assets" --min-sdk-version 24 --target-sdk-version 34
javac -source 8 -target 8 -encoding UTF-8 -nowarn \
  -bootclasspath "$JAR" -classpath "$JAR" \
  -d "$BUILD/classes" \
  "$ROOT/android/MainActivity.java" 2>&1 | grep -v "bootstrap class path" || true

# 2) classes -> classes.dex
find "$BUILD/classes" -name '*.class' > "$BUILD/classes.list"
"$BT/d8" --lib "$JAR" --min-api 24 --release --output "$BUILD/dex" @"$BUILD/classes.list"
(cd "$BUILD/dex" && zip -q -u "$BUILD/base.apk" classes.dex)

# 3) align + sign with the debug key (sideloading only)
KS="$ROOT/android/debug.keystore"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -v -keystore "$KS" -alias androiddebugkey \
    -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
"$BT/zipalign" -f 4 "$BUILD/base.apk" "$BUILD/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --out "$DIST" "$BUILD/aligned.apk"
"$BT/apksigner" verify --print-certs "$DIST" | head -3
ls -lh "$DIST"
echo "Fertig: $DIST"
