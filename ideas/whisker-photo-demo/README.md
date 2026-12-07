# Remio Phase 0 写真ライブラリ

Whisker の写真 UI を、Cloudflare Workers 上の Axum API、D1 の写真情報、非公開 R2 のファイルに接続します。写真は家族のライブラリに保存され、登録済みの各メンバーがファイル名で検索し、一覧から開けます。プレビューはブラウザが表示できる保存ファイルを配信します。表示できない形式は「ファイルを開く」から取得できます。

## 写真の保存

| iPhone の写真 | 原本保存 | 端末内 AVIF 変換 |
| --- | --- | --- |
| HEIC／HEIF、JPEG、PNG の対応する静止画 | 最大 20 MiB | 最大 2,400 万画素 |
| HDR、深度情報、連続画像などを検出した HEIC／HEIF | 最大 20 MiB | 原本保存のみ |
| Apple ProRAW（DNG） | 最大 90 MiB | 原本保存のみ |

原本と変換結果を比較し、AVIF が小さくなった場合に AVIF だけを選んで保存できます。この場合、AVIF が保存ファイルになり、原本は送信されません。変換は端末内の Rust／WebAssembly で行い、画素数を維持した sRGB に変換します。埋め込み撮影情報は引き継ぎません。DNG はダウンロードで取得できます。Live Photo は静止画だけを扱います。

API は有効な Access application JWT の署名、発行元、対象アプリ、有効期間を検証します。D1 の `access_identities` で `iss` と `sub` を既存の User に解決し、対象 Family の有効なメンバーであることを確認します。所有 Family と実際のアップロード者はサーバーで記録します。R2 に保存してチェックサムを確認した写真だけが一覧に表示されます。同じ保存 ID と同じ内容で再試行できます。

一覧はファイル名の部分一致で検索します。1 ページは最大 50 件です。プレビュー URL は発行から 60 秒間有効で、発行を依頼したユーザーのセッションで使えます。取得時にも Access の認証と現在の家族権限を確認します。写真は同じ Worker 経由で配信します。保存前の判定は形式のシグネチャ、容量、チェックサムまでです。保存後の専用サムネイル生成とメディアの詳細検査は今後の作業です。

## ローカル検証

Rust 1.99.0、Whisker 0.19.3、Wrangler 4.171.0 を使用します。このディレクトリで UI をビルドし、`storage-worker` でテストします。

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.127 --locked
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir web/pkg \
    target/wasm32-unknown-unknown/release/remio_whisker_photo_demo.wasm

cd storage-worker
cargo install worker-build --version 0.8.7 --locked
worker-build --release --no-opt --out-dir build-local . --locked --features local-fixtures
npx --package=wrangler@4.171.0 -- node tests/smoke.mjs
```

テストはループバックの Wrangler と一時 D1／R2 を使います。生成した RSA 鍵で署名した架空の Access トークンで、有効な家族メンバー2人、未登録ユーザー、別家族ユーザー、無効ユーザーを検証します。JPEG 原本と AVIF の R2 往復、許可されない保存・閲覧、破損したアップロード後の再試行、プレビュー URL の改変と権限取り消しも確認します。付属の JPEG は [Lorem Picsum](https://picsum.photos/) のサンプルです。

ブラウザ確認用に `node tests/smoke.mjs --serve` を使うと、Worker の URL と一時的な HTTP ヘッダーファイルのパスが表示されます。ブラウザのテストクライアントで、そのファイルにある `Cf-Access-Jwt-Assertion` を表示されたループバック URL へのリクエストに付けます。架空の発行元と公開鍵は `local-fixtures` ビルドのループバックでだけ利用できます。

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
