use serde::Deserialize;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use whisker::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_name = remioListPhotos)]
    async fn list_photos(query: String, offset: u32) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(catch, js_name = remioPreviewPhoto)]
    async fn preview_photo(id: String, download: bool) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(js_name = remioOpenPhoto)]
    fn open_photo(url: &str);
}

const PAGE_SIZE: u32 = 50;

#[derive(Clone, Deserialize)]
pub struct Photo {
    pub id: String,
    pub title: String,
    mime: String,
}

impl Photo {
    pub fn raw(&self) -> bool {
        self.mime == "image/x-adobe-dng"
    }
}

#[derive(Clone, Default, Deserialize)]
pub struct Page {
    pub photos: Vec<Photo>,
    pub more: bool,
}

#[derive(Clone, Copy)]
pub struct Library {
    pub page: RwSignal<Page>,
    pub offset: RwSignal<u32>,
    pub notice: RwSignal<String>,
    query: RwSignal<String>,
    generation: RwSignal<u32>,
}

impl Library {
    pub fn new() -> Self {
        Self {
            page: signal(Page::default()),
            offset: signal(0),
            notice: signal(String::new()),
            query: signal(String::new()),
            generation: signal(0),
        }
    }

    pub fn load(self, query: String, offset: u32) {
        let Some(dispatcher) = whisker::runtime_dispatcher() else {
            return;
        };
        let generation = self.generation.get_untracked().wrapping_add(1);
        self.generation.set(generation);
        self.offset.set(offset);
        self.query.set(query.clone());
        self.page.set(Page::default());
        self.notice.set("読み込み中…".into());
        spawn_local(async move {
            let page = list_photos(query, offset).await.and_then(|json| {
                serde_json::from_str(&json.as_string().unwrap_or_default())
                    .map_err(|_| JsValue::from_str("写真一覧を読み込めませんでした。"))
            });
            dispatcher.post(move || {
                if self.generation.get_untracked() != generation {
                    return;
                }
                match page {
                    Ok(page) => {
                        let page: Page = page;
                        self.notice.set(if page.photos.is_empty() {
                            "該当する写真がありません。".into()
                        } else {
                            String::new()
                        });
                        self.page.set(page);
                    }
                    Err(error) => self.notice.set(message(error)),
                }
            });
        });
    }

    pub fn step(self, forward: bool) {
        let offset = self.offset.get_untracked();
        let next = if forward {
            offset.saturating_add(PAGE_SIZE)
        } else {
            offset.saturating_sub(PAGE_SIZE)
        };
        self.load(self.query.get_untracked(), next);
    }
}

pub fn preview(
    photo: Photo,
    selected: RwSignal<Option<Photo>>,
    source: RwSignal<String>,
    error: RwSignal<String>,
) {
    if !photo.raw() {
        request_url(photo.id, selected, error, false, move |url| source.set(url));
    }
}

pub fn open(photo: Photo, selected: RwSignal<Option<Photo>>, error: RwSignal<String>) {
    request_url(photo.id, selected, error, true, |url| open_photo(&url));
}

fn request_url(
    id: String,
    selected: RwSignal<Option<Photo>>,
    error: RwSignal<String>,
    download: bool,
    ready: impl FnOnce(String) + Send + 'static,
) {
    let Some(dispatcher) = whisker::runtime_dispatcher() else {
        return;
    };
    spawn_local(async move {
        let url = preview_photo(id.clone(), download)
            .await
            .and_then(|url| url.as_string().ok_or(JsValue::UNDEFINED))
            .map_err(message);
        dispatcher.post(move || {
            if selected.with(|current| current.as_ref().is_some_and(|p| p.id == id)) {
                match url {
                    Ok(url) => ready(url),
                    Err(message) => error.set(message),
                }
            }
        });
    });
}

fn message(error: JsValue) -> String {
    error
        .dyn_into::<js_sys::Error>()
        .ok()
        .map(|error| String::from(error.message()))
        .unwrap_or_else(|| "写真を読み込めませんでした。".into())
}
