# Remio クライアント

ルートの Cargo workspace は Web・iOS・Android で共有する UI の検証と、本番アプリの骨格を含む。現在運用している[写真ライブラリ](../ideas/whisker-photo-demo/README.md)と Worker は独立しており、デプロイ先は変わらない。

| 場所 | 責務 |
| --- | --- |
| [remio](remio/) | アプリの起点。現時点では未接続の写真画面を表示する |
| [catalog](catalog/) | 共通部品の確認用。既存デモのサンプル写真2枚を同梱し、横スワイプとボタン操作を試す |
| [features/photos](../features/photos/) | 写真ライブラリ画面。カタログ用の写真には依存しない |
| [remio-ui](../packages/remio-ui/) | Whisker の見出しとボタン。画面固有の操作は呼び出し元が渡す |
| [remio-tokens](../packages/remio-tokens/) | デモから抽出した色、文字サイズ、余白、角丸、タップ領域の値 |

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

Apple Silicon の iOS Simulator は Xcode と Git LFS、Android は SDK・NDK・JDK と端末またはエミュレータを用意する。対象の Rust ターゲットだけを追加する。

```sh
rustup target add aarch64-apple-ios-sim
(cd apps/catalog && whisker run ios)
```

```sh
# macOS で SDK を標準の場所にインストールした場合
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
rustup target add aarch64-linux-android
(cd apps/catalog && whisker run android)
```

### 写真表示の確認

- Web・iOS・Android で写真が中央に配置され、幅と高さがそれぞれ論理サイズ 280、四隅の半径が 16 になることを確認する。スクリーンショット上のピクセル数は端末の表示倍率によって異なる。
- 写真の縦横比を維持したまま正方形の枠を埋め、左右や角に画像がはみ出さないことを確認する。
- 初期表示の写真を左にスワイプして「2 / 2」に変わり、「前の写真」で元に戻ることを確認する。縦方向の操作では写真を切り替えない。

アプリ識別子は開発用の仮値。公開前に確定する。認証、実データの読み書き、画像変換、ピンチ操作は未接続。生成された `gen/` は直接編集しない。

### iOS ビルドの依存解決

Whisker 0.19.3 の取得時に Git LFS が `examples/livecities/assets/models/taro.glb` の欠落で停止する場合、カタログが参照しないサンプルをそのコマンドだけ取得対象から外す。

```sh
cd apps/catalog
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=lfs.fetchexclude GIT_CONFIG_VALUE_0='examples/**' whisker run ios --no-hot-patch
```
