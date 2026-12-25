#!/usr/bin/env bash
# 縦書きビューアー APKビルド（Gradleなし: aapt2 + javac + d8 + apksigner）
set -euo pipefail
cd "$(dirname "$0")"

export JAVA_HOME="${JAVA_HOME:-$HOME/android-toolchain/jdk}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-toolchain/sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
APP=android/app/src/main
OUT=android/build
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0}"
APK_NAME="tategaki-viewer-v${VERSION_NAME}.apk"

rm -rf "$OUT"
mkdir -p "$OUT/compiled" "$OUT/classes" "$OUT/assets/www" dist
cp -r www/. "$OUT/assets/www/"

echo "== aapt2 compile/link =="
"$BUILD_TOOLS/aapt2" compile --dir "$APP/res" -o "$OUT/compiled/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$OUT/unsigned.apk" \
  -I "$PLATFORM" \
  --manifest "$APP/AndroidManifest.xml" \
  --min-sdk-version 26 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  -A "$OUT/assets" \
  "$OUT/compiled/res.zip"

echo "== javac =="
"$JAVA_HOME/bin/javac" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLATFORM" \
  -d "$OUT/classes" \
  "$APP/java/jp/zorac/tategaki/MainActivity.java"

echo "== d8 =="
"$BUILD_TOOLS/d8" --lib "$PLATFORM" --min-api 26 \
  --output "$OUT/classes.zip" \
  $(find "$OUT/classes" -name '*.class')

cd "$OUT"
zip -q unsigned.apk classes.zip
# classes.zip の中身は classes.dex。dexとして入れ直す
zip -q -d unsigned.apk classes.zip
unzip -q -o classes.zip -d dexdir
zip -q unsigned.apk -j dexdir/classes.dex
cd - >/dev/null

echo "== zipalign + sign =="
"$BUILD_TOOLS/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
KEYSTORE="$HOME/android-toolchain/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEYSTORE" \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass android -keypass android \
    -dname "CN=Android Debug,O=Android,C=US"
fi
"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE" \
  --ks-pass pass:android --key-pass pass:android \
  --out "dist/$APK_NAME" "$OUT/aligned.apk"
"$BUILD_TOOLS/apksigner" verify "dist/$APK_NAME"
"$BUILD_TOOLS/aapt2" dump badging "dist/$APK_NAME" | head -8
ls -la "dist/$APK_NAME"
echo "OK: dist/$APK_NAME"
