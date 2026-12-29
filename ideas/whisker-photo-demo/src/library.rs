use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use whisker::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_name = remioListPhotos)]
    async fn list_photos(query: String, after: String) -> Result<JsValue, JsValue>;
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Photo {
    pub id: String,
    title: String,
    mime: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct Page {
    pub photos: Vec<Photo>,
    pub more: bool,
    #[serde(default)]
    pub can_delete: bool,
}

#[derive(Clone, Copy)]
pub struct Library {
    pub page: RwSignal<Page>,
    pub notice: RwSignal<String>,
    pub loading: RwSignal<bool>,
    pub failed: RwSignal<bool>,
    pub selected: RwSignal<Option<usize>>,
    pub columns: RwSignal<u8>,
    pub revision: RwSignal<u32>,
    query: RwSignal<String>,
    pending_next: RwSignal<bool>,
    refresh_after_detail: RwSignal<bool>,
}

impl Library {
    pub fn new() -> Self {
        Self {
            page: signal(Page::default()),
            notice: signal(String::new()),
            loading: signal(false),
            failed: signal(false),
            selected: signal(None),
            columns: signal(3),
            revision: signal(0),
            query: signal(String::new()),
            pending_next: signal(false),
            refresh_after_detail: signal(false),
        }
    }

    pub fn refresh(self) {
        if self.selected.get_untracked().is_some() {
            self.refresh_after_detail.set(true);
        } else {
            self.search(self.query.get_untracked());
        }
    }

    pub fn search(self, query: String) {
        self.revision
            .set(self.revision.get_untracked().wrapping_add(1));
        self.query.set(query);
        self.refresh_after_detail.set(false);
        self.selected.set(None);
        self.pending_next.set(false);
        self.page.set(Page::default());
        self.load();
    }

    pub fn retry(self) {
        if self.failed.get_untracked() {
            self.load();
        }
    }

    pub fn more(self) {
        if self.page.with(|page| page.more) && !self.loading.get_untracked() {
            self.load();
        }
    }

    pub fn select(self, id: &str) {
        self.pending_next.set(false);
        self.selected.set(
            self.page
                .with(|page| page.photos.iter().position(|p| p.id == id)),
        );
    }

    pub fn close(self) {
        self.pending_next.set(false);
        self.selected.set(None);
        if self.refresh_after_detail.get_untracked() {
            self.refresh();
        }
    }

    pub fn photo_deleted(self) {
        self.search(self.query.get_untracked());
    }

    pub fn step(self, forward: bool) {
        let Some(index) = self.selected.get_untracked() else {
            return;
        };
        self.pending_next.set(false);
        if !forward {
            if let Some(previous) = index.checked_sub(1) {
                self.selected.set(Some(previous));
            }
        } else if self.page.with(|page| index + 1 < page.photos.len()) {
            self.selected.set(Some(index + 1));
        } else if self.page.with(|page| page.more) {
            self.pending_next.set(true);
            self.more();
        }
    }

    fn load(self) {
        let Some(dispatcher) = whisker::runtime_dispatcher() else {
            return;
        };
        let revision = self.revision.get_untracked();
        let query = self.query.get_untracked();
        let after = self
            .page
            .with(|page| page.photos.last().map(|p| p.id.clone()).unwrap_or_default());
        self.loading.set(true);
        self.failed.set(false);
        self.notice.set("読み込み中…".into());
        spawn_local(async move {
            let result = list_photos(query, after)
                .await
                .map_err(|e| crate::message(e, "写真一覧を読み込めませんでした。"))
                .and_then(|json| {
                    serde_json::from_str::<Page>(&json.as_string().unwrap_or_default())
                        .map_err(|_| "写真一覧を読み込めませんでした。".to_string())
                });
            dispatcher.post(move || {
                if self.revision.get_untracked() != revision {
                    return;
                }
                self.loading.set(false);
                match result {
                    Ok(page) => {
                        self.page.update(|current| {
                            current.photos.extend(page.photos);
                            current.more = page.more;
                            current.can_delete = page.can_delete;
                        });
                        if self.pending_next.get_untracked() {
                            if let Some(index) = self.selected.get_untracked() {
                                if self.page.with(|page| index + 1 < page.photos.len()) {
                                    self.selected.set(Some(index + 1));
                                }
                            }
                            self.pending_next.set(false);
                        }
                        self.notice
                            .set(if self.page.with(|page| page.photos.is_empty()) {
                                "該当する写真がありません。".into()
                            } else {
                                String::new()
                            });
                    }
                    Err(error) => {
                        self.notice.set(error);
                        self.failed.set(true);
                    }
                }
            });
        });
    }
}
