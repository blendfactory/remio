use serde::{Deserialize, Serialize};
use wasm_bindgen::{JsCast, closure::Closure, prelude::*};
use web_sys::{Event, HtmlInputElement};
use whisker::prelude::*;
use whisker_web::{
    ModuleDefinition, WebNativeEvent, WebViewDefinition, WhiskerModule, WhiskerValue,
};

mod conversion;
mod gallery;
mod library;
mod shared;
mod upload;
use library::Library;
use upload::Upload;

const LIBRARY_VIEW: &str = "remio:PhotoLibrary";

#[derive(Clone, Default, Deserialize)]
pub struct LibraryEvent {
    detail: Action,
}

#[derive(Clone, Default, Deserialize)]
struct Action {
    name: String,
    value: String,
}

#[whisker::module_element(name = "remio:PhotoLibrary", measurement = None)]
pub fn native_library(state: Signal<String>, style: whisker::Style, on_action: LibraryEvent) {}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = remioRenderLibrary)]
    fn render_library(element: &web_sys::Element, state: &str);
    #[wasm_bindgen(js_name = remioBindLibrary)]
    fn bind_library(element: &web_sys::Element, action: &js_sys::Function);
}

struct LibraryView {
    placeholder: web_sys::Element,
    library: web_sys::Element,
    _action: Closure<dyn FnMut(String, String)>,
}

struct LibraryModule;

#[whisker_web::WhiskerModule]
impl WhiskerModule for LibraryModule {
    type Definition = ModuleDefinition;

    fn definition() -> Self::Definition {
        ModuleDefinition::new().name(LIBRARY_VIEW).view(
            WebViewDefinition::new(
                LIBRARY_VIEW,
                |document, emitter| {
                    // The visible gallery belongs to the document scroll, outside the Whisker surface.
                    let library = document
                        .get_element_by_id("photo-library")
                        .ok_or_else(|| JsValue::from_str("missing photo library"))?;
                    let placeholder = document.create_element("div")?;
                    let action = Closure::<dyn FnMut(String, String)>::new(move |name, value| {
                        emitter.emit(WebNativeEvent {
                            event: "action".into(),
                            detail: WhiskerValue::map([
                                ("name", WhiskerValue::String(name)),
                                ("value", WhiskerValue::String(value)),
                            ]),
                        });
                    });
                    bind_library(&library, action.as_ref().unchecked_ref());
                    Ok(LibraryView {
                        placeholder,
                        library,
                        _action: action,
                    })
                },
                |view| view.placeholder.clone(),
            )
            .prop(
                "state",
                |view, value| {
                    if let WhiskerValue::String(json) = value {
                        render_library(&view.library, json);
                    }
                    Ok(())
                },
                |_| Ok(()),
            )
            .event("action"),
        )
    }
}

#[wasm_bindgen(start)]
pub fn start() -> Result<(), JsValue> {
    if web_sys::window().is_none() {
        return Ok(());
    }
    let config = whisker_web::WebAppConfig::new("Remio — 写真ライブラリ").with_module(
        whisker::ElementModuleDefinition::new("remio", [native_library_schema::element_provider()]),
        __whisker_module_definition(),
    );
    let config = config
        .with_module(
            whisker_input::__whisker_element_module_definition(),
            whisker_input_web::__whisker_module_definition(),
        )
        .with_module(
            whisker_image::__whisker_element_module_definition(),
            whisker_image_web::__whisker_module_definition(),
        );
    whisker_web::run(config, __whisker_application)
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

#[derive(Serialize)]
struct State {
    page: library::Page,
    selected: Option<usize>,
    loading: bool,
    failed: bool,
    notice: String,
    columns: u8,
    revision: u32,
    uploads: Vec<upload::Entry>,
    busy: bool,
    upload_notice: String,
    upload_progress: Option<upload::BatchProgress>,
    upload_selection: u32,
}

#[whisker::main]
pub fn app() -> Element {
    if gallery::enabled() {
        return render! { gallery::Browser {} };
    }
    let library = Library::new();
    let upload = Upload::new();
    library.refresh();

    if let Some(input) = web_sys::window()
        .and_then(|window| window.document())
        .and_then(|document| document.get_element_by_id("photo-file"))
        .and_then(|element| element.dyn_into::<HtmlInputElement>().ok())
    {
        let dispatcher = whisker::runtime_dispatcher().expect("mounted Whisker runtime");
        let picker = input.clone();
        let change = Closure::<dyn FnMut(Event)>::new(move |_| {
            let Some(files) = picker.files() else { return };
            let picked = (0..files.length().min(51))
                .filter_map(|i| files.get(i))
                .collect();
            picker.set_value("");
            upload::PICKED.replace(picked);
            if !dispatcher.post(move || upload.pick()) {
                upload::PICKED.take();
            }
        });
        if input
            .add_event_listener_with_callback("change", change.as_ref().unchecked_ref())
            .is_ok()
        {
            change.forget();
        }
    }

    let state = computed(move || {
        serde_json::to_string(&State {
            page: library.page.get(),
            selected: library.selected.get(),
            loading: library.loading.get(),
            failed: library.failed.get(),
            notice: library.notice.get(),
            columns: library.columns.get(),
            revision: library.revision.get(),
            uploads: upload.entries.get(),
            busy: upload.busy.get(),
            upload_notice: upload.notice.get(),
            upload_progress: upload.progress.get(),
            upload_selection: upload.selection.get(),
        })
        .expect("photo library state is serializable")
    });

    let panel = signal(String::new());
    let message = signal(String::new());
    let deleting = signal(false);
    render! {
        View(style: Css::new().flex_grow(1.0)) {
            NativeLibrary(
                state: state,
                style: Css::new(),
                on_action: move |event: LibraryEvent| {
                    let Action { name, value } = event.detail;
                    match name.as_str() {
                        "panel" => panel.set(value),
                        "delete-message" => message.set(value),
                        "deleting" => deleting.set(value == "true"),
                        "search" => library.search(value),
                        "retry" => library.retry(),
                        "more" => library.more(),
                        "select" => library.select(&value),
                        "close" => library.close(),
                        "deleted" => library.photo_deleted(),
                        "previous" => library.step(false),
                        "next" => library.step(true),
                        "columns" => {
                            if let Ok(columns @ (1 | 3 | 5 | 15)) = value.parse() {
                                library.columns.set(columns);
                            }
                        }
                        "remove" => upload.remove(&value),
                        "save" => upload.save(library),
                        _ => {}
                    }
                },
            )
            shared::Controls(panel: panel, library: library, upload: upload, message: message, deleting: deleting)
        }
    }
}

fn message(error: JsValue, fallback: &str) -> String {
    error
        .dyn_into::<js_sys::Error>()
        .ok()
        .map(|error| String::from(error.message()))
        .unwrap_or_else(|| fallback.into())
}
