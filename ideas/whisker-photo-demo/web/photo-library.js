import { deletePhoto, loadPhotoFile, photoInfo, previewPhoto } from './photo-upload.js';
import { photoGestures } from './photo-gestures.js';
import { mountLiquidGlassButton } from './liquid-glass-button.js';

const steps = [1, 3, 5, 15];
const raw = 'image/x-adobe-dng';

// Use decimal units throughout the gallery, including Whisker's upload rows.
export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  let size = bytes;
  while (size >= 999.5 && unit < units.length - 1) {
    size /= 1000;
    unit++;
  }
  const rounded = size < 10 ? Math.round(size * 10) / 10 : Math.round(size);
  return `${rounded}\u00a0${units[unit]}`;
}
window.remioFormatBytes = formatBytes;

function photoLocation(id, url = new URL(location.href)) {
  if (id) url.searchParams.set('photo', id);
  else url.searchParams.delete('photo');
  return url;
}

function photoLocationFromPage() {
  const id = new URL(location.href).searchParams.get('photo');
  return id ? { id } : null;
}

export function maxGalleryColumns(photoCount, width, height) {
  if (width <= 0 || height <= 0) return 3;
  const fillsHalf = columns => photoCount * width >= height * columns ** 2 / 2;
  if (fillsHalf(15)) return 15;
  if (fillsHalf(5)) return 5;
  return 3;
}

export function pinchColumns(columns, ratio, maxColumns = 15) {
  const current = Math.min(columns, maxColumns);
  if (Math.abs(Math.log(ratio)) < .12) return current;
  const target = columns / ratio;
  return steps.filter(step => step <= maxColumns).reduce((nearest, step) =>
    Math.abs(Math.log(step / target)) < Math.abs(Math.log(nearest / target)) ? step : nearest, current);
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
    image.onerror = () => done(reject, new Error('この画像を表示できません。「写真の情報」からファイルを開けます。'));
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
      <link rel="stylesheet" media="not all" href="${new URL('./photo-library.css', import.meta.url)}">
      <link rel="stylesheet" media="not all" href="${new URL('./liquid-glass-button.css', import.meta.url)}">
      <div class="library-content">
        <main>
          <h1 class="library-title">
            <img class="library-logo" src="${new URL('./remio-brand.webp', import.meta.url)}" width="654" height="195" alt="Remio">
          </h1>
          <button id="select-mode" class="liquid-glass-button" type="button" aria-pressed="false"><span class="glass-label">選択</span></button>
          <div class="grid"></div>
          <p id="notice" class="status" role="status"></p>
          <button id="more" type="button" hidden>もっと見る</button>
        </main>
      </div>
      <div class="library-tools">
        <div id="library-actions" class="floating-actions" role="group" aria-label="ライブラリの操作">
          <button id="search-toggle" class="icon liquid-glass-button liquid-glass-button--icon" type="button" aria-label="検索" aria-controls="search-form" aria-expanded="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>
          </button>
          <button id="pick" class="icon liquid-glass-button liquid-glass-button--icon" type="button" aria-label="写真を登録">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>
        <div id="selection-actions" class="glass" hidden>
          <span id="selection-count" role="status"></span>
          <button id="review-selection" type="button">選択項目を表示</button>
        </div>
        <form id="search-form" class="glass" role="search" hidden>
          <input type="search" aria-label="写真名で検索" placeholder="写真名で検索" maxlength="120">
          <button type="submit">検索</button>
          <button id="close-search" class="icon" type="button" aria-label="検索を閉じる">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </form>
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
      <main id="photo-detail" aria-labelledby="photo-title" hidden>
        <header class="detail-header">
          <button id="close" class="icon" type="button" aria-label="一覧に戻る" autofocus>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg>
          </button>
          <h2 id="photo-title" aria-live="polite"></h2>
          <div class="detail-menu-anchor">
            <button id="detail-menu-toggle" class="icon liquid-glass-button liquid-glass-button--icon" type="button"
              aria-label="写真の操作" aria-expanded="false" aria-controls="detail-menu">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg>
            </button>
            <div id="detail-menu" class="detail-menu" role="group" aria-label="写真の操作" hidden>
              <button id="share" type="button">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"/></svg>
                リンクを共有
              </button>
              <button id="info" type="button">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 11v5m0-8h.01"/></svg>
                写真の情報
              </button>
              <button id="delete" type="button" hidden>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
                写真を削除
              </button>
            </div>
          </div>
        </header>
        <div class="media" tabindex="0" role="group" aria-label="写真表示。スペースキーで操作ボタンの表示を切り替え">
          <div class="photo-track">
            <div class="photo-frame adjacent previous" aria-hidden="true"></div>
            <div class="photo-frame current"></div>
            <div class="photo-frame adjacent next" aria-hidden="true"></div>
          </div>
          <div class="media-feedback">
            <p id="media-notice" role="status"></p>
            <button id="retry-image" type="button" hidden>画像を再試行</button>
          </div>
        </div>
        <footer class="detail-footer">
          <div id="filmstrip" class="filmstrip" role="group" aria-label="画像一覧"></div>
          <p id="detail-notice" class="status" role="status"></p>
          <p id="share-notice" role="status"></p>
          <input id="share-link" type="url" aria-label="写真のURL" readonly hidden>
        </footer>
      </main>
      <dialog id="photo-info" class="detail-panel" aria-labelledby="info-title">
        <header class="toolbar"><h2 id="info-title">写真の情報</h2>
          <form method="dialog"><button type="submit">閉じる</button></form>
        </header>
        <p id="info-notice" role="status"></p>
        <dl id="info-fields"></dl>
        <button id="download-photo" type="button">ファイルを開く</button>
        <p id="download-notice" role="status"></p>
      </dialog>
      <dialog id="delete-confirmation" class="detail-panel" aria-labelledby="delete-title">
        <h2 id="delete-title">写真を削除しますか？</h2>
        <p id="delete-target"></p>
        <p id="delete-notice" role="status"></p>
        <div class="toolbar">
          <form method="dialog"><button id="cancel-delete" type="submit" autofocus>キャンセル</button></form>
          <button id="confirm-delete" type="button">削除する</button>
        </div>
      </dialog>`;
    this.stylesReady = Promise.all([...root.querySelectorAll('link[rel="stylesheet"]')].map(link =>
      new Promise((resolve, reject) => {
        // Keep Safari's first paint independent of the gallery stylesheets.
        const apply = () => {
          link.media = 'all';
          resolve();
        };
        if (link.sheet) return apply();
        link.onload = apply;
        link.onerror = () => reject(new Error('Failed to load ' + link.href));
      })
    ));
    this.onInputMode = event => this.toggleAttribute('data-keyboard', event.type === 'keydown');
    this.grid = root.querySelector('.grid');
    this.onViewportResize = () => this.updateColumns();
    this.onPageScroll = () => this.updateFloatingActions();
    this.libraryActions = this.get('library-actions');
    this.detailPage = this.get('photo-detail');
    this.sheet = this.get('upload-sheet');
    if (new URL(location.href).searchParams.has('shared-ui')) {
      this.panel = document.getElementById('shared-panel');
      const viewport = window.visualViewport;
      const positionPanel = () => {
        if (!viewport || !this.panel.open) return;
        this.panel.style.height = viewport.height + 'px';
        this.panel.style.top = viewport.offsetTop + 'px';
      };
      this.panel.addEventListener('toggle', () => {
        for (const event of ['resize', 'scroll']) {
          if (this.panel.open) viewport?.addEventListener(event, positionPanel);
          else viewport?.removeEventListener(event, positionPanel);
        }
        positionPanel();
      });
      this.panel.oncancel = event => {
        event.preventDefault();
        this.closePanel();
      };
    }
    this.photoLink = photoLocationFromPage();
    this.onPhotoLocation = () => this.followPhotoLocation();
    this.media = root.querySelector('.media');
    this.detailControls = [root.querySelector('.detail-header'), root.querySelector('.detail-footer')];
    this.detailMenu = this.get('detail-menu');
    this.detailMenuToggle = this.get('detail-menu-toggle');
    this.track = root.querySelector('.photo-track');
    this.frame = this.track.querySelector('.current');
    this.neighborFrames = {
      previous: this.track.querySelector('.previous'),
      next: this.track.querySelector('.next'),
    };
    this.gestures = photoGestures(this.media, this.frame, {
      track: this.track,
      slideGap: () => parseFloat(getComputedStyle(this.track).getPropertyValue('--slide-gap')),
      imageBounds: () => this.detailBounds(this.frame.firstElementChild),
      canNavigate: direction => this.canNavigate(direction),
      hasNeighbor: direction => Boolean(this.neighborPhoto(direction)),
      swipeProgress: (progress, smooth) => this.followDetailSwipe(progress, smooth),
      action: direction => direction === 'close' ? this.closeDetail() : this.navigate(direction),
      tapPhoto: () => {
        if (this.detailMenu.hidden) this.toggleDetailControls();
        else this.setDetailMenuOpen(false, true);
      },
      hideControls: hidden => {
        this.gestureHidesControls = hidden;
        this.updateDetailControls();
      },
      zoomChanged: enlarged => {
        if (this.detailEnlarged !== enlarged) {
          this.detailEnlarged = enlarged;
          this.zoomHidesControls = enlarged;
          this.updateDetailControls();
        }
      },
    });
    this.tiles = new Map();
    this.selectedPhotos = new Set();
    this.stripTiles = new Map();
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
    const tools = form.parentElement;
    const viewport = window.visualViewport;
    const positionSearch = () => {
      const offset = viewport ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
      tools.style.setProperty('--keyboard-offset', `${offset}px`);
    };
    const setSearchOpen = open => {
      form.hidden = !open;
      searchToggle.setAttribute('aria-expanded', String(open));
      this.libraryActions.hidden = open;
      if (open) {
        viewport?.addEventListener('resize', positionSearch);
        viewport?.addEventListener('scroll', positionSearch);
        positionSearch();
        search.focus({ preventScroll: true });
      } else {
        viewport?.removeEventListener('resize', positionSearch);
        viewport?.removeEventListener('scroll', positionSearch);
        tools.style.removeProperty('--keyboard-offset');
        this.showFloatingActions();
        searchToggle.focus({ preventScroll: true });
      }
    };
    searchToggle.onclick = () => this.panel ? this.openPanel('search', '写真名で検索') : setSearchOpen(true);
    this.get('close-search').onclick = () => setSearchOpen(false);
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.action('search', search.value);
      setSearchOpen(false);
    });
    form.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setSearchOpen(false);
    });
    search.addEventListener('input', () => {
      if (!search.value) this.action('search', '');
    });
    this.get('select-mode').onclick = () => {
      if (!form.hidden) setSearchOpen(false);
      this.setSelectionMode(!this.selecting);
    };
    this.get('review-selection').onclick = () => {
      const selected = this.state.page.photos.filter(photo => this.selectedPhotos.has(photo.id));
      if (!selected.length) return;
      this.reviewPhotos = selected;
      this.action('select', selected[0].id);
    };
    const pickFiles = () => document.getElementById('photo-file').click();
    this.get('pick').onclick = () => {
      if (this.state?.uploads.some(entry => entry.status !== 'saved')) this.openSheet();
      else pickFiles();
    };
    this.get('pick-more').onclick = pickFiles;
    this.get('close-upload').onclick = () => this.sheet.close();
    this.get('save').onclick = () => this.action('save');
    const more = this.get('more');
    more.onclick = () => this.action(this.state.failed ? 'retry' : 'more');
    this.paginationObserver = new IntersectionObserver(([entry]) => {
      this.nearEnd = entry.isIntersecting;
      this.loadNearEnd();
    }, { rootMargin: '120px' });
    this.paginationObserver.observe(more);
    this.bindDetailControl('close', () => this.closeDetail());
    this.detailPage.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.detailMenu.hidden) {
          this.gestures.interruptSwipe();
          this.closeDetail();
        } else {
          this.setDetailMenuOpen(false, true);
        }
        return;
      }
      if (!this.detailMenu.hidden && event.key === 'Tab') {
        const last = [...this.detailMenu.querySelectorAll('button:not([hidden])')].at(-1);
        const boundary = event.shiftKey ? this.detailMenuToggle : last;
        if (this.shadowRoot.activeElement === boundary) this.setDetailMenuOpen(false, true);
      }
      const direction = { ArrowLeft: 'previous', ArrowRight: 'next' }[event.key];
      if (direction && !event.altKey && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        this.navigate(direction);
      }
    });
    this.media.addEventListener('keydown', event => {
      if (event.target !== this.media || event.key !== ' ' || event.repeat) return;
      event.preventDefault();
      this.toggleDetailControls();
    });
    this.bindDetailControl('detail-menu-toggle', () => {
      this.setDetailMenuOpen(this.detailMenu.hidden, true);
    });
    this.bindDetailControl('share', () => this.runDetailMenuAction(() => this.share()));
    this.bindDetailControl('info', () => this.runDetailMenuAction(() => this.showInfo()));
    this.bindDetailControl('delete', () => this.runDetailMenuAction(() => this.confirmDelete()));
    this.detailPage.addEventListener('click', event => {
      if (!this.detailMenu.hidden && !event.target.closest('.detail-menu-anchor, .media')) {
        this.setDetailMenuOpen(false);
      }
    });
    this.installFilmstripScroll();
    this.get('confirm-delete').onclick = () => this.deleteSelected();
    this.get('delete-confirmation').addEventListener('cancel', event => {
      if (this.deleting) event.preventDefault();
    });
    this.get('photo-info').addEventListener('close', () => { this.infoRequest = null; });
    this.get('download-photo').onclick = () => this.download();
    this.get('retry-image').onclick = () => this.showDetail(this.photo);
    for (const button of root.querySelectorAll('.liquid-glass-button')) mountLiquidGlassButton(button);
    for (const surface of [this.media, this.get('filmstrip')]) {
      surface.addEventListener('contextmenu', event => event.preventDefault());
    }
    this.grid.addEventListener('contextmenu', event => {
      if (this.selecting || this.gridPinching) event.preventDefault();
    });
    this.installGridPinch();
  }

  connectedCallback() {
    this.showFloatingActions();
    window.addEventListener('keydown', this.onInputMode, true);
    window.addEventListener('pointerdown', this.onInputMode, true);
    window.addEventListener('resize', this.onViewportResize);
    window.addEventListener('scroll', this.onPageScroll, { passive: true });
    window.addEventListener('popstate', this.onPhotoLocation);
  }

  disconnectedCallback() {
    this.finishTransition?.();
    window.removeEventListener('keydown', this.onInputMode, true);
    window.removeEventListener('pointerdown', this.onInputMode, true);
    window.removeEventListener('resize', this.onViewportResize);
    window.removeEventListener('scroll', this.onPageScroll);
    window.removeEventListener('popstate', this.onPhotoLocation);
  }

  get(id) { return this.shadowRoot.getElementById(id); }

  followPhotoLocation() {
    this.photoLink = photoLocationFromPage();
    this.linkedPhoto = null;
    if (!this.state) return;
    if (this.photoLink) this.openPhotoLink(this.state);
    else if (this.photo) this.closeDetail();
  }

  async openPhotoLink(state) {
    const request = this.photoLink;
    if (!request || request.loading) return;
    if (state.page.photos.some(photo => photo.id === request.id)) {
      this.photoLink = null;
      this.action('select', request.id);
      return;
    }
    if (state.loading) return;
    request.loading = true;
    try {
      const { title, mime } = await photoInfo(request.id);
      if (this.photoLink !== request) return;
      this.photoLink = null;
      this.linkedPhoto = { id: request.id, title, mime };
      this.render(this.state);
    } catch (error) {
      if (this.photoLink !== request) return;
      this.photoLink = null;
      history.replaceState(history.state, '', photoLocation());
      this.get('notice').textContent = error.message;
    }
  }

  closeDetail() {
    if (this.linkedPhoto) {
      this.linkedPhoto = null;
      this.render(this.state);
    } else if (this.state.selected == null && !this.detailPage.hidden) {
      this.showDetail();
    } else {
      this.action('close');
    }
  }

  syncPhotoLocation(photo) {
    const current = new URL(location.href).searchParams.get('photo');
    if (photo?.id === current || (!photo && !current)) return;
    if (photo && !current) {
      history.pushState({ photoFromLibrary: true }, '', photoLocation(photo.id));
    } else if (!photo && history.state?.photoFromLibrary) {
      history.back();
    } else {
      history.replaceState(history.state, '', photoLocation(photo?.id));
    }
  }

  toggleDetailControls() {
    this.detailControlsHidden = !this.detailPage.hasAttribute('data-controls-hidden');
    this.zoomHidesControls = false;
    this.updateDetailControls();
  }

  setDetailMenuOpen(open, focus = false) {
    if (this.detailMenu.hidden === !open) return;
    this.detailMenu.hidden = !open;
    this.detailMenuToggle.setAttribute('aria-expanded', String(open));
    if (focus) {
      const target = open ? this.get('share') : this.detailMenuToggle;
      target.focus({ preventScroll: true });
    }
  }

  runDetailMenuAction(action) {
    this.setDetailMenuOpen(false, true);
    action();
  }

  updateDetailControls() {
    const hidden = Boolean(this.detailControlsHidden || this.zoomHidesControls || this.gestureHidesControls);
    this.detailPage.toggleAttribute('data-controls-hidden', hidden);
    for (const controls of this.detailControls) {
      if (hidden && controls.contains(this.shadowRoot.activeElement)) this.media.focus({ preventScroll: true });
      controls.inert = hidden;
    }
    if (hidden) this.setDetailMenuOpen(false);
  }

  showFloatingActions(scrollTop = window.scrollY) {
    this.actionsScrollAnchor = scrollTop;
    this.libraryActions.inert = false;
  }

  updateFloatingActions() {
    const page = document.scrollingElement;
    const scrollEnd = page.scrollHeight - page.clientHeight;
    const scrollTop = Math.max(0, Math.min(window.scrollY, scrollEnd));
    if (this.libraryActions.hidden || this.gridPinching || !this.detailPage.hidden || this.sheet.open) {
      this.actionsScrollAnchor = scrollTop;
      return;
    }
    if (scrollTop <= 12 || scrollEnd - scrollTop <= 2 || this.libraryActions.querySelector(':focus-visible')) {
      this.showFloatingActions(scrollTop);
      return;
    }

    // Measure from the last reversal so small scroll changes do not flicker.
    if (this.libraryActions.inert) {
      this.actionsScrollAnchor = Math.max(this.actionsScrollAnchor, scrollTop);
      if (this.actionsScrollAnchor - scrollTop >= 16) this.showFloatingActions(scrollTop);
    } else {
      this.actionsScrollAnchor = Math.min(this.actionsScrollAnchor, scrollTop);
      if (scrollTop - this.actionsScrollAnchor >= 28) {
        this.actionsScrollAnchor = scrollTop;
        this.libraryActions.inert = true;
      }
    }
  }

  bindDetailControl(id, action) {
    const button = this.get(id);
    let secondaryTap;
    let handledPointer;
    button.addEventListener('pointerdown', event => {
      handledPointer = undefined;
      if (this.gestures.interruptSwipe() && event.pointerType === 'touch' && !event.isPrimary) {
        secondaryTap = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    });
    button.addEventListener('pointercancel', () => { secondaryTap = undefined; });
    button.addEventListener('pointerup', event => {
      if (secondaryTap?.id !== event.pointerId) return;
      const tap = secondaryTap;
      secondaryTap = undefined;
      const at = button.getBoundingClientRect();
      if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 9 ||
          event.clientX < at.left || event.clientX > at.right || event.clientY < at.top || event.clientY > at.bottom) return;
      handledPointer = event.pointerId;
      action();
    });
    button.onclick = event => {
      if (handledPointer !== undefined && (event.pointerId === handledPointer ||
          (event.pointerId === undefined && event.detail > 0))) return;
      this.gestures.interruptSwipe();
      action();
    };
  }

  render(state) {
    if (!this.hasAttribute('data-ready')) {
      this.setAttribute('data-ready', '');
      this.dispatchEvent(new Event('library-ready'));
    }
    const reset = this.state?.revision !== state.revision;
    this.state = state;
    if (reset) {
      this.observer.disconnect();
      this.autoRequested = 0;
      this.nearEnd = false;
      this.visible.clear();
      this.tiles.clear();
      this.grid.replaceChildren();
      this.get('filmstrip').replaceChildren();
      this.stripTiles.clear();
      this.stripSelection = null;
      this.grid.style.removeProperty('--leading-column');
      window.scrollTo(0, 0);
      this.reviewPhotos = null;
      this.setSelectionMode(false);
    }
    this.get('notice').textContent = state.notice || (!state.loading && !state.page.photos.length ? '写真がありません' : '');
    this.get('more').hidden = !state.page.more && !state.failed;
    this.get('more').textContent = state.failed ? '一覧を再試行' : 'もっと見る';
    this.get('more').setAttribute('aria-disabled', String(state.loading));
    this.updateColumns();
    for (const photo of state.page.photos) {
      if (!this.tiles.has(photo.id)) this.addTile(photo);
    }
    this.renderQueue(state);
    if (state.upload_selection !== this.uploadSelection) {
      this.uploadSelection = state.upload_selection;
      if (state.uploads.length) this.openSheet();
    }
    const photo = this.linkedPhoto ?? state.page.photos[state.selected];
    this.get('delete').hidden = !state.page.can_delete;
    if (!photo) this.reviewPhotos = null;
    this.renderFilmstrip(this.detailState());
    const atEnd = !this.reviewPhotos && photo && state.selected === state.page.photos.length - 1;
    this.get('detail-notice').textContent = atEnd && (state.loading || state.failed) ? state.notice : '';
    if (photo?.id !== this.photo?.id) this.showDetail(photo);
    this.renderNeighbors();
    if (this.stripScrubbing) this.positionScrubbedPhoto();
    this.loadNearEnd();
    if (this.photoLink) this.openPhotoLink(state);
  }

  loadNearEnd() {
    if (this.autoLoadingScheduled) return;
    const closeToEnd = ({ selected, page }) =>
      selected == null ? this.nearEnd : !this.reviewPhotos && selected + 2 >= page.photos.length;
    if (!this.state || !closeToEnd(this.state)) return;
    this.autoLoadingScheduled = true;
    // Render callbacks may run while Whisker is applying a DOM update.
    queueMicrotask(() => {
      this.autoLoadingScheduled = false;
      const state = this.state;
      if (this.gridPinching || !state?.page.more || !closeToEnd(state) || state.loading || state.failed) return;
      const count = state.page.photos.length;
      if (count === this.autoRequested) return;
      this.autoRequested = count;
      this.action('more');
    });
  }

  updateColumns() {
    if (!this.state || this.gridPinching || !this.detailPage.hidden) return;
    this.maxColumns = this.columnLimit();
    this.setColumns(Math.min(this.state.columns, this.maxColumns));
  }

  columnLimit() {
    return maxGalleryColumns(this.state.page.photos.length, this.grid.clientWidth, document.documentElement.clientHeight);
  }

  setColumns(columns) {
    if (this.columns === columns) return;
    this.columns = columns;
    this.grid.style.removeProperty('--leading-column');
    this.grid.style.setProperty('--columns', columns);
    this.grid.toggleAttribute('data-dense', columns === 15);
  }

  settleGrid({ anchor, columns, centered }) {
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const visible = [...this.tiles.values()].flatMap(tile => {
      const bounds = tile.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < height &&
        bounds.right > 0 && bounds.left < width ? [[tile, bounds]] : [];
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
      window.scrollBy(0, bounds.top + bounds.height / 2 - height / 2);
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

  openPanel(name, label) {
    this.panel.dataset.panel = name;
    this.panel.setAttribute('aria-label', label);
    if (!this.panel.open) this.panel.showModal();
    if (name === 'search') {
      this.libraryActions.hidden = true;
      this.get('search-toggle').setAttribute('aria-expanded', 'true');
      // The web input can receive focus only after Whisker attaches it.
      const surface = document.getElementById('whisker-root').shadowRoot;
      this.searchMount = new MutationObserver(() => {
        const input = surface.querySelector('input');
        if (!input) return;
        this.searchMount.disconnect();
        input.focus({ preventScroll: true });
      });
      this.searchMount.observe(surface, { childList: true, subtree: true });
    }
    this.action('panel', name);
  }

  closePanel() {
    if (this.deleting || !this.panel.open) return;
    if (this.panel.dataset.panel === 'search') {
      this.searchMount.disconnect();
      this.libraryActions.hidden = this.selecting;
      this.get('search-toggle').setAttribute('aria-expanded', 'false');
      this.showFloatingActions();
    }
    this.panel.close();
    this.action('panel', '');
  }

  openSheet() {
    if (this.panel) return this.openPanel('upload', '写真を追加');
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
        ? `変換済み · ${formatBytes(entry.preview.bytes)}`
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
    const tile = document.createElement('a');
    tile.className = 'tile';
    if (photo.mime !== raw) tile.setAttribute('aria-busy', 'true');
    else tile.title = photo.title;
    tile.setAttribute('aria-label', photo.title);
    const title = document.createElement('span');
    title.textContent = photo.title;
    tile.append(title);
    tile.photo = photo;
    this.updateTileRole(tile);
    tile.onclick = event => {
      if (!this.selecting && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
      event.preventDefault();
      if (performance.now() < (this.ignoreClicksUntil || 0)) return;
      if (this.selecting) this.togglePhotoSelection(tile);
      else this.action('select', photo.id);
    };
    tile.onkeydown = event => {
      if (!this.selecting || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) this.togglePhotoSelection(tile);
    };
    this.grid.append(tile);
    this.tiles.set(photo.id, tile);
    if (photo.mime !== raw) this.observer.observe(tile);
  }

  updateTileRole(tile) {
    if (this.selecting) {
      tile.removeAttribute('href');
      tile.setAttribute('role', 'button');
      tile.tabIndex = 0;
      tile.setAttribute('aria-pressed', 'false');
    } else {
      tile.href = photoLocation(tile.photo.id);
      tile.removeAttribute('role');
      tile.removeAttribute('tabindex');
      tile.removeAttribute('aria-pressed');
    }
  }

  setSelectionMode(selecting) {
    this.selecting = selecting;
    this.selectedPhotos.clear();
    const button = this.get('select-mode');
    button.querySelector('.glass-label').textContent = selecting ? '完了' : '選択';
    button.setAttribute('aria-pressed', String(selecting));
    for (const tile of this.tiles.values()) {
      this.updateTileRole(tile);
    }
    this.libraryActions.hidden = selecting || !this.get('search-form').hidden;
    this.showFloatingActions();
    this.get('selection-actions').hidden = !selecting;
    this.updateSelectionCount();
  }

  togglePhotoSelection(tile) {
    const id = tile.photo.id;
    const checked = !this.selectedPhotos.delete(id);
    if (checked) this.selectedPhotos.add(id);
    tile.setAttribute('aria-pressed', String(checked));
    this.updateSelectionCount();
  }

  updateSelectionCount() {
    const count = this.selectedPhotos.size;
    this.get('selection-count').textContent = `${count}件を選択`;
    this.get('review-selection').disabled = count === 0;
  }

  detailState() {
    if (this.linkedPhoto) {
      return { ...this.state, page: { ...this.state.page, photos: [this.linkedPhoto], more: false }, selected: 0 };
    }
    if (!this.reviewPhotos) return this.state;
    const id = this.state.page.photos[this.state.selected]?.id;
    const selected = this.reviewPhotos.findIndex(photo => photo.id === id);
    return {
      ...this.state,
      page: { ...this.state.page, photos: this.reviewPhotos, more: false },
      selected: selected < 0 ? null : selected,
    };
  }

  renderFilmstrip({ page, selected }) {
    if (selected == null) {
      this.stripTiles.get(this.stripSelection)?.removeAttribute('aria-current');
      this.stripSelection = null;
      this.stripScrubbing = false;
      this.get('filmstrip').removeAttribute('data-following');
      return;
    }
    const strip = this.get('filmstrip');
    const stripScope = this.linkedPhoto ?? this.reviewPhotos;
    if (this.stripReview !== stripScope) {
      for (const tile of this.stripTiles.values()) {
        this.observer.unobserve(tile);
        this.visible.delete(tile);
      }
      strip.replaceChildren();
      this.stripTiles.clear();
      this.stripSelection = null;
      this.stripReview = stripScope;
    }
    const active = page.photos[selected].id;
    for (const photo of page.photos) {
      if (this.stripTiles.has(photo.id)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', photo.title);
      button.onclick = () => this.selectFromFilmstrip(photo.id);
      button.photo = photo;
      strip.append(button);
      this.stripTiles.set(photo.id, button);
      if (photo.mime !== raw) this.observer.observe(button);
    }
    const animate = this.stripSelection !== null;
    if (this.stripSelection === active) return;
    this.stripTiles.get(this.stripSelection)?.removeAttribute('aria-current');
    this.stripSelection = active;
    this.stripTiles.get(active).setAttribute('aria-current', 'true');
    requestAnimationFrame(() => {
      if (this.stripSelection === active) this.centerFilmstrip(animate);
    });
  }

  filmstripOffset(tile) {
    return tile.offsetLeft + (tile.offsetWidth - this.get('filmstrip').clientWidth) / 2;
  }

  centerFilmstrip(smooth = false) {
    const strip = this.get('filmstrip');
    const tile = this.stripTiles.get(this.stripSelection);
    if (!tile || this.detailPage.hidden || this.stripScrubbing) return;
    strip.removeAttribute('data-following');
    this.scrollFilmstrip(this.filmstripOffset(tile), smooth);
  }

  scrollFilmstrip(left, smooth) {
    const strip = this.get('filmstrip');
    if (Math.abs(left - strip.scrollLeft) < .5) return;
    strip.scrollTo({
      left, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
    });
  }

  followDetailSwipe(progress, smooth) {
    if (progress) this.setDetailMenuOpen(false, true);
    const tile = this.stripTiles.get(this.stripSelection);
    if (!tile || this.stripScrubbing) return;
    const strip = this.get('filmstrip');
    strip.toggleAttribute('data-following', progress !== 0);
    const neighbor = progress < 0 ? tile.previousElementSibling : tile.nextElementSibling;
    const start = this.filmstripOffset(tile);
    const end = neighbor ? this.filmstripOffset(neighbor) : start;
    this.scrollFilmstrip(start + (end - start) * Math.abs(progress), smooth);
  }

  selectFromFilmstrip(id) {
    if (this.linkedPhoto) return;
    this.gestures.interruptSwipe();
    if (this.stripScrubbing) this.finishFilmstripScroll(id);
    else this.action('select', id);
  }

  filmstripPhotoAtCenter() {
    const strip = this.get('filmstrip');
    const first = strip.firstElementChild;
    const second = first?.nextElementSibling;
    if (!second) return first?.photo;
    const start = this.filmstripOffset(first);
    const step = second.offsetLeft - first.offsetLeft;
    if (!step) return;
    const index = Math.round((strip.scrollLeft - start) / step);
    return strip.children[Math.max(0, Math.min(strip.children.length - 1, index))]?.photo;
  }

  positionScrubbedPhoto() {
    const strip = this.get('filmstrip');
    const tile = this.stripTiles.get(this.stripSelection);
    const second = strip.firstElementChild?.nextElementSibling;
    if (!tile || !second) return;
    const step = second.offsetLeft - strip.firstElementChild.offsetLeft;
    if (!step) return;
    const fraction = (this.filmstripOffset(tile) - strip.scrollLeft) / step;
    const width = this.media.clientWidth + parseFloat(getComputedStyle(this.track).getPropertyValue('--slide-gap'));
    this.track.style.transform = `translate3d(${Math.max(-1, Math.min(1, fraction)) * width}px, 0, 0)`;
  }

  finishFilmstripScroll(id = this.filmstripPhotoAtCenter()?.id) {
    if (!this.stripScrubbing) return;
    this.stripScrubbing = false;
    this.track.style.transform = '';
    if (id && id !== this.stripSelection) {
      this.action('select', id);
      return;
    }
    this.centerFilmstrip();
    const deferred = this.deferredDetail;
    if (deferred) this.loadDetailImage(deferred.photo, deferred.request);
  }

  installFilmstripScroll() {
    const strip = this.get('filmstrip');
    let frame, settling, pressed, moved;
    const begin = () => {
      if (this.stripScrubbing) return;
      this.gestures.interruptSwipe();
      strip.removeAttribute('data-following');
      this.stripScrubbing = true;
      moved = false;
    };
    strip.addEventListener('pointerdown', () => { pressed = true; begin(); }, { passive: true });
    strip.addEventListener('pointerup', () => {
      pressed = false;
      if (!moved) this.finishFilmstripScroll(this.stripSelection);
    }, { passive: true });
    strip.addEventListener('pointercancel', () => {
      pressed = false;
      if (!moved) {
        clearTimeout(settling);
        settling = setTimeout(() => {
          settling = undefined;
          if (!moved) this.finishFilmstripScroll(this.stripSelection);
        }, 180);
      }
    }, { passive: true });
    strip.addEventListener('wheel', () => {
      begin();
      clearTimeout(settling);
      settling = setTimeout(() => this.finishFilmstripScroll(), 180);
    }, { passive: true });
    const nativeEnd = 'onscrollend' in strip;
    strip.addEventListener('scroll', () => {
      if (!this.stripScrubbing) return;
      moved = true;
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!this.stripScrubbing) return;
          const photo = this.filmstripPhotoAtCenter();
          if (photo && photo.id !== this.stripSelection) this.action('select', photo.id);
          this.positionScrubbedPhoto();
        });
      }
      if (!nativeEnd || settling !== undefined) {
        clearTimeout(settling);
        settling = setTimeout(() => {
          settling = undefined;
          if (!pressed) this.finishFilmstripScroll();
        }, 180);
      }
    }, { passive: true });
    strip.addEventListener('scrollend', () => {
      if (!pressed) this.finishFilmstripScroll();
    });
    new ResizeObserver(() => this.centerFilmstrip()).observe(strip);
  }

  neighborPhoto(direction) {
    const { selected, page } = this.detailState();
    if (selected == null) return;
    return page.photos[selected + (direction === 'previous' ? -1 : 1)];
  }

  renderNeighbors() {
    for (const direction of ['previous', 'next']) {
      const photo = this.neighborPhoto(direction);
      const frame = this.neighborFrames[direction];
      if (photo?.id === frame.photoId) continue;
      frame.photoId = photo?.id;
      frame.replaceChildren();
      if (!photo || photo.mime === raw) continue;
      const thumbnail = this.tiles.get(photo.id)?.querySelector('canvas') ??
        this.stripTiles.get(photo.id)?.querySelector('canvas');
      if (thumbnail) {
        frame.append(snapshot(thumbnail, 320));
        continue;
      }
      const image = new Image();
      image.alt = '';
      frame.append(image);
      previewPhoto(photo.id, false).then(url => {
        if (frame.photoId === photo.id && image.isConnected) return showImage(image, url);
      }).catch(() => image.remove());
    }
  }

  fillTiles() {
    while (this.inflight < 3 && this.visible.size) {
      const [tile] = this.visible;
      this.visible.delete(tile);
      this.observer.unobserve(tile);
      if (!tile.isConnected) continue;
      const existing = this.tiles.get(tile.photo.id)?.querySelector('canvas');
      if (existing && tile.parentElement === this.get('filmstrip')) {
        tile.append(snapshot(existing, 96));
        continue;
      }
      this.inflight++;
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      previewPhoto(tile.photo.id, false).then(url => {
        if (tile.isConnected) return showImage(image, url);
      }).then(() => {
        if (tile.isConnected) tile.append(snapshot(image, tile.classList.contains('tile') ? 320 : 96));
      }).catch(() => {
        // Keep the filename as a fallback for unavailable previews.
      }).finally(() => {
        if (tile.hasAttribute('aria-busy')) {
          tile.removeAttribute('aria-busy');
          tile.title = tile.photo.title;
        }
        this.inflight--;
        this.fillTiles();
      });
    }
  }

  canNavigate(direction) {
    const { selected, page, loading } = this.detailState();
    if (selected == null) return false;
    if (direction === 'previous') return selected > 0;
    return selected + 1 < page.photos.length || (page.more && !loading);
  }

  navigate(direction) {
    if (!this.canNavigate(direction)) return;
    if (this.reviewPhotos) this.action('select', this.neighborPhoto(direction).id);
    else this.action(direction);
  }

  async share() {
    const photo = this.photo;
    if (!photo || this.sharing === photo) return;
    const notice = this.get('share-notice');
    const link = this.get('share-link');
    notice.textContent = '';
    link.hidden = true;
    this.sharing = photo;
    const url = photoLocation(photo.id, new URL(location.pathname, location.origin)).href;
    try {
      const payload = { url };
      if (navigator.share && (!navigator.canShare || navigator.canShare(payload))) {
        try {
          await navigator.share(payload);
          return;
        } catch (error) {
          if (error.name === 'AbortError' || this.photo !== photo) return;
        }
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          if (this.photo === photo) notice.textContent = '写真のリンクをコピーしました。';
          return;
        }
      } catch {
        // A browser can deny clipboard access after the share sheet fails.
      }
      if (this.photo === photo) {
        notice.textContent = '写真のURLを選択してコピーできます。';
        link.value = url;
        link.hidden = false;
      }
    } finally {
      if (this.sharing === photo) this.sharing = null;
    }
  }

  async showInfo() {
    const photo = this.photo;
    if (!photo) return;
    const panel = this.get('photo-info');
    const request = this.infoRequest = {};
    const notice = this.get('info-notice');
    const fields = this.get('info-fields');
    fields.replaceChildren();
    this.get('download-notice').textContent = '';
    notice.textContent = '読み込み中…';
    panel.showModal();
    try {
      const { bytes, mime, exif } = await photoInfo(photo.id);
      if (this.infoRequest !== request || !panel.open) return;
      const camera = [exif?.make, exif?.model].filter(Boolean).join(' ');
      const date = exif?.captured_at?.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1/$2/$3');
      for (const [label, value] of [
        ['ファイル名', photo.title], ['保存形式', mime.split('/')[1]?.toUpperCase()],
        ['容量', formatBytes(bytes)], ['撮影日時', date],
        ['カメラ', camera], ['ISO', exif?.iso],
      ]) {
        if (!value) continue;
        const term = document.createElement('dt');
        const description = document.createElement('dd');
        term.textContent = label;
        description.textContent = value;
        fields.append(term, description);
      }
      notice.textContent = '';
    } catch (error) {
      if (this.infoRequest === request && panel.open) notice.textContent = error.message;
    }
  }

  confirmDelete() {
    if (!this.photo || !this.state.page.can_delete || this.deleting) return;
    this.deleteTarget = this.photo;
    this.get('delete-target').textContent = this.photo.title;
    this.get('delete-notice').textContent = '';
    if (this.panel) {
      this.action('delete-message', this.photo.title);
      return this.openPanel('delete', '写真を削除しますか？');
    }
    this.get('delete-confirmation').showModal();
  }

  async deleteSelected() {
    const photo = this.deleteTarget;
    const panel = this.panel ?? this.get('delete-confirmation');
    if (this.panel && panel.dataset.panel !== 'delete') return;
    if (!panel.open || !photo || this.deleting) return;
    this.deleting = true;
    const confirm = this.get('confirm-delete');
    const cancel = this.get('cancel-delete');
    const notice = this.get('delete-notice');
    confirm.disabled = cancel.disabled = true;
    notice.textContent = '削除中…';
    if (this.panel) {
      this.action('deleting', 'true');
      this.action('delete-message', photo.title + ' · 削除中…');
    }
    try {
      await deletePhoto(photo.id);
      panel.close();
      if (this.panel) this.action('panel', '');
      this.linkedPhoto = null;
      this.action('deleted');
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      this.deleting = false;
      if (this.panel) {
        this.action('deleting', 'false');
        if (panel.open) this.action('delete-message', photo.title + ' · ' + notice.textContent);
      }
      confirm.disabled = cancel.disabled = false;
    }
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

  setDetailPageOpen(open) {
    if (open) this.galleryScrollTop = window.scrollY;
    this.detailPage.hidden = !open;
    this.toggleAttribute('data-detail-page', open);
    document.documentElement.toggleAttribute('data-photo-detail', open);
    const theme = document.querySelector('meta[name="theme-color"]');
    if (open) theme?.setAttribute('media', 'not all');
    else theme?.removeAttribute('media');
    const detailInset = parseFloat(getComputedStyle(this.detailPage).getPropertyValue('--detail-bleed')) || 0;
    window.scrollTo({ top: open ? detailInset : this.galleryScrollTop, behavior: 'instant' });
  }

  async showDetail(photo) {
    const request = ++this.imageRequest;
    this.setDetailMenuOpen(false, this.detailMenu.contains(this.shadowRoot.activeElement));
    this.photoLoad?.abort();
    this.deferredDetail = null;
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
    const previous = this.photo;
    this.photo = photo;
    if (!this.photoLink) this.syncPhotoLocation(photo);
    const interrupted = this.finishTransition?.();
    const oldImage = this.frame.firstElementChild;
    if (!photo) {
      if (this.detailPage.hidden) return;
      const tile = this.tiles.get(previous?.id);
      // Include the live drag or pinch transform before resetting the gesture.
      const bounds = oldImage && this.detailBounds(oldImage, this.frame.getBoundingClientRect());
      this.setDetailPageOpen(false);
      this.updateColumns();
      if (tile?.isConnected) tile.scrollIntoView({ block: 'nearest' });
      const target = tile?.getBoundingClientRect();
      this.transition(oldImage, tile, target, bounds, false, interrupted);
      this.gestures.reset();
      this.frame.replaceChildren();
      if (tile?.isConnected) {
        tile.focus({ preventScroll: true });
      } else {
        this.get('select-mode').focus();
      }
      return;
    }

    const { horizontal } = this.gestures.dragOffset();
    const incoming = Object.values(this.neighborFrames).find(frame => frame.photoId === photo.id)?.firstElementChild;
    const entering = this.detailPage.hidden;
    const tile = this.tiles.get(photo.id);
    const from = entering ? tile?.getBoundingClientRect() : null;
    if (entering) this.detailControlsHidden = false;
    this.gestures.reset();
    this.frame.replaceChildren();
    this.get('photo-title').textContent = photo.title;
    this.get('share-notice').textContent = '';
    this.get('share-link').hidden = true;
    const retry = this.get('retry-image');
    if (this.shadowRoot.activeElement === retry) this.get('close').focus();
    retry.hidden = true;
    const notice = this.get('media-notice');
    notice.hidden = false;
    notice.textContent = photo.mime === raw ? 'Apple ProRAW（DNG）は「写真の情報」から開けます。' : '読み込み中…';
    if (entering) {
      this.setDetailPageOpen(true);
      this.get('close').focus({ preventScroll: true });
    }
    if (photo.mime === raw) return;
    const thumbnail = tile?.querySelector('canvas') ?? this.stripTiles.get(photo.id)?.querySelector('canvas');
    const ready = incoming instanceof HTMLImageElement ? incoming.naturalWidth : incoming?.width;
    const preview = ready ? incoming : thumbnail;
    if (preview) {
      this.frame.append(snapshot(preview, 320));
      notice.hidden = true;
    }
    if (entering && thumbnail) {
      this.transition(thumbnail, tile, from, this.detailBounds(thumbnail), true, interrupted);
    } else if (!this.stripScrubbing && !horizontal && previous && previous.id !== photo.id && this.frame.animate &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const before = this.state.page.photos.findIndex(item => item.id === previous.id);
      const index = this.state.selected;
      // The frame stays at its final position during gestures; animate its image layer.
      for (const animation of this.frame.getAnimations()) animation.cancel();
      this.frame.animate([{ translate: index >= before ? '12% 0' : '-12% 0', opacity: .6 },
        { translate: '0 0', opacity: 1 }], { duration: 170, easing: 'ease-out' });
    }
    if (this.stripScrubbing && preview) {
      this.deferredDetail = { photo, request };
      return;
    }
    await this.loadDetailImage(photo, request);
  }

  async loadDetailImage(photo, request) {
    this.deferredDetail = null;
    const notice = this.get('media-notice');
    const retry = this.get('retry-image');
    const image = new Image();
    image.alt = photo.title;
    image.draggable = false;
    try {
      this.photoLoad = new AbortController();
      const blob = await loadPhotoFile(photo.id, this.photoLoad.signal);
      if (request !== this.imageRequest) return;
      this.photoUrl = URL.createObjectURL(blob);
      await showImage(image, this.photoUrl);
      if (request !== this.imageRequest) return;
      notice.hidden = true;
      this.frame.replaceChildren(image);
    } catch (error) {
      if (request === this.imageRequest) {
        notice.hidden = false;
        notice.textContent = error.message;
        retry.hidden = false;
      }
    }
  }

  detailBounds(image, transformedFrame) {
    if (!image) return;
    const originalWidth = image.naturalWidth || image.width;
    const originalHeight = image.naturalHeight || image.height;
    if (!originalWidth || !originalHeight) return;
    const box = transformedFrame ?? this.media.getBoundingClientRect();
    const scale = Math.min((transformedFrame?.width ?? this.track.clientWidth) / originalWidth,
      (transformedFrame?.height ?? this.track.clientHeight) / originalHeight);
    const width = originalWidth * scale;
    const height = originalHeight * scale;
    return { width, height, left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2 };
  }

  transition(source, tile, thumb, detail, opening, interrupted) {
    const visible = box => box?.width > 0 && box.height > 0 && box.top < innerHeight && box.top + box.height > 0;
    if (!source?.animate || !visible(thumb) || !visible(detail) ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // Keep one fixed-size image. Animate its center, uniform scale and crop
    // instead of forcing layout and re-sampling object-fit on every frame.
    const hero = opening ? snapshot(source, 320) : source;
    hero.className = 'hero';
    hero.style.width = detail.width + 'px';
    hero.style.height = detail.height + 'px';
    const pose = box => {
      const scale = Math.max(box.width / detail.width, box.height / detail.height);
      const x = box.left + (box.width - detail.width) / 2;
      const y = box.top + (box.height - detail.height) / 2;
      const cropX = Math.max(0, (detail.width - box.width / scale) / 2);
      const cropY = Math.max(0, (detail.height - box.height / scale) / 2);
      return {
        transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`,
        clipPath: `inset(${cropY}px ${cropX}px)`,
      };
    };
    const grid = this.shadowRoot.querySelector('.library-content');
    const backdrop = opening ? this.detailPage : document.createElement('div');
    if (opening) {
      grid.inert = true;
      grid.style.setProperty('--gallery-offset', (window.scrollY - this.galleryScrollTop) + 'px');
      grid.classList.add('behind-detail');
    } else {
      backdrop.className = 'hero-backdrop';
      this.shadowRoot.append(backdrop);
    }
    tile.classList.add('hero-target');
    this.frame.classList.add('leaving');
    this.shadowRoot.append(hero);
    const start = interrupted?.tile === tile ? interrupted : null;
    const timing = { duration: opening ? 360 : 310, easing: 'cubic-bezier(.22,.82,.25,1)', fill: 'both' };
    const motion = hero.animate([start?.pose ?? pose(opening ? thumb : detail), pose(opening ? detail : thumb)], timing);
    const fade = backdrop.animate([{ opacity: start?.opacity ?? (opening ? 0 : 1) }, { opacity: opening ? 1 : 0 }], timing);
    const finish = () => {
      if (this.finishTransition !== cancel) return;
      this.finishTransition = null;
      motion.cancel();
      fade.cancel();
      hero.remove();
      tile.classList.remove('hero-target');
      this.frame.classList.remove('leaving');
      if (opening) {
        grid.classList.remove('behind-detail');
        grid.style.removeProperty('--gallery-offset');
        grid.inert = false;
      } else backdrop.remove();
    };
    const cancel = () => {
      const { transform, clipPath } = getComputedStyle(hero);
      const opacity = getComputedStyle(backdrop).opacity;
      finish();
      return { tile, pose: { transform, clipPath }, opacity };
    };
    this.finishTransition = cancel;
    Promise.all([motion.finished, fade.finished]).then(finish, finish);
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
      const origin = tile ? { x: tile.left + tile.width / 2, y: tile.top + tile.height / 2 } : center;
      pinch = {
        initial: Math.max(1, distance(event.touches)),
        start: center, ratio: 1, columns: this.columns, maxColumns: this.maxColumns, anchor, origin,
        viewportCenter: { x: document.documentElement.clientWidth / 2, y: window.innerHeight / 2 },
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
      const scale = Math.max(pinch.columns / pinch.maxColumns, Math.min(pinch.columns, pinch.ratio));
      const weight = pinch.anchor ? Math.min(1, Math.abs(Math.log(pinch.ratio)) / .6) : 0;
      const x = (center.x - pinch.start.x) * (1 - weight) + (pinch.viewportCenter.x - pinch.origin.x) * weight;
      const y = (center.y - pinch.start.y) * (1 - weight) + (pinch.viewportCenter.y - pinch.origin.y) * weight;
      this.grid.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    }, { passive: false });
    const finish = event => {
      if (!pinch || (event.type !== 'touchcancel' && event.touches.length >= 2)) return;
      this.maxColumns = this.columnLimit();
      const ratio = event.type === 'touchcancel' ? 1 : pinch.ratio;
      const columns = pinchColumns(pinch.columns, ratio, this.maxColumns);
      this.ignoreClicksUntil = performance.now() + 350;
      if (this.grid.style.transform) this.settleGrid({
        anchor: pinch.anchor, columns,
        centered: event.type !== 'touchcancel' && columns !== pinch.columns,
      });
      else {
        this.grid.style.transformOrigin = '';
        this.setColumns(columns);
      }
      this.grid.classList.remove('pinching');
      pinch.anchor?.classList.remove('pinch-target');
      const changed = columns !== pinch.columns;
      pinch = null;
      this.gridPinching = false;
      if (changed) this.action('columns', String(columns));
      this.loadNearEnd();
    };
    this.grid.addEventListener('touchend', finish, { passive: true });
    this.grid.addEventListener('touchcancel', finish, { passive: true });
  }
}

customElements.define('remio-library', PhotoLibrary);
window.remioBindLibrary = (element, action) => { element.action = (name, value = '') => action(name, value); };
window.remioRenderLibrary = (element, json) => element.render(JSON.parse(json));

window.remioPanelAction = action => {
  const library = document.getElementById('photo-library');
  if (!library.panel?.open) return;
  if (action === 'close') library.closePanel();
  if (action === 'pick') library.get('pick-more').click();
  if (action === 'delete') library.deleteSelected();
};
