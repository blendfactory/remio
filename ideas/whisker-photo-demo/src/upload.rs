use super::{GREEN, INK, MUTED, button, column, library::Library, text_style};
use heifer_isobmff::boxes::{ColorInfo, Property};
use std::cell::RefCell;
use wasm_bindgen::{JsCast, prelude::*};
use wasm_bindgen_futures::spawn_local;
use web_sys::{AbortController, AbortSignal, Blob, File, Url};
use whisker::prelude::*;
use whisker_input::InputRef;

const MAX_BYTES: f64 = 20.0 * 1024.0 * 1024.0;
const MAX_RAW_BYTES: f64 = 90.0 * 1024.0 * 1024.0;
const MAX_PIXELS: u64 = 24_000_000;
const DNG: &str = "image/x-adobe-dng";

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_name = remioOptimizePhoto)]
    async fn optimize_blob(file: Blob, signal: AbortSignal) -> Result<JsValue, JsValue>;

    #[wasm_bindgen(catch, js_name = remioSavePhoto)]
    async fn save_blob(
        id: String,
        mode: &str,
        title: String,
        mime: String,
        blob: Blob,
    ) -> Result<(), JsValue>;
}

#[wasm_bindgen]
pub fn encode_avif(rgba: &[u8], width: usize, height: usize) -> Result<Vec<u8>, JsValue> {
    let pixels = width
        .checked_mul(height)
        .filter(|&size| (1..=MAX_PIXELS as usize).contains(&size));
    if pixels.map(|size| size * 4) != Some(rgba.len()) {
        return Err("画像サイズが対応範囲外です。".into());
    }
    ravif::Encoder::new()
        .with_quality(82.0)
        .with_alpha_quality(100.0)
        .with_speed(8)
        .encode_rgba(ravif::Img::new(bytemuck::cast_slice(rgba), width, height))
        .map(|result| result.avif_file)
        .map_err(|_| "AVIF に変換できませんでした。".into())
}

#[wasm_bindgen]
pub struct HeifPreview(heifer::Image<u8>);

#[wasm_bindgen]
impl HeifPreview {
    pub fn width(&self) -> u32 {
        self.0.width
    }

    pub fn height(&self) -> u32 {
        self.0.height
    }

    pub fn rgba(&self) -> Vec<u8> {
        self.0.data.clone()
    }

    pub fn avif(&self) -> Result<Vec<u8>, JsValue> {
        encode_avif(&self.0.data, self.width() as usize, self.height() as usize)
    }
}

#[wasm_bindgen]
pub fn decode_heif(bytes: &[u8]) -> Result<HeifPreview, JsValue> {
    let unreadable =
        || JsValue::from_str("HEIC／HEIF を読み込めませんでした。元の写真を保存できます。");
    let info = heifer::read_info(bytes).map_err(|_| unreadable())?;
    let file = heifer::HeifFile::parse(bytes).map_err(|_| unreadable())?;
    let has_hdr = file.properties.iter().any(|property| {
        matches!(
            property,
            Property::Color(ColorInfo::Nclx {
                transfer: 16 | 18,
                ..
            })
        )
    }) || file.items.iter().any(|item| item.item_type.0 == *b"tmap");
    let auxiliary =
        heifer::item_auxiliary_images(&file, file.primary_id).map_err(|_| unreadable())?;
    let has_non_alpha = auxiliary.len() != file.auxiliary_items(file.primary_id).len()
        || auxiliary.iter().any(|image| !image.is_alpha());
    let has_other_still = file.items.iter().any(|item| {
        item.id != file.primary_id
            && !item.hidden
            && heifer_isobmff::is_image_item(item.item_type)
            && file.referenced_items(item.id, b"thmb").is_empty()
            && file.referenced_items(item.id, b"auxl").is_empty()
            && file.referencing_items(item.id, b"dimg").is_empty()
    });
    if !info.has_primary_image
        || info.has_sequence
        || info.kind == heifer::FileKind::Avif
        || [b"avif", b"avis", b"hevc", b"hevx", b"msf1"]
            .iter()
            .any(|brand| file.file_type.has_brand(brand))
        || info.bit_depth != 8
        || has_hdr
        || has_non_alpha
        || has_other_still
    {
        return Err(
            "HDR・深度情報・連続画像などを含む HEIC／HEIF は原本を保存してください。".into(),
        );
    }
    if u64::from(info.width) * u64::from(info.height) > MAX_PIXELS {
        return Err("最適化は2,400万画素までです。元の写真を保存できます。".into());
    }
    let options = heifer::Options::default()
        .with_max_pixels(MAX_PIXELS)
        .with_max_memory_bytes(256 * 1024 * 1024)
        .with_max_threads(1);
    heifer::decode_srgb_rgba8(bytes, &options)
        .map(HeifPreview)
        .map_err(|_| unreadable())
}

thread_local! {
    static DRAFT: RefCell<Option<Draft>> = const { RefCell::new(None) };
    pub static PENDING_FILE: RefCell<Option<File>> = const { RefCell::new(None) };
}

struct Draft {
    id: String,
    original: Blob,
    optimized: Option<Blob>,
    abort: AbortController,
}

#[derive(Clone)]
pub struct LocalPhoto {
    id: String,
    pub title: String,
    original_url: String,
    comparison_url: Option<String>,
    original_bytes: u64,
    optimized_url: Option<String>,
    optimized_bytes: u64,
    show_optimized: bool,
    working: Work,
    notice: String,
    saved: bool,
    raw: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Work {
    Idle,
    Optimizing,
    Saving,
}

impl LocalPhoto {
    pub fn source(&self) -> &str {
        if self.show_optimized {
            self.optimized_url.as_deref().unwrap_or(&self.original_url)
        } else {
            self.comparison_url.as_deref().unwrap_or(&self.original_url)
        }
    }

    pub fn saving(&self) -> bool {
        self.working == Work::Saving
    }

    pub fn raw(&self) -> bool {
        self.raw
    }
}

pub fn select(file: File, local: RwSignal<Option<LocalPhoto>>) -> Result<(), &'static str> {
    let name = file.name();
    let lower_name = name.to_ascii_lowercase();
    let extension = lower_name.rsplit_once('.').map_or("", |(_, ext)| ext);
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
        _ => return Err("対応する写真ファイルを選択してください。"),
    };
    let raw = mime == DNG;
    let size = file.size();
    if size == 0.0 || size > if raw { MAX_RAW_BYTES } else { MAX_BYTES } {
        return Err(if raw {
            "ProRAW（DNG）は90 MiBまで保存できます。"
        } else {
            "この検証では20 MiBまでの写真を保存できます。"
        });
    }
    let original = file
        .slice_with_f64_and_f64_and_content_type(0.0, size, mime)
        .map_err(|_| "写真を読み込めませんでした。")?;
    let id = web_sys::window()
        .and_then(|window| window.crypto().ok())
        .ok_or("このブラウザで保存を開始できませんでした。")?
        .random_uuid();
    let abort = AbortController::new().map_err(|_| "このブラウザで保存を開始できませんでした。")?;
    let url =
        Url::create_object_url_with_blob(&original).map_err(|_| "写真を読み込めませんでした。")?;
    clear(local);
    DRAFT.with_borrow_mut(|draft| {
        *draft = Some(Draft {
            id: id.clone(),
            original,
            optimized: None,
            abort,
        })
    });
    local.set(Some(LocalPhoto {
        id,
        title: name,
        original_url: url,
        comparison_url: None,
        original_bytes: size as u64,
        optimized_url: None,
        optimized_bytes: 0,
        show_optimized: false,
        working: Work::Idle,
        notice: String::new(),
        saved: false,
        raw,
    }));
    Ok(())
}

pub fn clear(local: RwSignal<Option<LocalPhoto>>) {
    if let Some(draft) = DRAFT.take() {
        draft.abort.abort();
    }
    if let Some(photo) = local.get_untracked() {
        let _ = Url::revoke_object_url(&photo.original_url);
        if let Some(url) = photo.optimized_url {
            let _ = Url::revoke_object_url(&url);
        }
        if let Some(url) = photo.comparison_url {
            let _ = Url::revoke_object_url(&url);
        }
        local.set(None);
    }
}

fn optimize(local: RwSignal<Option<LocalPhoto>>, error: RwSignal<String>) {
    let Some(dispatcher) = whisker::runtime_dispatcher() else {
        return;
    };
    let Some((id, blob, abort)) = DRAFT.with_borrow(|draft| {
        draft.as_ref().map(|draft| {
            (
                draft.id.clone(),
                draft.original.clone(),
                draft.abort.signal(),
            )
        })
    }) else {
        return;
    };
    if !begin(local, Work::Optimizing, "端末内で AVIF に変換中…") {
        return;
    }
    spawn_local(async move {
        let response = optimize_blob(blob, abort).await;
        let comparison = response
            .as_ref()
            .ok()
            .and_then(|value| js_sys::Reflect::get(value, &"preview".into()).ok())
            .and_then(|value| value.dyn_into::<Blob>().ok())
            .and_then(|blob| Url::create_object_url_with_blob(&blob).ok());
        let result = response.and_then(|value| {
            let blob = js_sys::Reflect::get(&value, &"blob".into())?;
            if blob.is_undefined() {
                let error = js_sys::Reflect::get(&value, &"error".into())?;
                return Err(js_sys::Error::new(&error.as_string().unwrap_or_default()).into());
            }
            blob.dyn_into::<Blob>()
        });
        let result = result
            .and_then(|blob| {
                let url = Url::create_object_url_with_blob(&blob)?;
                let size = blob.size() as u64;
                if DRAFT.with_borrow_mut(|draft| {
                    draft
                        .as_mut()
                        .filter(|draft| draft.id == id)
                        .is_some_and(|draft| {
                            draft.optimized = Some(blob);
                            true
                        })
                }) {
                    Ok((url, size))
                } else {
                    let _ = Url::revoke_object_url(&url);
                    Err(JsValue::NULL)
                }
            })
            .map_err(|error| message(error, "このブラウザで AVIF に変換できませんでした。"));
        let unused_url = result.as_ref().ok().map(|(url, _)| url.clone());
        let unused_comparison = comparison.clone();
        if !dispatcher.post(move || {
            local.update(|slot| {
                if let Some(photo) = slot.as_mut().filter(|photo| photo.id == id) {
                    photo.working = Work::Idle;
                    if let Some(url) = comparison {
                        if let Some(old) = photo.comparison_url.replace(url) {
                            let _ = Url::revoke_object_url(&old);
                        }
                        error.set(String::new());
                    }
                    match result {
                        Ok((url, size)) => {
                            photo.optimized_url = Some(url);
                            photo.optimized_bytes = size;
                            photo.show_optimized = true;
                            photo.notice.clear();
                        }
                        Err(message) => photo.notice = message,
                    }
                } else {
                    if let Ok((url, _)) = result {
                        let _ = Url::revoke_object_url(&url);
                    }
                    if let Some(url) = comparison {
                        let _ = Url::revoke_object_url(&url);
                    }
                }
            });
        }) {
            for url in [unused_url, unused_comparison].into_iter().flatten() {
                let _ = Url::revoke_object_url(&url);
            }
        }
    });
}

fn save(local: RwSignal<Option<LocalPhoto>>, optimized: bool, library: Library, search: InputRef) {
    let Some(dispatcher) = whisker::runtime_dispatcher() else {
        return;
    };
    let Some((id, blob)) = DRAFT.with_borrow(|draft| {
        let draft = draft.as_ref()?;
        let blob = if optimized {
            draft.optimized.as_ref()?
        } else {
            &draft.original
        };
        Some((draft.id.clone(), blob.clone()))
    }) else {
        return;
    };
    let title = local.with(|photo| {
        photo
            .as_ref()
            .map(|photo| photo.title.clone())
            .unwrap_or_default()
    });
    if !begin(local, Work::Saving, "保存中…") {
        return;
    }
    spawn_local(async move {
        let mode = if optimized { "avif-only" } else { "original" };
        let result = save_blob(id.clone(), mode, title, blob.type_(), blob)
            .await
            .map_err(|error| message(error, "保存できませんでした。再試行してください。"));
        dispatcher.post(move || {
            if result.is_ok() {
                search.clear();
                library.load(String::new(), 0);
            }
            local.update(|slot| {
                if let Some(photo) = slot.as_mut().filter(|photo| photo.id == id) {
                    photo.working = Work::Idle;
                    photo.saved = result.is_ok();
                    photo.notice = match result {
                        Ok(()) if optimized => "AVIF 版のみ保存しました。".into(),
                        Ok(()) => "元のファイルを保存しました。".into(),
                        Err(message) => message,
                    };
                }
            })
        });
    });
}

fn begin(local: RwSignal<Option<LocalPhoto>>, work: Work, notice: &str) -> bool {
    let Some(mut photo) = local.get_untracked() else {
        return false;
    };
    if photo.saved || photo.working != Work::Idle {
        return false;
    }
    photo.working = work;
    photo.notice = notice.into();
    local.set(Some(photo));
    true
}

fn message(error: JsValue, fallback: &str) -> String {
    error
        .dyn_into::<js_sys::Error>()
        .ok()
        .and_then(|error| error.message().as_string())
        .filter(|message| !message.is_empty())
        .unwrap_or_else(|| fallback.into())
}

fn size(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KiB", bytes as f64 / 1024.0)
    } else {
        format!("{:.2} MiB", bytes as f64 / (1024.0 * 1024.0))
    }
}

pub fn options(
    local: RwSignal<Option<LocalPhoto>>,
    error: RwSignal<String>,
    library: Library,
    search: InputRef,
) -> Element {
    let can_act = move || {
        local.with(|p| {
            p.as_ref()
                .is_some_and(|p| p.working == Work::Idle && !p.saved)
        })
    };
    let ready = move || local.with(|p| p.as_ref().is_some_and(|p| p.optimized_url.is_some()));
    render! {
        View(style: column().gap(px(8))) {
            Text(value: computed(move || local.with(|p| p.as_ref().map_or_else(String::new, |p| {
                if p.optimized_url.is_some() {
                    let reduction = (1.0 - p.optimized_bytes as f64 / p.original_bytes as f64) * 100.0;
                    format!("原本 {} → AVIF {}（{reduction:.0}%削減）", size(p.original_bytes), size(p.optimized_bytes))
                } else { format!("原本 {}", size(p.original_bytes)) }
            }))), style: text_style(INK, 13, 700))
            Show(when: ready) {
                View(style: button(false), on_tap: move |_| local.update(|p| {
                    if let Some(p) = p { p.show_optimized = !p.show_optimized; }
                })) {
                    Text(value: computed(move || local.with(|p| {
                        if p.as_ref().is_some_and(|p| p.show_optimized) { "原本と比較".to_string() }
                        else { "AVIF 版と比較".to_string() }
                    })), style: text_style(GREEN, 12, 700))
                }
                Text(value: "AVIF 版だけを保存すると、Remio で原本を復元できません。撮影日時などの埋め込み情報は引き継ぎません。",
                    style: text_style(MUTED, 12, 400))
            }
            Show(when: can_act) {
                Show(when: ready) {
                    View(style: button(true), on_tap: move |_| save(local, true, library, search)) {
                        Text(value: "AVIF 版だけを保存", style: text_style(0xffffff, 13, 700))
                    }
                }
                Show(when: move || !ready() && local.with(|p| p.as_ref().is_some_and(|p| !p.raw()))) {
                    View(style: button(false), on_tap: move |_| optimize(local, error)) {
                        Text(value: "AVIF に最適化して比較", style: text_style(GREEN, 13, 700))
                    }
                }
                View(style: button(false), on_tap: move |_| save(local, false, library, search)) {
                    Text(value: "原本を保存", style: text_style(GREEN, 13, 700))
                }
            }
            Show(when: move || local.with(|p| p.as_ref().is_some_and(|p| !p.notice.is_empty()))) {
                Text(value: computed(move || local.with(|p| p.as_ref().map_or_else(String::new, |p| p.notice.clone()))),
                    style: text_style(INK, 13, 600))
            }
        }
    }
}
