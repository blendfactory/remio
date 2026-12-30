import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window = {};
globalThis.HTMLElement = class {};
globalThis.customElements = { define() {} };
const { formatBytes } = await import('../web/photo-library.js');

test('photo sizes use compact decimal units without rounding small files to zero', () => {
  for (const [bytes, text] of [
    [0, '0 B'], [507, '507 B'], [999, '999 B'], [1000, '1 KB'],
    [1500, '1.5 KB'], [528809, '529 KB'], [460127, '460 KB'],
    [999999, '1 MB'], [1240000, '1.2 MB'], [1000000000, '1 GB'],
  ]) assert.equal(formatBytes(bytes), text.replace(' ', '\u00a0'));
});
