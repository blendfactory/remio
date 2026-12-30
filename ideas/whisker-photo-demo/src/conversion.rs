use heifer_isobmff::boxes::{ColorInfo, ConstructionMethod, Property};
use wasm_bindgen::prelude::*;

mod yuv;

const MAX_PIXELS: u64 = 50_000_000;
const MAX_EDGE: u32 = 1024;
const MAX_COLOR_PROFILE: usize = 256 * 1024;

#[wasm_bindgen]
pub struct HeifPreview {
    primary: heifer::Image,
    color: Vec<u8>,
    gain: Option<heifer::Image>,
    gain_metadata: Vec<u8>,
    alternate_color: Vec<u8>,
    depth: Option<yuv::Depth>,
}

#[wasm_bindgen]
impl HeifPreview {
    pub fn depth_packet(&self) -> Vec<u8> {
        self.depth
            .as_ref()
            .map_or_else(Vec::new, |depth| depth.packet.clone())
    }
    pub fn depth_xmp(&self) -> Vec<u8> {
        self.depth
            .as_ref()
            .map_or_else(Vec::new, |depth| depth.xmp.clone())
    }
    pub fn depth_calibration(&self) -> Vec<u8> {
        self.depth
            .as_ref()
            .map_or_else(Vec::new, |depth| depth.calibration.clone())
    }
    pub fn width(&self) -> u32 {
        self.primary.width
    }
    pub fn height(&self) -> u32 {
        self.primary.height
    }
    pub fn rgba(&self) -> Vec<u16> {
        self.primary.data.clone()
    }
    pub fn bit_depth(&self) -> u8 {
        self.primary.bit_depth
    }
    pub fn color(&self) -> Vec<u8> {
        self.color.clone()
    }
    pub fn gain_width(&self) -> u32 {
        self.gain.as_ref().map_or(0, |gain| gain.width)
    }
    pub fn gain_height(&self) -> u32 {
        self.gain.as_ref().map_or(0, |gain| gain.height)
    }
    pub fn gain_depth(&self) -> u8 {
        self.gain.as_ref().map_or(0, |gain| gain.bit_depth)
    }
    pub fn gain_rgba(&self) -> Vec<u16> {
        self.gain
            .as_ref()
            .map_or_else(Vec::new, |gain| gain.data.clone())
    }
    pub fn gain_metadata(&self) -> Vec<u8> {
        self.gain_metadata.clone()
    }
    pub fn alternate_color(&self) -> Vec<u8> {
        self.alternate_color.clone()
    }
}

fn dimensions(width: u32, height: u32) -> (u32, u32) {
    let longest = width.max(height);
    if longest <= MAX_EDGE {
        return (width, height);
    }
    let scale = |value: u32| {
        u32::max(
            1,
            ((u64::from(value) * u64::from(MAX_EDGE) + u64::from(longest / 2)) / u64::from(longest))
                as u32,
        )
    };
    (scale(width), scale(height))
}

fn resize<S: heifer::Sample>(image: heifer::Image<S>, width: u32, height: u32) -> heifer::Image<S> {
    if (width, height) == (image.width, image.height) {
        return image;
    }
    let mut reduced =
        heifer::Image::filled_samples(width, height, image.bit_depth, [S::default(); 4]);
    reduced.has_alpha = image.has_alpha;
    let sw = u64::from(image.width);
    let sh = u64::from(image.height);
    let dw = u64::from(width);
    let dh = u64::from(height);
    // Area resampling in the source sample space. Boundaries and weights are
    // expressed as integers in units of 1/dw or 1/dh source pixels.
    for y in 0..dh {
        let top = y * sh;
        let bottom = top + sh;
        for x in 0..dw {
            let left = x * sw;
            let right = left + sw;
            let mut total = [0u64; 4];
            for sy in top / dh..bottom.div_ceil(dh) {
                let wy = bottom.min((sy + 1) * dh) - top.max(sy * dh);
                for sx in left / dw..right.div_ceil(dw) {
                    let wx = right.min((sx + 1) * dw) - left.max(sx * dw);
                    let at = ((sy * sw + sx) * 4) as usize;
                    for (channel, sample) in total.iter_mut().zip(&image.data[at..at + 4]) {
                        *channel += u64::from(sample.to_u16()) * wx * wy;
                    }
                }
            }
            let area = sw * sh;
            let at = ((y * dw + x) * 4) as usize;
            for (sample, sum) in reduced.data[at..at + 4].iter_mut().zip(total) {
                *sample = S::from_u16(((sum + area / 2) / area) as u16);
            }
        }
    }
    reduced
}

fn item_color(file: &heifer::HeifFile<'_>, id: u32, rgb: bool) -> Option<Vec<u8>> {
    if let Some(icc) = file.icc_profile(id).ok()? {
        return (icc.len() <= MAX_COLOR_PROFILE).then(|| [b"prof".as_slice(), icc].concat());
    }
    let mut color = b"nclx\0\x02\0\x02\0\x02\x80".to_vec();
    if rgb {
        color[9] = 0;
    }
    for property in file.item_properties(id).ok()? {
        if let Property::Color(ColorInfo::Nclx {
            primaries,
            transfer,
            matrix,
            full_range,
        }) = property
        {
            color[4..6].copy_from_slice(&primaries.to_be_bytes());
            color[6..8].copy_from_slice(&transfer.to_be_bytes());
            if !rgb {
                color[8..10].copy_from_slice(&matrix.to_be_bytes());
                color[10] = u8::from(*full_range) << 7;
            }
            break;
        }
    }
    Some(color)
}

#[wasm_bindgen]
pub fn iso_gain_metadata(payload: &[u8]) -> bool {
    if payload.len() < 22 || payload[..5] != [0; 5] || payload[5] & 0x3f != 0 {
        return false;
    }
    let channels = if payload[5] & 0x80 != 0 { 3 } else { 1 };
    if payload.len() != 22 + channels * 40 {
        return false;
    }
    let words: Vec<_> = payload[6..]
        .as_chunks::<4>()
        .0
        .iter()
        .copied()
        .map(u32::from_be_bytes)
        .collect();
    if words
        .as_chunks::<2>()
        .0
        .iter()
        .any(|fraction| fraction[1] == 0)
        || u64::from(words[0]) * u64::from(words[3]) == u64::from(words[2]) * u64::from(words[1])
    {
        return false;
    }
    words[4..].as_chunks::<10>().0.iter().all(|channel| {
        channel[4] != 0
            && i128::from(channel[0] as i32) * i128::from(channel[3])
                <= i128::from(channel[2] as i32) * i128::from(channel[1])
    })
}

struct HeifGainMap {
    tone: u32,
    image: u32,
    metadata: Vec<u8>,
}

const UNSUPPORTED_HEIF: &str = "HEIC／HEIF を読み込めませんでした。";
const HEIF_DEPTH: &str = "heif-depth";

type CheckedHeif<'a> = (
    heifer::HeifFile<'a>,
    heifer::ImageInfo,
    Option<HeifGainMap>,
    Option<u32>,
);

fn checked_heif(bytes: &[u8]) -> Result<CheckedHeif<'_>, &'static str> {
    let info = heifer::read_info(bytes).map_err(|_| UNSUPPORTED_HEIF)?;
    let file = heifer::HeifFile::parse(bytes).map_err(|_| UNSUPPORTED_HEIF)?;
    let primary_id = file.primary_id;
    let tone_maps: Vec<_> = file
        .items
        .iter()
        .filter(|item| item.item_type.0 == *b"tmap")
        .collect();
    let gain = match tone_maps.as_slice() {
        [] => None,
        [tone] => {
            let [base, gain] = file.referenced_items(tone.id, b"dimg") else {
                return Err(UNSUPPORTED_HEIF);
            };
            if *base != primary_id || *gain == primary_id {
                return Err(UNSUPPORTED_HEIF);
            }
            let data = file.item_data(tone.id).map_err(|_| UNSUPPORTED_HEIF)?;
            if !iso_gain_metadata(&data) {
                return Err(UNSUPPORTED_HEIF);
            }
            Some(HeifGainMap {
                tone: tone.id,
                image: *gain,
                metadata: data.into_owned(),
            })
        }
        _ => return Err(UNSUPPORTED_HEIF),
    };
    let gain_id = gain.as_ref().map(|gain| gain.image);
    let tone_id = gain.as_ref().map(|gain| gain.tone);
    let auxiliary =
        heifer::item_auxiliary_images(&file, primary_id).map_err(|_| UNSUPPORTED_HEIF)?;
    let mut depths = auxiliary
        .iter()
        .filter(|image| image.is_depth())
        .map(|image| image.id);
    let depth_id = depths.next();
    if depths.next().is_some() {
        return Err(HEIF_DEPTH);
    }
    let unsupported_aux = auxiliary.len() != file.auxiliary_items(primary_id).len()
        || auxiliary.iter().any(|image| {
            !image.is_alpha() && Some(image.id) != gain_id && Some(image.id) != depth_id
        });
    let other_still = file.items.iter().any(|item| {
        item.id != primary_id
            && Some(item.id) != tone_id
            && Some(item.id) != gain_id
            && !item.hidden
            && heifer_isobmff::is_image_item(item.item_type)
            && file.referenced_items(item.id, b"thmb").is_empty()
            && file.referenced_items(item.id, b"auxl").is_empty()
            && file.referencing_items(item.id, b"dimg").is_empty()
    });
    if !info.has_primary_image
        || info.has_sequence
        || info.kind == heifer::FileKind::Avif
        || [b"avif", b"avis", b"hevc", b"hevx", b"msf1"]
            .iter()
            .any(|brand| file.file_type.has_brand(brand))
        || !matches!(info.bit_depth, 8 | 10 | 12)
        || unsupported_aux
        || other_still
        || gain_id.is_some() && info.has_alpha
        || u64::from(info.width) * u64::from(info.height) > MAX_PIXELS
    {
        return Err(UNSUPPORTED_HEIF);
    }
    Ok((file, info, gain, depth_id))
}

#[wasm_bindgen]
pub fn decode_heif(bytes: &[u8]) -> Result<HeifPreview, JsValue> {
    let unreadable = || JsValue::from_str(UNSUPPORTED_HEIF);
    let (file, info, gain_map, depth_id) = checked_heif(bytes).map_err(JsValue::from_str)?;
    let primary_id = file.primary_id;
    let options = heifer::Options::default()
        .with_max_pixels(MAX_PIXELS)
        .with_max_memory_bytes(640 * 1024 * 1024)
        .with_max_threads(1);
    let color = item_color(&file, primary_id, true).ok_or_else(unreadable)?;
    let (width, height) = dimensions(info.width, info.height);
    let source_size = (info.width, info.height);
    let depth = depth_id
        .map(|id| {
            yuv::decode_depth(&file, id, source_size).ok_or_else(|| JsValue::from_str(HEIF_DEPTH))
        })
        .transpose()?;
    let primary = if info.bit_depth == 8 {
        let decoded = heifer::decode_rgba8(bytes, &options).map_err(|_| unreadable())?;
        let scaled = resize(decoded, width, height);
        heifer::Image {
            width,
            height,
            bit_depth: 8,
            has_alpha: scaled.has_alpha,
            data: scaled.data.into_iter().map(u16::from).collect(),
        }
    } else {
        resize(
            heifer::decode_item(&file, primary_id, &options).map_err(|_| unreadable())?,
            width,
            height,
        )
    };
    let (gain, gain_metadata, alternate_color) = match gain_map {
        Some(HeifGainMap {
            image: gain_id,
            tone: tone_id,
            metadata,
        }) => {
            let gain = heifer::decode_item(&file, gain_id, &options).map_err(|_| unreadable())?;
            if !matches!(gain.bit_depth, 8 | 10 | 12) || gain.has_alpha {
                return Err(unreadable());
            }
            let scale = |value: u32, out: u32, input: u32| {
                ((u64::from(value) * u64::from(out) + u64::from(input / 2)) / u64::from(input))
                    .clamp(1, u64::from(value)) as u32
            };
            let gain_width = scale(gain.width, width, source_size.0);
            let gain_height = scale(gain.height, height, source_size.1);
            (
                Some(resize(gain, gain_width, gain_height)),
                metadata,
                item_color(&file, tone_id, false).ok_or_else(unreadable)?,
            )
        }
        None => (None, Vec::new(), Vec::new()),
    };
    Ok(HeifPreview {
        primary,
        color,
        gain,
        gain_metadata,
        alternate_color,
        depth,
    })
}

#[wasm_bindgen]
pub fn container_exif(bytes: &[u8]) -> Vec<u8> {
    const MAX_EXIF: u64 = 256 * 1024;
    if bytes.len() > 20 * 1024 * 1024 {
        return Vec::new();
    }
    let Ok(file) = heifer::HeifFile::parse(bytes) else {
        return Vec::new();
    };
    for item in file
        .items
        .iter()
        .filter(|item| item.item_type.0 == *b"Exif")
    {
        let Some(location) = &item.location else {
            return Vec::new();
        };
        if location.construction_method == ConstructionMethod::Item
            || location.extents.len() > 16
            || location.extents.iter().any(|extent| extent.length == 0)
            || location
                .extents
                .iter()
                .fold(0u64, |size, extent| size.saturating_add(extent.length))
                > MAX_EXIF
        {
            return Vec::new();
        }
    }
    file.exif(file.primary_id)
        .ok()
        .flatten()
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use heifer_isobmff::writer::HeifWriter;

    #[test]
    fn downsizes_landscape_and_portrait_without_enlarging_small_images() {
        assert_eq!(dimensions(5712, 4284), (1024, 768));
        assert_eq!(dimensions(4284, 5712), (768, 1024));
        assert_eq!(dimensions(1200, 1), (1024, 1));
        assert_eq!(dimensions(32, 24), (32, 24));
        let mut image = heifer::Image::filled(2, 1, 10, [0, 2, 4, 1023]);
        image.data[4..8].copy_from_slice(&[1000, 4, 6, 1023]);
        let image = resize(image, 1, 1);
        assert_eq!(image.bit_depth, 10);
        assert_eq!(image.data, [500, 3, 5, 1023]);
    }

    #[test]
    fn extracts_bounded_primary_heif_exif_without_decoding_pixels() {
        let tiff = b"MM\0*\0\0\0\x08\0\0\0\0\0\0";
        let mut file = HeifWriter::new();
        let primary = file.add_grid(1, 1, 32, 24, &[], None, None);
        file.add_exif(primary, tiff);
        assert_eq!(container_exif(&file.finish()), tiff);

        let mut oversized = HeifWriter::new();
        let primary = oversized.add_grid(1, 1, 32, 24, &[], None, None);
        let mut payload = tiff.to_vec();
        payload.resize(256 * 1024 + 1, 0);
        oversized.add_exif(primary, &payload);
        assert!(container_exif(&oversized.finish()).is_empty());
    }
}
