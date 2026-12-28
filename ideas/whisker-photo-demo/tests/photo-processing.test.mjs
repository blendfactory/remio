import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { extractTiff, rasterInput, readExif } from '../web/photo-processing.js';
import createDecoder from '../web/pkg/avif/codec/dec/avif_dec.js';
import { openAvifCodec, withAvifColor } from '../web/lossless-avif.js';
import { exif, insertBeforeScan, jpeg, paddedJpeg, segment, tiff } from './fixtures.mjs';

const binary = path => readFile(new URL(`../web/pkg/avif/codec/${path}`, import.meta.url));

test('lossless AVIF round-trips 8-bit and 10-bit color and alpha, including with a source color property', async () => {
  globalThis.ImageData ??= class {
    constructor(data, width, height) { Object.assign(this, { data, width, height }); }
  };
  const [encoderWasm, decoderWasm] = await Promise.all([binary('enc/avif_enc.wasm'), binary('dec/avif_dec.wasm')]);
  const decoderOptions = { wasmBinary: decoderWasm };
  const codec = await openAvifCodec({ wasmBinary: encoderWasm }, decoderOptions);
  const decoder = await createDecoder(decoderOptions);
  const color = Uint8Array.from([110, 99, 108, 120, 0, 12, 0, 13, 0, 0, 128]);
  for (const bitDepth of [8, 10]) {
    const max = (1 << bitDepth) - 1;
    const data = (bitDepth === 8 ? Uint8ClampedArray : Uint16Array)
      .from({ length: 32 * 24 * 4 }, (_, i) => (i * 137 + (i % 11) * 47) & max);
    const avif = codec.encode({ data, width: 32, height: 24, bitDepth });
    const colored = withAvifColor(avif, color);
    assert.notEqual(Buffer.from(colored).indexOf(color), -1);
    const decoded = decoder.decode(colored, bitDepth);
    assert.deepEqual([decoded.width, decoded.height], [32, 24]);
    assert.deepEqual([...decoded.data], [...data]);
  }
});

test('uses the JPEG dimensions and preserves the original ICC profile separately from the raster', () => {
  const icc = Buffer.alloc(128);
  icc.writeUInt32BE(icc.length);
  icc.write('RGB ', 16);
  icc.write('acsp', 36);
  const iccSegment = segment(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01'), icc]));
  const withIcc = insertBeforeScan(jpeg, iccSegment);
  const parsed = rasterInput(withIcc, 'image/jpeg');
  assert.deepEqual(parsed.size, [32, 24]);
  assert.deepEqual(Buffer.concat(parsed.parts), jpeg);
  assert.deepEqual(Buffer.from(parsed.color), Buffer.concat([Buffer.from('prof'), icc]));
  assert.throws(() => rasterInput(insertBeforeScan(jpeg, segment(0xe2, Buffer.from('MPF\0'))), 'image/jpeg'));
});

test('reads original TIFF in either byte order and ignores GPS and broken pointers', () => {
  assert.deepEqual(readExif(extractTiff(paddedJpeg, 'image/jpeg')), exif);
  assert.deepEqual(readExif(tiff(false)), exif);
  const invalid = tiff();
  invalid.writeUInt32LE(0xffffffff, 18);
  invalid.writeUInt32LE(0xffffffff, 54);
  const { make, model, orientation, captured_at, iso } = readExif(invalid);
  assert.deepEqual([make, model, orientation, captured_at, iso], [undefined, exif.model, 6, undefined, undefined]);
  assert.deepEqual(readExif(Buffer.alloc(256 * 1024 + 1)), {});
});

test('JPEG with a potential auxiliary image in XMP is rejected', () => {
  for (const marker of ['hdrgm:Version', 'GDepth:Data', 'xmpNote:HasExtendedXMP']) {
    const xmp = segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0<rdf:Description ${marker}="1" />`));
    assert.throws(() => rasterInput(insertBeforeScan(jpeg, xmp), 'image/jpeg'), /Unsupported raster/);
  }
});

test('YUV WebAssembly outputs a verified AVIF containing both native planes and gain metadata', async () => {
  const { encodeDepthAvif, encodeMonochromeAvif, encodeYuvAvif } = await import('../web/yuv-avif.js');
  const wasm = await readFile(new URL('../web/pkg/avif/yuv-avif.wasm', import.meta.url));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(wasm);
  try {
    const primary = Uint8Array.from({ length: 64 * 48 * 3 / 2 }, (_, index) => (index * 17) & 255);
    const map = Uint8Array.from({ length: 32 * 24 }, (_, index) => (index * 9) & 255);
    const metadata = Buffer.alloc(62);
    metadata[5] = 0x40;
    [0, 1, 2, 1, 0, 1, 2, 1, 1, 1, 0, 1, 0, 1].forEach((value, i) => metadata.writeUInt32BE(value, 6 + i * 4));
    const header = new Uint32Array(26);
    const primaryOffset = header.byteLength;
    const mapOffset = primaryOffset + primary.byteLength;
    const metadataOffset = mapOffset + map.byteLength;
    const end = metadataOffset + metadata.byteLength;
    header.set([primaryOffset, primary.byteLength, 64, 48, 2, 1, 6, 1]);
    header.set([mapOffset, map.byteLength, 32, 24, 2, 2, 2, 1], 8);
    header.set([metadataOffset, metadata.byteLength, end, 0, end, 0, 64, 48, 0x00020002, 0x00020001], 16);
    const packet = Buffer.concat([Buffer.from(header.buffer), primary, map, metadata]);
    const output = Buffer.from(await encodeYuvAvif(packet));
    assert.equal(output.toString('ascii', 8, 12), 'avif');
    assert.notEqual(output.indexOf('dimg'), -1);
    assert.notEqual(output.indexOf(metadata), -1);
    await assert.rejects(encodeYuvAvif(packet.subarray(0, -1)), /conversion failed/);
    const depthHeader = new Uint32Array(26);
    depthHeader.set([depthHeader.byteLength, map.byteLength, 32, 24, 2, 2, 2, 1]);
    const depth = Buffer.from(await encodeDepthAvif(Buffer.concat([Buffer.from(depthHeader.buffer), map])));
    assert.equal(depth.toString('ascii', 8, 12), 'avif');
    for (const bitDepth of [8, 10, 12]) {
      const mask = (1 << bitDepth) - 1;
      const data = Uint16Array.from({ length: 16 * 24 * 4 },
        (_, index) => index % 4 === 3 ? mask : (Math.floor(index / 4) * 23) & mask);
      const mono = Buffer.from(await encodeMonochromeAvif({ data, width: 16, height: 24, bitDepth }));
      const config = mono.indexOf('av1C');
      assert.ok(config > 0);
      assert.ok(mono[config + 6] & 0x10, 'AV1 signals monochrome rather than three identical channels');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
