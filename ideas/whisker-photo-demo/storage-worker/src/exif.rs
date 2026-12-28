use crate::{ApiResult, HeaderMap, StatusCode};
use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize, Serialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
struct Exif {
    #[serde(skip_serializing_if = "Option::is_none")]
    make: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    captured_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    orientation: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    iso: Option<u32>,
}

pub fn parse(headers: &HeaderMap) -> ApiResult<Option<String>> {
    let bad = StatusCode::BAD_REQUEST;
    let mut values = headers.get_all("x-remio-exif").iter();
    let Some(value) = values.next() else {
        return Ok(None);
    };
    if values.next().is_some() || value.len() > 1536 {
        return Err(bad);
    }
    let json = percent_decode_str(value.to_str().map_err(|_| bad)?)
        .decode_utf8()
        .map_err(|_| bad)?;
    if json.len() > 512 || !json.trim_start().starts_with('{') {
        return Err(bad);
    }
    let exif: Exif = serde_json::from_str(&json).map_err(|_| bad)?;
    for text in [&exif.make, &exif.model].into_iter().flatten() {
        if text.is_empty() || text.len() > 64 || !text.bytes().all(|b| matches!(b, b' '..=b'~')) {
            return Err(bad);
        }
    }
    if exif.orientation.is_some_and(|n| !(1..=8).contains(&n))
        || exif.iso.is_some_and(|n| !(1..=1_000_000).contains(&n))
        || exif.captured_at.as_deref().is_some_and(|s| !valid_date(s))
    {
        return Err(bad);
    }
    if exif == Exif::default() {
        return Ok(None);
    }
    serde_json::to_string(&exif).map(Some).map_err(|_| bad)
}

fn valid_date(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 19
        || b.iter().enumerate().any(|(i, c)| match i {
            4 | 7 | 13 | 16 => *c != b':',
            10 => *c != b' ',
            _ => !c.is_ascii_digit(),
        })
    {
        return false;
    }
    let number = |a: usize, z: usize| value[a..z].parse::<u32>().unwrap_or_default();
    let (year, month, day) = (number(0, 4), number(5, 7), number(8, 10));
    let days = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => 0,
    };
    year > 0
        && (1..=days).contains(&day)
        && number(11, 13) < 24
        && number(14, 16) < 60
        && number(17, 19) < 60
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};

    fn metadata(json: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        let value = utf8_percent_encode(json, NON_ALPHANUMERIC).to_string();
        headers.insert("x-remio-exif", value.parse().unwrap());
        headers
    }

    #[test]
    fn optional_and_canonical() {
        assert_eq!(parse(&HeaderMap::new()), Ok(None));
        assert_eq!(parse(&metadata("{}")), Ok(None));
        let canonical = r#"{"make":"Fixture","captured_at":"2024:02:29 08:14:45","iso":320}"#;
        let reordered = r#"{"iso":320, "captured_at":"2024:02:29 08:14:45","make":"Fixture"}"#;
        assert_eq!(parse(&metadata(reordered)), Ok(Some(canonical.into())));
    }

    #[test]
    fn rejects_gps_invalid_values_duplicates_and_oversized_headers() {
        for json in [
            r#"{"gps":[1,2]}"#,
            r#"{"make":"bad\nline"}"#,
            r#"{"orientation":0}"#,
            r#"{"iso":1000001}"#,
            r#"{"iso":1,"iso":2}"#,
            r#"{"captured_at":"2023:02:29 08:14:45"}"#,
            r#"{"captured_at":"2024:01:01 24:14:45"}"#,
            r#"{"captured_at":"2024:01:01 00:14:60"}"#,
            "[]",
            "malformed",
        ] {
            assert_eq!(
                parse(&metadata(json)),
                Err(StatusCode::BAD_REQUEST),
                "{json}"
            );
        }
        let mut headers = metadata("{}");
        headers.append("x-remio-exif", HeaderValue::from_static("%7B%7D"));
        assert_eq!(parse(&headers), Err(StatusCode::BAD_REQUEST));
        assert_eq!(
            parse(&metadata(&" ".repeat(513))),
            Err(StatusCode::BAD_REQUEST)
        );
        assert_eq!(
            parse(&metadata(&format!(r#"{{"model":"{}"}}"#, "x".repeat(65)))),
            Err(StatusCode::BAD_REQUEST)
        );
    }
}
