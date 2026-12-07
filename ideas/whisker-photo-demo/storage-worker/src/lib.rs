use axum::{
    Router,
    body::{Body, Bytes, to_bytes},
    extract::{Extension, Path},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use futures_util::{StreamExt, stream};
use sha2::{Digest, Sha256};
use tower_service::Service;
use worker::{
    Conditional, Context, Data, Env, FixedLengthStream, HttpMetadata, HttpRequest, Result, event,
};

const MAX_BYTES: usize = 20 * 1024 * 1024;
const MAX_RAW_BYTES: u64 = 90 * 1024 * 1024;
const DNG: &str = "image/x-adobe-dng";
const LOCAL_FLAG: &str = "REMIO_LOCAL_UPLOADS";
type ApiResult<T> = std::result::Result<T, StatusCode>;

#[event(fetch)]
async fn fetch(request: HttpRequest, env: Env, _: Context) -> Result<Response> {
    let enabled = env
        .var(LOCAL_FLAG)
        .is_ok_and(|flag| flag.to_string() == "1");
    let local = request
        .uri()
        .host()
        .is_some_and(|host| matches!(host, "127.0.0.1" | "localhost"));
    if !enabled || !local {
        return Ok(StatusCode::NOT_FOUND.into_response());
    }
    Ok(Router::new()
        .route("/api/uploads/{id}", get(read_photo).put(save_photo))
        .layer(Extension(env))
        .call(request)
        .await?)
}

#[worker::send]
async fn save_photo(
    Extension(env): Extension<Env>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> ApiResult<StatusCode> {
    let key = object_key(&id)?;
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .ok_or(StatusCode::UNSUPPORTED_MEDIA_TYPE)?;
    let mode = headers
        .get("x-remio-storage-mode")
        .and_then(|v| v.to_str().ok())
        .filter(|mode| matches!(*mode, "original" | "avif-only"))
        .ok_or(StatusCode::BAD_REQUEST)?;
    if mode == "avif-only" && content_type != "image/avif" {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let (data, digest) = if content_type == DNG {
        prepare_raw(&headers, body).await?
    } else {
        let bytes = to_bytes(body, MAX_BYTES)
            .await
            .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
        if !matches_file_type(content_type, &bytes) {
            return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        }
        let digest = Sha256::digest(&bytes).to_vec();
        (Data::from(bytes.to_vec()), digest)
    };
    let checksum: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    let bucket = env.bucket("PHOTOS").map_err(internal)?;
    let stored = bucket
        .put(&key, data)
        .only_if(Conditional {
            etag_does_not_match: Some("*".into()),
            ..Default::default()
        })
        .http_metadata(HttpMetadata {
            content_type: Some(content_type.into()),
            ..Default::default()
        })
        .custom_metadata([
            ("storage_mode".into(), mode.into()),
            ("sha256".into(), checksum.clone()),
        ])
        .sha256(digest)
        .execute()
        .await
        .map_err(internal)?;
    if stored.is_none() {
        let prior = bucket
            .head(key)
            .await
            .map_err(internal)?
            .ok_or(StatusCode::CONFLICT)?;
        let metadata = prior.custom_metadata().map_err(internal)?;
        if metadata.get("storage_mode").map(String::as_str) != Some(mode)
            || metadata.get("sha256") != Some(&checksum)
        {
            return Err(StatusCode::CONFLICT);
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn prepare_raw(headers: &HeaderMap, body: Body) -> ApiResult<(Data, Vec<u8>)> {
    let length = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .ok_or(StatusCode::LENGTH_REQUIRED)?;
    if length > MAX_RAW_BYTES {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let digest = headers
        .get("x-remio-sha256")
        .and_then(|value| value.to_str().ok())
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .and_then(|value| {
            (0..64)
                .step_by(2)
                .map(|offset| u8::from_str_radix(&value[offset..offset + 2], 16).ok())
                .collect::<Option<Vec<_>>>()
        })
        .ok_or(StatusCode::BAD_REQUEST)?;
    // Keep the first IFD in memory for validation and stream the rest to R2.
    let prefix_length = length.min(128 * 1024) as usize;
    let mut prefix = Vec::with_capacity(prefix_length);
    let mut rest = Bytes::new();
    let mut stream = body.into_data_stream();
    while prefix.len() < prefix_length {
        let mut chunk = stream
            .next()
            .await
            .and_then(std::result::Result::ok)
            .ok_or(StatusCode::BAD_REQUEST)?;
        let take = chunk.len().min(prefix_length - prefix.len());
        prefix.extend_from_slice(&chunk.split_to(take));
        rest = chunk;
    }
    if !is_dng(&prefix) {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let rest = (!rest.is_empty()).then(|| Ok(rest.to_vec()));
    let bytes = stream::iter(std::iter::once(Ok(prefix)).chain(rest)).chain(stream.map(|chunk| {
        chunk
            .map(|bytes| bytes.to_vec())
            .map_err(|error| worker::Error::RustError(error.to_string()))
    }));
    Ok((Data::from(FixedLengthStream::wrap(bytes, length)), digest))
}

fn is_dng(bytes: &[u8]) -> bool {
    let little_endian = match bytes.get(..4) {
        Some(b"II*\0") => true,
        Some(b"MM\0*") => false,
        _ => return false,
    };
    let word = |value: [u8; 2]| {
        if little_endian {
            u16::from_le_bytes(value)
        } else {
            u16::from_be_bytes(value)
        }
    };
    let long = |value: [u8; 4]| {
        if little_endian {
            u32::from_le_bytes(value)
        } else {
            u32::from_be_bytes(value)
        }
    };
    let Some(offset) = bytes
        .get(4..8)
        .and_then(|value| value.try_into().ok())
        .map(long)
    else {
        return false;
    };
    let Some(directory) = bytes.get(offset as usize..) else {
        return false;
    };
    let Some((count, entries)) = directory.split_first_chunk::<2>() else {
        return false;
    };
    entries
        .as_chunks::<12>()
        .0
        .iter()
        .take(word(*count).into())
        .any(|entry| {
            word([entry[0], entry[1]]) == 50706
                && word([entry[2], entry[3]]) == 1
                && long([entry[4], entry[5], entry[6], entry[7]]) == 4
                && entry[8] == 1
        })
}

#[worker::send]
async fn read_photo(Extension(env): Extension<Env>, Path(id): Path<String>) -> ApiResult<Response> {
    let key = object_key(&id)?;
    let photo = env
        .bucket("PHOTOS")
        .map_err(internal)?
        .get(key)
        .execute()
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let content_type = photo
        .http_metadata()
        .content_type
        .ok_or(StatusCode::NOT_FOUND)?;
    let body = photo
        .body()
        .ok_or(StatusCode::NOT_FOUND)?
        .response_body()
        .map_err(internal)?;
    let worker::ResponseBody::Stream(body) = body else {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let mut response = (
        [
            (header::CONTENT_TYPE, content_type.as_str()),
            (header::CACHE_CONTROL, "private, no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        Body::new(worker::Body::new(body)),
    )
        .into_response();
    if content_type == DNG {
        response.headers_mut().insert(
            header::CONTENT_DISPOSITION,
            header::HeaderValue::from_static("attachment; filename=\"photo.dng\""),
        );
    }
    Ok(response)
}

fn object_key(id: &str) -> ApiResult<String> {
    let valid = id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if [8, 13, 18, 23].contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    valid
        .then(|| format!("uploads/{}", id.to_ascii_lowercase()))
        .ok_or(StatusCode::BAD_REQUEST)
}

fn matches_file_type(mime: &str, bytes: &[u8]) -> bool {
    match mime {
        "image/avif" => has_brand(bytes, &[b"avif", b"avis"]),
        "image/heic" | "image/heif" | "image/heic-sequence" | "image/heif-sequence" => {
            !has_brand(bytes, &[b"avif", b"avis"])
                && has_brand(
                    bytes,
                    &[
                        b"heic", b"heix", b"hevc", b"hevx", b"heis", b"hevm", b"hevs", b"mif1",
                        b"mif2", b"msf1",
                    ],
                )
        }
        "image/jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        _ => false,
    }
}

fn has_brand(bytes: &[u8], brands: &[&[u8; 4]]) -> bool {
    let Some(header) = bytes
        .first_chunk::<16>()
        .filter(|header| &header[4..8] == b"ftyp")
    else {
        return false;
    };
    let length = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as usize;
    let Some(compatible) = bytes.get(16..length) else {
        return false;
    };
    let matches = |brand: &[u8]| brands.iter().any(|candidate| candidate.as_slice() == brand);
    let (compatible, rest) = compatible.as_chunks::<4>();
    rest.is_empty() && (matches(&header[8..12]) || compatible.iter().any(|brand| matches(brand)))
}

fn internal(_: impl std::fmt::Debug) -> StatusCode {
    StatusCode::INTERNAL_SERVER_ERROR
}
