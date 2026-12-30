# Remio クライアント

ルートの Cargo workspace は Web・iOS・Android で共有する UI の検証と、本番アプリの骨格を含む。現在運用している[写真ライブラリ](../ideas/whisker-photo-demo/README.md)と Worker は独立しており、デプロイ先は変わらない。

| 場所 | 責務 |
| --- | --- |
| [remio](remio/) | アプリの起点。現時点では未接続の写真画面を表示する |
| [catalog](catalog/) | 配色・文字・ボタン・検索・登録状態・写真を確認する UI カタログ |
| [features/photos](../features/photos/) | 写真ライブラリ画面。カタログ用の写真には依存しない |
| [remio-ui](../packages/remio-ui/) | 見出し、アクションボタン、選択ボタン、進捗バー、Liquid Glass ボタン、検索フィールド、ボトムシート、確認ダイアログ。画面固有の操作は呼び出し元が渡す |
| [remio-tokens](../packages/remio-tokens/) | デモから抽出した色、文字サイズ、余白、角丸、タップ領域の値 |

## UI カタログ

リポジトリのルートから `(cd apps/catalog && whisker run web)` を実行する。カタログは[既存の写真ライブラリ](../ideas/whisker-photo-demo/web/photo-library.css)の値と[ブランドガイド](../docs/brand.md)を基にしている。ロゴとサンプル写真は同梱し、バックエンドに接続しない。

| タブ | 確認できる内容 |
| --- | --- |
| 配色 | ブランドカラーと文字・写真背景の用途、16進カラーコード |
| 文字 | 12〜22 px の7段階を日本語とファイル名で比較 |
| ボタン | 通常・無効を切り替え、主要・補助・削除のボタンを押す。無効時は操作結果が変わらない。削除の確認ダイアログでキャンセルと確定を試す |
| 検索 | 画像上の「選択」と「完了」を切り替え、＋で登録シートを開く。「湖」で検索すると1件、「山」で0件、×で全件に戻る |
| 登録 | 送信前・一部失敗・完了を切り替える。ボトムシートとページで状態を共有する。「一部失敗」から「再試行」で進捗が半分から完了に変わる |
| 写真 | 横スワイプまたは前後のボタンで2枚の写真を切り替える |

色や寸法は [remio-tokens](../packages/remio-tokens/src/lib.rs) に定義する。ボタンの背景色と文字色は `ButtonKind::colors()` で組み合わせ、`cargo test -p remio-tokens` で通常状態のコントラストを確認できる。[remio-ui](../packages/remio-ui/src/lib.rs) の `ActionButton` は `kind`、`disabled`、`action` で外観と操作を指定する。`Choice` は `choice_group()` を設定した親に並べる。`ProgressBar` は 0〜1 の割合を受け取り、画面側で進捗の説明を併記する。

## モバイルの検証対象

2026-12-30 時点で、カタログとアプリの対象は最新安定版の [Android 17](https://developer.android.com/about/versions/17)（API 37）と [iOS 27.3.1](https://developer.apple.com/news/releases/release-20261221k/) に限定する。両アプリの `whisker.rs` で Android の最低 API とターゲット API、iOS の最低バージョンを指定する。Android の最低 API は同じ API 37 内の更新を区別しない。

## ローカル確認

Rust 1.99.0 と Whisker CLI 0.19.3 で開発する。リポジトリのルートから実行する。

```sh
cargo install whisker-cli --version 0.19.3 --locked
rustup target add wasm32-unknown-unknown
cargo test --workspace --locked
cargo check --workspace --locked --target wasm32-unknown-unknown
(cd apps/catalog && whisker build web)
(cd apps/remio && whisker build web)
```

各アプリの Web 出力はディレクトリ内の `gen/web/dist/` に生成される。開発時は各アプリのディレクトリで `whisker run web` を実行する。

Apple Silicon の iOS Simulator は Xcode 27.3 と Git LFS、Android は SDK Platform 37.0・NDK 30・JDK 17 と端末またはエミュレータを用意する。対象の Rust ターゲットだけを追加する。

```sh
rustup target add aarch64-apple-ios-sim
(cd apps/catalog && XCODE_XCCONFIG_FILE="$PWD/../ios-simulator.xcconfig" whisker run ios)
(cd apps/remio && XCODE_XCCONFIG_FILE="$PWD/../ios-simulator.xcconfig" whisker run ios)
```

```sh
# macOS で SDK を標準の場所にインストールした場合
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/30.0.16248370"
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
rustup target add aarch64-linux-android
(cd apps/catalog && whisker run android)
```

### 検証環境の注意点

- Xcode 27.3 で取得できる iOS 27.3 Simulator は、最低バージョンが 27.3.1 のアプリをインストールできない。[シミュレータ用設定](ios-simulator.xcconfig) は Debug の iOS Simulator ビルドだけ下限を 27.3 にする。実機向けと Release の下限は 27.3.1 のまま維持する。
- Android 17 の AOSP イメージは `system-images;android-37.2;default;arm64-v8a` を使用する。Command-line Tools 19.0 で作成した仮想端末が起動しない場合、対象端末の `~/.android/avd/<端末名>.ini` を確認する。API 37.2 の端末で `target=android-0` と誤記されている場合は、停止中に `target=android-37` に修正する。イメージのパスは変更しない。
- Whisker 0.19.3 が生成する Android プロジェクトでは、D8 が API 37 を未サポートと警告する。配布前に対応ツールチェーンで再検証する。

### ステータスバーの確認

同じ端末、画面の向き、表示倍率で標準の設定画面とカタログを比較する。時計、電波、バッテリーの下端が欠けず、明るい背景で読めることを確認する。Android では `adb shell wm density` と `adb shell dumpsys window displays` で表示密度、切り欠き、ステータスバーの領域を記録する。

### 写真表示の確認

- Web・iOS・Android で写真が中央に配置され、幅と高さがそれぞれ論理サイズ 280、四隅の半径が 16 になることを確認する。スクリーンショット上のピクセル数は端末の表示倍率によって異なる。
- 写真の縦横比を維持したまま正方形の枠を埋め、左右や角に画像がはみ出さないことを確認する。
- 初期表示の写真を左にスワイプして「2 / 2」に変わり、「前の写真」で元に戻ることを確認する。縦方向の操作では写真を切り替えない。

アプリ識別子は開発用の仮値。公開前に確定する。認証、実データの読み書き、画像変換、ピンチ操作は未接続。生成された `gen/` は直接編集しない。

### iOS ビルドの依存解決

Whisker 0.19.3 の取得時に Git LFS が `examples/livecities/assets/models/taro.glb` の欠落で停止する場合、カタログが参照しないサンプルをそのコマンドだけ取得対象から外す。

```sh
cd apps/catalog
XCODE_XCCONFIG_FILE="$PWD/../ios-simulator.xcconfig" GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=lfs.fetchexclude GIT_CONFIG_VALUE_0='examples/**' whisker run ios --no-hot-patch
```

### 写真ライブラリの共通 UI

- `LiquidGlassButton` は半透明の背景とぼかし、押下時の拡大を組み合わせる。`round_label` を指定すると円形になり、その文字列が読み上げ用の名前になる。
- `SearchField` は入力中の `query` を呼び出し元と共有する。検索キーと検索ボタン、クリア操作が `on_search` を呼び出す。
- `BottomSheet` と `ConfirmDialog` はスクロール領域の外で画面ルートの `Show` に配置する。背景タップと戻る操作は閉じる処理を呼び出す。確定時の処理と表示状態は呼び出し元が管理する。

#### モバイルでの確認

1. 「検索」で画像上の「選択」を押し、「完了」に変わることを確認する。「xyz」で検索して該当なしの状態にし、×で2枚に戻す。
2. ＋から登録シートを開き、「一部失敗」を選んで再試行する。シートの背後のタブが反応せず、閉じた後も「完了」が残ることを確認する。
3. 「ボタン」の「削除する」からダイアログを開く。背後のボタンに隠れず、キャンセル時には操作結果が変わらず、確定時だけ結果が変わることを確認する。
4. Android ではシートとダイアログをそれぞれ開いてシステムの「戻る」で閉じる。アプリが前面に残ることを確認する。Whisker の `on_back` は `Router` の配下で機能するため、カタログでもルート画面を `Router` に登録している。
