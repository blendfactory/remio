use remio_photos::{Photo, PhotoLibrary};
use remio_tokens::*;
use remio_ui::{ActionButton, SearchField, Toast};
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use whisker::{
    css::{FlexDirection, JustifyContent},
    prelude::*,
};

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name=remioGalleryEnabled)]
    pub fn enabled() -> bool;
    #[wasm_bindgen(catch,js_name=remioGalleryPage)]
    async fn page(query: String, after: String) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch,js_name=remioGalleryShare)]
    async fn share(id: String) -> Result<JsValue, JsValue>;
}

#[derive(Deserialize)]
struct Batch {
    photos: Vec<Item>,
    more: bool,
}
#[derive(Deserialize)]
struct Item {
    id: String,
    title: String,
    src: String,
}

#[component]
pub fn browser() -> Element {
    let items = signal(Vec::<Photo>::new());
    let focus = signal(None::<String>);
    let query = signal(String::new());
    let active = signal(String::new());
    let cursors = signal(vec![String::new()]);
    let more = signal(false);
    let loading = signal(false);
    let failed = signal(false);
    let notice = signal(String::new());
    let load = move || {
        if loading.get_untracked() {
            return;
        }
        let dispatcher = whisker::runtime_dispatcher().expect("gallery is mounted");
        let term = active.get_untracked();
        let after = cursors.get_untracked().pop().unwrap_or_default();
        loading.set(true);
        failed.set(false);
        spawn_local(async move {
            let batch = page(term, after)
                .await
                .ok()
                .and_then(|json| serde_json::from_str::<Batch>(&json.as_string()?).ok());
            dispatcher.post(move || {
                loading.set(false);
                if let Some(batch) = batch {
                    more.set(batch.more && !batch.photos.is_empty());
                    items.set(
                        batch
                            .photos
                            .into_iter()
                            .map(|item| Photo {
                                id: item.id,
                                title: item.title,
                                src: item.src,
                            })
                            .collect(),
                    );
                } else {
                    failed.set(true);
                }
            });
        });
    };
    on_mount(load);
    render! {
        View(style: Css::new().flex_direction(FlexDirection::Column).flex_grow(1.0)) {
            Show(when:move || !notice.get().is_empty()) {
                Toast(message:notice,dismiss:move |()|notice.set(String::new()))
            }
            Show(when:move || loading.get() || failed.get()) {
                PhotoLibrary(logo:"/remio-brand.webp",photos:signal(Vec::<Photo>::new()),loading:loading,failed:failed,retry:move |()|load())
            }
            Show(when:move || !loading.get() && !failed.get()) {
                PhotoLibrary(logo:"/remio-brand.webp",photos:items,focus:focus,share:move |id:String| {
                    let dispatcher=whisker::runtime_dispatcher().expect("gallery is mounted");
                    spawn_local(async move {
                        let text=match share(id).await {
                            Ok(value)=>value.as_string().unwrap_or_default(),
                            Err(e) if js_sys::Reflect::get(&e,&"name".into()).ok().and_then(|v|v.as_string()).as_deref()==Some("AbortError")=>return,
                            Err(_)=>"リンクを共有できませんでした".into(),
                        };
                        dispatcher.post(move || notice.set(text));
                    });
                })
                Show(when:move || focus.get().is_none() && (more.get() || cursors.get().len()>1)) {
                    View(style:Css::new().justify_content(JustifyContent::SpaceBetween)) {
                        ActionButton(label:"前のページ", disabled:computed(move || cursors.get().len()==1),
                            action:move |()| {cursors.update(|v| {v.pop();});load();})
                        ActionButton(label:"次のページ",disabled:computed(move || !more.get()), action:move |()| {
                            if let Some(last)=items.get().last(){cursors.update(|v|v.push(last.id.clone()));load();}
                        })
                    }
                }
            }
            Show(when:move || !loading.get() && focus.get().is_none()) {
                View(style:Css::new().flex_direction(FlexDirection::Column).padding(px(GAP))) {
                SearchField(query:query,placeholder:"写真名で検索",max_length:120u32,on_search:move |()|{
                    active.set(query.get().trim().to_owned());
                    cursors.set(vec![String::new()]);
                    load();
                })
                }
            }
        }
    }
}
