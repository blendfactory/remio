import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { avif, exif, jpegWithExif as original } from '../../tests/fixtures.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const state = await mkdtemp(join(tmpdir(), 'remio-phase0-test-'));
const port = Number(process.env.REMIO_TEST_PORT || 18772);
const base = `http://127.0.0.1:${port}`;
const wrangler = process.env.REMIO_WRANGLER || 'wrangler';
const local = ['--config', 'tests/wrangler.toml', '--local', '--persist-to', state];
const options = { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } };
const issuer = 'https://remio.example.invalid';
const audience = 'remio-local-test';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'local-fixture', alg: 'RS256', use: 'sig' };
const now = () => Math.floor(Date.now() / 1000);
const toPart = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function jwt(sub, claims = {}, header = {}) {
  const signed = [
    toPart({ alg: 'RS256', kid: jwk.kid, typ: 'JWT', ...header }),
    toPart({ iss: issuer, aud: [audience], sub, exp: now() + 3600, nbf: now() - 1, ...claims }),
  ].join('.');
  return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`;
}

function d1(...args) {
  const result = spawnSync(wrangler, ['d1', ...args, ...local], { ...options, stdio: 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, args.join(' '));
}

const api = '/api/photos';
const timings = {};

async function request(path, token, expected, options = {}, label) {
  const headers = new Headers(options.headers);
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
  const start = performance.now();
  const response = await fetch(new URL(path, base), { ...options, headers });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (label) (timings[label] ??= []).push(performance.now() - start);
  assert.ok([expected].flat().includes(response.status), `${options.method || 'GET'} ${new URL(path, base).pathname}: expected ${expected}, got ${response.status} ${bytes}`);
  if (new URL(path, base).pathname.startsWith('/api/')) {
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  return { bytes, status: response.status, headers: response.headers, json: () => JSON.parse(bytes.toString()) };
}

function upload(id, token, expected, { bytes = avif, mime = 'image/avif',
  mode = 'avif-only', title = '雪の山脈.jpg', timing, metadata,
  sha256 = createHash('sha256').update(bytes).digest('hex'),
} = {}) {
  return request(`${api}/${id}`, token, expected, {
    method: 'PUT',
    headers: {
      'Content-Type': mime,
      'X-Remio-Storage-Mode': mode,
      'X-Remio-Title': encodeURIComponent(title),
      'X-Remio-SHA256': sha256,
      ...(metadata === undefined ? {} : { 'X-Remio-Exif': encodeURIComponent(JSON.stringify(metadata)) }),
    },
    body: bytes,
  }, timing);
}

async function verify(owner) {
  const member = jwt('member-sub');
  const [head, payload, signature] = owner.split('.');
  const tampered = [head, payload, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.');
  for (const invalid of [
    null, tampered, jwt('owner-sub', { exp: now() - 1 }),
    jwt('owner-sub', { nbf: now() + 600 }), jwt('owner-sub', { aud: ['other-app'] }),
    jwt('owner-sub', { iss: 'https://other.example.invalid' }),
    jwt('owner-sub', {}, { kid: 'unknown' }), jwt('owner-sub', {}, { alg: 'HS256' }),
  ]) {
    await request(api, invalid, 401);
  }
  assert.deepEqual((await request(api, owner, 200)).json(), { photos: [], more: false, can_delete: true });
  assert.equal((await request(api, member, 200)).json().can_delete, false);
  await request('/photos/photo-29.jpg', null, 404);
  await request(`${api}/00000000-0000-4000-8000-000000000099`, owner, 404);

  const photoId = randomUUID();
  const avifId = randomUUID();
  await upload(photoId, owner, 204, { timing: 'first-avif-put', metadata: exif });
  await upload(photoId, owner, 204, { metadata: { iso: exif.iso, ...exif } });
  await upload(photoId, owner, 409);
  await upload(photoId, owner, 409, { metadata: { ...exif, iso: 640 } });
  await upload(randomUUID(), owner, 400, { metadata: { ...exif, gps: [12, 34] } });
  await upload(randomUUID(), owner, 400, { metadata: { model: 'X'.repeat(600) } });
  await upload(photoId, member, 409, { metadata: exif });
  assert.deepEqual((await request(`${api}/${photoId}/info`, member, 200)).json(),
    { bytes: avif.length, mime: 'image/avif', exif });
  await request(`${api}/${photoId}/info`, jwt('outsider-sub'), 403);
  await request(`${api}/${photoId}`, member, 403, { method: 'DELETE' });
  await upload(photoId, owner, 409, { title: '別名.jpg', metadata: exif });
  await upload(avifId, member, 204, {
    bytes: avif, mime: 'image/avif', mode: 'avif-only', title: 'AVIF の山.jpg', timing: 'avif-put', metadata: exif,
  });
  await upload(randomUUID(), owner, 415, { bytes: original, mime: 'image/jpeg', mode: 'original' });
  await upload(randomUUID(), owner, 415, { mode: 'original' });
  await upload(randomUUID(), owner, 415, { bytes: original, mime: 'image/jpeg' });
  await upload(randomUUID(), owner, 415, { bytes: Buffer.from('not an image') });
  const interrupted = randomUUID();
  const corrupted = Buffer.from(avif);
  corrupted[corrupted.length - 1] ^= 1;
  const sha256 = createHash('sha256').update(avif).digest('hex');
  await upload(interrupted, owner, 500, { bytes: corrupted, sha256, title: '再試行.jpg' });
  await request(`${api}/${interrupted}`, owner, 404);
  await Promise.all([
    upload(interrupted, owner, 204, { title: '再試行.jpg' }),
    upload(interrupted, owner, 204, { title: '再試行.jpg' }),
  ]);
  await request(`${api}/${interrupted}`, owner, 200);

  for (const [id, actor, mime, expected] of [
    [photoId, owner, 'image/avif', avif],
    [avifId, member, 'image/avif', avif],
  ]) {
    const preview = (await request(`${api}/${id}`, actor, 200, {}, 'preview-url')).json();
    const photo = await request(preview.url, actor, 200, {}, 'r2-read');
    assert.equal(photo.headers.get('content-type'), mime);
    assert.deepEqual(photo.bytes, expected);
  }
  const ownerLink = (await request(`${api}/${photoId}`, owner, 200)).json().url;
  await request(ownerLink, member, 403);
  const download = (await request(`${api}/${avifId}?download=true`, owner, 200)).json().url;
  const attachment = await request(download, owner, 200);
  assert.match(attachment.headers.get('content-disposition'), /^attachment;.*%2Eavif$/);
  assert.deepEqual(attachment.bytes, avif);
  await request(download.replace('download=true', 'download=false'), owner, 403);
  const expired = new URL(ownerLink, base);
  expired.searchParams.set('expires', String(now() - 1));
  await request(expired.href, owner, 403);
  const modified = new URL(ownerLink, base);
  modified.searchParams.set('ticket', 'A'.repeat(43));
  await request(modified.href, owner, 403);
  for (const [actor, denied] of [
    [null, 401], [jwt('unregistered-sub'), 403], [jwt('outsider-sub'), 403], [jwt('inactive-sub'), 403],
  ]) {
    await upload(randomUUID(), actor, denied);
    await request(api, actor, denied);
    await request(`${api}/${photoId}`, actor, denied);
    await request(ownerLink, actor, denied);
  }
  const memberLink = (await request(`${api}/${photoId}`, member, 200)).json().url;
  assert.deepEqual((await request(memberLink, member, 200)).bytes, avif);
  for (let i = 0; i < 30; i++) {
    const page = await request(`${api}?q=${encodeURIComponent('山')}`, owner, 200, {}, 'list');
    assert.equal(page.json().photos.length, 2);
    const preview = (await request(`${api}/${photoId}`, owner, 200, {}, 'preview-url')).json();
    await request(preview.url, owner, 200, {}, 'r2-read');
  }
  d1('execute', 'DB', '--command', "UPDATE family_memberships SET status = 'inactive' WHERE user_id = 'test-member'");
  await request(memberLink, member, 403);
  await request(api, member, 403);
  const simultaneous = await Promise.all([
    upload(randomUUID(), owner, [204, 507]),
    upload(randomUUID(), owner, [204, 507]),
  ]);
  assert.deepEqual(simultaneous.map(result => result.status).sort(), [204, 507]);
  await upload(photoId, owner, 204, { metadata: exif });

  d1('execute', 'DB', '--command', "UPDATE r2_daily_operations SET used = CASE operation WHEN 'read' THEN 9999 ELSE 999 END WHERE day = date('now')");
  await request(ownerLink, owner, 200);
  await request(ownerLink, owner, 429);
  await upload(photoId, owner, 429, { metadata: exif }); // The last write was reserved, but its fallback HEAD is blocked.
  d1('execute', 'DB', '--command', "UPDATE r2_daily_operations SET used = 9999 WHERE day = date('now') AND operation = 'read'");
  await upload(photoId, owner, 429, { metadata: exif });
  await request(ownerLink, owner, 200);
  const db = spawnSync(wrangler, ['d1', 'execute', 'DB', '--json', '--command',
    `SELECT id, exif_json FROM photos WHERE id IN ('${photoId}', '${avifId}')`, ...local],
  { ...options, encoding: 'utf8' });
  assert.equal(db.status, 0, db.stderr);
  const rows = JSON.parse(db.stdout)[0].results;
  assert.deepEqual(JSON.parse(rows.find(row => row.id === photoId).exif_json), exif);
  assert.deepEqual(JSON.parse(rows.find(row => row.id === avifId).exif_json), exif);

  const prefix = '10000000-0000-4000-8000-0000000000';
  d1('execute', 'DB', '--command', `WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i < 51)
    INSERT INTO photos(id, family_id, uploader_id, title, mime, bytes, sha256, storage_mode, status, saved_at)
    SELECT '${prefix}' || printf('%02d', i), 'test-family', 'test-owner', 'cursor fixture', 'image/jpeg', 1,
      'fixture', 'original', 'ready', '2025-01-01 00:00:00' FROM n`);
  d1('execute', 'DB', '--command', `UPDATE photos SET exif_json = CASE id
    WHEN '${prefix}00' THEN '{"captured_at":"2025:01:01 08:00:00"}'
    WHEN '${prefix}01' THEN '{"captured_at":"2024:12:31 20:00:00"}'
    WHEN '${prefix}02' THEN '{"iso":320}'
    END WHERE id IN ('${prefix}00', '${prefix}01', '${prefix}02')`);
  const page1 = (await request(`${api}?q=cursor`, owner, 200)).json();
  assert.equal(page1.photos.length, 50);
  assert.equal(page1.more, true);
  assert.deepEqual(page1.photos.slice(0, 2).map(({ id }) => id), [`${prefix}00`, `${prefix}51`]);
  const after = page1.photos.at(-1).id;
  assert.equal(after, `${prefix}03`);
  d1('execute', 'DB', '--command', `INSERT INTO photos(id, family_id, uploader_id, title, mime, bytes, sha256, storage_mode, status, saved_at)
    SELECT '${prefix}52', family_id, uploader_id, title, mime, bytes, sha256, storage_mode, status,
      '2025-01-02 00:00:00' FROM photos WHERE id = '${after}'`);
  const page2 = (await request(`${api}?q=cursor&after=${after}`, owner, 200)).json();
  assert.deepEqual(page2.photos.map(({ id }) => id), [`${prefix}02`, `${prefix}01`]);
  assert.equal(page2.more, false);
  await request(`${api}?q=cursor&after=${after}&offset=50`, owner, 400);
  await request(`${api}/${randomUUID()}`, owner, 404, { method: 'DELETE' });
  await request(`${api}/${photoId}`, jwt('outsider-sub'), 403, { method: 'DELETE' });
  await request(`${api}/${photoId}`, owner, 204, { method: 'DELETE' });
  await request(`${api}/${photoId}`, owner, 204, { method: 'DELETE' });
  await request(`${api}/${photoId}/info`, owner, 404);
  await request(ownerLink, owner, 404);
  await upload(photoId, owner, 409, { metadata: exif });
  const deletion = spawnSync(wrangler, ['d1', 'execute', 'DB', '--json', '--command',
    `SELECT requested_by, completed_at IS NOT NULL AS completed,
       (SELECT count(*) FROM photos WHERE id = '${photoId}') AS retained
     FROM photo_deletions WHERE id = '${photoId}'`, ...local], { ...options, encoding: 'utf8' });
  assert.equal(deletion.status, 0, deletion.stderr);
  assert.deepEqual(JSON.parse(deletion.stdout)[0].results, [{ requested_by: 'test-owner', completed: 1, retained: 0 }]);
  console.log('PASS: private photo info, Boss-only deletion, idempotency, and audit.');
  console.log('PASS: Exif D1 persistence, metadata retry binding, GPS rejection, and capture-ordered cursor pagination.');
  console.log('PASS: JWT, family authorization, private R2, AVIF bytes and rejection of original uploads, ticket scope, revocation, and R2 budgets.');
  for (const [name, samples] of Object.entries(timings)) {
    samples.sort((a, b) => a - b);
    console.log(`${name}: ${samples[Math.floor(samples.length / 2)].toFixed(1)} ms median local response time (n=${samples.length})`);
  }
}

d1('migrations', 'apply', 'DB');
d1('execute', 'DB', '--file', 'tests/fixtures.sql');
const server = spawn(wrangler, [
  'dev', ...local, '--ip', '127.0.0.1', '--port', String(port),
  '--var', `ACCESS_ISSUER:${issuer}`, '--var', `ACCESS_AUDIENCE:${audience}`,
  '--var', `REMIO_STORAGE_LIMIT_BYTES:${avif.length * 4}`,
  '--var', 'REMIO_FAMILY_ID:test-family', '--var', `PREVIEW_SIGNING_KEY:${randomBytes(32).toString('hex')}`,
  '--var', `REMIO_TEST_JWKS:${JSON.stringify({ keys: [jwk] })}`,
], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
server.on('error', error => { console.error(error); });
let serverLog = '';
for (const output of [server.stdout, server.stderr]) {
  output.on('data', chunk => { serverLog = (serverLog + chunk).slice(-12000); });
}
const stop = () => server.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 100) throw Error('Wrangler did not start');
    try {
      if ((await fetch(base + api)).status === 401) break;
    } catch {
      // Wrangler is starting up.
    }
    await delay(100);
  }
  const owner = jwt('owner-sub');
  if (process.argv.includes('--serve')) {
    const headerFile = join(state, 'owner-header.json');
    await writeFile(headerFile, JSON.stringify({ 'Cf-Access-Jwt-Assertion': owner }), { mode: 0o600 });
    console.log(`Fixture Worker at ${base}; browser request header file: ${headerFile}`);
    await new Promise(resolve => server.once('exit', resolve));
  } else {
    await verify(owner);
  }
} catch (error) {
  console.error(serverLog);
  throw error;
} finally {
  stop();
}
