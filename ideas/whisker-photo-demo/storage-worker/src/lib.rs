mod access;
mod exif;
mod media;
mod r2_budget;

use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::{Extension, OriginalUri, Path, Query},
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::get,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use futures_util::{StreamExt, stream};
use hmac::{Hmac, KeyInit, Mac};
use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use tower_service::Service;
use wasm_bindgen::JsValue;
use worker::{
    Conditional, Context, D1Database, Data, Env, FixedLengthStream, HttpMetadata, HttpRequest,
    Result, event,
};

const MAX_BYTES: u64 = 20 * 1024 * 1024;
const MAX_RAW_BYTES: u64 = 90 * 1024 * 1024;
const DNG: &str = "image/x-adobe-dng";
const PREVIEW_TTL: u64 = 60;
const PAGE_SIZE: usize = 50;
type ApiResult<T> = std::result::Result<T, StatusCode>;

#[event(fetch)]
async fn fetch(request: HttpRequest, env: Env, _: Context) -> Result<Response> {
    let mut response = Router::new()
        .route("/api/photos", get(list_photos))
        .route(
            "/api/photos/{id}",
            get(preview_url).put(save_photo).delete(delete_photo),
        )
        .route("/api/photos/{id}/info", get(photo_info))
        .route("/api/photos/{id}/content", get(read_photo))
        .layer(Extension(env))
        .call(request)
        .await?;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("private, no-store"),
    );
    response.headers_mut().insert(
        header::REFERRER_POLICY,
        header::HeaderValue::from_static("no-referrer"),
    );
    Ok(response)
}

struct Library {
    db: D1Database,
    family: String,
    user: String,
    can_delete: bool,
}

#[derive(Deserialize)]
struct Membership {
    id: String,
    role: String,
}

impl Library {
    async fn authorize(env: &Env, uri: &Uri, headers: &HeaderMap) -> ApiResult<Self> {
        let (issuer, subject) = access::identity(env, uri, headers).await?;
        let db = env.d1("DB").map_err(internal)?;
        let family = env.var("REMIO_FAMILY_ID").map_err(internal)?.to_string();
        let membership: Membership = db
            .prepare(
                "SELECT u.id, m.role FROM access_identities i
                 JOIN users u ON u.id = i.user_id
                 JOIN family_memberships m ON m.user_id = u.id
                 JOIN families f ON f.id = m.family_id
                 WHERE i.issuer = ?1 AND i.subject = ?2 AND m.family_id = ?3
                   AND u.status = 'active' AND m.status = 'active' AND f.status = 'active'",
            )
            .bind(&[issuer.into(), subject.into(), family.as_str().into()])
            .map_err(internal)?
            .first(None)
            .await
            .map_err(internal)?
            .ok_or(StatusCode::FORBIDDEN)?;
        Ok(Self {
            db,
            family,
            user: membership.id,
            can_delete: membership.role == "boss",
        })
    }

    async fn ready_photo(&self, id: &str) -> ApiResult<Photo> {
        self.db.prepare(
            "SELECT id, title, mime FROM photos WHERE family_id = ?1 AND id = ?2 AND status = 'ready'",
        ).bind(&[self.family.as_str().into(), id.into()]).map_err(internal)?
            .first(None).await.map_err(internal)?.ok_or(StatusCode::NOT_FOUND)
    }
}

#[derive(Deserialize, Serialize)]
struct Photo {
    id: String,
    title: String,
    mime: String,
}

#[derive(Deserialize)]
struct Search {
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: u32,
    after: Option<String>,
}

#[derive(Serialize)]
struct Page {
    photos: Vec<Photo>,
    more: bool,
    can_delete: bool,
}

#[worker::send]
async fn list_photos(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    headers: HeaderMap,
    Query(search): Query<Search>,
) -> ApiResult<Json<Page>> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    let q = search.q.trim();
    if q.chars().count() > 120 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let after = search.after.as_deref().map(photo_id).transpose()?;
    if after.is_some() && search.offset != 0 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut photos = library
        .db
        .prepare(
            "SELECT id, title, mime FROM photos
         WHERE family_id = ?1 AND status = 'ready' AND instr(title, ?2) > 0
           AND (?5 IS NULL OR (timeline_at, id) < (
               SELECT timeline_at, id FROM photos
               WHERE id = ?5 AND family_id = ?1 AND status = 'ready' AND instr(title, ?2) > 0
           ))
         ORDER BY timeline_at DESC, id DESC LIMIT ?3 OFFSET ?4",
        )
        .bind(&[
            library.family.into(),
            q.into(),
            JsValue::from((PAGE_SIZE + 1) as u32),
            JsValue::from(search.offset),
            after.map_or(JsValue::NULL, |id| id.into()),
        ])
        .map_err(internal)?
        .all()
        .await
        .map_err(internal)?
        .results::<Photo>()
        .map_err(internal)?;
    let more = photos.len() > PAGE_SIZE;
    photos.truncate(PAGE_SIZE);
    Ok(Json(Page {
        photos,
        more,
        can_delete: library.can_delete,
    }))
}

#[derive(Deserialize)]
struct StoredPhotoInfo {
    title: String,
    bytes: u64,
    mime: String,
    exif_json: Option<String>,
}

#[derive(Serialize)]
struct PhotoInfo {
    title: String,
    bytes: u64,
    mime: String,
    exif: Option<serde_json::Value>,
}

#[worker::send]
async fn photo_info(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<PhotoInfo>> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    let id = photo_id(&id)?;
    let info: StoredPhotoInfo = library.db.prepare(
        "SELECT title, bytes, mime, exif_json FROM photos WHERE id = ?1 AND family_id = ?2 AND status = 'ready'",
    ).bind(&[id.into(), library.family.into()]).map_err(internal)?
        .first(None).await.map_err(internal)?.ok_or(StatusCode::NOT_FOUND)?;
    let exif = info
        .exif_json
        .as_deref()
        .map(serde_json::from_str)
        .transpose()
        .map_err(internal)?;
    Ok(Json(PhotoInfo {
        title: info.title,
        bytes: info.bytes,
        mime: info.mime,
        exif,
    }))
}

#[worker::send]
async fn delete_photo(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    if !library.can_delete {
        return Err(StatusCode::FORBIDDEN);
    }
    let id = photo_id(&id)?;
    let scope: [JsValue; 2] = [id.as_str().into(), library.family.as_str().into()];
    library
        .db
        .prepare(
            "INSERT INTO photo_deletions (id, family_id, requested_by)
         SELECT id, family_id, ?3 FROM photos WHERE id = ?1 AND family_id = ?2 AND status = 'ready'
         ON CONFLICT(id) DO NOTHING",
        )
        .bind(&[scope[0].clone(), scope[1].clone(), library.user.into()])
        .map_err(internal)?
        .run()
        .await
        .map_err(internal)?;
    let audit: Option<String> = library
        .db
        .prepare("SELECT id FROM photo_deletions WHERE id = ?1 AND family_id = ?2")
        .bind(&scope)
        .map_err(internal)?
        .first(Some("id"))
        .await
        .map_err(internal)?;
    if audit.is_none() {
        return Err(StatusCode::NOT_FOUND);
    }
    env.bucket("PHOTOS")
        .map_err(internal)?
        .delete(format!("photos/{id}"))
        .await
        .map_err(internal)?;
    let photo = library
        .db
        .prepare("DELETE FROM photos WHERE id = ?1 AND family_id = ?2")
        .bind(&scope)
        .map_err(internal)?;
    let audit = library
        .db
        .prepare(
            "UPDATE photo_deletions SET completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)
         WHERE id = ?1 AND family_id = ?2",
        )
        .bind(&scope)
        .map_err(internal)?;
    library
        .db
        .batch(vec![photo, audit])
        .await
        .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, PartialEq)]
struct Upload {
    title: String,
    mime: String,
    storage_mode: String,
    bytes: u64,
    sha256: String,
    exif_json: Option<String>,
}

impl Upload {
    fn parse(headers: &HeaderMap) -> ApiResult<(Self, Vec<u8>)> {
        let value = |name| headers.get(name).and_then(|value| value.to_str().ok());
        let mime = value("content-type").ok_or(StatusCode::UNSUPPORTED_MEDIA_TYPE)?;
        let mode = value("x-remio-storage-mode").ok_or(StatusCode::BAD_REQUEST)?;
        if mode != "avif-only" || mime != "image/avif" {
            return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        }
        let title = percent_decode_str(value("x-remio-title").ok_or(StatusCode::BAD_REQUEST)?)
            .decode_utf8()
            .map_err(|_| StatusCode::BAD_REQUEST)?;
        if title.trim().is_empty()
            || title.chars().count() > 240
            || title.chars().any(char::is_control)
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        let bytes = value("content-length")
            .and_then(|v| v.parse::<u64>().ok())
            .ok_or(StatusCode::LENGTH_REQUIRED)?;
        if bytes
            > if mime == DNG {
                MAX_RAW_BYTES
            } else {
                MAX_BYTES
            }
        {
            return Err(StatusCode::PAYLOAD_TOO_LARGE);
        }
        let checksum = value("x-remio-sha256")
            .filter(|v| v.len() == 64 && v.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .ok_or(StatusCode::BAD_REQUEST)?;
        let digest = (0..64)
            .step_by(2)
            .map(|offset| u8::from_str_radix(&checksum[offset..offset + 2], 16))
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|_| StatusCode::BAD_REQUEST)?;
        Ok((
            Self {
                title: title.into_owned(),
                mime: mime.into(),
                storage_mode: mode.into(),
                bytes,
                sha256: checksum.to_ascii_lowercase(),
                exif_json: exif::parse(headers)?,
            },
            digest,
        ))
    }
}

#[worker::send]
async fn save_photo(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> ApiResult<StatusCode> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    let id = photo_id(&id)?;
    let (upload, digest) = Upload::parse(&headers)?;
    let data = validated_stream(&upload, body).await?;
    let owner = [
        id.as_str().into(),
        library.family.as_str().into(),
        library.user.as_str().into(),
    ];
    let [id_param, family, user] = owner.clone();
    library.db.prepare(
        "INSERT INTO photos (id, family_id, uploader_id, title, mime, bytes, sha256, storage_mode, status, exif_json)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?10
         WHERE ?6 + (SELECT COALESCE(SUM(bytes), 0) FROM photos WHERE family_id = ?2) <= ?9
           AND NOT EXISTS (SELECT 1 FROM photo_deletions WHERE id = ?1)
         ON CONFLICT(id) DO NOTHING",
    ).bind(&[
        id_param, family, user, upload.title.as_str().into(), upload.mime.as_str().into(),
        JsValue::from_f64(upload.bytes as f64), upload.sha256.as_str().into(),
        upload.storage_mode.as_str().into(), JsValue::from_f64(r2_budget::storage_limit(&env)? as f64),
        upload.exif_json.as_deref().map_or(JsValue::NULL, JsValue::from_str),
    ]).map_err(internal)?.run().await.map_err(internal)?;
    let reserved = library
        .db
        .prepare(
            "SELECT title, mime, bytes, sha256, storage_mode, exif_json FROM photos
         WHERE id = ?1 AND family_id = ?2 AND uploader_id = ?3
           AND NOT EXISTS (SELECT 1 FROM photo_deletions WHERE id = ?1)",
        )
        .bind(&owner)
        .map_err(internal)?
        .first::<Upload>(None)
        .await
        .map_err(internal)?;
    match reserved {
        Some(reserved) if reserved == upload => {}
        Some(_) => return Err(StatusCode::CONFLICT),
        None => {
            let claimed: Option<String> = library
                .db
                .prepare("SELECT id FROM photos WHERE id = ?1 UNION SELECT id FROM photo_deletions WHERE id = ?1")
                .bind(&[id.as_str().into()])
                .map_err(internal)?
                .first(Some("id"))
                .await
                .map_err(internal)?;
            return Err(if claimed.is_some() {
                StatusCode::CONFLICT
            } else {
                StatusCode::INSUFFICIENT_STORAGE
            });
        }
    }
    let key = format!("photos/{id}");
    let bucket = env.bucket("PHOTOS").map_err(internal)?;
    r2_budget::reserve(&library.db, r2_budget::Operation::Write).await?;
    let stored = bucket
        .put(&key, data)
        .only_if(Conditional {
            etag_does_not_match: Some("*".into()),
            ..Default::default()
        })
        .http_metadata(HttpMetadata {
            content_type: Some(upload.mime),
            ..Default::default()
        })
        .custom_metadata([("sha256".into(), upload.sha256.clone())])
        .sha256(digest)
        .execute()
        .await
        .map_err(internal)?;
    if stored.is_none() {
        r2_budget::reserve(&library.db, r2_budget::Operation::Read).await?;
        let prior = bucket
            .head(&key)
            .await
            .map_err(internal)?
            .ok_or(StatusCode::CONFLICT)?;
        if prior.custom_metadata().map_err(internal)?.get("sha256") != Some(&upload.sha256)
            || prior.size() != upload.bytes
        {
            return Err(StatusCode::CONFLICT);
        }
    }
    // The pending row reserves ownership across R2 failures and keeps incomplete uploads invisible.
    library
        .db
        .prepare(
            "UPDATE photos SET status = 'ready', saved_at = CURRENT_TIMESTAMP
         WHERE id = ?1 AND family_id = ?2 AND uploader_id = ?3 AND status = 'pending'",
        )
        .bind(&owner)
        .map_err(internal)?
        .run()
        .await
        .map_err(internal)?;
    let deletion: Option<String> = library
        .db
        .prepare("SELECT id FROM photo_deletions WHERE id = ?1")
        .bind(&[id.as_str().into()])
        .map_err(internal)?
        .first(Some("id"))
        .await
        .map_err(internal)?;
    if deletion.is_some() {
        bucket.delete(&key).await.map_err(internal)?;
        return Err(StatusCode::CONFLICT);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn validated_stream(upload: &Upload, body: Body) -> ApiResult<Data> {
    let prefix_length = upload.bytes.min(128 * 1024) as usize;
    let mut prefix = Vec::with_capacity(prefix_length);
    let mut rest = Bytes::new();
    let mut chunks = body.into_data_stream();
    while prefix.len() < prefix_length {
        let mut chunk = chunks
            .next()
            .await
            .and_then(std::result::Result::ok)
            .ok_or(StatusCode::BAD_REQUEST)?;
        let take = chunk.len().min(prefix_length - prefix.len());
        prefix.extend_from_slice(&chunk.split_to(take));
        rest = chunk;
    }
    let valid = if upload.mime == DNG {
        media::is_dng(&prefix)
    } else {
        media::matches_file_type(&upload.mime, &prefix)
    };
    if !valid {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let rest = (!rest.is_empty()).then(|| Ok(rest.to_vec()));
    let bytes = stream::iter(std::iter::once(Ok(prefix)).chain(rest)).chain(chunks.map(|chunk| {
        chunk
            .map(|bytes| bytes.to_vec())
            .map_err(|error| worker::Error::RustError(error.to_string()))
    }));
    Ok(Data::from(FixedLengthStream::wrap(bytes, upload.bytes)))
}

#[derive(Serialize)]
struct Preview {
    url: String,
}

#[derive(Deserialize)]
struct PreviewOptions {
    #[serde(default)]
    download: bool,
}

#[worker::send]
async fn preview_url(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    Path(id): Path<String>,
    headers: HeaderMap,
    Query(options): Query<PreviewOptions>,
) -> ApiResult<Json<Preview>> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    let id = photo_id(&id)?;
    library.ready_photo(&id).await?;
    let expires = access::now() + PREVIEW_TTL;
    let mac = preview_mac(&env, &library, &id, expires, options.download)?;
    let ticket = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    Ok(Json(Preview {
        url: format!(
            "/api/photos/{id}/content?expires={expires}&ticket={ticket}&download={}",
            options.download
        ),
    }))
}

#[derive(Deserialize)]
struct Ticket {
    expires: u64,
    ticket: String,
    #[serde(default)]
    download: bool,
}

#[worker::send]
async fn read_photo(
    Extension(env): Extension<Env>,
    OriginalUri(uri): OriginalUri,
    Path(id): Path<String>,
    headers: HeaderMap,
    Query(ticket): Query<Ticket>,
) -> ApiResult<Response> {
    let library = Library::authorize(&env, &uri, &headers).await?;
    let id = photo_id(&id)?;
    let photo = library.ready_photo(&id).await?;
    let now = access::now();
    if ticket.expires <= now || ticket.expires > now + PREVIEW_TTL || ticket.ticket.len() != 43 {
        return Err(StatusCode::FORBIDDEN);
    }
    let signature = URL_SAFE_NO_PAD
        .decode(ticket.ticket)
        .map_err(|_| StatusCode::FORBIDDEN)?;
    preview_mac(&env, &library, &id, ticket.expires, ticket.download)?
        .verify_slice(&signature)
        .map_err(|_| StatusCode::FORBIDDEN)?;
    r2_budget::reserve(&library.db, r2_budget::Operation::Read).await?;
    let object = env
        .bucket("PHOTOS")
        .map_err(internal)?
        .get(format!("photos/{id}"))
        .execute()
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let body = object
        .body()
        .ok_or(StatusCode::NOT_FOUND)?
        .response_body()
        .map_err(internal)?;
    let worker::ResponseBody::Stream(body) = body else {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let mut response = (
        [
            (header::CONTENT_TYPE, photo.mime.as_str()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; sandbox",
            ),
        ],
        Body::new(worker::Body::new(body)),
    )
        .into_response();
    if ticket.download || photo.mime == DNG {
        let mut filename = photo.title;
        if photo.mime == "image/avif" && !filename.to_ascii_lowercase().ends_with(".avif") {
            let stem = filename
                .rsplit_once('.')
                .map_or(filename.as_str(), |(stem, _)| stem);
            filename = format!("{stem}.avif");
        }
        let filename = utf8_percent_encode(&filename, NON_ALPHANUMERIC);
        let disposition = format!("attachment; filename*=UTF-8''{filename}");
        response.headers_mut().insert(
            header::CONTENT_DISPOSITION,
            header::HeaderValue::from_str(&disposition).map_err(internal)?,
        );
    }
    Ok(response)
}

fn preview_mac(
    env: &Env,
    library: &Library,
    id: &str,
    expires: u64,
    download: bool,
) -> ApiResult<Hmac<Sha256>> {
    let secret = env
        .secret("PREVIEW_SIGNING_KEY")
        .map_err(internal)?
        .to_string();
    if secret.len() < 32 {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    }
    let mut mac = Hmac::new_from_slice(secret.as_bytes()).map_err(internal)?;
    let scope = serde_json::to_vec(&(
        "photo-content",
        &library.family,
        &library.user,
        id,
        expires,
        download,
    ))
    .map_err(internal)?;
    mac.update(&scope);
    Ok(mac)
}

fn photo_id(id: &str) -> ApiResult<String> {
    let valid = id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if [8, 13, 18, 23].contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    valid
        .then(|| id.to_ascii_lowercase())
        .ok_or(StatusCode::BAD_REQUEST)
}

fn internal(_: impl std::fmt::Debug) -> StatusCode {
    StatusCode::INTERNAL_SERVER_ERROR
}
