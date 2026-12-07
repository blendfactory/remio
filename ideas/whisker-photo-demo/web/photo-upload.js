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

window.remioSavePhoto = async (id, mode, mime, blob) => {
  const headers = { 'Content-Type': mime, 'X-Remio-Storage-Mode': mode };
  if (mime === 'image/x-adobe-dng') {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    headers['X-Remio-SHA256'] = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  const response = await fetch(`/api/uploads/${id}`, {
    method: 'PUT',
    headers,
    body: blob,
  });
  if (response.status !== 204) {
    throw new Error(response.status === 409
      ? 'この写真は別の方法で保存済みです。'
      : '保存できませんでした。接続を確認して再試行してください。');
  }
};
