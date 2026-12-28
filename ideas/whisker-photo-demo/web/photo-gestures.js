const minSwipe = 45;
const maxZoom = 4;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function swipeAction(dx, dy) {
  if (Math.abs(dx) >= minSwipe && Math.abs(dx) > 1.5 * Math.abs(dy)) {
    return dx < 0 ? 'next' : 'previous';
  }
  if (dy >= 65 && dy > 1.5 * Math.abs(dx)) return 'close';
}

export function photoZoom(viewport, image, { scale, x, y }) {
  const zoom = clamp(scale, 1, maxZoom);
  const overhang = (content, available) => Math.max(0, (content * zoom - available) / 2);
  const limitX = overhang(image.width, viewport.width);
  const limitY = overhang(image.height, viewport.height);
  return { scale: zoom, x: limitX ? clamp(x, -limitX, limitX) : 0, y: limitY ? clamp(y, -limitY, limitY) : 0 };
}

const point = event => ({ x: event.clientX, y: event.clientY });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function photoGestures(media, frame, { imageBounds, canNavigate, action, zoomChanged }) {
  const fingers = new Map();
  const neutral = { scale: 1, x: 0, y: 0 };
  let zoom = neutral;
  let gesture;
  let tap;
  let animation;
  let drag;

  function zoomTo(next) {
    const image = imageBounds();
    if (!image) return;
    zoom = photoZoom(media.getBoundingClientRect(), image, next);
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
    const rect = media.getBoundingClientRect();
    zoomAt(anchor ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, 2);
  }

  function settle() {
    if (!drag) return;
    const from = frame.style.transform;
    frame.style.transform = '';
    if (frame.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animation?.cancel();
      animation = frame.animate([{ transform: from }, { transform: 'none' }], {
        duration: 150, easing: 'ease-out',
      });
    }
    drag = null;
  }

  function reset() {
    fingers.clear();
    gesture = tap = drag = null;
    animation?.cancel();
    zoom = neutral;
    frame.style.transform = '';
    zoomChanged(false);
  }

  media.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    animation?.cancel();
    const current = point(event);
    fingers.set(event.pointerId, current);
    media.setPointerCapture(event.pointerId);
    if (fingers.size === 1) {
      gesture = { start: current, startZoom: zoom };
    } else if (fingers.size === 2) {
      settle();
      animation?.cancel();
      const [a, b] = fingers.values();
      gesture = { pinch: { distance: Math.max(1, distance(a, b)), midpoint: midpoint(a, b), zoom } };
      tap = null;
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
      const [a, b] = fingers.values();
      const center = midpoint(a, b);
      const origin = gesture.pinch;
      const scale = clamp(origin.zoom.scale * distance(a, b) / origin.distance, 1, maxZoom);
      const rect = media.getBoundingClientRect();
      const x = origin.midpoint.x - rect.left - rect.width / 2;
      const y = origin.midpoint.y - rect.top - rect.height / 2;
      const ratio = scale / origin.zoom.scale;
      zoomTo({
        scale,
        x: x - (x - origin.zoom.x) * ratio + center.x - origin.midpoint.x,
        y: y - (y - origin.zoom.y) * ratio + center.y - origin.midpoint.y,
      });
      return;
    }
    if (!gesture.start || fingers.size !== 1) return;
    const dx = current.x - gesture.start.x;
    const dy = current.y - gesture.start.y;
    if (gesture.startZoom.scale > 1) {
      zoomTo({ scale: zoom.scale, x: gesture.startZoom.x + dx, y: gesture.startZoom.y + dy });
      return;
    }
    if (!gesture.axis && Math.hypot(dx, dy) >= 9) {
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (!gesture.axis || !imageBounds()) return;
    const horizontal = gesture.axis === 'x';
    const x = horizontal ? dx * (canNavigate(dx < 0 ? 'next' : 'previous') ? 1 : .25) : 0;
    const y = horizontal ? 0 : dy * (dy > 0 ? .75 : .2);
    drag = { x, y };
    frame.style.transform = `translate(${x}px, ${y}px)`;
  });

  function finish(event, cancelled) {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size) {
      gesture = null;
      return;
    }
    const active = gesture;
    gesture = null;
    if (!cancelled && active?.start) {
      const end = point(event);
      const dx = end.x - active.start.x;
      const dy = end.y - active.start.y;
      const direction = active.startZoom.scale === 1 ? swipeAction(dx, dy) : undefined;
      if (direction && (direction === 'close' || canNavigate(direction))) {
        tap = null;
        if (direction !== 'close') settle();
        action(direction);
        return;
      }
      if (Math.hypot(dx, dy) < 9 && imageBounds()) {
        if (tap && event.timeStamp - tap.time < 320 && distance(tap, end) < 28) {
          toggleZoom(end);
          tap = null;
        } else {
          tap = { ...end, time: event.timeStamp };
        }
      } else {
        tap = null;
      }
    }
    settle();
  }

  media.addEventListener('pointerup', event => finish(event, false));
  media.addEventListener('pointercancel', event => finish(event, true));
  media.addEventListener('lostpointercapture', event => finish(event, true));
  return { reset, toggleZoom, dragOffset: () => drag ?? { x: 0, y: 0 } };
}
