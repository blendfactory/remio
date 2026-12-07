use axum::http::StatusCode;
use wasm_bindgen::JsValue;
use worker::{D1Database, Env};

use crate::{ApiResult, internal};

const STORAGE_LIMIT_BYTES: u32 = 1_000_000_000;

pub fn storage_limit(env: &Env) -> ApiResult<u32> {
    let Ok(limit) = env.var("REMIO_STORAGE_LIMIT_BYTES") else {
        return Ok(STORAGE_LIMIT_BYTES);
    };
    limit
        .to_string()
        .parse::<u32>()
        .ok()
        .filter(|limit| (1..=STORAGE_LIMIT_BYTES).contains(limit))
        .ok_or(StatusCode::INTERNAL_SERVER_ERROR)
}

pub enum Operation {
    Read,
    Write,
}

pub async fn reserve(db: &D1Database, operation: Operation) -> ApiResult<()> {
    let (operation, limit) = match operation {
        Operation::Read => ("read", 10_000),
        Operation::Write => ("write", 1_000),
    };
    // Count attempts before R2, including retries and failures that may still be billable.
    let reserved: Option<u32> = db
        .prepare(
            "INSERT INTO r2_daily_operations (day, operation, used) VALUES (date('now'), ?1, 1)
         ON CONFLICT(day, operation) DO UPDATE SET used = used + 1 WHERE used < ?2
         RETURNING used",
        )
        .bind(&[operation.into(), JsValue::from(limit)])
        .map_err(internal)?
        .first(Some("used"))
        .await
        .map_err(internal)?;
    reserved.map(|_| ()).ok_or(StatusCode::TOO_MANY_REQUESTS)
}
