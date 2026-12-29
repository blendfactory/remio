import { previewPhoto } from './photo-upload.js';
import { photoGestures } from './photo-gestures.js';

const steps = [1, 3, 5, 15];
const raw = 'image/x-adobe-dng';
const kilobytes = new Intl.NumberFormat('ja', { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 });

export function pinchColumns(columns, ratio) {
  if (Math.abs(Math.log(ratio)) < .12) return columns;
  const target = columns / ratio;
  return steps.reduce((nearest, step) =>
    Math.abs(Math.log(step / target)) < Math.abs(Math.log(nearest / target)) ? step : nearest, columns);
}

function snapshot(source, maxSize) {
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function showImage(image, url) {
  return new Promise((resolve, reject) => {
    const done = (callback, value) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      callback(value);
    };
    const timer = setTimeout(() => {
      image.removeAttribute('src');
      done(reject, new Error('画像の読み込みがタイムアウトしました。'));
    }, 20_000);
    image.onload = () => done(resolve);
    image.onerror = () => done(reject, new Error('この画像を表示できません。「ファイルを開く」で取得できます。'));
    image.src = url;
  });
}

function distance(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

class PhotoLibrary extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <link rel="stylesheet" href="${new URL('./photo-library.css', import.meta.url)}">
      <div class="library-scroll">
        <header class="library-header">
          <h1>Remio</h1>
          <div class="library-actions">
            <button id="search-toggle" class="icon" type="button" aria-label="検索" aria-controls="search-form" aria-expanded="false">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>
            </button>
            <details class="display-options">
              <summary class="icon" aria-label="表示設定">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>
              </summary>
              <div id="density" role="group" aria-label="一覧の列数"></div>
            </details>
            <button id="pick" class="icon primary" type="button" aria-label="写真を追加">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
          <form id="search-form" role="search" hidden>
            <input type="search" aria-label="写真名で検索" placeholder="写真名で検索" maxlength="120">
            <button type="submit">検索</button>
          </form>
        </header>
        <main>
          <div class="grid"></div>
          <p id="notice" class="status" role="status"></p>
          <button id="more" type="button" hidden>もっと見る</button>
        </main>
      </div>
      <dialog id="upload-sheet" aria-labelledby="upload-title">
        <header class="sheet-header">
          <h2 id="upload-title">写真を追加</h2>
          <button id="close-upload" class="icon" type="button" aria-label="追加画面を閉じる" autofocus>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </header>
        <div class="sheet-content">
          <ul class="queue" aria-label="選択した写真"></ul>
        </div>
        <footer class="sheet-footer">
          <p id="upload-notice" class="status" role="status"></p>
          <progress id="upload-progress" aria-label="処理の進捗" hidden></progress>
          <div class="sheet-actions">
            <button id="pick-more" type="button">写真を追加</button>
            <button id="save" class="primary" type="button" hidden>アップロード</button>
          </div>
        </footer>
      </dialog>
      <dialog id="photo-detail" aria-labelledby="photo-title">
        <header class="toolbar">
          <h2 id="photo-title" aria-live="polite"></h2>
          <button id="close" type="button" autofocus>閉じる</button>
        </header>
        <div class="media">
          <div class="photo-frame"></div>
          <div class="media-feedback">
            <p id="media-notice" role="status"></p>
            <button id="retry-image" type="button" hidden>画像を再試行</button>
          </div>
        </div>
        <div class="toolbar photo-controls">
          <button id="previous" type="button" aria-label="前の写真">前へ</button>
          <button id="zoom" type="button" aria-pressed="false" disabled>拡大</button>
          <button id="download" type="button">ファイルを開く</button>
          <button id="next" type="button" aria-label="次の写真">次へ</button>
        </div>
        <p id="detail-notice" class="status" role="status"></p>
        <p id="download-notice" role="status"></p>
      </dialog>`;
    this.scroller = root.querySelector('.library-scroll');
    this.grid = root.querySelector('.grid');
    this.dialog = this.get('photo-detail');
    this.sheet = this.get('upload-sheet');
    this.media = root.querySelector('.media');
    this.frame = root.querySelector('.photo-frame');
    this.gestures = photoGestures(this.media, this.frame, {
      imageBounds: () => this.detailBounds(this.frame.firstElementChild),
      canNavigate: direction => this.canNavigate(direction),
      action: direction => direction === 'close' ? this.action('close') : this.navigate(direction),
      zoomChanged: enlarged => {
        const zoom = this.get('zoom');
        zoom.setAttribute('aria-pressed', String(enlarged));
        zoom.textContent = enlarged ? '縮小' : '拡大';
      },
    });
    this.tiles = new Map();
    this.queueRows = new Map();
    this.visible = new Set();
    this.inflight = 0;
    this.imageRequest = 0;
    this.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.visible.add(entry.target);
        else this.visible.delete(entry.target);
      }
      this.fillTiles();
    }, { rootMargin: '100px' });
    const form = this.get('search-form');
    const search = form.querySelector('input');
    const searchToggle = this.get('search-toggle');
    const setSearchOpen = open => {
      form.hidden = !open;
      searchToggle.setAttribute('aria-expanded', String(open));
      if (open) search.focus();
    };
    searchToggle.onclick = () => setSearchOpen(form.hidden);
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.action('search', search.value);
      setSearchOpen(false);
      searchToggle.focus({ preventScroll: true });
    });
    form.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      setSearchOpen(false);
      searchToggle.focus();
    });
    search.addEventListener('input', () => {
      if (!search.value) this.action('search', '');
    });
    const pickFiles = () => document.getElementById('photo-file').click();
    this.get('pick').onclick = () => {
      if (this.state?.uploads.some(entry => entry.status !== 'saved')) this.openSheet();
      else pickFiles();
    };
    this.get('pick-more').onclick = pickFiles;
    this.get('close-upload').onclick = () => this.sheet.close();
    this.get('save').onclick = () => this.action('save');
    this.get('zoom').onclick = () => this.gestures.toggleZoom();
    const more = this.get('more');
    more.onclick = () => this.action(this.state.failed ? 'retry' : 'more');
    this.paginationObserver = new IntersectionObserver(([entry]) => {
      this.nearEnd = entry.isIntersecting;
      this.loadNearEnd();
    }, { root: this.scroller, rootMargin: '120px' });
    this.paginationObserver.observe(more);
    this.get('close').onclick = () => this.action('close');
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.action('close');
    });
    this.dialog.addEventListener('keydown', event => {
      const direction = { ArrowLeft: 'previous', ArrowRight: 'next' }[event.key];
      if (direction && !event.altKey && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        this.navigate(direction);
      }
    });
    for (const direction of ['previous', 'next']) {
      this.get(direction).onclick = () => this.navigate(direction);
    }
    this.get('download').onclick = () => this.download();
    this.get('retry-image').onclick = () => this.showDetail(this.photo);
    for (const columns of steps) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${columns}列`;
      button.onclick = () => {
        const menu = this.get('density').parentElement;
        menu.open = false;
        menu.querySelector('summary').focus({ preventScroll: true });
        this.action('columns', String(columns));
      };
      this.get('density').append(button);
    }
    this.installGridPinch();
  }

  get(id) { return this.shadowRoot.getElementById(id); }

  render(state) {
    const reset = this.state?.revision !== state.revision;
    this.state = state;
    if (reset) {
      this.observer.disconnect();
      this.autoRequested = 0;
      this.nearEnd = false;
      this.visible.clear();
      this.tiles.clear();
      this.grid.replaceChildren();
      this.grid.style.removeProperty('--leading-column');
      this.scroller.scrollTop = 0;
    }
    this.get('notice').textContent = state.notice || (!state.loading && !state.page.photos.length ? '写真がありません' : '');
    this.get('more').hidden = !state.page.more && !state.failed;
    this.get('more').textContent = state.failed ? '一覧を再試行' : 'もっと見る';
    this.get('more').setAttribute('aria-disabled', String(state.loading));
    this.setColumns(state.columns);
    for (const photo of state.page.photos) {
      if (!this.tiles.has(photo.id)) this.addTile(photo);
    }
    this.renderQueue(state);
    if (state.upload_selection !== this.uploadSelection) {
      this.uploadSelection = state.upload_selection;
      if (state.uploads.length) this.openSheet();
    }
    const photo = state.page.photos[state.selected];
    this.get('previous').setAttribute('aria-disabled', String(!photo || state.selected === 0));
    this.get('next').setAttribute('aria-disabled', String(!photo ||
      (state.selected === state.page.photos.length - 1 && (!state.page.more || state.loading))));
    const atEnd = photo && state.selected === state.page.photos.length - 1;
    this.get('detail-notice').textContent = atEnd && (state.loading || state.failed) ? state.notice : '';
    if (photo?.id !== this.photo?.id) this.showDetail(photo);
    this.loadNearEnd();
  }

  loadNearEnd() {
    if (this.autoLoadingScheduled || !this.nearEnd) return;
    this.autoLoadingScheduled = true;
    // Render callbacks may run while Whisker is applying a DOM update.
    queueMicrotask(() => {
      this.autoLoadingScheduled = false;
      const state = this.state;
      if (this.gridPinching || !this.nearEnd || !state?.page.more || state.selected != null || state.loading || state.failed) return;
      const count = state.page.photos.length;
      if (count === this.autoRequested) return;
      this.autoRequested = count;
      this.action('more');
    });
  }

  setColumns(columns) {
    if (this.columns === columns) return;
    this.columns = columns;
    this.grid.style.removeProperty('--leading-column');
    this.grid.style.setProperty('--columns', columns);
    this.grid.toggleAttribute('data-dense', columns === 15);
    [...this.get('density').children].forEach((button, i) => button.setAttribute('aria-pressed', String(steps[i] === columns)));
  }

  settleGrid({ anchor, columns, centered }) {
    const viewport = this.scroller.getBoundingClientRect();
    const visible = [...this.tiles.values()].flatMap(tile => {
      const bounds = tile.getBoundingClientRect();
      return bounds.bottom > viewport.top && bounds.top < viewport.bottom &&
        bounds.right > viewport.left && bounds.left < viewport.right ? [[tile, bounds]] : [];
    });
    this.grid.style.transform = '';
    this.grid.style.transformOrigin = '';
    this.setColumns(columns);
    if (centered && anchor?.isConnected) {
      // Shift the first row so the target lands in the center column.
      const index = [...this.grid.children].indexOf(anchor);
      if (this.grid.children.length >= columns) {
        const offset = (Math.floor(columns / 2) - index % columns + columns) % columns;
        this.grid.style.setProperty('--leading-column', offset + 1);
      }
      const bounds = anchor.getBoundingClientRect();
      const header = this.shadowRoot.querySelector('.library-header').getBoundingClientRect();
      const centerY = (header.bottom + viewport.bottom) / 2;
      this.scroller.scrollTop += bounds.top + bounds.height / 2 - centerY;
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.gridAnimations = visible.map(([tile, before]) => {
      const after = tile.getBoundingClientRect();
      if (!after.width) return;
      const ratio = before.width / after.width;
      return tile.animate([
        { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${ratio})` },
        { transform: 'none' },
      ], { duration: 220, easing: 'cubic-bezier(.2,.7,.25,1)' });
    }).filter(Boolean);
  }

  openSheet() {
    if (!this.sheet.open) this.sheet.showModal();
  }

  renderQueue(state) {
    const queue = this.shadowRoot.querySelector('.queue');
    const ids = new Set(state.uploads.map(entry => entry.id));
    for (const [id, row] of this.queueRows) {
      if (!ids.has(id)) { row.li.remove(); this.queueRows.delete(id); }
    }
    let ready = 0;
    let failed = 0;
    const converting = state.uploads.some(entry => entry.status === 'queued' || entry.status === 'preparing');
    for (const entry of state.uploads) {
      let row = this.queueRows.get(entry.id);
      if (!row) {
        const li = document.createElement('li');
        li.innerHTML = `
          <div class="queue-image"><img alt="" hidden></div>
          <div class="queue-info"><strong></strong><p class="entry-notice"></p></div>
          <button class="icon remove" type="button">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
          </button>`;
        const notice = li.querySelector('.entry-notice');
        const image = li.querySelector('img');
        const remove = li.querySelector('.remove');
        li.querySelector('strong').textContent = entry.title;
        remove.setAttribute('aria-label', `${entry.title}を取り除く`);
        remove.onclick = () => {
          this.action('remove', entry.id);
          this.get('pick-more').focus();
        };
        queue.append(li);
        row = { li, notice, image, remove };
        this.queueRows.set(entry.id, row);
      }
      row.notice.dataset.status = entry.status;
      row.notice.textContent = entry.notice || (entry.preview
        ? `変換済み · ${kilobytes.format(entry.preview.bytes / 1000)}`
        : '変換待ち');
      if (entry.preview && row.image.hidden) {
        row.image.src = entry.preview.preview_url;
        row.image.hidden = false;
      }
      row.remove.disabled = state.busy;
      ready += Number(entry.status === 'ready');
      failed += Number(entry.status === 'failed');
    }
    this.get('pick-more').disabled = state.busy;
    const save = this.get('save');
    save.hidden = !(ready || failed || state.busy);
    save.disabled = state.busy;
    save.textContent = state.busy ? converting ? '変換中…' : 'アップロード中…'
      : failed && !ready ? `${failed}件を再試行` : `${ready + failed}件をアップロード`;
    const progress = this.get('upload-progress');
    progress.hidden = !state.upload_progress;
    if (state.upload_progress) {
      progress.max = state.upload_progress.total;
      progress.value = state.upload_progress.completed;
    }
    this.get('upload-notice').textContent = state.upload_notice;
  }

  addTile(photo) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.title = photo.title;
    tile.setAttribute('aria-label', photo.title);
    const title = document.createElement('span');
    title.textContent = photo.title;
    tile.append(title);
    tile.onclick = () => {
      if (performance.now() >= (this.ignoreClicksUntil || 0)) this.action('select', photo.id);
    };
    tile.photo = photo;
    this.grid.append(tile);
    this.tiles.set(photo.id, tile);
    if (photo.mime !== raw) this.observer.observe(tile);
  }

  fillTiles() {
    while (this.inflight < 3 && this.visible.size) {
      const [tile] = this.visible;
      this.visible.delete(tile);
      this.observer.unobserve(tile);
      if (!tile.isConnected) continue;
      this.inflight++;
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      previewPhoto(tile.photo.id, false).then(url => {
        if (tile.isConnected) return showImage(image, url);
      }).then(() => {
        if (tile.isConnected) tile.append(snapshot(image, 320));
      }).catch(() => {
        // The accessible filename remains actionable when a preview is unavailable.
      }).finally(() => {
        this.inflight--;
        this.fillTiles();
      });
    }
  }

  canNavigate(direction) {
    return this.get(direction).getAttribute('aria-disabled') === 'false';
  }

  navigate(direction) {
    if (this.canNavigate(direction)) this.action(direction);
  }

  async download() {
    const photo = this.photo;
    if (!photo || this.downloading === photo) return;
    this.downloading = photo;
    this.get('download-notice').textContent = '';
    try {
      const url = await previewPhoto(photo.id, true);
      if (this.photo === photo) location.assign(url);
    } catch (error) {
      if (this.photo === photo) this.get('download-notice').textContent = error.message;
    } finally {
      if (this.downloading === photo) this.downloading = null;
    }
  }

  async showDetail(photo) {
    const request = ++this.imageRequest;
    const previous = this.photo;
    this.photo = photo;
    this.hero?.remove();
    this.hero = null;
    this.frame.classList.remove('leaving');
    const oldImage = this.frame.firstElementChild;
    if (!photo) {
      if (!this.dialog.open) return;
      const tile = this.tiles.get(previous.id);
      const bounds = this.detailBounds(oldImage);
      const { x, y } = this.gestures.dragOffset();
      if (bounds) {
        bounds.left += x;
        bounds.top += y;
      }
      const target = tile?.getBoundingClientRect();
      await this.transition(oldImage || tile?.querySelector('canvas'), bounds, target);
      if (request !== this.imageRequest) return;
      this.dialog.close();
      this.gestures.reset();
      this.frame.replaceChildren();
      if (tile?.isConnected) {
        tile.scrollIntoView({ block: 'nearest' });
        tile.focus({ preventScroll: true });
      } else {
        this.get('pick').focus();
      }
      return;
    }

    this.gestures.reset();
    this.frame.replaceChildren();
    const entering = !this.dialog.open;
    this.get('photo-title').textContent = photo.title;
    this.get('download-notice').textContent = '';
    const retry = this.get('retry-image');
    if (this.shadowRoot.activeElement === retry) this.get('close').focus();
    retry.hidden = true;
    const notice = this.get('media-notice');
    notice.hidden = false;
    notice.textContent = photo.mime === raw ? 'Apple ProRAW（DNG）はファイルとして開けます。' : '読み込み中…';
    this.get('zoom').disabled = true;
    if (entering) {
      this.dialog.showModal();
      this.get('close').focus();
    }
    if (photo.mime === raw) return;
    const tile = this.tiles.get(photo.id);
    const thumbnail = tile?.querySelector('canvas');
    if (thumbnail) {
      this.frame.append(snapshot(thumbnail, 320));
      notice.hidden = true;
    }
    if (entering && thumbnail) {
      this.transition(thumbnail, tile.getBoundingClientRect(), this.detailBounds(thumbnail));
    } else if (previous && previous.id !== photo.id && this.frame.animate &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const before = this.state.page.photos.findIndex(item => item.id === previous.id);
      const index = this.state.selected;
      // The frame stays at its final position during gestures; animate its image layer.
      for (const animation of this.frame.getAnimations()) animation.cancel();
      this.frame.animate([{ translate: index >= before ? '12% 0' : '-12% 0', opacity: .6 },
        { translate: '0 0', opacity: 1 }], { duration: 170, easing: 'ease-out' });
    }
    const image = new Image();
    image.alt = photo.title;
    image.draggable = false;
    try {
      const url = await previewPhoto(photo.id, false);
      if (request !== this.imageRequest) return;
      await showImage(image, url);
      if (request !== this.imageRequest) return;
      notice.hidden = true;
      this.frame.replaceChildren(image);
      this.get('zoom').disabled = false;
    } catch (error) {
      if (request === this.imageRequest) {
        notice.hidden = false;
        notice.textContent = error.message;
        retry.hidden = false;
      }
    }
  }

  detailBounds(image) {
    if (!image) return;
    const originalWidth = image.naturalWidth || image.width;
    const originalHeight = image.naturalHeight || image.height;
    if (!originalWidth || !originalHeight) return;
    const box = this.media.getBoundingClientRect();
    const scale = Math.min(box.width / originalWidth, box.height / originalHeight);
    const width = originalWidth * scale;
    const height = originalHeight * scale;
    return { width, height, left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2 };
  }

  async transition(source, from, to) {
    const inView = box => box?.width > 0 && box.height > 0 && box.top < innerHeight && box.top + box.height > 0;
    if (!source || !source.animate || !inView(from) || !inView(to) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = snapshot(source, 1024);
    canvas.className = 'hero';
    this.dialog.append(canvas);
    this.hero = canvas;
    this.frame.classList.add('leaving');
    const bounds = box => ({
      left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    });
    const animation = canvas.animate([bounds(from), bounds(to)], { duration: 240, easing: 'ease-in-out', fill: 'forwards' });
    try {
      await animation.finished;
    } catch {
      // The browser may cancel a running animation when the page is hidden.
    } finally {
      canvas.remove();
      if (this.hero === canvas) {
        this.hero = null;
        this.frame.classList.remove('leaving');
      }
    }
  }

  installGridPinch() {
    let pinch;
    const midpoint = touches => {
      const [a, b] = [touches[0], touches[1]];
      return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    };
    this.grid.addEventListener('touchstart', event => {
      if (event.touches.length !== 2 || pinch) return;
      this.gridAnimations?.forEach(animation => animation.cancel());
      const center = midpoint(event.touches);
      const anchor = this.shadowRoot.elementFromPoint?.(center.x, center.y)?.closest('.tile') ??
        [...this.tiles.values()].reduce((nearest, tile) => {
          const bounds = tile.getBoundingClientRect();
          const distance = Math.hypot(center.x - bounds.left - bounds.width / 2, center.y - bounds.top - bounds.height / 2);
          return !nearest || distance < nearest.distance ? { tile, distance } : nearest;
        }, null)?.tile;
      const tile = anchor?.getBoundingClientRect();
      const grid = this.grid.getBoundingClientRect();
      const viewport = this.scroller.getBoundingClientRect();
      const header = this.shadowRoot.querySelector('.library-header').getBoundingClientRect();
      const origin = tile ? { x: tile.left + tile.width / 2, y: tile.top + tile.height / 2 } : center;
      pinch = {
        initial: Math.max(1, distance(event.touches)),
        start: center, ratio: 1, columns: this.columns, anchor, origin,
        viewportCenter: { x: viewport.left + viewport.width / 2, y: (header.bottom + viewport.bottom) / 2 },
      };
      this.gridPinching = true;
      this.grid.classList.toggle('pinching', Boolean(anchor));
      anchor?.classList.add('pinch-target');
      this.grid.style.transformOrigin = `${origin.x - grid.left}px ${origin.y - grid.top}px`;
    }, { passive: true });
    this.grid.addEventListener('touchmove', event => {
      if (!pinch || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const center = midpoint(event.touches);
      pinch.ratio = distance(event.touches) / pinch.initial;
      const scale = Math.max(pinch.columns / 15, Math.min(pinch.columns, pinch.ratio));
      const weight = pinch.anchor ? Math.min(1, Math.abs(Math.log(pinch.ratio)) / .6) : 0;
      const x = (center.x - pinch.start.x) * (1 - weight) + (pinch.viewportCenter.x - pinch.origin.x) * weight;
      const y = (center.y - pinch.start.y) * (1 - weight) + (pinch.viewportCenter.y - pinch.origin.y) * weight;
      this.grid.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    }, { passive: false });
    const finish = event => {
      if (!pinch || (event.type !== 'touchcancel' && event.touches.length >= 2)) return;
      const columns = event.type === 'touchcancel' ? pinch.columns : pinchColumns(pinch.columns, pinch.ratio);
      this.ignoreClicksUntil = performance.now() + 350;
      if (this.grid.style.transform) this.settleGrid({
        anchor: pinch.anchor, columns,
        centered: event.type !== 'touchcancel' && Math.abs(Math.log(pinch.ratio)) >= .12,
      });
      else this.grid.style.transformOrigin = '';
      this.grid.classList.remove('pinching');
      pinch.anchor?.classList.remove('pinch-target');
      if (columns !== pinch.columns) this.action('columns', String(columns));
      pinch = null;
      this.gridPinching = false;
      this.loadNearEnd();
    };
    this.grid.addEventListener('touchend', finish, { passive: true });
    this.grid.addEventListener('touchcancel', finish, { passive: true });
  }
}

customElements.define('remio-library', PhotoLibrary);
window.remioBindLibrary = (element, action) => { element.action = (name, value = '') => action(name, value); };
window.remioRenderLibrary = (element, json) => element.render(JSON.parse(json));
