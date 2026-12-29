const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Keep the native button as the hit target. Only its glass face moves.
export function mountLiquidGlassButton(button) {
  if (button.querySelector(':scope > .liquid-glass-face')) return;

  const face = document.createElement('span');
  face.className = 'liquid-glass-face';
  const content = document.createElement('span');
  content.className = 'liquid-glass-content';
  content.append(...button.childNodes);
  const glow = document.createElement('span');
  glow.className = 'liquid-glass-glow';
  glow.setAttribute('aria-hidden', 'true');
  face.append(glow, content);
  button.append(face);

  let pointer;
  let pressedAt = 0;
  let releaseTimer;

  function paint(bounds, x, y, dx = 0, dy = 0) {
    const { width, height } = bounds;
    if (!width || !height) return;

    // Add a similar amount of growth to both compact icons and wide labels.
    const scale = Math.min(1.28, 1 + 16 / Math.max(width, height));
    const horizontal = clamp(dx / width, -1, 1);
    const vertical = clamp(dy / height, -1, 1);
    const stretch = (Math.abs(horizontal) - Math.abs(vertical)) * .055;
    face.style.setProperty('--glass-scale-x', scale + stretch);
    face.style.setProperty('--glass-scale-y', scale - stretch);
    face.style.setProperty('--glass-shift-x', `${horizontal * 6}px`);
    face.style.setProperty('--glass-shift-y', `${vertical * 6}px`);
    glow.style.setProperty('--glass-light-x', `${clamp((x - bounds.left) / width, 0, 1) * 100}%`);
    glow.style.setProperty('--glass-light-y', `${clamp((y - bounds.top) / height, 0, 1) * 100}%`);
  }

  function press() {
    clearTimeout(releaseTimer);
    pressedAt = performance.now();
    button.setAttribute('data-glass-pressed', '');
  }

  function cancel() {
    clearTimeout(releaseTimer);
    pointer = null;
    button.removeAttribute('data-glass-pressed');
  }

  function release() {
    pointer = null;
    releaseTimer = setTimeout(cancel, Math.max(0, 90 - (performance.now() - pressedAt)));
  }

  const disabled = () => button.matches(':disabled, [aria-disabled="true"]');
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || disabled()) return;
    const { pointerId, clientX, clientY } = event;
    const bounds = button.getBoundingClientRect();
    pointer = { id: pointerId, bounds, x: clientX, y: clientY };
    paint(bounds, clientX, clientY);
    press();
  });
  button.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id) return;
    paint(pointer.bounds, event.clientX, event.clientY, event.clientX - pointer.x, event.clientY - pointer.y);
  });
  button.addEventListener('pointerup', event => {
    if (event.pointerId === pointer?.id) release();
  });
  for (const eventName of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(eventName, event => {
      if (event.pointerId === pointer?.id) cancel();
    });
  }
  button.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && event.pointerId === pointer?.id) cancel();
  });
  button.addEventListener('blur', cancel);
  button.addEventListener('click', event => {
    if (disabled() || event.defaultPrevented) return;
    if (event.isTrusted && event.pointerType === 'touch') navigator.vibrate?.(12);
    if (event.detail !== 0) return;
    const bounds = button.getBoundingClientRect();
    paint(bounds, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    press();
    release();
  }, { capture: true });
}
