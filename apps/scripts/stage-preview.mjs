// Add the two locally built Whisker clients to a sample Worker's static assets.
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const destination = process.argv[2];
assert.ok(destination, 'Pass the sample Worker asset directory');
for (const [app, route] of [['remio','gallery'], ['catalog','catalog']]) {
  const source = resolve(import.meta.dirname, '..', app, 'gen/web/dist');
  const target = resolve(destination, route);
  await mkdir(target, { recursive:true });
  const html = await readFile(resolve(source, 'index.html'), 'utf8');
  assert.match(html, /from "\/whisker_app.js"/);
  const staged = html.replace('lang="en"', 'lang="ja"')
    .replaceAll('content="/" name="whisker-', 'content="/' + route + '/" name="whisker-')
    .replace('from "/whisker_app.js"', 'from "./whisker_app.js"');
  assert.ok(staged.includes('content="/' + route + '/" name="whisker-asset-base"'));
  await writeFile(resolve(target, 'index.html'), staged);
  for (const name of await readdir(source)) {
    if (/^(whisker_app\.js|whisker_app_bg\.wasm|remio-brand\.webp|photo-\d+\.jpg)$/.test(name)) {
      await copyFile(resolve(source, name), resolve(target, name));
    }
  }
}
