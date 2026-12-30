use crate::{library::Library, message};
use serde::{Deserialize, Serialize};
use std::{cell::RefCell, collections::HashMap};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use web_sys::{Blob, File, Url};
use whisker::prelude::*;

const MAX_FILES: usize = 50;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = remioFormatBytes)]
    pub(crate) fn format_bytes(bytes: f64) -> String;

    #[wasm_bindgen(catch, js_name = remioPreparePhoto)]
    async fn prepare_photo(file: Blob) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(catch, js_name = remioSavePhoto)]
    async fn save_photo(
        id: String,
        title: String,
        file: Blob,
        on_uploading: &js_sys::Function,
    ) -> Result<JsValue, JsValue>;
}

thread_local! {
    pub static PICKED: RefCell<Vec<File>> = const { RefCell::new(Vec::new()) };
    static FILES: RefCell<HashMap<String, Blob>> = RefCell::new(HashMap::new());
}

#[derive(Clone, Serialize)]
pub struct Entry {
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) bytes: u64,
    pub(crate) status: &'static str,
    pub(crate) notice: String,
    pub(crate) preview: Option<Preview>,
}

#[derive(Deserialize)]
struct SavedPhoto {
    bytes: Option<u64>,
    conversion_failed: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Preview {
    pub(crate) preview_url: String,
    pub(crate) bytes: u64,
}

impl Preview {
    fn revoke(self) {
        let _ = Url::revoke_object_url(&self.preview_url);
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
    pub selection: RwSignal<u32>,
}

impl Upload {
    pub fn new() -> Self {
        Self {
            entries: signal(Vec::new()),
            busy: signal(false),
            notice: signal(String::new()),
            progress: signal(None),
            selection: signal(0),
        }
    }

    pub fn pick(self) {
        let files = PICKED.take();
        if files.is_empty() || self.busy.get_untracked() {
            return;
        }
        let mut overflow = files.len() > MAX_FILES;
        let mut entries = self.entries.get_untracked();
        entries.retain_mut(|entry| {
            if entry.status != "saved" {
                return true;
            }
            if let Some(preview) = entry.preview.take() {
                preview.revoke();
            }
            false
        });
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
                preview: None,
            };
            match validate(&file, &entry) {
                Ok(blob) => {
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
        self.selection
            .update(|selection| *selection = selection.wrapping_add(1));
        self.prepare();
    }

    pub fn remove(self, id: &str) {
        if self.busy.get_untracked() {
            return;
        }
        FILES.with_borrow_mut(|files| files.remove(id));
        self.entries.update(|entries| {
            if let Some(index) = entries.iter().position(|entry| entry.id == id)
                && let Some(preview) = entries.remove(index).preview
            {
                preview.revoke();
            }
        });
        self.notice.set(String::new());
    }

    fn prepare(self) {
        let files = self.entries.with(|entries| {
            entries
                .iter()
                .filter(|entry| entry.status == "queued")
                .filter_map(|entry| {
                    FILES
                        .with_borrow(|files| files.get(&entry.id).cloned())
                        .map(|file| (entry.id.clone(), file))
                })
                .collect::<Vec<_>>()
        });
        if files.is_empty() {
            return;
        }
        let Some(dispatcher) = whisker::runtime_dispatcher() else {
            return;
        };
        let total = files.len();
        self.busy.set(true);
        self.progress.set(Some(BatchProgress {
            completed: 0,
            total,
        }));
        spawn_local(async move {
            for (index, (id, file)) in files.into_iter().enumerate() {
                let preparing = id.clone();
                dispatcher.post(move || self.update(&preparing, "preparing", "変換中…".into()));
                let result = prepare_photo(file)
                    .await
                    .map_err(|error| message(error, "AVIF を作成できませんでした。"))
                    .and_then(|json| {
                        serde_json::from_str::<Preview>(&json.as_string().unwrap_or_default())
                            .map_err(|_| "変換結果を確認できませんでした。".into())
                    });
                dispatcher.post(move || {
                    match result {
                        Ok(preview) => self.entries.update(|entries| {
                            if let Some(entry) = entries.iter_mut().find(|entry| entry.id == id) {
                                entry.status = "ready";
                                entry.notice.clear();
                                entry.preview = Some(preview);
                            } else {
                                preview.revoke();
                            }
                        }),
                        Err(reason) => {
                            FILES.with_borrow_mut(|files| files.remove(&id));
                            self.update(&id, "conversion-failed", reason);
                        }
                    }
                    self.progress.set(Some(BatchProgress {
                        completed: index + 1,
                        total,
                    }));
                });
            }
            dispatcher.post(move || {
                self.busy.set(false);
                self.progress.set(None);
            });
        });
    }

    pub fn save(self, library: Library) {
        if self.busy.get_untracked() {
            return;
        }
        let entries = self.entries.with(|entries| {
            entries
                .iter()
                .filter(|e| matches!(e.status, "ready" | "failed"))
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
        self.notice.set(String::new());
        let total = entries.len();
        self.progress.set(Some(BatchProgress {
            completed: 0,
            total,
        }));
        spawn_local(async move {
            let mut saved = 0;
            let mut conversion_failed = 0;
            let mut failed = 0;
            for (index, entry) in entries.into_iter().enumerate() {
                let id = entry.id.clone();
                dispatcher.post(move || {
                    self.update(&id, "saving", "アップロード中…".into());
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
                                conversion_failed: Some(reason),
                                ..
                            }) => ("conversion-failed", reason),
                            Some(SavedPhoto {
                                bytes: Some(bytes), ..
                            }) => {
                                saved += 1;
                                FILES.with_borrow_mut(|files| files.remove(&id));
                                (
                                    "saved",
                                    format!(
                                        "可逆 AVIF で保存済み · {}",
                                        format_bytes(bytes as f64)
                                    ),
                                )
                            }
                            _ => ("failed", "保存結果を確認できませんでした。".into()),
                        }
                    }
                    Err(error) => ("failed", error),
                };
                conversion_failed += usize::from(status == "conversion-failed");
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
                if conversion_failed > 0 {
                    summary.push_str(&format!(" 変換できなかった写真 {conversion_failed}件。"));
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
            }
        });
    }
}

fn validate(file: &File, entry: &Entry) -> Result<Blob, &'static str> {
    let name = entry.title.to_ascii_lowercase();
    let extension = name.rsplit_once('.').map_or("", |(_, ext)| ext);
    let file_type = file.type_();
    let mime = match (file_type.as_str(), extension) {
        ("image/jpeg" | "image/png", _) => file_type.as_str(),
        ("image/heic" | "image/x-heic", _) | ("" | "application/octet-stream", "heic") => {
            "image/heic"
        }
        ("image/heif" | "image/x-heif", _) | ("" | "application/octet-stream", "heif") => {
            "image/heif"
        }
        ("" | "application/octet-stream", "jpg" | "jpeg") => "image/jpeg",
        ("" | "application/octet-stream", "png") => "image/png",
        _ => {
            return Err(
                "この形式の可逆 AVIF 変換には対応していません。JPEG、PNG、HEIC／HEIF を選択してください。",
            );
        }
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
    if entry.bytes > 20 * 1024 * 1024 {
        return Err("写真は20 MiBまで選択できます。");
    }
    file.slice_with_f64_and_f64_and_content_type(0.0, file.size(), mime)
        .map_err(|_| "写真を読み込めませんでした。")
}
