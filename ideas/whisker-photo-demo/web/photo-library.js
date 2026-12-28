import { previewPhoto } from './photo-upload.js';
import { photoGestures } from './photo-gestures.js';

const steps = [1, 3, 5, 15];
const raw = 'image/x-adobe-dng';

export function pinchColumns(columns, ratio) {
  if (ratio > .78 && ratio < 1.28) return;
  return steps[steps.indexOf(columns) + (ratio < 1 ? 1 : -1)] ?? columns;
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
      <main>
        <h1>みんなの写真</h1>
        <section class="upload" aria-label="写真の保存">
          <div class="toolbar">
            <button id="pick" class="primary" type="button">写真を選ぶ</button>
            <button id="save" type="button" hidden>まとめて変換・保存</button>
            <button id="choose-pending" type="button" hidden>選択待ちを原本にする</button>
          </div>
          <p id="iphone-import" hidden>iPhone で HEIC のまま取り込むには、写真を「現在のフォーマット」「フルサイズ」で「ファイル」に保存し、ここで「ファイルを選択」を開いてください。写真ライブラリから直接選ぶ場合も、iPhone のオプションで同じ設定を選べます。</p>
          <p>写真ファイルには撮影場所などが残る場合があります。位置情報はデータベースに抽出しません。</p>
          <p>写真は長辺 1,024 px まで縮小し、小さくできる場合は可逆 AVIF で保存します。元の解像度で残すには「原本を保存」を選んでください。</p>
          <progress id="upload-progress" aria-label="写真の一括保存の進捗" hidden></progress>
          <ul class="queue" aria-label="選択した写真" hidden></ul>
          <p id="upload-notice" class="status" role="status"></p>
        </section>
        <section aria-labelledby="gallery-title">
          <form class="toolbar" role="search">
            <input type="search" aria-label="写真名で検索" placeholder="写真名で検索" maxlength="120">
            <button type="submit">検索</button>
          </form>
          <h2 id="gallery-title">写真一覧</h2>
          <div id="density" class="toolbar" role="group" aria-label="一覧の列数"></div>
          <p id="notice" class="status" role="status"></p>
          <div class="grid"></div>
          <button id="more" type="button" hidden>もっと見る</button>
        </section>
      </main>
      <dialog aria-labelledby="photo-title">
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
    this.grid = root.querySelector('.grid');
    this.dialog = root.querySelector('dialog');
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
    const form = root.querySelector('form');
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.action('search', form.querySelector('input').value);
    });
    this.get('pick').onclick = () => document.getElementById('photo-file').click();
    this.get('iphone-import').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent) &&
      !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.get('save').onclick = () => this.action('save');
    this.get('choose-pending').onclick = () => {
      this.focusSave = true;
      this.action('choose-pending-originals');
    };
    this.get('zoom').onclick = () => this.gestures.toggleZoom();
    const more = this.get('more');
    more.onclick = () => this.action(this.state.failed ? 'retry' : 'more');
    this.paginationObserver = new IntersectionObserver(([entry]) => {
      this.nearEnd = entry.isIntersecting;
      this.loadNearEnd();
    }, { rootMargin: '120px' });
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
      button.onclick = () => this.action('columns', String(columns));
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
      this.scrollTop = 0;
    }
    this.get('notice').textContent = state.notice;
    this.get('more').hidden = !state.page.more && !state.failed;
    this.get('more').textContent = state.failed ? '一覧を再試行' : 'もっと見る';
    this.get('more').setAttribute('aria-disabled', String(state.loading));
    this.setColumns(state.columns);
    for (const photo of state.page.photos) {
      if (!this.tiles.has(photo.id)) this.addTile(photo);
    }
    this.renderQueue(state);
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
      if (!this.nearEnd || !state?.page.more || state.selected != null || state.loading || state.failed) return;
      const count = state.page.photos.length;
      if (count === this.autoRequested) return;
      this.autoRequested = count;
      this.action('more');
    });
  }

  setColumns(columns) {
    if (this.columns === columns) return;
    this.columns = columns;
    // Keep the photo under the pinch midpoint in view as the grid reflows.
    const anchor = this.pinchAnchor;
    const top = anchor?.getBoundingClientRect().top;
    this.grid.style.setProperty('--columns', columns);
    this.grid.toggleAttribute('data-dense', columns === 15);
    [...this.get('density').children].forEach((button, i) => button.setAttribute('aria-pressed', String(steps[i] === columns)));
    if (anchor?.isConnected) this.scrollTop += anchor.getBoundingClientRect().top - top;
    this.pinchAnchor = null;
  }

  renderQueue(state) {
    const queue = this.shadowRoot.querySelector('.queue');
    const ids = new Set(state.uploads.map(entry => entry.id));
    for (const [id, row] of this.queueRows) {
      if (!ids.has(id)) { row.li.remove(); this.queueRows.delete(id); }
    }
    let queued = 0;
    let failed = 0;
    let pending = 0;
    for (const entry of state.uploads) {
      let row = this.queueRows.get(entry.id);
      if (!row) {
        const li = document.createElement('li');
        li.innerHTML = `
          <div class="queue-entry">
            <div class="toolbar">
              <strong></strong>
              <button class="compare" type="button" hidden>可逆 AVIF と比較</button>
              <button class="remove" type="button">取り除く</button>
            </div>
            <p class="entry-notice"></p>
            <label class="original-choice" hidden><input type="checkbox"> 原本を保存</label>
            <div class="comparison" hidden>
              <div class="samples">
                <figure><img alt="元の写真"><figcaption></figcaption></figure>
                <figure><img alt="可逆 AVIF"><figcaption></figcaption></figure>
              </div>
            </div>
          </div>`;
        const title = li.querySelector('strong');
        const notice = li.querySelector('.entry-notice');
        const compare = li.querySelector('.compare');
        const remove = li.querySelector('.remove');
        const comparison = li.querySelector('.comparison');
        const choose = li.querySelector('.original-choice input');
        title.textContent = entry.title;
        remove.setAttribute('aria-label', `${entry.title}を取り除く`);
        compare.setAttribute('aria-label', `${entry.title}を可逆 AVIF と比較`);
        compare.onclick = () => this.action('compare', entry.id);
        choose.onchange = () => this.action('choose-original', entry.id);
        remove.onclick = () => {
          this.action('remove', entry.id);
          this.get('pick').focus();
        };
        queue.append(li);
        row = { li, notice, remove, compare, comparison, choose };
        this.queueRows.set(entry.id, row);
      }
      row.notice.dataset.status = entry.status;
      row.notice.textContent = entry.notice || `${(entry.bytes / 1024 / 1024).toFixed(2)} MiB`;
      row.remove.disabled = state.busy;
      const showComparison = Boolean(entry.comparison);
      row.compare.hidden = !entry.can_compare || showComparison || entry.status !== 'queued';
      row.compare.setAttribute('aria-disabled', String(state.busy));
      if (showComparison && row.comparison.hidden) {
        const [original, avif] = row.comparison.querySelectorAll('img');
        const [originalSize, avifSize] = row.comparison.querySelectorAll('figcaption');
        original.src = entry.comparison.original_url;
        avif.src = entry.comparison.avif_url;
        originalSize.textContent = `元の写真 · ${entry.bytes.toLocaleString()} バイト`;
        avifSize.textContent = `AVIF · ${entry.comparison.bytes.toLocaleString()} バイト`;
      }
      if (showComparison && this.shadowRoot.activeElement === row.compare) {
        this.get('save').focus();
      }
      row.comparison.hidden = !showComparison;
      row.choose.closest('label').hidden = !entry.can_compare || entry.status === 'saved';
      row.choose.checked = entry.use_original;
      row.choose.disabled = state.busy || !['queued', 'needs-original'].includes(entry.status);
      queued += Number(entry.status === 'queued');
      failed += Number(entry.status === 'failed');
      pending += Number(entry.status === 'needs-original');
    }
    queue.hidden = !state.uploads.length;
    this.get('pick').disabled = state.busy;
    const choosePending = this.get('choose-pending');
    choosePending.hidden = !pending;
    choosePending.disabled = state.busy;
    choosePending.textContent = `選択待ちの${pending}件を原本にする`;
    const save = this.get('save');
    if (!(queued || failed || state.busy) && this.shadowRoot.activeElement === save) {
      this.get(pending ? 'choose-pending' : 'pick').focus();
    }
    save.hidden = !(queued || failed || state.busy);
    if (this.focusSave && !save.hidden) {
      this.focusSave = false;
      save.focus();
    }
    save.setAttribute('aria-disabled', String(state.busy));
    save.textContent = state.busy ? '処理中…' : failed && !queued
      ? `${failed}件を再試行` : `${queued + failed}件をまとめて変換・保存`;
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
        this.get('density').querySelector('[aria-pressed=true]')?.focus();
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
    let initial = 0;
    let pinched = false;
    this.grid.addEventListener('touchstart', event => {
      if (event.touches.length !== 2) { initial = 0; return; }
      initial = distance(event.touches);
      pinched = false;
    }, { passive: true });
    this.grid.addEventListener('touchmove', event => {
      if (event.touches.length !== 2 || !initial) return;
      if (event.cancelable) event.preventDefault();
      if (pinched) return;
      const ratio = distance(event.touches) / initial;
      const columns = pinchColumns(this.columns, ratio);
      if (columns === undefined) return;
      pinched = true;
      this.ignoreClicksUntil = performance.now() + 400;
      if (columns === this.columns) return;
      const [a, b] = event.touches;
      this.pinchAnchor = this.shadowRoot.elementFromPoint?.((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)?.closest('.tile') ?? a.target.closest?.('.tile');
      this.action('columns', String(columns));
    }, { passive: false });
    for (const type of ['touchend', 'touchcancel']) {
      this.grid.addEventListener(type, () => {
        if (pinched) this.ignoreClicksUntil = performance.now() + 400;
        initial = 0;
      }, { passive: true });
    }
  }
}

customElements.define('remio-library', PhotoLibrary);
window.remioBindLibrary = (element, action) => { element.action = (name, value = '') => action(name, value); };
window.remioRenderLibrary = (element, json) => element.render(JSON.parse(json));
