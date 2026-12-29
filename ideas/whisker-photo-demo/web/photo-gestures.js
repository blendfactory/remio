const minSwipe = 45;
const maxZoom = 4;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const coverScale = (viewport, image) => Math.max(viewport.width / image.width, viewport.height / image.height);
const zoomLimit = (viewport, image) => Math.max(maxZoom, coverScale(viewport, image));

export function swipeAction(dx, dy) {
  if (Math.abs(dx) >= minSwipe && Math.abs(dx) > 1.5 * Math.abs(dy)) {
    return dx < 0 ? 'next' : 'previous';
  }
  if (dy >= 65 && dy > 1.5 * Math.abs(dx)) return 'close';
}

export function photoZoom(viewport, image, { scale, x, y }, minimum = 1) {
  const zoom = clamp(scale, minimum, zoomLimit(viewport, image));
  const overhang = (content, available) => Math.max(0, (content * zoom - available) / 2);
  const limitX = overhang(image.width, viewport.width);
  const limitY = overhang(image.height, viewport.height);
  return { scale: zoom, x: limitX ? clamp(x, -limitX, limitX) : 0, y: limitY ? clamp(y, -limitY, limitY) : 0 };
}

const point = event => ({ x: event.clientX, y: event.clientY });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function photoGestures(media, frame, {
  track, slideGap, imageBounds, canNavigate, hasNeighbor, action, zoomChanged, swipeProgress, tapPhoto, hideControls,
}) {
  const fingers = new Map();
  const neutral = { scale: 1, x: 0, y: 0 };
  let zoom = neutral;
  let gesture;
  let tap;
  let tapTimer;
  let pinching = false;
  let animation;
  let drag;
  let pageTurn;

  const canAnimate = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const move = (x, y) => `translate3d(${x}px, ${y}px, 0)`;

  function zoomTo(next, minimum) {
    const image = imageBounds();
    if (!image) return;
    zoom = photoZoom(media.getBoundingClientRect(), image, next, minimum);
    frame.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
    zoomChanged(zoom.scale > 1);
  }

  function zoomAt(anchor, scale) {
    const rect = media.getBoundingClientRect();
    const x = anchor.x - rect.left - rect.width / 2;
    const y = anchor.y - rect.top - rect.height / 2;
    const ratio = scale / zoom.scale;
    zoomTo({ scale, x: x - (x - zoom.x) * ratio, y: y - (y - zoom.y) * ratio });
  }

  function toggleZoom(anchor) {
    if (zoom.scale > 1) return zoomTo(neutral);
    const image = imageBounds();
    if (!image) return;
    zoomAt(anchor, Math.max(2, coverScale(media.getBoundingClientRect(), image)));
  }

  function clearTap() {
    clearTimeout(tapTimer);
    tap = null;
  }

  function settlePinch() {
    pinching = false;
    const from = frame.style.transform;
    const undershot = zoom.scale < 1;
    if (undershot) zoomTo(neutral);
    if (undershot && frame.animate && canAnimate()) {
      const bounce = animation = frame.animate([{ transform: from }, { transform: frame.style.transform }], {
        duration: 240, easing: 'cubic-bezier(.2,.75,.25,1)',
      });
      bounce.finished.then(() => {
        if (animation === bounce) hideControls(false);
      }, () => {});
    } else {
      hideControls(false);
    }
  }

  function settle() {
    if (!drag) return;
    const layer = drag.horizontal ? track : frame;
    const from = layer.style.transform;
    layer.style.transform = '';
    if (drag.horizontal) swipeProgress(0, true);
    if (layer.animate && canAnimate()) {
      animation?.cancel();
      animation = layer.animate([{ transform: from }, { transform: 'none' }], {
        duration: 150, easing: 'ease-out',
      });
    }
    drag = null;
  }

  function reset() {
    pageTurn?.cancel();
    pageTurn = null;
    fingers.clear();
    gesture = drag = null;
    pinching = false;
    clearTap();
    animation?.cancel();
    zoom = neutral;
    frame.style.transform = '';
    track.style.transform = '';
    zoomChanged(false);
    hideControls(false);
  }

  media.addEventListener('pointerdown', event => {
    if (pageTurn || event.button !== 0 || event.target.closest('button')) return;
    if (animation?.playState === 'running' && !pinching && !drag) hideControls(false);
    animation?.cancel();
    const current = point(event);
    fingers.set(event.pointerId, current);
    media.setPointerCapture(event.pointerId);
    if (fingers.size === 1) {
      gesture = { start: current, startZoom: zoom, slideWidth: media.clientWidth + slideGap() };
    } else if (fingers.size === 2) {
      settle();
      animation?.cancel();
      const [a, b] = fingers.values();
      gesture = { pinch: { distance: Math.max(1, distance(a, b)), midpoint: midpoint(a, b), zoom } };
      clearTap();
      pinching = Boolean(imageBounds());
      if (pinching) hideControls(true);
    } else {
      gesture = null;
    }
  });

  media.addEventListener('pointermove', event => {
    if (!fingers.has(event.pointerId)) return;
    const current = point(event);
    fingers.set(event.pointerId, current);
    if (!gesture) return;
    if (fingers.size === 2 && gesture.pinch) {
      const image = imageBounds();
      if (!image) return;
      const [a, b] = fingers.values();
      const center = midpoint(a, b);
      const origin = gesture.pinch;
      const rect = media.getBoundingClientRect();
      const relativeScale = origin.zoom.scale * distance(a, b) / origin.distance;
      const scale = relativeScale < 1
        ? 1 - Math.min(.48, (1 - relativeScale) * .65)
        : Math.min(relativeScale, zoomLimit(rect, image));
      const x = origin.midpoint.x - rect.left - rect.width / 2;
      const y = origin.midpoint.y - rect.top - rect.height / 2;
      const ratio = scale / origin.zoom.scale;
      zoomTo({
        scale,
        x: x - (x - origin.zoom.x) * ratio + center.x - origin.midpoint.x,
        y: y - (y - origin.zoom.y) * ratio + center.y - origin.midpoint.y,
      }, .52);
      return;
    }
    if (!gesture.start || fingers.size !== 1) return;
    const dx = current.x - gesture.start.x;
    const dy = current.y - gesture.start.y;
    if (Math.hypot(dx, dy) >= 9) clearTap();
    if (gesture.startZoom.scale > 1) {
      zoomTo({ scale: zoom.scale, x: gesture.startZoom.x + dx, y: gesture.startZoom.y + dy });
      return;
    }
    if (!gesture.axis && Math.hypot(dx, dy) >= 9) {
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (!gesture.axis || (gesture.axis === 'y' && !imageBounds())) return;
    const horizontal = gesture.axis === 'x';
    const width = gesture.slideWidth;
    const x = horizontal ? clamp(dx * (hasNeighbor(dx < 0 ? 'next' : 'previous') ? 1 : .25), -width, width) : 0;
    const y = horizontal ? 0 : dy * (dy > 0 ? .75 : .2);
    drag = { x, y, horizontal, width };
    (horizontal ? track : frame).style.transform = move(x, y);
    if (horizontal) swipeProgress(-x / width);
    else hideControls(y > 0);
  });

  function turnPage(direction) {
    if (!drag?.horizontal || !hasNeighbor(direction) || !track.animate || !canAnimate()) {
      settle();
      action(direction);
      return;
    }
    const left = direction === 'next' ? -1 : 1;
    const destination = move(left * drag.width, 0);
    swipeProgress(-left, true);
    const turn = pageTurn = track.animate([
      { transform: track.style.transform },
      { transform: destination },
    ], { duration: 180, easing: 'cubic-bezier(.2,.7,.25,1)', fill: 'forwards' });
    turn.finished.then(() => {
      if (pageTurn === turn) action(direction);
    }, () => {});
  }

  function interruptSwipe() {
    if (!drag?.horizontal && !pageTurn) return false;
    fingers.clear();
    gesture = null;
    clearTap();
    if (pageTurn) {
      track.style.transform = getComputedStyle(track).transform;
      pageTurn.cancel();
      pageTurn = null;
    }
    settle();
    return true;
  }

  function finish(event, cancelled) {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size) {
      gesture = null;
      return;
    }
    const active = gesture;
    gesture = null;
    if (pinching) {
      settlePinch();
      return;
    }
    if (!cancelled && active?.start) {
      const end = point(event);
      const dx = end.x - active.start.x;
      const dy = end.y - active.start.y;
      const direction = active.startZoom.scale === 1 ? swipeAction(dx, dy) : undefined;
      if (direction && (direction === 'close' || canNavigate(direction))) {
        clearTap();
        if (direction === 'close') action(direction);
        else turnPage(direction);
        return;
      }
      if (Math.hypot(dx, dy) < 9 && imageBounds()) {
        if (tap && event.timeStamp - tap.time < 320 && distance(tap, end) < 28) {
          toggleZoom(end);
          clearTap();
        } else {
          if (tap) tapPhoto();
          clearTap();
          tap = { ...end, time: event.timeStamp };
          tapTimer = setTimeout(() => {
            tap = null;
            tapPhoto();
          }, 320);
        }
      } else {
        clearTap();
      }
    }
    settle();
    hideControls(false);
  }

  media.addEventListener('pointerup', event => finish(event, false));
  media.addEventListener('pointercancel', event => finish(event, true));
  media.addEventListener('lostpointercapture', event => finish(event, true));
  return { reset, interruptSwipe, dragOffset: () => drag ?? { x: 0, y: 0 } };
}
