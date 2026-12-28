import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window = {};
globalThis.HTMLElement = class {};
globalThis.customElements = { define() {} };
const { pinchColumns } = await import('../web/photo-library.js');
const { photoZoom, swipeAction } = await import('../web/photo-gestures.js');

test('pinch changes one density step and stops at the endpoints', () => {
  assert.deepEqual([1, 3, 5, 15].map(columns => pinchColumns(columns, .6)), [3, 5, 15, 15]);
  assert.deepEqual([1, 3, 5, 15].map(columns => pinchColumns(columns, 1.5)), [1, 1, 3, 5]);
  assert.equal(pinchColumns(5, 1.05), undefined);
});

test('clear horizontal and downward swipes navigate or close the detail', () => {
  assert.equal(swipeAction(-50, 8), 'next');
  assert.equal(swipeAction(50, -8), 'previous');
  assert.equal(swipeAction(40, 0), undefined);
  assert.equal(swipeAction(-60, 50), undefined);
  assert.equal(swipeAction(6, 70), 'close');
  assert.equal(swipeAction(5, -100), undefined);
  assert.equal(swipeAction(40, 66), 'close');
  assert.equal(swipeAction(50, 66), undefined);
});

test('zoom clamps the pan to the visible bounds of the enlarged photo', () => {
  const viewport = { width: 400, height: 600 };
  const image = { width: 400, height: 300 };
  assert.deepEqual(photoZoom(viewport, image, { scale: 2, x: 900, y: -700 }),
    { scale: 2, x: 200, y: 0 });
  assert.deepEqual(photoZoom(viewport, image, { scale: 5, x: -100, y: 500 }),
    { scale: 4, x: -100, y: 300 });
  assert.deepEqual(photoZoom(viewport, image, { scale: .5, x: 100, y: 200 }),
    { scale: 1, x: 0, y: 0 });
});
