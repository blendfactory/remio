use std::cell::RefCell;

use axum::http::{HeaderMap, StatusCode, Uri};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use serde_json::Value;
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::JsFuture;
use worker::{
    Env, Fetch, Request, RequestInit, RequestRedirect,
    js_sys::{Array, Date, JSON, Object, Reflect},
    web_sys::{Crypto, CryptoKey},
};

use crate::{ApiResult, internal};

const DENIED: StatusCode = StatusCode::UNAUTHORIZED;
const ALGORITHM: &str = "RSASSA-PKCS1-v1_5";
const CACHE_SECONDS: u64 = 300;
const FIXTURE_ISSUER: &str = "https://remio.example.invalid";

#[derive(Deserialize)]
struct JwtHeader {
    alg: String,
    kid: String,
    crit: Option<Value>,
}

#[derive(Deserialize)]
struct Claims {
    iss: String,
    aud: Vec<String>,
    sub: String,
    exp: u64,
    nbf: Option<u64>,
}

#[derive(Deserialize)]
struct Jwks {
    keys: Vec<Value>,
}

struct CachedKeys {
    issuer: String,
    expires: u64,
    keys: Vec<(String, CryptoKey)>,
}

thread_local! {
    static KEYS: RefCell<Option<CachedKeys>> = const { RefCell::new(None) };
}

pub fn now() -> u64 {
    (Date::now() / 1000.0) as u64
}

pub async fn identity(env: &Env, uri: &Uri, headers: &HeaderMap) -> ApiResult<(String, String)> {
    let token = headers
        .get("cf-access-jwt-assertion")
        .and_then(|value| value.to_str().ok())
        .filter(|token| token.len() <= 8192)
        .ok_or(DENIED)?;
    let (signed, signature) = token.rsplit_once('.').ok_or(DENIED)?;
    let (header, payload) = signed.split_once('.').ok_or(DENIED)?;
    let header: JwtHeader = decode(header)?;
    let claims: Claims = decode(payload)?;
    let signature = URL_SAFE_NO_PAD.decode(signature).map_err(|_| DENIED)?;
    let issuer = env.var("ACCESS_ISSUER").map_err(internal)?.to_string();
    let audience = env.var("ACCESS_AUDIENCE").map_err(internal)?.to_string();
    let now = now();
    if header.alg != "RS256"
        || header.kid.is_empty()
        || header.crit.is_some()
        || claims.iss != issuer
        || audience.is_empty()
        || !claims.aud.contains(&audience)
        || claims.sub.is_empty()
        || claims.exp <= now
        || claims.nbf.is_some_and(|nbf| nbf > now)
    {
        return Err(DENIED);
    }

    let crypto = Reflect::get(&worker::js_sys::global(), &"crypto".into())
        .map_err(internal)?
        .unchecked_into::<Crypto>()
        .subtle();
    let fixture = issuer == FIXTURE_ISSUER
        && cfg!(feature = "local-fixtures")
        && matches!(uri.host(), Some("127.0.0.1" | "localhost"));
    if !fixture && !valid_team_issuer(&issuer) {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    }
    let cached = KEYS.with(|slot| {
        let cache = slot.borrow();
        cache
            .as_ref()
            .filter(|cache| cache.issuer == issuer && cache.expires > now)
            .map(|cache| find_key(cache, &header.kid))
    });
    let key = match cached {
        Some(key) => key,
        None => {
            let jwks: Jwks = if fixture {
                serde_json::from_str(&env.var("REMIO_TEST_JWKS").map_err(internal)?.to_string())
                    .map_err(internal)?
            } else {
                let request = Request::new_with_init(
                    &format!("{issuer}/cdn-cgi/access/certs"),
                    RequestInit::new().with_redirect(RequestRedirect::Error),
                )
                .map_err(internal)?;
                let mut response = Fetch::Request(request).send().await.map_err(unavailable)?;
                if response.status_code() != 200 {
                    return Err(StatusCode::SERVICE_UNAVAILABLE);
                }
                response.json().await.map_err(unavailable)?
            };
            let algorithm = JSON::parse(r#"{"name":"RSASSA-PKCS1-v1_5","hash":"SHA-256"}"#)
                .map_err(internal)?
                .unchecked_into::<Object>();
            let usages = Array::of1(&JsValue::from_str("verify"));
            let mut keys = Vec::new();
            for jwk in jwks.keys {
                let Some(kid) = jwk["kid"].as_str().filter(|_| jwk["kty"] == "RSA") else {
                    continue;
                };
                let object = JSON::parse(&jwk.to_string())
                    .map_err(internal)?
                    .unchecked_into::<Object>();
                let imported = JsFuture::from(
                    crypto
                        .import_key_with_object("jwk", &object, &algorithm, false, &usages)
                        .map_err(unavailable)?,
                )
                .await
                .map_err(unavailable)?
                .unchecked_into::<CryptoKey>();
                keys.push((kid.to_owned(), imported));
            }
            let cache = CachedKeys {
                issuer: issuer.clone(),
                expires: now + CACHE_SECONDS,
                keys,
            };
            let key = find_key(&cache, &header.kid);
            KEYS.with(|slot| slot.replace(Some(cache)));
            key
        }
    }
    .ok_or(DENIED)?;
    let verified = JsFuture::from(
        crypto
            .verify_with_str_and_u8_array_and_u8_array(
                ALGORITHM,
                &key,
                &signature,
                signed.as_bytes(),
            )
            .map_err(|_| DENIED)?,
    )
    .await
    .map_err(|_| DENIED)?;
    if verified.as_bool() != Some(true) {
        return Err(DENIED);
    }
    Ok((issuer, claims.sub))
}

fn decode<T: serde::de::DeserializeOwned>(value: &str) -> ApiResult<T> {
    let data = URL_SAFE_NO_PAD.decode(value).map_err(|_| DENIED)?;
    serde_json::from_slice(&data).map_err(|_| DENIED)
}

fn find_key(cache: &CachedKeys, kid: &str) -> Option<CryptoKey> {
    cache
        .keys
        .iter()
        .find(|(id, _)| id == kid)
        .map(|(_, key)| key.clone())
}

fn valid_team_issuer(issuer: &str) -> bool {
    issuer
        .strip_prefix("https://")
        .and_then(|host| host.strip_suffix(".cloudflareaccess.com"))
        .is_some_and(|team| {
            !team.is_empty()
                && team
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        })
}

fn unavailable(_: impl std::fmt::Debug) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}
