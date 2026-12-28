import { extractTiff, jpegGainMap, rasterInput, readExif } from './photo-processing.js';

const maxPixels = 50_000_000;
const maxEdge = 1024;
const isHeif = type => type === 'image/heic' || type === 'image/heif';
const canConvert = type => isHeif(type) || type === 'image/jpeg' || type === 'image/png';
let heifModule;

async function heif() {
  heifModule ??= import('./pkg/remio_whisker_photo_demo.js').then(async module => {
    await module.default();
    return module;
  });
  return heifModule;
}

async function readRaster(file, bytes, hasGainMap = false, dimensions) {
  const { size: [width, height], parts, color } = rasterInput(bytes, file.type, hasGainMap);
  if (!width || !height || width * height > maxPixels) throw new Error('Unsupported raster size');
  const source = parts ? new Blob(parts, { type: file.type }) : file;
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image', colorSpaceConversion: 'none' });
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = dimensions?.width ?? Math.max(1, Math.round(bitmap.width * scale));
    const height = dimensions?.height ?? Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    if (file.type === 'image/png' && image.data.some((value, i) => i % 4 === 3 && value !== 255)) {
      throw new Error('Canvas cannot preserve RGB samples under transparency');
    }
    return { data: image.data, width: image.width, height: image.height, bitDepth: 8, color, sourceWidth: bitmap.width, sourceHeight: bitmap.height };
  } finally {
    bitmap.close();
  }
}

async function readJpeg(file, bytes) {
  const hdr = jpegGainMap(bytes);
  if (!hdr) return readRaster(file, bytes);
  if (!(hdr.metadata[5] & 0x40) || !(await heif()).iso_gain_metadata(hdr.metadata)) {
    throw new Error('Unsupported ISO JPEG gain map parameters');
  }
  if ([hdr.base, hdr.gain].some(part => (readExif(extractTiff(part, file.type)).orientation ?? 1) !== 1)) {
    throw new Error('Unsupported JPEG gain map orientation');
  }
  const base = await readRaster(new Blob([hdr.base], { type: file.type }), hdr.base, true);
  const { size } = rasterInput(hdr.gain, file.type, true);
  const dimensions = {
    width: Math.max(1, Math.round(size[0] * base.width / base.sourceWidth)),
    height: Math.max(1, Math.round(size[1] * base.height / base.sourceHeight)),
  };
  const gain = await readRaster(new Blob([hdr.gain], { type: file.type }), hdr.gain, true, dimensions);
  if (gain.color) throw new Error('Unsupported JPEG gain map color profile');
  base.gain = {
    ...gain,
    metadata: hdr.metadata,
    alternateColor: base.color ?? new Uint8Array([110, 99, 108, 120, 0, 1, 0, 13, 0, 2, 128]),
  };
  return base;
}

async function readHeif(bytes) {
  const decoded = (await heif()).decode_heif(bytes);
  try {
    const bitDepth = decoded.bit_depth();
    const samples = decoded.rgba();
    const image = {
      data: bitDepth === 8 ? Uint8Array.from(samples) : samples,
      width: decoded.width(), height: decoded.height(), bitDepth, color: decoded.color(),
    };
    if (decoded.gain_width()) {
      const depth = decoded.gain_depth();
      const gainSamples = decoded.gain_rgba();
      image.gain = {
        data: depth === 8 ? Uint8Array.from(gainSamples) : gainSamples,
        width: decoded.gain_width(), height: decoded.gain_height(), bitDepth: depth,
        metadata: decoded.gain_metadata(), alternateColor: decoded.alternate_color(),
      };
    }
    const depth = decoded.depth_packet();
    if (depth.length) {
      image.depth = { packet: depth, xmp: decoded.depth_xmp(), calibration: decoded.depth_calibration() };
    }
    return image;
  } finally {
    decoded.free();
  }
}

async function encodeGainMap(gain, codec) {
  const { data } = gain;
  // Some HDR readers decode identical RGB channels as separate gains. A
  // monochrome bitstream carries the same values and restores a neutral gain.
  if (data.every((sample, i) => i % 4 === 3 || sample === data[i - i % 4])) {
    const { encodeMonochromeAvif } = await import('./yuv-avif.js');
    return encodeMonochromeAvif(gain);
  }
  return codec.encode(gain);
}

async function makeAvif(file, bytes, setPhase) {
  if (isHeif(file.type)) {
    try {
      const planes = (await heif()).decode_heif_yuv(bytes);
      if (planes.length) {
        const { encodeYuvAvif } = await import('./yuv-avif.js');
        return await encodeYuvAvif(planes);
      }
    } catch {
      // Unsupported layouts and unavailable YUV codecs still use the existing path.
    }
  }

  const image = isHeif(file.type) ? await readHeif(bytes)
    : file.type === 'image/jpeg' ? await readJpeg(file, bytes) : await readRaster(file, bytes);
  setPhase('codec');
  const { openAvifCodec, withAvifColor, withAvifAuxiliary } = await import('./lossless-avif.js');
  const codec = await openAvifCodec();
  setPhase('encode');
  let output = codec.encode(image);
  if (image.color) output = withAvifColor(output, image.color);
  const gain = image.gain && { ...image.gain, encoded: await encodeGainMap(image.gain, codec) };
  let depth;
  if (image.depth) {
    setPhase('depth');
    const { encodeDepthAvif } = await import('./yuv-avif.js');
    depth = { ...image.depth, encoded: await encodeDepthAvif(image.depth.packet) };
  }
  if (gain || depth) output = withAvifAuxiliary(output, gain, depth);
  return output;
}

self.onmessage = async ({ data: { file } }) => {
  let exif = {};
  let blob;
  let reason = '';
  let phase = 'read';
  let interrupted = false;
  if (!canConvert(file.type)) {
    self.postMessage({ done: true, reason: 'この形式の可逆 AVIF 変換には対応していません。' });
    return;
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const tiff = isHeif(file.type)
        ? (await heif()).container_exif(bytes) : extractTiff(bytes, file.type);
      exif = readExif(tiff);
    } catch {
      // An unreadable metadata block does not make the image unreadable.
    }
    self.postMessage({ exif });
    phase = 'decode';
    const output = await makeAvif(file, bytes, next => { phase = next; });
    blob = new Blob([output], { type: 'image/avif' });
  } catch (error) {
    reason = {
      read: '選択したファイルを読み込めませんでした。',
      decode: error === 'heif-depth' ? 'この写真の深度マップの形式や向きに対応していません。'
        : `${file.type} の画素・色・補助画像を変換用に読み込めませんでした。`,
      codec: 'AVIF の変換エンジンを読み込めませんでした。',
      encode: 'AVIF の生成または画素の照合に失敗しました。',
      depth: '深度マップ付き AVIF の生成または画素の照合に失敗しました。',
    }[phase];
    interrupted = phase === 'codec';
  }
  self.postMessage({ done: true, blob, exif, reason, interrupted });
};
