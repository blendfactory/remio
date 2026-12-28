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

async function makeAvif(file, bytes) {
  if (isHeif(file.type)) {
    try {
      const planes = (await heif()).decode_heif_yuv(bytes);
      if (planes.length) {
        const { encodeYuvAvif } = await import('./yuv-avif.js');
        const encoded = await encodeYuvAvif(planes);
        if (encoded.byteLength < file.size) return encoded;
      }
    } catch {
      // Unsupported layouts and unavailable YUV codecs still use the existing path.
    }
  }

  const image = isHeif(file.type) ? await readHeif(bytes)
    : file.type === 'image/jpeg' ? await readJpeg(file, bytes) : await readRaster(file, bytes);
  const { openAvifCodec, withAvifColor, withAvifAuxiliary } = await import('./lossless-avif.js');
  const codec = await openAvifCodec();
  let output = codec.encode(image);
  if (image.color) output = withAvifColor(output, image.color);
  const gain = image.gain && { ...image.gain, encoded: codec.encode(image.gain) };
  let depth;
  if (image.depth) {
    const { encodeYuvAvif } = await import('./yuv-avif.js');
    depth = { ...image.depth, encoded: await encodeYuvAvif(image.depth.packet, true) };
  }
  if (gain || depth) output = withAvifAuxiliary(output, gain, depth);
  return output;
}

self.onmessage = async ({ data: { file, allowAvif } }) => {
  let exif = {};
  let blob = file;
  let reason = '';
  try {
    const source = file.type === 'image/x-adobe-dng' ? file.slice(0, 256 * 1024) : file;
    const bytes = new Uint8Array(await source.arrayBuffer());
    let tiff = extractTiff(bytes, file.type);
    if (/^image\/(heic|heif|avif)(-sequence)?$/.test(file.type)) {
      tiff = (await heif()).container_exif(bytes);
    }
    exif = readExif(tiff);
    self.postMessage({ exif });
    if (allowAvif && canConvert(file.type)) {
      const output = await makeAvif(file, bytes);
      if (output.byteLength < file.size) {
        blob = new Blob([output], { type: 'image/avif' });
      } else {
        reason = 'AVIF が原本より小さくなりませんでした。原本を保存するか選んでください。';
      }
    }
  } catch {
    if (allowAvif && canConvert(file.type)) reason = '可逆 AVIF を作成できませんでした。原本を保存するか選んでください。';
  }
  self.postMessage({ blob, exif, reason });
};
