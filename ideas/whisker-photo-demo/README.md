# Remio 写真ライブラリの Whisker 検証

6 枚のサンプル写真を、写真名やタグの部分一致で検索できます。「山」で検索すると 2 件が表示されます。一覧の写真をタップするか「写真を選ぶ」で端末の画像を 1 枚選ぶと、その画像がプレビューに表示されます。端末の画像はブラウザ内のオブジェクト URL で表示します。

920 CSS px 以上では一覧とプレビューを左右に並べます。狭い画面では縦に並べ、650 CSS px 未満では一覧を 2 列にします。

写真を選ぶと、元ファイルの保存か、端末内で AVIF に変換してから保存するかを選べます。AVIF が小さくなった場合は、両方の容量とプレビューを切り替えて確認できます。「AVIF 版だけを保存」では、元のファイルは送信されません。

| iPhone の写真 | 原本保存 | AVIF に最適化 |
| --- | --- | --- |
| HEIC／HEIF、JPEG、PNG の対応する静止画 | 最大 20 MiB | 最大 2,400 万画素 |
| HDR、深度情報、連続画像などを検出した HEIC／HEIF | 最大 20 MiB | 原本保存のみ |
| Apple ProRAW（DNG） | 最大 90 MiB | 原本保存のみ |

HEIC／HEIF はブラウザ内で Rust／WebAssembly を使って読み込みます。ブラウザが HEIC を直接表示できない場合、最適化時に比較用の画像を端末内で生成します。AVIF は縦横の画素数を保った sRGB で、埋め込み撮影情報は引き継ぎません。ProRAW はプレビューなしで取り込み、配信時は DNG のダウンロードとして扱います。Live Photo の静止画は受け付けます。動画部分の取り込みはこの検証の対象外です。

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

## R2 に保存する操作も試す

上記の Whisker ビルド完了後、別の端末で以下を実行します。静的ファイルと API を同じ Wrangler サーバーが配信します。保存 API はローカル検証専用で、実運用の Cloudflare Access や Family の認証は組み込んでいません。サンプル写真を使ってください。

```sh
cargo install worker-build --version 0.8.7 --locked
cd storage-worker
npx wrangler@4.171.0 dev --local --ip 127.0.0.1 --var REMIO_LOCAL_UPLOADS:1
```

ブラウザで [http://127.0.0.1:8787](http://127.0.0.1:8787) を開きます。ローカル R2 のデータは `storage-worker/.wrangler/state/` に残ります。Worker はアップロード ID ごとに一つの R2 オブジェクトを作成します。同じデータでの再試行は成功し、別のファイルや別の保存方法による上書きは拒否します。

サンプル写真は [Lorem Picsum](https://picsum.photos/) から取得しました。ファイル名の数字が Picsum の画像 ID です。
