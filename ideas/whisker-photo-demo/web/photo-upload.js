async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok || response.redirected) {
    const messages = {
      400: '写真の情報を確認してください。',
      401: '写真ライブラリを使うにはログインしてください。',
      403: 'この写真ライブラリにアクセスする権限がありません。',
      404: '保存済みの写真が見つかりません。',
      409: '同じ保存 ID で別の写真が登録されています。',
      411: 'アップロード時に写真の容量をサーバーへ送信できませんでした。',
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

export async function loadPhotoFile(id, signal) {
  const url = await previewPhoto(id, false);
  const response = await api(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  return response.blob();
}

export async function photoInfo(id) {
  return (await api(`/api/photos/${encodeURIComponent(id)}/info`, { signal: AbortSignal.timeout(15_000) })).json();
}

export async function deletePhoto(id) {
  await api(`/api/photos/${id}`, { method: 'DELETE', signal: AbortSignal.timeout(20_000) });
}

async function prepare(file) {
  const result = await runWorker(file);
  if (!result.interrupted) return result;
  // A fresh worker can recover from a failed script load or a worker crash.
  // Keep metadata already extracted by the first worker if the retry stops early.
  return runWorker(file, result.exif);
}

function runWorker(file, exif = {}) {
  return new Promise(resolve => {
    let worker;
    let timeout;
    const fallback = (interrupted, explanation) => ({
      exif, interrupted,
      reason: explanation,
    });
    const finish = data => {
      clearTimeout(timeout);
      worker?.terminate();
      resolve(data);
    };
    try {
      worker = new Worker(new URL('./avif-worker.js', import.meta.url), { type: 'module' });
      timeout = setTimeout(() => finish(fallback(false, '変換が制限時間内に完了しませんでした。')), 90_000);
      worker.onmessage = ({ data }) => {
        if (data.exif && Object.values(data.exif).some(value => value !== undefined)) exif = data.exif;
        if (data.done) finish({ ...data, exif });
      };
      worker.onerror = worker.onmessageerror = () => finish(fallback(true, '変換処理が中断されました。'));
      worker.postMessage({ file });
    } catch {
      finish(fallback(true, '変換処理を開始できませんでした。'));
    }
  });
}

const avifDrafts = new WeakMap();

function draft(file) {
  if (!avifDrafts.has(file)) {
    avifDrafts.set(file, prepare(file).then(result => {
      if (result.interrupted) avifDrafts.delete(file);
      return result;
    }));
  }
  return avifDrafts.get(file);
}

window.remioPreparePhoto = async file => {
  const { blob, reason } = await draft(file);
  if (blob?.type !== 'image/avif') throw new Error(reason || '可逆 AVIF を作成できませんでした。');
  return JSON.stringify({
    bytes: blob.size,
    preview_url: URL.createObjectURL(blob),
  });
};

window.remioSavePhoto = async (id, title, file, onUploading) => {
  const { blob, exif, reason } = await draft(file);
  if (blob?.type !== 'image/avif') {
    return JSON.stringify({ conversion_failed: reason || '可逆 AVIF を作成できませんでした。' });
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const headers = {
    'Content-Type': blob.type,
    'X-Remio-Storage-Mode': 'avif-only',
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
