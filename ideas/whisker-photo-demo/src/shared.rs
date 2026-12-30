use crate::{Library, Upload, upload::Entry};
use remio_tokens::*;
use remio_ui::{
    ActionButton, BottomSheet, ConfirmDialog, LiquidGlassButton, ProgressBar, SearchField,
    text_style,
};
use unicode_segmentation::UnicodeSegmentation;
use wasm_bindgen::prelude::*;
use whisker::{
    css::{AlignItems, FlexDirection, JustifyContent, Overflow, PositionKind, TextOverflow},
    prelude::*,
};
use whisker_image::{Image, ImageMode};

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = remioPanelAction)]
    fn dispatch(action: &str);
}

fn column() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Column)
        .gap(px(GAP))
}

// Keep the serial number and extension readable while the prefix shrinks.
fn filename_parts(name: &str) -> (&str, &str) {
    let extension = name
        .rsplit_once('.')
        .map_or(0, |(_, ext)| 1 + ext.graphemes(true).take(4).count());
    let split = name
        .grapheme_indices(true)
        .rev()
        .nth(4 + extension - 1)
        .map_or(0, |(i, _)| i);
    name.split_at(split)
}

#[component]
fn upload_name(name: String) -> Element {
    let (prefix, suffix) = filename_parts(&name);
    let prefix = prefix.to_owned();
    let suffix = suffix.to_owned();
    render! {
        View(accessibility: Accessibility::new().label(name.clone()),
            style: Css::new().flex_direction(FlexDirection::Row).align_items(AlignItems::Center)) {
            Text(value: prefix.clone(), max_lines: 1u32, style: text_style(FILE_NAME, INK)
                .min_width(px(0)).flex_shrink(1.0).overflow(Overflow::Hidden).text_overflow(TextOverflow::Ellipsis))
            Text(value: suffix.clone(), max_lines: 1u32, style: text_style(FILE_NAME, INK).flex_shrink(0.0))
        }
    }
}

#[component]
pub fn controls(
    panel: Signal<String>,
    library: Library,
    upload: Upload,
    message: Signal<String>,
    deleting: Signal<bool>,
) -> Element {
    let query = signal(String::new());
    let close = move |()| dispatch("close");
    let pending = computed(move || {
        upload
            .entries
            .get()
            .iter()
            .filter(|e| matches!(e.status, "ready" | "failed"))
            .count()
    });
    render! {
        View(style: column().flex_grow(1.0)) {
            Show(when: move || panel.get()=="search") {
                View(style: column().position(PositionKind::Absolute).bottom(px(INSET)).left(px(GAP)).right(px(GAP))) {
                    View(style: Css::new().justify_content(JustifyContent::FlexEnd)) {
                        LiquidGlassButton(label: "閉じる", action: close)
                    }
                    SearchField(query: query, max_length: 120u32, placeholder: "写真名で検索", on_search: move |()| {
                        library.search(query.get().trim().to_owned());
                        dispatch("close");
                    })
                }
            }
            Show(when: move || panel.get()=="upload") {
                BottomSheet(title: "写真を追加", on_close: close) {
                    View(style: column()) {
                        ForEach(each: move || upload.entries.get(), key: |entry: &Entry| entry.id.clone(),
                            children: move |entry: ReadSignal<Entry>| render! {
                                View(style: Css::new().align_items(AlignItems::Center).gap(px(SMALL_GAP))) {
                                    View(style: Css::new().width(px(THUMBNAIL)).height(px(THUMBNAIL))
                                        .flex_shrink(0.0).overflow(Overflow::Hidden).border_radius(px(THUMB_RADIUS))) {
                                        Show(when: move || entry.get().preview.is_some()) {
                                            Image(src: computed(move || entry.get().preview.map(|p| p.preview_url).unwrap_or_default()),
                                                mode: ImageMode::AspectFill, style: Css::new().flex_grow(1.0))
                                        }
                                    }
                                    View(style: column().flex_grow(1.0).flex_basis(px(0)).min_width(px(0))
                                        .overflow(Overflow::Hidden).gap(px(4))) {
                                        UploadName(name: entry.get_untracked().title)
                                        Text(value: computed(move || {
                                            let e = entry.get();
                                            if !e.notice.is_empty() { e.notice }
                                            else if let Some(p) = e.preview { format!("変換済み · {}", crate::upload::format_bytes(p.bytes as f64)) }
                                            else { "変換待ち".into() }
                                        }), style: text_style(NOTICE,MUTED))
                                    }
                                    ActionButton(label: "外す", disabled: upload.busy, action: move |()| upload.remove(&entry.get().id))
                                }
                            })
                        Show(when: move || !upload.notice.get().is_empty()) {
                            Text(value: upload.notice, style: text_style(NOTICE,INK))
                        }
                        Show(when: move || upload.progress.get().is_some()) {
                            ProgressBar(progress: computed(move || upload.progress.get().map_or(0.0, |p| p.completed as f32/p.total.max(1) as f32)))
                        }
                        ActionButton(label: "写真を追加", disabled: upload.busy, action: move |()| dispatch("pick"))
                        Show(when: move || pending.get()>0 || upload.busy.get()) {
                            ActionButton(label: computed(move || if upload.busy.get() { "処理中…".into() }
                                else if upload.entries.get().iter().any(|e|e.status=="ready") { format!("{}件をアップロード", pending.get()) }
                                else { format!("{}件を再試行",pending.get()) }),
                                kind: ButtonKind::Primary, disabled: upload.busy, action: move |()| upload.save(library))
                        }
                    }
                }
            }
            Show(when: move || panel.get()=="delete") {
                ConfirmDialog(title: "写真を削除しますか？", message: message, busy: deleting,
                    confirm_label: "削除する", kind: ButtonKind::Destructive, on_cancel: close, on_confirm: move |()| dispatch("delete"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::filename_parts;

    #[test]
    fn retains_serial_and_extension() {
        assert_eq!(filename_parts("IMG_0042.jpg"), ("IMG_", "0042.jpg"));
        assert_eq!(filename_parts("旅行_0042.HEIC"), ("旅行_", "0042.HEIC"));
        assert_eq!(filename_parts("森.jpg"), ("", "森.jpg"));
        assert_eq!(filename_parts("IMG_0042"), ("IMG_", "0042"));
    }

    #[test]
    fn keeps_combined_characters_intact() {
        for suffix in ["か\u{3099}123.jpg", "👨‍👩‍👧123.jpg"] {
            let name = format!("旅行_{suffix}");
            assert_eq!(filename_parts(&name), ("旅行_", suffix));
        }
    }
}
