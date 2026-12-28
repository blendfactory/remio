async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok || response.redirected) {
    const messages = {
      400: '写真の情報を確認してください。',
      401: '写真ライブラリを使うにはログインしてください。',
      403: 'この写真ライブラリにアクセスする権限がありません。',
      404: '保存済みの写真が見つかりません。',
      409: '同じ保存 ID で別の写真が登録されています。',
      413: '写真が保存できるサイズを超えています。',
      415: '対応する写真ファイルを選択してください。',
      429: '今日の写真操作の上限に達しました。日本時間の午前9時以降に再試行してください。',
      507: '家族の写真ライブラリが保存容量の上限に達しました。',
    };
    throw new Error(messages[response.status] || '接続を確認して再試行してください。');
  }
  return response;
}

window.remioListPhotos = async (query, after) => {
  const params = new URLSearchParams({ q: query });
  if (after) params.set('after', after);
  return (await api(`/api/photos?${params}`, { signal: AbortSignal.timeout(20_000) })).text();
};

export async function previewPhoto(id, download) {
  const { url } = await (await api(`/api/photos/${id}?download=${download}`, { signal: AbortSignal.timeout(15_000) })).json();
  return url;
}

function prepare(file, allowAvif) {
  return new Promise(resolve => {
    let worker;
    let timeout;
    let exif = {};
    const fallback = () => ({
      blob: file, exif,
      reason: allowAvif ? '変換が完了しませんでした。原本を保存するか選んでください。' : '',
    });
    const finish = data => {
      clearTimeout(timeout);
      worker?.terminate();
      resolve(data);
    };
    try {
      worker = new Worker(new URL('./avif-worker.js', import.meta.url), { type: 'module' });
      timeout = setTimeout(() => finish(fallback()), 90_000);
      worker.onmessage = ({ data }) => {
        if (data.blob) finish(data);
        else exif = data.exif;
      };
      worker.onerror = () => finish(fallback());
      worker.postMessage({ file, allowAvif });
    } catch {
      finish(fallback());
    }
  });
}

const prepared = new WeakMap();
const avifDrafts = new WeakMap();
const avifInputs = new Set(['image/jpeg', 'image/heic', 'image/heif', 'image/png']);

function draft(file) {
  if (!avifDrafts.has(file)) avifDrafts.set(file, prepare(file, avifInputs.has(file.type)));
  return avifDrafts.get(file);
}

window.remioComparePhoto = async file => {
  const { blob, reason } = await draft(file);
  if (blob === file || blob.type !== 'image/avif' || blob.size >= file.size) {
    throw new Error(reason || '小さい可逆 AVIF 版を作成できませんでした。');
  }
  return JSON.stringify({
    original_url: URL.createObjectURL(file),
    avif_url: URL.createObjectURL(blob),
    bytes: blob.size,
  });
};

window.remioSavePhoto = async (id, title, file, useOriginal, onUploading) => {
  if (useOriginal && !prepared.has(file)) {
    prepared.set(file, avifDrafts.get(file)?.then(({ exif }) => ({ blob: file, exif })) ?? prepare(file, false));
  }
  const { blob, exif, reason } = await (useOriginal ? prepared.get(file) : draft(file));
  if (!useOriginal && reason) return JSON.stringify({ original_required: reason });
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const headers = {
    'Content-Type': blob.type,
    'X-Remio-Storage-Mode': blob.type === 'image/avif' && file.type !== blob.type ? 'avif-only' : 'original',
    'X-Remio-Title': encodeURIComponent(title),
    'X-Remio-SHA256': Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
  };
  const metadata = JSON.stringify(exif);
  if (metadata !== '{}') headers['X-Remio-Exif'] = encodeURIComponent(metadata);
  onUploading?.();
  const response = await api(`/api/photos/${id}`, {
    method: 'PUT', headers, body: blob, signal: AbortSignal.timeout(120_000),
  });
  if (response.status !== 204) throw new Error('保存できませんでした。接続を確認して再試行してください。');
  return JSON.stringify({ bytes: blob.size });
};
