# Remio 写真ライブラリの Whisker 検証

6 枚のサンプル写真を、写真名やタグの部分一致で検索できます。「山」で検索すると 2 件が表示されます。一覧の写真をタップするか「写真を選ぶ」で端末の画像を 1 枚選ぶと、その画像がプレビューに表示されます。端末の画像はブラウザ内のオブジェクト URL で表示します。

920 CSS px 以上では一覧とプレビューを左右に並べます。狭い画面では縦に並べ、650 CSS px 未満では一覧を 2 列にします。

## ローカルで動かす

Rust 1.99.0、Whisker 0.19.3 で検証しました。このディレクトリで実行してください。

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.127 --locked
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir web/pkg \
    target/wasm32-unknown-unknown/release/remio_whisker_photo_demo.wasm
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

ブラウザで [http://127.0.0.1:8000](http://127.0.0.1:8000) を開きます。Python はローカルの静的ファイル配信にだけ使います。ページを起動する HTML に、生成された WebAssembly モジュールの初期化とファイル選択用の標準入力を置いています。

サンプル写真は [Lorem Picsum](https://picsum.photos/) から取得しました。ファイル名の数字が Picsum の画像 ID です。
