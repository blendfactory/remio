import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { Worker as Thread } from 'node:worker_threads';
import { exif, hdrJpeg, insertBeforeScan, jpeg, paddedJpeg, segment } from './fixtures.mjs';

test('client defaults to smaller lossless AVIF, keeps Exif across conversion and retry, and respects original selection', async () => {
  let workers = 0;
  globalThis.window = globalThis;
  globalThis.Worker = class {
    constructor(url) {
      workers++;
      // Load the same browser worker and translate its event API to a local Node worker.
      this.thread = new Thread(`
        const { parentPort } = require('node:worker_threads');
        const { spawnSync } = require('node:child_process');
        const { readFile } = require('node:fs/promises');
        const fetchHttp = fetch;
        globalThis.fetch = async (url, ...args) => String(url).startsWith('file:')
          ? new Response(await readFile(new URL(url)), { headers: { 'content-type': 'application/wasm' } })
          : fetchHttp(url, ...args);
        globalThis.self = { postMessage: data => parentPort.postMessage(data) };
        globalThis.ImageData = class {
          constructor(data, width, height) { Object.assign(this, { data, width, height }); }
        };
        globalThis.createImageBitmap = async blob => {
          const input = Buffer.from(await blob.arrayBuffer());
          const run = output => {
            const result = spawnSync('magick', ['-', '-auto-orient', '-depth', '8', output], { input, maxBuffer: 32 * 1024 * 1024 });
            if (result.status !== 0) throw new Error(result.stderr?.toString());
            return result.stdout;
          };
          const [width, height] = run('info:').toString().match(/(\\d+)x(\\d+)/).slice(1).map(Number);
          return { width, height, data: run('rgba:-'), close() {} };
        };
        globalThis.OffscreenCanvas = class {
          getContext() {
            let bitmap;
            return {
              drawImage(image, x, y, width, height) {
                if (image.width === width && image.height === height) {
                  bitmap = image;
                  return;
                }
                const result = spawnSync('magick', [
                  '-size', image.width + 'x' + image.height, '-depth', '8', 'rgba:-',
                  '-resize', width + 'x' + height + '!', '-depth', '8', 'rgba:-',
                ], { input: image.data, maxBuffer: 32 * 1024 * 1024 });
                if (result.status !== 0) throw new Error(result.stderr?.toString());
                bitmap = { width, height, data: result.stdout };
              },
              getImageData() { return bitmap; },
            };
          }
        };
        import(${JSON.stringify(url.href)}).then(() => {
          parentPort.on('message', data => self.onmessage({ data }));
        });
      `, { eval: true });
      this.thread.on('message', data => this.onmessage({ data }));
      this.thread.on('error', error => this.onerror(error));
    }
    postMessage(data) { this.thread.postMessage(data); }
    terminate() { return this.thread.terminate(); }
  };
  const requests = [];
  globalThis.fetch = async (path, { method, headers, body }) => {
    requests.push({ path, method, headers, bytes: Buffer.from(await body.arrayBuffer()) });
    return new Response(null, { status: requests.length === 1 ? 503 : 204 });
  };
  await import('../web/photo-upload.js');
  const jpegWithXmp = insertBeforeScan(paddedJpeg, segment(0xe1,
    Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><dc:description>Photo</dc:description></x:xmpmeta>')));
  const withMetadata = new Blob([jpegWithXmp], { type: 'image/jpeg' });
  const uploadPhases = [];
  const onUploading = () => uploadPhases.push(requests.length);
  await assert.rejects(window.remioSavePhoto('first', 'fixture.jpg', withMetadata, false, onUploading));
  const result = JSON.parse(await window.remioSavePhoto('first', 'fixture.jpg', withMetadata, false, onUploading));
  assert.deepEqual(uploadPhases, [0, 1]);
  assert.ok(result.bytes < paddedJpeg.length);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[1].path, '/api/photos/first');
  assert.equal(requests[1].method, 'PUT');
  assert.equal(requests[1].headers['Content-Type'], 'image/avif');
  assert.equal(requests[1].headers['X-Remio-Storage-Mode'], 'avif-only');
  assert.deepEqual(JSON.parse(decodeURIComponent(requests[1].headers['X-Remio-Exif'])), exif);
  assert.equal(requests[1].bytes.length, result.bytes);

  const small = new Blob([jpeg], { type: 'image/jpeg' });
  assert.match(JSON.parse(await window.remioSavePhoto('second', 'small.jpg', small, false)).original_required, /小さくなりません/);
  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(await window.remioSavePhoto('second', 'small.jpg', small, true)).bytes, jpeg.length);
  assert.deepEqual(requests[2].bytes, jpeg);

  await window.remioSavePhoto('third', 'original.jpg', withMetadata, true);
  assert.equal(requests[3].headers['X-Remio-Storage-Mode'], 'original');
  assert.deepEqual(JSON.parse(decodeURIComponent(requests[3].headers['X-Remio-Exif'])), exif);
  assert.deepEqual(requests[3].bytes, jpegWithXmp);
  // A synthetic HEIC with a padding box exercises HEIC's actual Rust decoder
  // and guarantees room for an AVIF without relying on a particular ratio.
  const heic = spawnSync('magick', ['jpeg:-', '-strip', 'heic:-'], { input: jpeg });
  assert.equal(heic.status, 0, heic.stderr?.toString());
  const padding = Buffer.alloc(8192);
  padding.writeUInt32BE(padding.length);
  padding.write('free', 4);
  const heif = new Blob([heic.stdout, padding], { type: 'image/heic' });
  const converted = JSON.parse(await window.remioSavePhoto('fourth', 'fixture.heic', heif, false));
  assert.ok(converted.bytes < heif.size, JSON.stringify(converted));
  assert.equal(requests[4].headers['Content-Type'], 'image/avif');
  assert.equal(requests[4].headers['X-Remio-Storage-Mode'], 'avif-only');
  const hdr = new Blob([hdrJpeg()], { type: 'image/jpeg' });
  const hdrResult = JSON.parse(await window.remioSavePhoto('fifth', 'hdr.jpeg', hdr, false));
  assert.ok(hdrResult.bytes < hdr.size, JSON.stringify(hdrResult));
  assert.equal(requests[5].headers['Content-Type'], 'image/avif');
  assert.notEqual(requests[5].bytes.indexOf(Buffer.from('tmap')), -1);
  assert.notEqual(requests[5].bytes.indexOf(Buffer.from('dimg')), -1);

  const resizedJpeg = spawnSync('magick', ['-size', '1200x1600', 'gradient:', 'jpeg:-']);
  assert.equal(resizedJpeg.status, 0, resizedJpeg.stderr?.toString());
  const portrait = new Blob([insertBeforeScan(resizedJpeg.stdout, segment(0xfe, Buffer.alloc(32 * 1024)))], { type: 'image/jpeg' });
  const portraitResult = JSON.parse(await window.remioSavePhoto('sixth', 'portrait.jpg', portrait, false));
  assert.ok(portraitResult.bytes < portrait.size, JSON.stringify(portraitResult));
  const dimensions = requests[6].bytes.indexOf('ispe');
  assert.ok(dimensions > 0);
  assert.equal(requests[6].bytes.readUInt32BE(dimensions + 8), 768);
  assert.equal(requests[6].bytes.readUInt32BE(dimensions + 12), 1024);
  assert.equal(workers, 5);
});
