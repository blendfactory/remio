use wasm_bindgen::{JsCast, closure::Closure, prelude::*};
use web_sys::{Event, HtmlInputElement};
use whisker::css::{AlignItems, FlexDirection, FlexWrap, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::IntoView;
use whisker_image::{Image, ImageMode};
use whisker_input::{Input, InputRef};

mod library;
mod upload;
use library::{Library, Photo};
use upload::LocalPhoto;

const PAPER: u32 = 0xf5f2ea;
const WHITE: u32 = 0xfffdf8;
const INK: u32 = 0x212b23;
const MUTED: u32 = 0x5c655b;
const GREEN: u32 = 0x294536;
const PALE: u32 = 0xe5ebdf;
const LINE: u32 = 0xdcded4;
const GAP: f32 = 14.0;
const PLACEHOLDER: &str = "写真名で検索";

#[derive(Clone, Copy, PartialEq)]
struct Layout {
    page: f32,
    gallery: f32,
    preview: f32,
    tile: f32,
    wide: bool,
    inset: f32,
}

impl Layout {
    fn new(viewport: f32) -> Self {
        let wide = viewport >= 920.0;
        let inset = if viewport >= 600.0 { 42.0 } else { 18.0 };
        let page = viewport.min(1320.0);
        let content = (page - inset * 2.0).max(4.0);
        let preview = if wide {
            (content * 0.32).min(380.0)
        } else {
            content
        };
        let gallery = if wide {
            content - preview - 30.0
        } else {
            content
        };
        let columns = if wide || viewport >= 650.0 { 3.0 } else { 2.0 };
        let tile = ((gallery - (columns - 1.0) * GAP) / columns).floor();
        Self {
            page,
            gallery,
            preview,
            tile,
            wide,
            inset,
        }
    }
}

#[wasm_bindgen(start)]
pub fn start() -> Result<(), JsValue> {
    if web_sys::window().is_none() {
        return Ok(());
    }
    let config = whisker_web::WebAppConfig::new("Remio — 写真ライブラリ")
        .with_module(
            whisker_image::__whisker_element_module_definition(),
            whisker_image_web::__whisker_module_definition(),
        )
        .with_module(
            whisker_input::__whisker_element_module_definition(),
            whisker_input_web::__whisker_module_definition(),
        );
    whisker_web::run(config, __whisker_application)
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

#[whisker::main]
pub fn app() -> Element {
    let search = InputRef::new();
    let selected = signal(None::<Photo>);
    let source = signal(String::new());
    let library = Library::new();
    library.load(String::new(), 0);
    let local = signal(None::<LocalPhoto>);
    let error = signal(String::new());
    let viewport = whisker::viewport();
    let layout = computed(move || Layout::new(viewport.get().width));

    if let Some(input) = file_input() {
        let dispatcher = whisker::runtime_dispatcher().expect("mounted Whisker runtime");
        let input_for_change = input.clone();
        let change = Closure::<dyn FnMut(Event)>::new(move |_| {
            let Some(file) = input_for_change.files().and_then(|files| files.get(0)) else {
                return;
            };
            input_for_change.set_value("");
            // DOM events run outside Whisker's runtime. Post signal updates back to it.
            upload::PENDING_FILE.replace(Some(file));
            if !dispatcher.post(move || {
                if let Some(file) = upload::PENDING_FILE.take() {
                    match upload::select(file, local) {
                        Ok(()) => {
                            selected.set(None);
                            source.set(String::new());
                            error.set(String::new());
                        }
                        Err(message) => error.set(message.into()),
                    }
                }
            }) {
                upload::PENDING_FILE.take();
            }
        });
        if input
            .add_event_listener_with_callback("change", change.as_ref().unchecked_ref())
            .is_ok()
        {
            change.forget();
        }
    }

    let has_preview = move || selected.with(Option::is_some) || local.with(Option::is_some);
    let preview_title = computed(move || {
        local.with(|file| {
            file.as_ref().map_or_else(
                || {
                    selected
                        .with(|photo| photo.as_ref().map(|p| p.title.clone()).unwrap_or_default())
                },
                |file| file.title.clone(),
            )
        })
    });
    let preview_src = computed(move || {
        local.with(|file| {
            file.as_ref()
                .map_or_else(|| source.get(), |file| file.source().to_string())
        })
    });
    let is_raw = move || {
        local.with(|p| p.as_ref().is_some_and(LocalPhoto::raw))
            || selected.with(|p| p.as_ref().is_some_and(Photo::raw))
    };

    render! {
        ScrollView(axis: ScrollAxis::Vertical, style: column().flex_grow(1.0).background_color(Color::hex(PAPER)).align_items(AlignItems::Center)) {
            View(style: computed(move || {
                let size = layout.get();
                column().width(px(size.page)).padding_left(px(size.inset)).padding_right(px(size.inset))
                    .padding_top(px(if size.wide { 24 } else { 14 })).padding_bottom(px(30))
            })) {
                View(style: row().height(px(52)).align_items(AlignItems::Center).justify_content(JustifyContent::SpaceBetween).border_bottom_width(px(1)).border_bottom_color(Color::hex(LINE))) {
                    Text(value: "Remio", style: text_style(INK, 25, 800))
                    Text(value: "写真ライブラリ", style: text_style(MUTED, 12, 600))
                }
                View(style: computed(move || {
                    column().gap(px(8)).margin_top(px(if layout.get().wide { 34 } else { 20 }))
                        .margin_bottom(px(if layout.get().wide { 26 } else { 18 }))
                })) {
                    Text(value: "みんなの写真", style: computed(move || text_style(INK, if layout.get().wide { 42 } else { 29 }, 800)))
                }
                View(style: computed(move || {
                    if layout.get().wide {
                        row().gap(px(30)).align_items(AlignItems::Start)
                    } else {
                        column().gap(px(16))
                    }
                })) {
                    View(style: computed(move || {
                        column().width(px(layout.get().gallery)).gap(px(13))
                            .order(if layout.get().wide { 0 } else { 1 })
                    })) {
                        View(style: row().gap(px(9)).align_items(AlignItems::Center)) {
                            Input(
                                input_ref: search,
                                placeholder: PLACEHOLDER,
                                placeholder_color: "#5c655b",
                                on_submit: move |_| search_library(library),
                                style: field().flex_grow(1.0).flex_basis(px(0)).min_width(px(0)),
                            )
                            View(
                                style: button(false),
                                on_tap: move |_| search_library(library),
                            ) {
                                Text(value: "検索", style: text_style(GREEN, 12, 700))
                            }
                        }
                        Text(value: "写真一覧", style: text_style(INK, 17, 750))
                        Show(when: move || !library.notice.with(String::is_empty)) {
                            Text(value: library.notice, style: text_style(MUTED, 14, 500))
                        }
                        View(style: row().flex_wrap(FlexWrap::Wrap).gap(px(GAP))) {
                            ForEach(
                                each: move || library.page.with(|page| page.photos.clone()),
                                key: |photo: &Photo| photo.id.clone(),
                                children: move |photo: ReadSignal<Photo>| {
                                    render! {
                                        View(
                                            style: computed(move || {
                                                column().width(px(layout.get().tile)).flex_shrink(0.0)
                                                    .background_color(Color::hex(WHITE)).border_radius(px(13))
                                            }),
                                            on_tap: move |_| {
                                                if local.with(|p| p.as_ref().is_some_and(LocalPhoto::saving)) { return; }
                                                upload::clear(local);
                                                let photo = photo.get();
                                                source.set(String::new());
                                                error.set(String::new());
                                                selected.set(Some(photo.clone()));
                                                library::preview(photo, selected, source, error);
                                            },
                                        ) {
                                            View(style: column().padding(px(12))) {
                                                Text(value: computed(move || photo.get().title), style: text_style(INK, 13, 700))
                                            }
                                        }
                                    }
                                },
                            )
                        }
                        View(style: row().gap(px(8))) {
                            Show(when: move || library.offset.get() > 0) {
                                View(style: button(false), on_tap: move |_| library.step(false)) {
                                    Text(value: "前へ", style: text_style(GREEN, 12, 700))
                                }
                            }
                            Show(when: move || library.page.with(|page| page.more)) {
                                View(style: button(false), on_tap: move |_| library.step(true)) {
                                    Text(value: "次へ", style: text_style(GREEN, 12, 700))
                                }
                            }
                        }
                    }
                    View(style: computed(move || {
                        column().width(px(layout.get().preview)).flex_shrink(0.0).gap(px(12))
                            .background_color(Color::hex(WHITE)).border_radius(px(17))
                            .padding(px(14))
                    })) {
                        View(style: row().gap(px(8)).align_items(AlignItems::Center).justify_content(JustifyContent::SpaceBetween)) {
                            Text(value: "プレビュー", style: text_style(INK, 17, 750))
                            View(style: button(true), on_tap: move |_| {
                                if local.with(|p| p.as_ref().is_some_and(LocalPhoto::saving)) { return; }
                                if let Some(input) = file_input() {
                                    input.click();
                                }
                            }) {
                                Text(value: "写真を選ぶ", style: text_style(0xffffff, 12, 700))
                            }
                        }
                        Show(when: has_preview) {
                            Show(when: move || !is_raw() && !preview_src.with(String::is_empty)) {
                            Image(
                                src: preview_src,
                                mode: ImageMode::AspectFit,
                                on_error: move |_: whisker_image::ImageEvent| error.set(if local.with(Option::is_some) {
                                    "このブラウザでは元の写真をプレビューできません。原本は保存できます。".into()
                                } else { "この画像を表示できませんでした。「ファイルを開く」で取得できます。".into() }),
                                style: computed(move || {
                                    let size = layout.get();
                                    Css::new().width(percent(100))
                                        .height(px(if size.wide { 226.0 } else { (size.preview * 0.48).min(200.0) }))
                                        .border_radius(px(10)).background_color(Color::hex(PALE))
                                }),
                            )
                            }
                            Show(when: is_raw) {
                                Text(value: "Apple ProRAW（DNG）はファイルとして開けます。", style: text_style(MUTED, 12, 400))
                            }
                            View(style: row().gap(px(8)).align_items(AlignItems::Center)) {
                                Text(value: computed(move || if local.with(Option::is_some) { "端末の写真".to_string() } else { "保存済み".to_string() }),
                                    style: text_style(GREEN, 11, 700).background_color(Color::hex(PALE)).border_radius(px(6)).padding(px(5)).flex_shrink(0.0))
                                Text(value: preview_title, style: text_style(INK, 13, 700).flex_shrink(1.0))
                            }
                            Show(when: move || selected.with(Option::is_some)) {
                                View(style: button(false), on_tap: move |_| {
                                    if let Some(photo) = selected.get() {
                                        library::open(photo, selected, error);
                                    }
                                }) {
                                    Text(value: "ファイルを開く", style: text_style(GREEN, 12, 700))
                                }
                            }
                        }
                        Show(when: move || !has_preview()) {
                            Text(value: "一覧から選ぶか、端末の写真を開けます。", style: text_style(MUTED, 12, 400))
                        }
                        Show(when: move || local.with(Option::is_some), children: std::rc::Rc::new(move || upload::options(local, error, library, search).into_view()))
                        Show(when: move || !error.with(String::is_empty)) {
                            Text(value: error, style: text_style(0x913421, 12, 600))
                        }
                    }
                }
            }
        }
    }
}

fn search_library(library: Library) {
    // Read the native field at submission so a just-committed IME value is included.
    let input = web_sys::window()
        .and_then(|window| window.document())
        .and_then(|document| document.get_element_by_id("whisker-root"))
        .and_then(|host| host.shadow_root())
        .and_then(|root| root.query_selector("input").ok().flatten())
        .and_then(|element| element.dyn_into::<HtmlInputElement>().ok());
    if let Some(input) = input {
        library.load(input.value(), 0);
    }
}

fn file_input() -> Option<HtmlInputElement> {
    web_sys::window()?
        .document()?
        .get_element_by_id("photo-file")?
        .dyn_into()
        .ok()
}

fn row() -> Css {
    Css::new().display_flex().flex_direction(FlexDirection::Row)
}

fn column() -> Css {
    Css::new()
        .display_flex()
        .flex_direction(FlexDirection::Column)
}

fn text_style(color: u32, size: i32, weight: u16) -> Css {
    Css::new()
        .color(Color::hex(color))
        .font_size(px(size))
        .font_weight(FontWeight::Numeric(weight))
}

fn field() -> Css {
    text_style(INK, 16, 500)
        .height(px(44))
        .padding_left(px(12))
        .padding_right(px(12))
        .background_color(Color::hex(WHITE))
        .border_radius(px(9))
        .border_top_width(px(1))
        .border_top_color(Color::hex(LINE))
        .border_bottom_width(px(1))
        .border_bottom_color(Color::hex(LINE))
        .border_left_width(px(1))
        .border_left_color(Color::hex(LINE))
        .border_right_width(px(1))
        .border_right_color(Color::hex(LINE))
}

fn button(primary: bool) -> Css {
    row()
        .height(px(42))
        .flex_shrink(0.0)
        .align_items(AlignItems::Center)
        .justify_content(JustifyContent::Center)
        .padding_left(px(13))
        .padding_right(px(13))
        .background_color(Color::hex(if primary { GREEN } else { PALE }))
        .border_radius(px(9))
}
