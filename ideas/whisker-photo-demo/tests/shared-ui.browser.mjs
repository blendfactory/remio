import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve, extname } from 'node:path';
import { paddedJpeg, jpeg } from './fixtures.mjs';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

import { checkGallery } from './gallery-checks.mjs';
const app = process.env.REMIO_WEB_ROOT || resolve(import.meta.dirname, '../web');
const prefix = '夏休みの家族旅行_海辺の散歩_📷_';
const filenames = [prefix + '0042.jpg', prefix + '0043.jpg', 'keep.jpg'];
const uploads = [];
const deletes = [];
const photos = Array.from({length:30}, (_, i) => String(i + 1)).map((id, i) => ({ id, title: `Photo ${i + 1}`, mime: 'image/jpeg' }));
const styles = Promise.withResolvers();
const previews = Promise.withResolvers();
const server = createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');
  if (pathname.endsWith('.css')) await styles.promise;
  if (pathname === '/fixture.jpg') await previews.promise;
  const json = payload => {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(payload));
  };
  if (pathname === '/api/photos') {
    const after = searchParams.get('after');
    const start = after ? photos.findIndex(photo => photo.id === after) + 1 : 0;
    const query = searchParams.get('q');
    const matches = query === 'few' ? photos.slice(0, 4) : query === 'none' ? [] : photos.slice(start);
    return json({ photos: matches, more: false, can_delete: true });
  }
  if (pathname.startsWith('/api/photos/')) {
    if (pathname.endsWith('/info')) return json({ title: 'Linked photo ' + pathname.split('/')[3], bytes: jpeg.length, mime: 'image/jpeg', exif: { make: 'Fixture camera', iso: 320 } });
    if (request.method === 'DELETE') {
      const id = pathname.split('/').at(-1);
      deletes.push(id);
      photos.splice(photos.findIndex(photo => photo.id === id), 1);
      return response.writeHead(204).end();
    }
    if (request.method === 'PUT') {
      let bytes = 0;
      for await (const part of request) bytes += part.length;
      uploads.push({ bytes, title: decodeURIComponent(request.headers['x-remio-title']), type: request.headers['content-type'], mode: request.headers['x-remio-storage-mode'] });
      await delay(180);
      return response.writeHead(204).end();
    }
    return json({ url: '/fixture.jpg' });
  }
  if (pathname === '/fixture.jpg' || pathname === '/padded.jpg') {
    response.setHeader('Content-Type', 'image/jpeg');
    return response.end(pathname === '/fixture.jpg' ? jpeg : paddedJpeg);
  }
  const file = resolve(app, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
  if (file.startsWith(app + '/')) {
    try {
      const type = { '.webp': 'image/webp', '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.wasm': 'application/wasm' }[extname(file)];
      if (type) response.setHeader('Content-Type', type);
      return response.end(await readFile(file));
    } catch {}
  }
  response.writeHead(404).end();
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const profile = await mkdtemp(resolve(tmpdir(), 'remio-gallery-chrome-'));
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run',
  '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let buffer = '';
let sequence = 0;
const pending = new Map();
chrome.stdio[4].on('data', chunk => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    const waiter = pending.get(message.id);
    if (waiter) { pending.delete(message.id); waiter(message); }
  }
});
function send(method, params, sessionId) {
  const id = ++sequence;
  return Promise.race([
    new Promise((resolve, reject) => {
      pending.set(id, reply => reply.error ? reject(new Error(reply.error.message)) : resolve(reply.result));
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    }),
    delay(10000, undefined, { ref: false }).then(() => { throw new Error(`Timed out: ${method}`); }),
  ]);
}

try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);
  const evalJS = async expression => {
    const checked = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (checked.exceptionDetails) throw new Error(checked.exceptionDetails.exception?.description || checked.exceptionDetails.text);
    return checked.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 55; i++) {
      if (await evalJS(expression)) return;
      await delay(100);
    }
    throw new Error('Condition did not arrive: ' + expression);
  };
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const root = "document.getElementById('photo-library').shadowRoot";
  const panel = "document.getElementById('shared-panel')";
  const byId = id => `${root}.getElementById('${id}')`;
  const click = id => evalJS(byId(id) + '.click()');
  const tap = async (x, y) => {
    for (const type of ['touchStart', 'touchEnd']) {
      await command('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{x,y}] });
    }
    await delay(300);
  };
  if (!process.env.REMIO_ORIGINAL_ONLY) {
    await command('Page.navigate', {url: origin + '/'});
    await waitFor("document.getElementById('photo-library')?.shadowRoot?.querySelector('#select-mode')");
    assert.equal(await evalJS(`getComputedStyle(${root}.host).display`), 'none');
    await waitFor("document.getElementById('library-startup')?.hidden === false");
    await evalJS(`(() => {
      const overlay = document.getElementById('library-startup');
      const hop = overlay.querySelector('.family-member').getAnimations()[0];
      window.startupTiming = {};
      const watch = () => {
        const fade = overlay.getAnimations()[0];
        if (fade && fade.startTime !== null) {
          window.startupTiming.visible = fade.startTime - hop.startTime;
          window.startupTiming.fade = fade.effect.getTiming().duration;
        }
        if (overlay.isConnected) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    })()`);
    styles.resolve();
    const tile = `${root}.querySelector('.tile')`;
    await waitFor(`${tile}?.hasAttribute('aria-busy')`);
    const rect = element => evalJS(`${element}.getBoundingClientRect().toJSON()`);
    const before = await rect(tile);
    assert.equal((await rect(byId('select-mode'))).width, 64);
    assert.equal((await rect(byId('pick'))).width, 48);
    assert.equal((await rect(`${root}.querySelector('.library-logo')`)).width, 148);
    assert.equal(await evalJS(`getComputedStyle(${tile}.querySelector('span')).display`), 'none');
    assert.equal(await evalJS(`${tile}.getAttribute('aria-label')`), 'Photo 1');
    assert.equal(await evalJS(`${tile}.title`), '');
    await waitFor("!document.getElementById('library-startup')");
    assert.ok(await evalJS('window.startupTiming.visible >= 850'));
    assert.equal(await evalJS('window.startupTiming.fade'), 240);
    assert.ok(await evalJS(`!${root}.host.inert`));
    previews.resolve();
    await waitFor(`${tile}.querySelector('canvas') && !${tile}.hasAttribute('aria-busy')`);
    assert.deepEqual(await rect(tile), before);
    const outline = () => evalJS(`getComputedStyle(${tile}).outlineStyle`);
    await tap(50,125);
    await waitFor(`!${byId('photo-detail')}.hidden`);
    await tap(32,30);
    await waitFor(`${byId('photo-detail')}.hidden && !${root}.querySelector('.hero')`);
    assert.equal(await outline(), 'none');
    await command('Emulation.setTouchEmulationEnabled', {enabled:false});
    await command('Emulation.setDeviceMetricsOverride', {width:1024,height:768,deviceScaleFactor:1,mobile:false});
    await evalJS(`${byId('select-mode')}.focus()`);
    for (const type of ['keyDown','keyUp']) await command('Input.dispatchKeyEvent', {type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    assert.ok(await evalJS(`${root}.activeElement === ${tile}`));
    assert.equal(await outline(), 'solid');
    await command('Input.dispatchMouseEvent', {type:'mousePressed',x:80,y:140,button:'left',clickCount:1});
    assert.equal(await outline(), 'none');
    await command('Input.dispatchMouseEvent', {type:'mouseReleased',x:80,y:140,button:'left',clickCount:1});
    await command('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:5});
    console.log('PASS: delayed styles, stable skeletons and keyboard-only photo outlines');
  }
  styles.resolve();
  previews.resolve();
  await checkGallery({command, evalJS, waitFor, tap, origin});
  if (!process.env.REMIO_ORIGINAL_ONLY) {
    await command('Page.navigate', { url: origin + '/?shared-ui' });
    await waitFor(`Boolean(document.getElementById('photo-library')?.shadowRoot?.querySelector('.tile canvas'))`);
    await tap(296, 808);
    await waitFor("document.getElementById('whisker-root').shadowRoot.activeElement?.tagName === 'INPUT'");
    await command('Input.insertText', {text: 'few'});
    await tap(331, 800);
    await waitFor(`${root}.querySelectorAll('.tile').length === 4`);
    await tap(296, 808);
    await waitFor(`${panel}.open`);
    await tap(340, 740);
    await waitFor(`!${panel}.open`);
    assert.equal(await evalJS(`${root}.querySelectorAll('.tile').length`), 4);

    await evalJS(`(async () => {
      const input = document.getElementById('photo-file');
      const data = new DataTransfer();
      const padded = await (await fetch('/padded.jpg')).blob();
      const small = await (await fetch('/fixture.jpg')).blob();
      const names = ${JSON.stringify(filenames)};
      for (const [index, blob] of [padded, padded, small].entries()) {
        const name = names[index];
        data.items.add(new File([blob], name, {type:'image/jpeg'}));
      }
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
    })()`);
    await waitFor(`${panel}.open && ${byId('save')}.textContent === '3件をアップロード'`);
    assert.equal(uploads.length, 0);
    await tap(180, 808);
    await waitFor(`${byId('upload-notice')}.textContent.includes('3件中3件')`);
    assert.equal(uploads.length, 3);
    // Truncation must only affect the label, never the stored filename.
    assert.deepEqual(uploads.map(upload => upload.title).sort(), [...filenames].sort());
    assert.ok(uploads.every(upload => upload.mode === 'avif-only' && upload.bytes > 0));
    await tap(145, 130);
    await waitFor(`!${panel}.open`);
    await tap(55, 120);
    await waitFor(`!${byId('photo-detail')}.hidden`);
    const title = await evalJS(`${byId('photo-title')}.textContent`);
    const confirm = async () => {
      await click('detail-menu-toggle');
      await click('delete');
      await waitFor(`${panel}.open && ${panel}.dataset.panel === 'delete'`);
      await delay(200);
    };
    await confirm();
    await tap(217, 455);
    await waitFor(`!${panel}.open`);
    assert.deepEqual(deletes, []);
    await confirm();
    await tap(308, 454);
    await waitFor(`${byId('photo-detail')}.hidden && !${panel}.open`);
    assert.deepEqual(deletes, [title.replace('Photo ', '')]);
    console.log('PASS: shared search, glass dismissal, AVIF batch upload, delete cancellation and confirmation');
  }
} finally {
  styles.resolve();
  previews.resolve();
  chrome.kill();
  server.close();
  await rm(profile, {recursive: true, force: true, maxRetries: 3});
}
