#!/usr/bin/env bash
# 縦書きビューアー WEB版（PWA）パッケージを作る。
# できたzipの中身を、サイトのフォルダ（例: joki-works.com/tategaki/）に置くだけ。
set -euo pipefail
cd "$(dirname "$0")"
VERSION_NAME="${VERSION_NAME:-1.2}"
OUT=dist/web
rm -rf "$OUT"
mkdir -p "$OUT"
cp -r www/. "$OUT/"
cat > "$OUT/DEPLOY.txt" <<'EOF'
縦書きビューアー WEB版の置き方

1. このフォルダの中身を、サイトの公開フォルダにそのまま置く
   例: joki-works.com/tategaki/ に index.html が来る形
2. httpsで開けること（オフライン保存とホーム画面追加に必要）
3. スマホではブラウザのメニューから「ホーム画面に追加」でアプリのように使える

提供：ヨキワークス（joki-works.com）
EOF
ZIP="dist/tategaki-viewer-web-v${VERSION_NAME}.zip"
rm -f "$ZIP"
(cd "$OUT" && zip -qr "../tategaki-viewer-web-v${VERSION_NAME}.zip" .)
ls -la "$ZIP"
unzip -l "$ZIP"
echo "OK: $ZIP"
