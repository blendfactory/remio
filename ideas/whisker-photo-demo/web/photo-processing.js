const maxExif = 256 * 1024;
const ascii = (bytes, start, text) =>
  start + text.length <= bytes.length && [...text].every((char, i) => bytes[start + i] === char.charCodeAt(0));
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function* jpegHeaders(bytes) {
  if (!ascii(bytes, 0, '\xff\xd8')) return;
  const data = view(bytes);
  for (let start = 2, count = 0; count++ < 4096 && start + 4 <= bytes.length && bytes[start] === 0xff;) {
    let markerAt = start + 1;
    while (bytes[markerAt] === 0xff) markerAt++;
    const marker = bytes[markerAt];
    if (marker < 0xc0 || marker === 0xd8 || marker === 0xd9 || markerAt + 3 > bytes.length) return;
    const length = data.getUint16(markerAt + 1);
    const end = markerAt + 1 + length;
    if (length < 2 || end > bytes.length) return;
    yield { start, payload: markerAt + 3, end, marker };
    if (marker === 0xda) return;
    start = end;
  }
}

const isoGainMap = 'urn:iso:std:iso:ts:21496:-1\0';
const xmpHeader = 'http://ns.adobe.com/xap/1.0/\0';

function isOrdinaryJpegXmp(bytes, payload, end) {
  if (payload + xmpHeader.length >= end || !ascii(bytes, payload, xmpHeader)) return false;
  try {
    const xmp = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(payload + xmpHeader.length, end));
    // HDR/depth data and extended XMP may describe additional images. Reject
    // those files unless the auxiliary image can be preserved.
    return !/hdr|gain[\s_-]*map|depth|disparity|auxiliary|motionphoto|microvideo|hasextendedxmp|&#|<!entity/i.test(xmp);
  } catch {
    return false;
  }
}

export function jpegGainMap(bytes) {
  const app2 = [...jpegHeaders(bytes)].filter(segment => segment.marker === 0xe2);
  const mpf = app2.filter(({ payload }) => ascii(bytes, payload, 'MPF\0'));
  const declarations = app2.filter(({ payload }) => ascii(bytes, payload, isoGainMap));
  if (!mpf.length && !declarations.length) return;
  if (mpf.length !== 1 || declarations.length !== 1) throw new Error('Unsupported JPEG gain map');
  const { payload, end } = mpf[0];
  const tiffStart = payload + 4;
  const data = view(bytes.subarray(tiffStart, end));
  const little = ascii(bytes, tiffStart, 'II*\0');
  if (!little && !ascii(bytes, tiffStart, 'MM\0*')) throw new Error('Invalid JPEG MPF header');
  const short = offset => data.getUint16(offset, little);
  const long = offset => data.getUint32(offset, little);
  const ifd = long(4);
  const count = short(ifd);
  if (count > 64 || ifd + 2 + count * 12 > data.byteLength) throw new Error('Invalid JPEG MPF directory');
  let images;
  let entries;
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    if (short(at) === 0xb001 && short(at + 2) === 4 && long(at + 4) === 1) images = long(at + 8);
    if (short(at) === 0xb002 && short(at + 2) === 7 && long(at + 4) === 32) entries = long(at + 8);
  }
  if (images !== 2 || entries === undefined || entries + 32 > data.byteLength || long(entries + 8) !== 0) {
    throw new Error('Unsupported JPEG MPF entries');
  }
  const gainOffset = tiffStart + long(entries + 24);
  const gainEnd = gainOffset + long(entries + 20);
  if (gainOffset !== long(entries + 4) || gainEnd !== bytes.length ||
      !ascii(bytes, gainOffset - 2, '\xff\xd9\xff\xd8') || !ascii(bytes, gainEnd - 2, '\xff\xd9')) {
    throw new Error('Invalid JPEG gain map extent');
  }
  const gain = bytes.subarray(gainOffset, gainEnd);
  const iso = [...jpegHeaders(gain)].filter(({ marker, payload }) => marker === 0xe2 && ascii(gain, payload, isoGainMap));
  if (iso.length !== 1) throw new Error('Missing ISO JPEG gain map parameters');
  const payloadMetadata = gain.subarray(iso[0].payload + isoGainMap.length, iso[0].end);
  const metadata = new Uint8Array(1 + payloadMetadata.length);
  metadata.set(payloadMetadata, 1); // Prepend the AVIF tone-mapped image item version.
  return { base: bytes.subarray(0, gainOffset), gain, metadata };
}

export function rasterInput(bytes, mime, hasGainMap = false) {
  const data = view(bytes);
  if (mime === 'image/jpeg') {
    let size;
    let count = 0;
    const profileParts = new Map();
    const excluded = [];
    for (const { marker, start, payload, end } of jpegHeaders(bytes)) {
      if (marker === 0xe2 && ascii(bytes, payload, 'ICC_PROFILE\0') && end > payload + 14) {
        const index = bytes[payload + 12];
        const total = bytes[payload + 13];
        if (!index || index > total || (count && total !== count) || profileParts.has(index)) break;
        count = total;
        profileParts.set(index, bytes.subarray(payload + 14, end));
        excluded.push({ start, end });
      } else if (marker === 0xe2 && hasGainMap &&
          (ascii(bytes, payload, 'MPF\0') || ascii(bytes, payload, isoGainMap))) {
        excluded.push({ start, end });
      } else if (marker === 0xe1 && isOrdinaryJpegXmp(bytes, payload, end)) {
        // Keep XMP in the decoder input just like Exif. It is not an AVIF color profile.
      } else if (marker === 0xe2 || marker === 0xeb || marker === 0xe1 && !ascii(bytes, payload, 'Exif\0\0')) {
        break;
      }
      if ([0xc0, 0xc1, 0xc2].includes(marker) && end - payload >= 6 && bytes[payload] === 8 &&
          [1, 3].includes(bytes[payload + 5])) {
        size = [data.getUint16(payload + 3), data.getUint16(payload + 1)];
      }
      if (marker === 0xda && size && count === profileParts.size) {
        let color;
        if (count) {
          const length = [...profileParts.values()].reduce((sum, part) => sum + part.length, 0);
          if (length < 128 || length > maxExif) break;
          color = new Uint8Array(4 + length);
          color.set([112, 114, 111, 102]); // prof
          let at = 4;
          for (let i = 1; i <= count; i++) {
            const part = profileParts.get(i);
            color.set(part, at);
            at += part.length;
          }
          if (view(color).getUint32(4) !== length || !ascii(color, 20, 'RGB ') || !ascii(color, 40, 'acsp')) break;
        }
        if (!excluded.length) return { size };
        // Decode the JPEG in its native RGB values, then attach the same ICC
        // profile to the AVIF. Leave orientation in the input to the decoder.
        const parts = [];
        let previous = 0;
        for (const { start, end } of excluded) {
          parts.push(bytes.subarray(previous, start));
          previous = end;
        }
        parts.push(bytes.subarray(previous));
        return { size, parts, color };
      }
    }
  }
  if (mime === 'image/png' && bytes.length >= 33 && ascii(bytes, 0, '\x89PNG\r\n\x1a\n') &&
      ascii(bytes, 12, 'IHDR') && bytes[24] <= 8) {
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = data.getUint32(offset);
      const end = offset + length + 12;
      if (end > bytes.length) break;
      const chunk = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      if (!['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'pHYs', 'eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(chunk)) break;
      if (chunk === 'IEND' && end === bytes.length) return { size: [data.getUint32(16), data.getUint32(20)] };
      offset = end;
    }
  }
  throw new Error('Unsupported raster');
}

export function extractTiff(bytes, mime) {
  const data = view(bytes);
  if (mime === 'image/x-adobe-dng') return bytes;
  if (mime === 'image/jpeg') {
    for (const { marker, payload, end } of jpegHeaders(bytes)) {
      if (marker === 0xe1 && payload + 6 <= end && ascii(bytes, payload, 'Exif\0\0')) {
        return bytes.subarray(payload + 6, end);
      }
    }
  }
  const png = mime === 'image/png' && ascii(bytes, 0, '\x89PNG\r\n\x1a\n');
  const webp = mime === 'image/webp' && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP');
  if (png || webp) {
    for (let offset = png ? 8 : 12, chunks = 0; offset + 12 <= bytes.length && chunks++ < 4096;) {
      const size = data.getUint32(offset + (png ? 0 : 4), webp);
      const start = offset + 8;
      const end = start + size;
      if (end + (png ? 4 : size % 2) > bytes.length) break;
      if (size <= maxExif && ascii(bytes, offset + (png ? 4 : 0), png ? 'eXIf' : 'EXIF')) {
        const prefix = size >= 6 && ascii(bytes, start, 'Exif\0\0') ? 6 : 0;
        return bytes.subarray(start + prefix, end);
      }
      offset = end + (png ? 4 : size % 2);
    }
  }
  return new Uint8Array();
}

export function readExif(bytes) {
  if (bytes.length < 8 || bytes.length > maxExif) return {};
  const little = ascii(bytes, 0, 'II*\0');
  if (!little && !ascii(bytes, 0, 'MM\0*')) return {};
  const data = view(bytes);
  const short = offset => data.getUint16(offset, little);
  const long = offset => data.getUint32(offset, little);
  function directory(offset) {
    if (offset < 8 || offset + 2 > bytes.length) return new Map();
    const count = short(offset);
    if (count > 512 || offset + 2 + 12 * count + 4 > bytes.length) return new Map();
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      const at = offset + 2 + 12 * i;
      const tag = short(at);
      if (entries.has(tag)) return new Map();
      entries.set(tag, at);
    }
    return entries;
  }
  function text(entry) {
    if (entry === undefined || short(entry + 2) !== 2) return;
    const length = long(entry + 4);
    if (length < 2 || length > 65) return;
    const start = length <= 4 ? entry + 8 : long(entry + 8);
    if (start < 8 || start + length > bytes.length || bytes[start + length - 1] !== 0) return;
    const field = bytes.subarray(start, start + length - 1);
    if (field.every(byte => byte >= 32 && byte <= 126)) return String.fromCharCode(...field).trim() || undefined;
  }
  function number(entry, allowLong = false) {
    if (entry === undefined || long(entry + 4) !== 1) return;
    const type = short(entry + 2);
    if (type === 3) return short(entry + 8);
    if (allowLong && type === 4) return long(entry + 8);
  }
  const root = directory(long(4));
  const details = directory(number(root.get(0x8769), true) || 0);
  const date = text(details.get(0x9003));
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(date || '');
  let captured_at;
  if (match) {
    const [, y, m, d, h, min, s] = match;
    const instant = new Date(`${y}-${m}-${d}T${h}:${min}:${s}Z`);
    if (+y && Number.isFinite(+instant) && instant.toISOString().slice(0, 19) === `${y}-${m}-${d}T${h}:${min}:${s}`) captured_at = date;
  }
  const orientation = number(root.get(0x0112));
  const iso = number(details.get(0x8827), true);
  return {
    make: text(root.get(0x010f)), model: text(root.get(0x0110)), captured_at,
    orientation: orientation >= 1 && orientation <= 8 ? orientation : undefined,
    iso: iso >= 1 && iso <= 1_000_000 ? iso : undefined,
  };
}
