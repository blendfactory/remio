use super::{MAX_COLOR_PROFILE, checked_heif, dimensions};
use heifer::HeifFile;
use heifer_hevc_dec::{
    DecodeOptions,
    decoder::{DecodeWorkspace, decode_picture_view_into},
    nal::{NalUnit, NalUnitType},
    params::Sps,
    recon::DecodedFrameView,
    split_annex_b,
};
use heifer_isobmff::boxes::{ColorInfo, Property};
use wasm_bindgen::prelude::*;

// Matches the little-endian input header in codec/yuv-avif.c. Offsets are
// relative to the beginning of the packet, so the worker can transfer one buffer.
const HEADER_WORDS: usize = 26;

fn put_words(packet: &mut [u8], first: usize, words: &[u32]) {
    for (i, &word) in words.iter().enumerate() {
        let start = (first + i) * 4;
        packet[start..start + 4].copy_from_slice(&word.to_le_bytes());
    }
}

fn preserves_geometry(file: &HeifFile<'_>, id: u32) -> Option<()> {
    (!file
        .item_properties(id)
        .ok()?
        .any(|property| match property {
            Property::Rotation(turns) => *turns != 0,
            Property::Mirror(_) | Property::CleanAperture { .. } => true,
            Property::Unknown(kind, _) => kind.0 == *b"cloc",
            _ => false,
        }))
    .then_some(())
}

fn nclx(file: &HeifFile<'_>, id: u32) -> Option<[u32; 4]> {
    file.item_properties(id).ok()?.find_map(|property| {
        if let Property::Color(ColorInfo::Nclx {
            primaries,
            transfer,
            matrix,
            full_range,
        }) = property
        {
            Some([
                u32::from(*primaries),
                u32::from(*transfer),
                u32::from(*matrix),
                u32::from(*full_range),
            ])
        } else {
            None
        }
    })
}

fn coded_color(stream: &[u8]) -> Option<[u32; 4]> {
    let sps = split_annex_b(stream)
        .filter_map(|unit| NalUnit::parse(unit).ok())
        .find(|unit| unit.header.unit_type == NalUnitType::Sps)?;
    let vui = Sps::parse(&sps.rbsp).ok()?.vui?;
    Some([
        u32::from(vui.colour_primaries),
        u32::from(vui.transfer_characteristics),
        u32::from(vui.matrix_coeffs),
        u32::from(vui.video_full_range_flag),
    ])
}

fn append_grid(
    packet: &mut Vec<u8>,
    file: &HeifFile<'_>,
    id: u32,
    format: u8,
    header: usize,
) -> Option<()> {
    preserves_geometry(file, id)?;
    let grid = file.grid(id).ok()?;
    let tiles = file.referenced_items(id, b"dimg");
    let (width, height) = (grid.output_width as usize, grid.output_height as usize);
    let (columns, rows) = (usize::from(grid.columns), usize::from(grid.rows));
    if width == 0
        || height == 0
        || width.checked_mul(height)? > 26_000_000
        || tiles.len() != columns * rows
        || tiles.len() > 256
    {
        return None;
    }
    let (tw, th) = file.image_size(*tiles.first()?).ok()??;
    let (tw, th) = (tw as usize, th as usize);
    if tw == 0
        || th == 0
        || tw % 2 != 0
        || th % 2 != 0
        || width.div_ceil(tw) != columns
        || height.div_ceil(th) != rows
        || tw.checked_mul(th)?.checked_mul(tiles.len())? > 52_000_000
    {
        return None;
    }
    let offset = packet.len();
    let length = width * height
        + if format == 1 {
            2 * width.div_ceil(2) * height.div_ceil(2)
        } else {
            0
        };
    packet.resize(offset + length, 0);
    let mut workspace = DecodeWorkspace::default();
    let mut stream = Vec::new();
    let grid_color = nclx(file, id);
    let mut color = None;
    for (tile, &tile_id) in tiles.iter().enumerate() {
        preserves_geometry(file, tile_id)?;
        if file.item(tile_id).ok()?.item_type.0 != *b"hvc1"
            || file.image_size(tile_id).ok()?? != (tw as u32, th as u32)
            || !file.referenced_items(tile_id, b"pred").is_empty()
        {
            return None;
        }
        file.hevc_bitstream_into(tile_id, &mut stream).ok()?;
        let (decoded, _) = decode_picture_view_into(
            &stream,
            DecodeOptions::new().with_max_pixels(1_100_000),
            &mut workspace,
        )
        .ok()?;
        let DecodedFrameView::U8(frame, crop) = decoded else {
            return None;
        };
        if frame.chroma_format != format
            || crop.widths[0] < tw as u32
            || crop.heights[0] < th as u32
        {
            return None;
        }
        let tile_color = grid_color
            .or_else(|| nclx(file, tile_id))
            .or_else(|| coded_color(&stream))
            .or_else(|| (format == 0).then_some([2, 2, 2, u32::from(frame.full_range)]))?;
        if *color.get_or_insert(tile_color) != tile_color {
            return None;
        }

        let mut plane_offset = offset;
        for channel in 0..if format == 1 { 3 } else { 1 } {
            let div = if channel == 0 { 1 } else { 2 };
            let (pw, ph) = (width.div_ceil(div), height.div_ceil(div));
            let (cw, ch) = (tw / div, th / div);
            let (x, y) = (tile % columns * cw, tile / columns * ch);
            let (w, h) = (cw.min(pw - x), ch.min(ph - y));
            if w > crop.widths[channel] as usize || h > crop.heights[channel] as usize {
                return None;
            }
            let stride = frame.widths[channel] as usize;
            let start = crop.x[channel] as usize + crop.y[channel] as usize * stride;
            for row in 0..h {
                let input = start + row * stride;
                let dest = plane_offset + (y + row) * pw + x;
                packet[dest..dest + w]
                    .copy_from_slice(frame.planes[channel].get(input..input + w)?);
            }
            plane_offset += pw * ph;
        }
    }
    let [primaries, transfer, matrix, full_range] = color?;
    put_words(
        packet,
        header,
        &[
            offset as u32,
            length as u32,
            width as u32,
            height as u32,
            primaries,
            transfer,
            matrix,
            full_range,
        ],
    );
    Some(())
}

fn append_data(packet: &mut Vec<u8>, offset: usize, bytes: &[u8]) {
    let start = packet.len() as u32;
    put_words(packet, offset, &[start, bytes.len() as u32]);
    packet.extend_from_slice(bytes);
}

fn make_packet(bytes: &[u8]) -> Option<Vec<u8>> {
    let (file, info, gain, depth) = checked_heif(bytes).ok()?;
    let gain = gain?;
    if info.bit_depth != 8 || info.has_alpha || depth.is_some() {
        return None;
    }
    let primary = file.primary_id;
    let base_icc = file.icc_profile(primary).ok()?.unwrap_or_default();
    let alternate_icc = file.icc_profile(gain.tone).ok()?.unwrap_or_default();
    if base_icc.len() > MAX_COLOR_PROFILE || alternate_icc.len() > MAX_COLOR_PROFILE {
        return None;
    }
    let mut packet = vec![0; HEADER_WORDS * 4];
    append_grid(&mut packet, &file, primary, 1, 0)?;
    append_grid(&mut packet, &file, gain.image, 0, 8)?;
    append_data(&mut packet, 16, &gain.metadata);
    append_data(&mut packet, 18, base_icc);
    append_data(&mut packet, 20, alternate_icc);
    let (width, height) = dimensions(info.width, info.height);
    put_words(&mut packet, 22, &[width, height]);
    let alternate_color = nclx(&file, gain.tone).unwrap_or([2, 2, 2, 1]);
    put_words(
        &mut packet,
        24,
        &[
            alternate_color[0] << 16 | alternate_color[1],
            alternate_color[2] << 16 | alternate_color[3],
        ],
    );
    Some(packet)
}

pub(super) struct Depth {
    pub packet: Vec<u8>,
    pub xmp: Vec<u8>,
    pub calibration: Vec<u8>,
}

pub(super) fn decode_depth(file: &HeifFile<'_>, id: u32, source: (u32, u32)) -> Option<Depth> {
    let mut turns = 0;
    for property in file.item_properties(id).ok()? {
        match property {
            Property::Rotation(rotation) => turns = (turns + rotation) % 4,
            Property::Mirror(_) | Property::CleanAperture { .. } => return None,
            Property::Unknown(kind, _) if kind.0 == *b"cloc" => return None,
            _ => {}
        }
    }
    if file.item(id).ok()?.item_type.0 != *b"hvc1" || !file.referenced_items(id, b"pred").is_empty()
    {
        return None;
    }
    let mut stream = Vec::new();
    file.hevc_bitstream_into(id, &mut stream).ok()?;
    let mut workspace = DecodeWorkspace::default();
    let (decoded, _) = decode_picture_view_into(
        &stream,
        DecodeOptions::new().with_max_pixels(4_200_000),
        &mut workspace,
    )
    .ok()?;
    let DecodedFrameView::U8(frame, crop) = decoded else {
        return None;
    };
    let (coded_width, coded_height) = (crop.widths[0], crop.heights[0]);
    let (width, height) = if turns % 2 == 0 {
        (coded_width, coded_height)
    } else {
        (coded_height, coded_width)
    };
    let (source_width, source_height) = (u64::from(source.0), u64::from(source.1));
    if frame.chroma_format != 0
        || width == 0
        || height == 0
        || (u64::from(width) * source_height).abs_diff(u64::from(height) * source_width)
            > source_width.max(source_height)
    {
        return None;
    }
    let stride = frame.widths[0] as usize;
    let start = crop.y[0] as usize * stride + crop.x[0] as usize;
    let offset = HEADER_WORDS * 4;
    let mut packet = vec![0; offset + (width * height) as usize];
    put_words(
        &mut packet,
        0,
        &[offset as u32, width * height, width, height, 2, 2, 2, 1],
    );
    let (coded_width, coded_height, width) =
        (coded_width as usize, coded_height as usize, width as usize);
    for row in 0..coded_height {
        let at = start + row * stride;
        for (column, &value) in frame.planes[0]
            .get(at..at + coded_width)?
            .iter()
            .enumerate()
        {
            let (x, y) = match turns {
                1 => (row, coded_width - 1 - column),
                2 => (coded_width - 1 - column, coded_height - 1 - row),
                3 => (coded_height - 1 - row, column),
                _ => (column, row),
            };
            packet[offset + y * width + x] = value;
        }
    }
    let calibration = file.auxiliary_subtypes(id).ok()?.unwrap_or_default();
    let xmp = match file.referencing_items(id, b"cdsc").as_slice() {
        [] => Vec::new(),
        [metadata]
            if file.item(*metadata).ok()?.content_type.as_deref()
                == Some("application/rdf+xml") =>
        {
            file.item_data(*metadata).ok()?.into_owned()
        }
        _ => return None,
    };
    if calibration.len() > MAX_COLOR_PROFILE || xmp.len() > MAX_COLOR_PROFILE {
        return None;
    }
    Some(Depth {
        packet,
        xmp,
        calibration: calibration.to_vec(),
    })
}

#[wasm_bindgen]
pub fn decode_heif_yuv(bytes: &[u8]) -> Vec<u8> {
    make_packet(bytes).unwrap_or_default()
}
