import init, { decode_heif, encode_avif } from './pkg/remio_whisker_photo_demo.js';

const maxPixels = 24_000_000;
const unsupported = 'この形式は最適化の対象外です。元の写真を保存できます。';

function imageDimensions(bytes, type) {
  const data = new DataView(bytes.buffer);
  const tag = (index) => String.fromCharCode(...bytes.subarray(index, index + 4));
  if (type === 'image/png' && bytes.length >= 33 && data.getUint32(0) === 0x89504e47 && tag(12) === 'IHDR') {
    if (bytes[24] > 8) throw new Error(unsupported);
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = data.getUint32(offset);
      const chunk = tag(offset + 4);
      if (['acTL', 'cICP', 'mDCv', 'cLLi'].includes(chunk)) throw new Error(unsupported);
      offset += length + 12;
    }
    return [data.getUint32(16), data.getUint32(20)];
  }
  if (type === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let dimensions;
    for (let offset = 2; offset + 4 <= bytes.length && bytes[offset] === 0xff;) {
      const marker = bytes[offset + 1];
      if (marker === 0xff) { offset++; continue; }
      if (marker === 0xda || marker === 0xd9) break;
      const length = data.getUint16(offset + 2);
      if (length < 2 || offset + 2 + length > bytes.length) break;
      if (marker === 0xe2 && tag(offset + 4) === 'MPF\0') throw new Error(unsupported);
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8 && bytes[offset + 4] === 8) {
        dimensions = [data.getUint16(offset + 7), data.getUint16(offset + 5)];
      }
      offset += 2 + length;
    }
    if (dimensions) return dimensions;
  }
  throw new Error(unsupported);
}

async function optimizeRaster(file, bytes) {
  const [width, height] = imageDimensions(bytes, file.type);
  if (!width || !height || width * height > maxPixels) {
    throw new Error('最適化は2,400万画素までです。元の写真を保存できます。');
  }
  await init();
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d', { colorSpace: 'srgb' });
  try {
    context.drawImage(image, 0, 0);
  } finally {
    image.close();
  }
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return encode_avif(new Uint8Array(rgba.buffer), canvas.width, canvas.height);
}

self.onmessage = async ({ data: file }) => {
  let preview;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let avif;
    if (file.type === 'image/heic' || file.type === 'image/heif') {
      await init();
      const decoded = decode_heif(bytes);
      try {
        const native = await createImageBitmap(file).catch(() => null);
        if (native) {
          native.close();
        } else {
          const canvas = new OffscreenCanvas(decoded.width(), decoded.height());
          const pixels = new Uint8ClampedArray(decoded.rgba().buffer);
          canvas.getContext('2d', { colorSpace: 'srgb' })
            .putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
          preview = await canvas.convertToBlob({ type: 'image/png' });
        }
        avif = decoded.avif();
      } finally {
        decoded.free();
      }
    } else {
      avif = await optimizeRaster(file, bytes);
    }
    if (avif.byteLength >= file.size) throw new Error('元の写真の方が小さいため、AVIF 版は作成しません。');
    const blob = new Blob([avif], { type: 'image/avif' });
    const image = await createImageBitmap(blob);
    image.close();
    self.postMessage({ blob, preview });
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : 'AVIF に変換できませんでした。';
    self.postMessage({ error: message, preview });
  }
};
