pub fn is_dng(bytes: &[u8]) -> bool {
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

pub fn matches_file_type(mime: &str, bytes: &[u8]) -> bool {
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
