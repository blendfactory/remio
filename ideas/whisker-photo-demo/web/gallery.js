import { loadPhotoFile } from './photo-upload.js';

// This read-only route uses the same library and Access-protected preview API.
window.remioGalleryEnabled = () => new URL(location.href).searchParams.has('gallery');
if (window.remioGalleryEnabled()) {
  document.getElementById('photo-library').remove();
  const root = document.getElementById('whisker-root');
  document.body.append(root);
  root.style.height = '100dvh';
}

let active = [];
window.remioGalleryPage = async (query, after) => {
  const page = JSON.parse(await window.remioListPhotos(query, after));
  // Keep at most one page of blobs. Never pass expiring preview links to the UI.
  const batch = page.photos.slice(0, 12);
  const items = [];
  try {
    for (let i = 0; i < batch.length; i += 3) {
      await Promise.allSettled(batch.slice(i, i + 3).map(async photo => {
        const file = await loadPhotoFile(photo.id, AbortSignal.timeout(30000));
        photo.src = URL.createObjectURL(file);
        items.push(photo.src);
      }));
    }
    if (items.length !== batch.length) throw new Error('Preview unavailable');
    const result = JSON.stringify({ photos: batch, more: page.more || page.photos.length > batch.length });
    active.forEach(url => URL.revokeObjectURL(url));
    active = items;
    return result;
  } catch (error) {
    items.forEach(url => URL.revokeObjectURL(url));
    throw error;
  }
};

window.remioGalleryShare = async id => {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('photo', id);
  if (navigator.share) {
    await navigator.share({url: url.href});
    return '';
  }
  await navigator.clipboard.writeText(url.href);
  return '写真のリンクをコピーしました';
};
