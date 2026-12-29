import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window = {};
globalThis.HTMLElement = class {};
globalThis.customElements = { define() {} };
const { maxGalleryColumns, pinchColumns } = await import('../web/photo-library.js');
const { photoZoom, swipeAction } = await import('../web/photo-gestures.js');

test('pinch settles to the density closest to the final scale', () => {
  assert.equal(pinchColumns(3, .6), 5);
  assert.equal(pinchColumns(3, .2), 15);
  assert.equal(pinchColumns(15, 5), 3);
  assert.equal(pinchColumns(15, .5), 15);
  assert.equal(pinchColumns(1, 2), 1);
  assert.equal(pinchColumns(5, 1.05), 5);
});

test('denser grids require enough photos to fill half the visible area', () => {
  assert.equal(maxGalleryColumns(0, 400, 800), 3);
  assert.equal(maxGalleryColumns(24, 400, 800), 3);
  assert.equal(maxGalleryColumns(25, 400, 800), 5);
  assert.equal(maxGalleryColumns(224, 400, 800), 5);
  assert.equal(maxGalleryColumns(225, 400, 800), 15);
  assert.equal(maxGalleryColumns(24, 800, 400), 5);
  assert.equal(pinchColumns(3, .2, 3), 3);
  assert.equal(pinchColumns(3, .2, 5), 5);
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

test('a wide photo can fill a portrait viewport beyond the default zoom limit', () => {
  const viewport = { width: 390, height: 844 };
  const image = { width: 390, height: 130 };
  const cover = viewport.height / image.height;
  const zoom = photoZoom(viewport, image, { scale: 10, x: 10000, y: -10000 });
  assert.equal(zoom.scale, cover);
  assert.equal(zoom.x, (image.width * cover - viewport.width) / 2);
  assert.equal(zoom.y, 0);
});
