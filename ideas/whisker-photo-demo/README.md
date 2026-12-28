# Remio Phase 0 写真ライブラリ

Whisker の写真 UI を、Cloudflare Workers 上の Axum API、D1 の写真情報、非公開 R2 のファイルに接続します。写真は家族のライブラリに保存され、登録済みの各メンバーがファイル名で検索し、一覧から開けます。プレビューはブラウザが表示できる保存ファイルを配信します。表示できない形式は「ファイルを開く」から取得できます。

## 写真の保存

端末で最大50件を選択し、「まとめて変換・保存」で一括実行できます。JPEG、PNG、WebP、GIF、AVIF、HEIC／HEIF は1件20 MiBまで、Apple ProRAW（DNG）は90 MiBまでです。アプリは1件ずつ変換・送信し、変換中、アップロード中、保存結果を表示します。原本の選択待ちが複数あればまとめて原本に切り替えられます。失敗した写真は同じ保存 ID、メタデータ、バイト列で再試行します。

対応する JPEG、HEIC／HEIF、PNG は、端末上で縦横比を維持して長辺 1,024 px まで縮小し、可逆 AVIF に変換します。1,024 px 以下の写真は拡大しません。縮小後の画素を復号結果と照合します。原本より小さくなった場合は、AVIF だけを既定で保存します。「可逆 AVIF と比較」で容量とプレビューを確認でき、「原本を保存」を選ぶと元のバイト列を保存します。AVIF の方が大きいか、変換に対応していない場合は、原本を選択してから保存します。AVIF だけを保存した写真から元のファイルを取り出すことはできません。

HEIC／HEIF と JPEG の対応する ISO 21496-1 HDR ゲインマップは主画像に合わせて縮小し、画素と適用パラメーターを AVIF に保持します。対応する 8-bit YUV 4:2:0 の HEIC グリッドと白黒ゲインマップは、RGB に変換せず YUV のまま処理します。その他の対応画像には従来の変換処理を使います。変換できないゲインマップ、深度情報、連続画像などを含む写真は原本として保存できます。DNG は原本として保存・ダウンロードできます。保存形式の決定と実測値は [ADR-0008](../../docs/adr/0008-use-lossless-avif-for-photo-storage.md) を参照してください。

変換前のファイルから読み取れたカメラメーカー・機種、撮影日時（Exif の現地時刻）、向き、ISO を D1 に保存します。DB は位置情報、MakerNote、Exif の原文を受け取りません。保存したファイル自体には位置情報などが残ることがあります。既存の写真と、読み取れる Exif がない写真は DB の Exif 欄が空になります。

API は有効な Access application JWT の署名、発行元、対象アプリ、有効期間を検証します。D1 の `access_identities` で `iss` と `sub` を既存の User に解決し、対象 Family の有効なメンバーであることを確認します。所有 Family と実際のアップロード者はサーバーで記録します。R2 に保存してチェックサムを確認した写真だけが一覧に表示されます。同じ保存 ID と同じ内容で再試行できます。

一覧はファイル名の部分一致で検索します。ピンチまたは列数ボタンで 1／3／5／15 列に切り替えます。写真をタップすると詳細が開き、スマートフォンでは画面全体に表示します。左右のスワイプ、矢印キー、前後のボタンで隣の写真に移動できます。下にスワイプすると現在の写真の位置へ戻ります。ピンチやダブルタップ、拡大ボタンで写真を拡大し、拡大中はドラッグで表示範囲を移動できます。動きを減らす端末設定では遷移アニメーションを省きます。1 ページは最大 50 件です。一覧の末尾に近づいたときや、詳細の最後から次へ進んだときに次ページを読み込みます。プレビュー URL は発行から 60 秒間有効で、発行を依頼したユーザーのセッションで使えます。取得時にも Access の認証と現在の家族権限を確認します。写真は同じ Worker 経由で配信します。保存前の判定は形式のシグネチャ、容量、チェックサムまでです。一覧は画面に近い写真を読み込み、ブラウザで縮小表示します。専用サムネイルの配信とメディアの詳細検査は今後の作業です。

## ローカル検証

Rust 1.99.0、Whisker 0.19.3、Wrangler 4.171.0 を使用します。このディレクトリで UI をビルドし、`storage-worker` でテストします。

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.127 --locked
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir web/pkg \
    target/wasm32-unknown-unknown/release/remio_whisker_photo_demo.wasm
sh stage-avif-codec.sh
WASI_SDK_PATH=/path/to/wasi-sdk-27 sh build-yuv-avif.sh

cd storage-worker
cargo install worker-build --version 0.8.7 --locked
worker-build --release --no-opt --out-dir build-local . --locked --features local-fixtures
npx --package=wrangler@4.171.0 -- node tests/smoke.mjs
```

テストはループバックの Wrangler と一時 D1／R2 を使います。生成した RSA 鍵で署名した架空の Access トークンで、有効な家族メンバー2人、未登録ユーザー、別家族ユーザー、無効ユーザーを検証します。JPEG 原本と AVIF の R2 往復、許可されない保存・閲覧、破損したアップロード後の再試行、プレビュー URL の改変と権限取り消しも確認します。アップロードには合成画像を使用します。

ブラウザ確認用に `node tests/smoke.mjs --serve` を使うと、Worker の URL と一時的な HTTP ヘッダーファイルのパスが表示されます。ブラウザのテストクライアントで、そのファイルにある `Cf-Access-Jwt-Assertion` を表示されたループバック URL へのリクエストに付けます。架空の発行元と公開鍵は `local-fixtures` ビルドのループバックでだけ利用できます。

ネットワークを使わない検証は、配置済みの WebAssembly、Node.js、ImageMagick がある環境で実行できます。

```sh
node --test tests/*.test.mjs
cargo test --offline --locked --manifest-path storage-worker/Cargo.toml --features local-fixtures
```

UI のビルドとコーデックの配置には Node.js や npm は不要です。YUV AVIF コーデックのビルドには CMake と WASI SDK 27 を使います。`build-yuv-avif.sh` は固定した libaom／libavif のソースの SHA-256 を照合し、WebAssembly とライセンスを `web/pkg/avif/` に配置します。取得済みのソースは `AOM_ARCHIVE` と `LIBAVIF_ARCHIVE` で指定できます。`stage-avif-codec.sh` は固定バージョンの配布物の SHA-512 を照合します。テストでは AVIF の画素の可逆性、YUV の HDR ゲインマップ付き出力、JPEG の ICC プロファイル、圧縮できた場合の既定保存、原本保存の選択、Exif と再試行時の送信内容を確認します。

## クラウドでの確認に必要な作業

- 承認後、D1 と非公開 R2 Standard をアジア太平洋の配置ヒントで用意し、実際の配置を確認します。R2 の公開エンドポイントは無効にします。D1 のバインディングに実 ID を設定してマイグレーションを適用します。
- Worker のカスタムホスト全体を Access で保護し、Zero Trust 管理画面で既存の家族2人のルールグループを適用します。メールアドレスは Cloudflare の管理画面に保持します。
- Worker に `ACCESS_ISSUER`、`ACCESS_AUDIENCE`、`REMIO_FAMILY_ID` と Worker シークレット `PREVIEW_SIGNING_KEY` を設定します。署名キーには 32 バイト以上のランダム値を使います。管理者が本人確認を行い、Access の `iss` と `sub` だけを D1 の既存 User に紐付けます。トークンをログに出力せず、構成や D1 にメールアドレスを記録しません。
- サンプル写真で実際の Access ログイン、保存、検索、プレビューを確認します。iPhone 実機では HEIC／HEIF、HDR・深度情報、ProRAW の保存とブラウザのプレビュー挙動を確認します。
- Workers の呼び出しログで CPU 時間と経過時間を採取し、Workers Free の HTTP リクエストあたり 10 ms の CPU 上限と照合します。コールド起動と通常時に、想定サイズの原本・AVIF、一覧、URL 発行、R2 配信を測ります。テストの応答時間はローカルでの HTTP 往復です。クラウドの CPU 時間は別途確認が必要です。 [Cloudflare Workers の制限](https://developers.cloudflare.com/workers/platform/limits/)

## R2 の使用量上限とサンプル写真の期限

Worker は保存を始める前に D1 で家族の保存容量を予約し、合計 1 GB を超える新規アップロードを拒否します。保存処理中の写真も予約に含めます。`REMIO_STORAGE_LIMIT_BYTES` を指定すると、この上限を引き下げられます。同時に届いたアップロードは D1 の同じ書き込みで容量判定と予約を行います。再試行時に同じ保存 ID の容量を二重に計上しません。

R2 を呼び出す前に、Worker は UTC 日ごとに Class A（書き込み）1,000 回、Class B（読み出しや存在確認）10,000 回までに制限します。失敗する場合があるリクエストも先に計上します。残り枠の確認に失敗した際は R2 を呼び出さず、日次上限に達した操作は日本時間の午前 9 時以降に再開できます。この上限は Remio Worker が行う操作に適用されます。請求は同じアカウントの他の R2 利用も合算されます。 [Cloudflare R2 の料金](https://developers.cloudflare.com/r2/pricing/)

サンプルでのクラウド検証には、承認後に `sample` 環境の D1 と専用の非公開 R2 バケット `remio-phase0-samples` を使います。試験用バケットの `photos/` にだけ、保存から 7 日で消去するルールを追加します。既存のライフサイクルルールも保持するため、ルールを追加するコマンドを使います。 [Cloudflare R2 のライフサイクル設定](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)

```sh
npx wrangler@4.171.0 r2 bucket lifecycle add remio-phase0-samples expire-sample-photos photos/ --expire-days 7
npx wrangler@4.171.0 r2 bucket lifecycle list remio-phase0-samples
```

試験用 D1 は使い捨てです。R2 が期限切れ写真を削除しても D1 の予約と一覧行は残るため、次の検証前に試験データを整理します。実写真のバケットにはこの期限を適用しません。
