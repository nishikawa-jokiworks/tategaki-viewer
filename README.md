# 縦書きビューアー

青空文庫・txtファイルを縦書きで読むAndroidアプリです。
提供：ヨキワークス（https://joki-works.com）

本文表示はWebView内のHTML/CSS（`writing-mode: vertical-rl`）を使い、
Android側はJavaの薄い殻（ファイル受け取り・全画面・音量キーなど）だけです。
同じ `www/` をそのままWEB版（PWA）としても公開できます。

- WEB版: https://nishikawa-jokiworks.github.io/tategaki-viewer/
- Android版APK: GitHub Releases からダウンロードできます

## 機能

- 青空文庫txt（Shift_JIS / UTF-8自動判定）と配布zipの直接読み込み
- ルビ（｜漢字《かんじ》・漢字《かんじ》）、見出し・目次、改ページ
- ヘッダ（記号説明）と底本フッタの除去、外字注記の〓表示
- 右開きページ送り（左タップ／右スワイプ／音量キー下で次へ）
- 文字サイズ・行間・背景（生成り／白／夜）・明朝／ゴシック切替
- ファイルごとのしおり自動保存。最後に読んだ本は本文ごと保存され、
  閉じて開き直すと続きのページから自動で開きます
- 上下バーなしの全画面＋画面左上に時計表示、真ん中タップでメニュー
- 他アプリからtxt/zipを開く・共有受け取り、画面常時点灯
- 権限なし・通信なし。本文と設定は端末内だけに保存されます
- WEB版のデフォルト文は夏目漱石「吾輩は猫である」一章（青空文庫、末尾に図書カードへのリンクと底本クレジット付き）。Android版v1.7 APKには含まれません

対応: Android 8.0以上（パッケージ jp.zorac.tategaki）

## 構成

- `www/` — アプリの中身（index.html / reader.css / reader.js ほか）
- `android/app/` — Android側（Java、AndroidManifest、リソース）
- `build-apk.sh` — APKビルド（Gradleなし。aapt2 + javac + d8 + apksigner）
- `build-web.sh` — WEB版（PWA）zipの生成
- `build.js` — 1ファイル試作HTMLの生成
- `test/parser.test.js` — パーサのテスト（`node test/parser.test.js`）
- `tools/make-icons.py` — WEB版アイコンの生成（要 Pillow）

## ビルド

JDK 17とAndroid SDK（build-tools 34、platform android-34）が必要です。
既定では `~/android-toolchain/` 配下を見に行きます（`JAVA_HOME` /
`ANDROID_HOME` で変更可）。

```sh
VERSION_CODE=<コード> VERSION_NAME=<版> ./build-apk.sh   # dist/tategaki-viewer-v<版>.apk
python3 tools/make-icons.py                      # www/icons/ を生成（初回のみ）
VERSION_NAME=<版> ./build-web.sh                  # dist/tategaki-viewer-web-v<版>.zip
```

署名鍵がない場合はデバッグ鍵を自動生成します。配布済みAPKへ
上書きインストールするには同じ鍵で署名する必要があるため、
鍵は消さずに保管してください。版を上げたら `www/sw.js` の
CACHE名も上げてください。

## ライセンス

MIT License（LICENSE参照）。著作権表示：ヨキワークス (joki-works.com)
