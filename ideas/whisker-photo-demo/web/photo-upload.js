window.remioOptimizePhoto = (file, signal) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./avif-worker.js', import.meta.url), { type: 'module' });
  const finish = (callback, value) => {
    signal.removeEventListener('abort', abort);
    worker.terminate();
    callback(value);
  };
  const abort = () => finish(reject, new DOMException('Canceled', 'AbortError'));
  signal.addEventListener('abort', abort, { once: true });
  worker.onmessage = ({ data }) => finish(resolve, data);
  worker.onerror = () => finish(reject, new Error('このブラウザで AVIF 変換を起動できませんでした。'));
  worker.postMessage(file);
});

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok || response.redirected) {
    const messages = {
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

window.remioListPhotos = async (query, offset) => {
  const params = new URLSearchParams({ q: query, offset: String(offset) });
  return (await api(`/api/photos?${params}`)).text();
};

window.remioPreviewPhoto = async (id, download) => {
  const { url } = await (await api(`/api/photos/${id}?download=${download}`)).json();
  return url;
};

window.remioOpenPhoto = url => window.location.assign(url);

window.remioSavePhoto = async (id, mode, title, mime, blob) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const headers = {
    'Content-Type': mime,
    'X-Remio-Storage-Mode': mode,
    'X-Remio-Title': encodeURIComponent(title),
    'X-Remio-SHA256': Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
  };
  const response = await api(`/api/photos/${id}`, { method: 'PUT', headers, body: blob });
  if (response.status !== 204) {
    throw new Error('保存できませんでした。接続を確認して再試行してください。');
  }
};
