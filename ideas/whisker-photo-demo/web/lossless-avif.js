import createEncoder from './pkg/avif/codec/enc/avif_enc.js';
import createDecoder from './pkg/avif/codec/dec/avif_dec.js';
import { defaultOptions } from './pkg/avif/meta.js';

export function openAvifCodec(encoderOptions, decoderOptions) {
  return Promise.all([createEncoder(encoderOptions), createDecoder(decoderOptions)]).then(([encoder, decoder]) => ({
    encode({ data, width, height, bitDepth }) {
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const encoded = encoder.encode(bytes, width, height, {
        ...defaultOptions, quality: 100, qualityAlpha: 100, subsample: 3, speed: 8, bitDepth,
      });
      if (!encoded) throw new Error('AVIF encoding failed');
      const roundTrip = decoder.decode(encoded, bitDepth);
      if (!roundTrip || roundTrip.width !== width || roundTrip.height !== height ||
          roundTrip.data.length !== data.length || !data.every((sample, i) => sample === roundTrip.data[i])) {
        throw new Error('AVIF changed the decoded pixels');
      }
      return encoded;
    },
  }));
}

function* boxes(data, start, end) {
  for (let offset = start; offset < end;) {
    if (end - offset < 8) throw new Error('Incomplete AVIF box');
    const size = data.getUint32(offset);
    if (size < 8 || size > end - offset) throw new Error('Unexpected AVIF box size');
    yield { offset, size, type: data.getUint32(offset + 4) };
    offset += size;
  }
}

// libavif emits one color property for the primary item and absolute 32-bit
// offsets in a version-0 item location box. Keep all property indices and coded
// AV1 data intact while copying the source color profile to the primary item.
export function withAvifColor(encoded, color) {
  const data = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  const find = (type, start, end) => [...boxes(data, start, end)].find(box => box.type === type);
  const meta = find(0x6d657461, 0, encoded.length); // meta
  const iloc = find(0x696c6f63, meta.offset + 12, meta.offset + meta.size); // iloc
  const iprp = find(0x69707270, meta.offset + 12, meta.offset + meta.size); // iprp
  const ipco = find(0x6970636f, iprp.offset + 8, iprp.offset + iprp.size); // ipco
  const colr = find(0x636f6c72, ipco.offset + 8, ipco.offset + ipco.size); // colr
  const mdat = find(0x6d646174, 0, encoded.length); // mdat
  const locations = iloc.offset + 8;
  if (iloc.offset >= colr.offset || colr.offset >= mdat.offset ||
      data.getUint32(locations) !== 0 || data.getUint16(locations + 4) !== 0x4400) {
    throw new Error('Unexpected AVIF item locations');
  }
  const delta = color.length + 8 - colr.size;
  const output = new Uint8Array(encoded.length + delta);
  output.set(encoded.subarray(0, colr.offset + 8));
  output.set(color, colr.offset + 8);
  output.set(encoded.subarray(colr.offset + colr.size), colr.offset + 8 + color.length);
  const result = new DataView(output.buffer);
  for (const box of [meta, iprp, ipco, colr]) result.setUint32(box.offset, box.size + delta);
  const end = iloc.offset + iloc.size;
  let pos = locations + 8;
  for (let item = 0; item < data.getUint16(locations + 6); item++) {
    if (pos + 6 > end || data.getUint16(pos + 2) !== 0) throw new Error('Unexpected AVIF item');
    const count = data.getUint16(pos + 4);
    pos += 6;
    for (let extent = 0; extent < count; extent++, pos += 8) {
      if (pos + 8 > end) throw new Error('Incomplete AVIF extent');
      const offset = data.getUint32(pos);
      const size = data.getUint32(pos + 4);
      if (offset < mdat.offset + 8 || offset + size > mdat.offset + mdat.size) {
        throw new Error('AVIF extent outside image data');
      }
      result.setUint32(pos, offset + delta);
    }
  }
  if (pos !== end) throw new Error('Unexpected AVIF extent data');
  return output;
}

function concat(...parts) {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

const bytes = (...values) => Uint8Array.of(...values);
const tag = name => Uint8Array.from(name, char => char.charCodeAt(0));
const u16 = value => bytes(value >>> 8, value);
const u32 = value => bytes(value >>> 24, value >>> 16, value >>> 8, value);
const box = (name, ...payload) => concat(u32(8 + payload.reduce((n, part) => n + part.length, 0)), tag(name), ...payload);
const fullBox = (name, versionFlags, ...payload) => box(name, u32(versionFlags), ...payload);

function singleAvif(encoded) {
  const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  const find = (type, start, end) => {
    const match = [...boxes(view, start, end)].find(candidate => candidate.type === type);
    if (!match) throw new Error('Missing AVIF box');
    return match;
  };
  const slice = ({ offset, size }) => encoded.subarray(offset, offset + size);
  const meta = find(0x6d657461, 0, encoded.length);
  const child = name => find(name, meta.offset + 12, meta.offset + meta.size);
  const iprp = child(0x69707270);
  const ipco = find(0x6970636f, iprp.offset + 8, iprp.offset + iprp.size);
  const iloc = child(0x696c6f63);
  const mdat = find(0x6d646174, 0, encoded.length);
  const location = iloc.offset + 8;
  // The staged encoder writes one item with a single absolute extent for an
  // opaque image. Fail closed if its layout changes or it includes alpha.
  if (iloc.size !== 30 || view.getUint32(location) !== 0 || view.getUint16(location + 4) !== 0x4400 ||
      view.getUint16(location + 6) !== 1 || view.getUint16(location + 8) !== 1 ||
      view.getUint16(location + 10) !== 0 || view.getUint16(location + 12) !== 1 ||
      view.getUint32(location + 14) !== mdat.offset + 8 || view.getUint32(location + 18) !== mdat.size - 8) {
    throw new Error('Unsupported AVIF item layout');
  }
  return {
    handler: slice(child(0x68646c72)),
    properties: [...boxes(view, ipco.offset + 8, ipco.offset + ipco.size)].map(property => ({
      type: property.type, content: slice(property),
    })),
    payload: encoded.subarray(mdat.offset + 8, mdat.offset + mdat.size),
  };
}

// Package independently verified AV1 bitstreams and their source auxiliary metadata.
export function withAvifAuxiliary(primary, gain, depth) {
  const base = singleAvif(primary);
  const items = [{ ...base, type: 'av01' }];
  const references = [];
  let alternatives;
  if (gain) {
    const ispe = base.properties.find(property => property.type === 0x69737065);
    if (!ispe || !gain.metadata.length || !gain.alternateColor.length) throw new Error('Incomplete gain map');
    const properties = [ispe, { type: 0x636f6c72, content: box('colr', gain.alternateColor) }];
    items.push(
      { type: 'tmap', properties, payload: gain.metadata },
      { ...singleAvif(gain.encoded), type: 'av01', hidden: true },
    );
    references.push(box('dimg', u16(2), u16(2), u16(1), u16(3)));
    alternatives = box('grpl', fullBox('altr', 0, u32(7), u32(2), u32(2), u32(1)));
  }
  if (depth) {
    const depthId = items.length + 1;
    const map = singleAvif(depth.encoded);
    const auxType = fullBox('auxC', 0, tag('urn:mpeg:mpegB:cicp:systems:auxiliary:depth'), bytes(0));
    const properties = map.properties.filter(property => property.type !== 0x636f6c72);
    properties.push({ type: 0x61757843, content: auxType });
    items.push({ type: 'av01', properties, payload: map.payload, hidden: true });
    references.push(box('auxl', u16(depthId), gain ? concat(u16(2), u16(1), u16(2)) : concat(u16(1), u16(1))));
    for (const [payload, mime] of [
      [depth.xmp, 'application/rdf+xml'],
      [depth.calibration, 'application/octet-stream'],
    ]) {
      if (!payload.length) continue;
      items.push({ type: 'mime', mime, properties: [], payload, hidden: true });
      references.push(box('cdsc', u16(items.length), u16(1), u16(depthId)));
    }
  }
  const unique = [];
  const associations = items.flatMap((item, index) => {
    if (!item.properties.length) return [];
    const ids = item.properties.map(property => {
      let position = unique.findIndex(entry => entry.type === property.type &&
        entry.content.length === property.content.length &&
        entry.content.every((value, i) => value === property.content[i]));
      if (position < 0) position = unique.push(property) - 1;
      if (position >= 127) throw new Error('Too many AVIF properties');
      return (position + 1) | (property.type === 0x61763143 ? 128 : 0);
    });
    return [concat(u16(index + 1), bytes(ids.length, ...ids))];
  });
  const iprp = box('iprp', box('ipco', ...unique.map(property => property.content)),
    fullBox('ipma', 0, u32(associations.length), ...associations));
  const info = items.map((item, index) => fullBox('infe', 0x02000000 | Number(Boolean(item.hidden)),
    u16(index + 1), u16(0), tag(item.type), bytes(0), ...(item.mime ? [tag(item.mime), bytes(0)] : [])));
  const iinf = fullBox('iinf', 0, u16(items.length), ...info);
  const iref = fullBox('iref', 0, ...references);
  const ftyp = box('ftyp', tag('avif'), u32(0), tag(gain ? 'avifmif1miaftmap' : 'avifmif1miaf'));
  function meta(start) {
    const entries = items.map(({ payload }, index) => {
      const extent = concat(u16(index + 1), u16(0), u16(1), u32(start), u32(payload.length));
      start += payload.length;
      return extent;
    });
    const iloc = fullBox('iloc', 0, u16(0x4400), u16(items.length), ...entries);
    return fullBox('meta', 0, base.handler, fullBox('pitm', 0, u16(1)), iloc, iinf, iref, iprp,
      ...(alternatives ? [alternatives] : []));
  }
  return concat(ftyp, meta(ftyp.length + meta(0).length + 8), box('mdat', ...items.map(item => item.payload)));
}
