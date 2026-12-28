use crate::{library::Library, message};
use serde::{Deserialize, Serialize};
use std::{cell::RefCell, collections::HashMap};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use web_sys::{Blob, File, Url};
use whisker::prelude::*;

const MAX_FILES: usize = 50;
const DNG: &str = "image/x-adobe-dng";

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_name = remioComparePhoto)]
    async fn compare_photo(file: Blob) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(catch, js_name = remioSavePhoto)]
    async fn save_photo(
        id: String,
        title: String,
        file: Blob,
        use_original: bool,
        on_uploading: &js_sys::Function,
    ) -> Result<JsValue, JsValue>;
}

thread_local! {
    pub static PICKED: RefCell<Vec<File>> = const { RefCell::new(Vec::new()) };
    static FILES: RefCell<HashMap<String, Blob>> = RefCell::new(HashMap::new());
}

#[derive(Clone, Serialize)]
pub struct Entry {
    id: String,
    title: String,
    bytes: u64,
    status: &'static str,
    notice: String,
    can_compare: bool,
    use_original: bool,
    comparison: Option<Comparison>,
}

#[derive(Deserialize)]
struct SavedPhoto {
    bytes: Option<u64>,
    original_required: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Comparison {
    original_url: String,
    avif_url: String,
    bytes: u64,
}

impl Comparison {
    fn revoke(self) {
        let _ = Url::revoke_object_url(&self.original_url);
        let _ = Url::revoke_object_url(&self.avif_url);
    }
}

#[derive(Clone, Copy, Serialize)]
pub struct BatchProgress {
    pub completed: usize,
    pub total: usize,
}

#[derive(Clone, Copy)]
pub struct Upload {
    pub entries: RwSignal<Vec<Entry>>,
    pub busy: RwSignal<bool>,
    pub notice: RwSignal<String>,
    pub progress: RwSignal<Option<BatchProgress>>,
}

impl Upload {
    pub fn new() -> Self {
        Self {
            entries: signal(Vec::new()),
            busy: signal(false),
            notice: signal(String::new()),
            progress: signal(None),
        }
    }

    pub fn pick(self) {
        let files = PICKED.take();
        if files.is_empty() || self.busy.get_untracked() {
            return;
        }
        let mut overflow = files.len() > MAX_FILES;
        let mut entries = self.entries.get_untracked();
        entries.retain(|entry| entry.status != "saved");
        let Ok(crypto) = web_sys::window().unwrap().crypto() else {
            self.notice
                .set("このブラウザでは保存を開始できませんでした。".into());
            return;
        };
        for file in files {
            if entries.len() == MAX_FILES {
                overflow = true;
                break;
            }
            let id = crypto.random_uuid();
            let title = file.name();
            let bytes = file.size() as u64;
            let mut entry = Entry {
                id: id.clone(),
                title,
                bytes,
                status: "queued",
                notice: String::new(),
                can_compare: false,
                use_original: false,
                comparison: None,
            };
            match validate(&file, &entry) {
                Ok(blob) => {
                    entry.can_compare = matches!(
                        blob.type_().as_str(),
                        "image/jpeg" | "image/png" | "image/heic" | "image/heif"
                    );
                    FILES.with_borrow_mut(|files| files.insert(id, blob));
                }
                Err(error) => {
                    entry.status = "invalid";
                    entry.notice = error.into();
                }
            }
            entries.push(entry);
        }
        self.notice.set(if overflow {
            "一度に追加できる写真は50件までです。".into()
        } else {
            String::new()
        });
        self.entries.set(entries);
    }

    pub fn remove(self, id: &str) {
        if self.busy.get_untracked() {
            return;
        }
        FILES.with_borrow_mut(|files| files.remove(id));
        self.entries.update(|entries| {
            if let Some(index) = entries.iter().position(|entry| entry.id == id) {
                if let Some(comparison) = entries.remove(index).comparison {
                    comparison.revoke();
                }
            }
        });
        self.notice.set(String::new());
    }

    pub fn compare(self, id: String) {
        if self.busy.get_untracked()
            || !self.entries.with(|entries| {
                entries.iter().any(|entry| {
                    entry.id == id
                        && entry.status == "queued"
                        && entry.can_compare
                        && entry.comparison.is_none()
                })
            })
        {
            return;
        }
        let Some(file) = FILES.with_borrow(|files| files.get(&id).cloned()) else {
            return;
        };
        let Some(dispatcher) = whisker::runtime_dispatcher() else {
            return;
        };
        self.busy.set(true);
        self.notice.set("端末で可逆 AVIF を作成中…".into());
        spawn_local(async move {
            let result = compare_photo(file)
                .await
                .map_err(|error| message(error, "AVIF を作成できませんでした。"))
                .and_then(|json| {
                    serde_json::from_str::<Comparison>(&json.as_string().unwrap_or_default())
                        .map_err(|_| "比較を表示できませんでした。".into())
                });
            dispatcher.post(move || {
                self.busy.set(false);
                match result {
                    Ok(comparison) => {
                        self.notice.set(String::new());
                        self.entries.update(|entries| {
                            if let Some(entry) = entries.iter_mut().find(|entry| entry.id == id) {
                                entry.comparison = Some(comparison);
                            } else {
                                comparison.revoke();
                            }
                        });
                    }
                    Err(error) => self.notice.set(error),
                }
            });
        });
    }

    pub fn choose_original(self, id: &str) {
        if self.busy.get_untracked() {
            return;
        }
        self.entries.update(|entries| {
            if let Some(entry) = entries.iter_mut().find(|e| {
                e.id == id && matches!(e.status, "queued" | "needs-original") && e.can_compare
            }) {
                entry.use_original = !entry.use_original;
                if entry.status == "needs-original" {
                    entry.status = "queued";
                    entry.notice.clear();
                }
            }
        });
    }

    pub fn choose_pending_originals(self) {
        if self.busy.get_untracked() {
            return;
        }
        self.entries.update(|entries| {
            for entry in entries
                .iter_mut()
                .filter(|entry| entry.status == "needs-original")
            {
                entry.use_original = true;
                entry.status = "queued";
                entry.notice.clear();
            }
        });
        self.notice.set(String::new());
    }

    pub fn save(self, library: Library) {
        if self.busy.get_untracked() {
            return;
        }
        let entries = self.entries.with(|entries| {
            entries
                .iter()
                .filter(|e| matches!(e.status, "queued" | "failed"))
                .cloned()
                .collect::<Vec<_>>()
        });
        if entries.is_empty() {
            return;
        }
        let Some(dispatcher) = whisker::runtime_dispatcher() else {
            return;
        };
        self.busy.set(true);
        let total = entries.len();
        self.progress.set(Some(BatchProgress {
            completed: 0,
            total,
        }));
        spawn_local(async move {
            let mut saved = 0;
            let mut needs_original = 0;
            let mut failed = 0;
            for (index, entry) in entries.into_iter().enumerate() {
                let id = entry.id.clone();
                let converting = entry.can_compare && !entry.use_original;
                dispatcher.post(move || {
                    let label = if converting { "変換中" } else { "準備中" };
                    self.notice.set(format!("{label} {}/{}", index + 1, total));
                    self.update(&id, "preparing", format!("{label}…"));
                });
                let file = FILES.with_borrow(|files| files.get(&entry.id).cloned());
                let result = match file {
                    Some(file) => {
                        let id = entry.id.clone();
                        let on_upload = dispatcher.clone();
                        let uploading = Closure::<dyn FnMut()>::new(move || {
                            let id = id.clone();
                            on_upload.post(move || {
                                self.notice
                                    .set(format!("アップロード中 {}/{}", index + 1, total));
                                self.update(&id, "saving", "アップロード中…".into());
                            });
                        });
                        save_photo(
                            entry.id.clone(),
                            entry.title,
                            file,
                            entry.use_original,
                            uploading.as_ref().unchecked_ref(),
                        )
                        .await
                        .map_err(|error| message(error, "保存できませんでした。"))
                    }
                    None => Err("写真を読み込めませんでした。".into()),
                };
                let id = entry.id;
                let (status, notice) = match result {
                    Ok(result) => {
                        let result = result
                            .as_string()
                            .and_then(|json| serde_json::from_str::<SavedPhoto>(&json).ok());
                        match result {
                            Some(SavedPhoto {
                                original_required: Some(reason),
                                ..
                            }) => ("needs-original", reason),
                            Some(SavedPhoto {
                                bytes: Some(bytes), ..
                            }) => {
                                saved += 1;
                                FILES.with_borrow_mut(|files| files.remove(&id));
                                let notice = if bytes < entry.bytes {
                                    format!(
                                        "可逆 AVIF で保存済み（{} バイト削減）",
                                        entry.bytes - bytes
                                    )
                                } else {
                                    "保存済み".into()
                                };
                                ("saved", notice)
                            }
                            _ => ("failed", "保存結果を確認できませんでした。".into()),
                        }
                    }
                    Err(error) => ("failed", error),
                };
                needs_original += usize::from(status == "needs-original");
                failed += usize::from(status == "failed");
                dispatcher.post(move || {
                    self.update(&id, status, notice);
                    self.progress.set(Some(BatchProgress {
                        completed: index + 1,
                        total,
                    }));
                });
            }
            dispatcher.post(move || {
                self.busy.set(false);
                self.progress.set(None);
                let mut summary = format!("{total}件中{saved}件を保存しました。");
                if needs_original > 0 {
                    summary.push_str(&format!(" 原本の選択待ち {needs_original}件。"));
                }
                if failed > 0 {
                    summary.push_str(&format!(" 再試行できる写真 {failed}件。"));
                }
                self.notice.set(summary);
                if saved > 0 {
                    library.refresh();
                }
            });
        });
    }

    fn update(self, id: &str, status: &'static str, notice: String) {
        self.entries.update(|entries| {
            if let Some(entry) = entries.iter_mut().find(|entry| entry.id == id) {
                entry.status = status;
                entry.notice = notice;
                if status == "saved" {
                    if let Some(comparison) = entry.comparison.take() {
                        comparison.revoke();
                    }
                }
            }
        });
    }
}

fn validate(file: &File, entry: &Entry) -> Result<Blob, &'static str> {
    let name = entry.title.to_ascii_lowercase();
    let extension = name.rsplit_once('.').map_or("", |(_, ext)| ext);
    let file_type = file.type_();
    let mime = match (file_type.as_str(), extension) {
        ("image/jpeg" | "image/png" | "image/webp" | "image/avif" | "image/gif", _) => {
            file_type.as_str()
        }
        ("image/heic" | "image/x-heic", _) | ("" | "application/octet-stream", "heic") => {
            "image/heic"
        }
        ("image/heif" | "image/x-heif", _) | ("" | "application/octet-stream", "heif") => {
            "image/heif"
        }
        ("image/heic-sequence", _) | ("" | "application/octet-stream", "heics") => {
            "image/heic-sequence"
        }
        ("image/heif-sequence", _) | ("" | "application/octet-stream", "heifs") => {
            "image/heif-sequence"
        }
        (DNG | "image/dng", _)
        | ("" | "application/octet-stream" | "image/tiff" | "image/x-dcraw", "dng") => DNG,
        ("" | "application/octet-stream", "jpg" | "jpeg") => "image/jpeg",
        ("" | "application/octet-stream", "png") => "image/png",
        ("" | "application/octet-stream", "webp") => "image/webp",
        ("" | "application/octet-stream", "avif") => "image/avif",
        ("" | "application/octet-stream", "gif") => "image/gif",
        _ => return Err("対応する写真ファイルを選択してください。"),
    };
    if entry.title.trim().is_empty()
        || entry.title.chars().count() > 240
        || entry.title.chars().any(char::is_control)
    {
        return Err("ファイル名を確認してください。");
    }
    if entry.bytes == 0 {
        return Err("空のファイルは保存できません。");
    }
    if entry.bytes > (if mime == DNG { 90 } else { 20 }) * 1024 * 1024 {
        return Err(if mime == DNG {
            "ProRAW（DNG）は90 MiBまで保存できます。"
        } else {
            "写真は20 MiBまで保存できます。"
        });
    }
    file.slice_with_f64_and_f64_and_content_type(0.0, file.size(), mime)
        .map_err(|_| "写真を読み込めませんでした。")
}
