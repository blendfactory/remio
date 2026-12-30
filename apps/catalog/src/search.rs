use super::*;
use remio_ui::{LiquidGlassButton, SearchField};
use whisker::css::PositionKind;

fn matches_photo(name: &str, query: &str) -> bool {
    name.to_lowercase().contains(&query.trim().to_lowercase())
}

#[component]
fn result(name: &'static str, image: &'static str) -> Element {
    render! {
        View(style: row()) {
            View(style: css!(width: px(THUMBNAIL), height: px(THUMBNAIL), overflow: Overflow::Hidden, border_radius: px(THUMB_RADIUS))) {
                Image(src: whisker_asset::resolve(image), mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0))
            }
            Text(value: name, style: text_style(FILE_NAME, INK))
        }
    }
}

#[component]
pub fn search(open: Callback) -> Element {
    let selected = signal(false);
    let query = signal(String::new());
    let term = signal(String::new());
    let lake = computed(move || matches_photo("湖と森.jpg", &term.get()));
    let sea = computed(move || matches_photo("海辺.jpg", &term.get()));
    render! {
        View(style: stack()) {
            Heading(label: "Liquid Glass ボタン")
            View(style: Css::new().height(px(184)).border_radius(px(SHEET_RADIUS)).overflow(Overflow::Hidden)) {
                Image(src: asset!("photo-10.jpg"), mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0))
                View(style: Css::new().flex_direction(FlexDirection::Column).position(PositionKind::Absolute).right(px(INSET)).top(px(INSET)).bottom(px(INSET))
                    .align_items(AlignItems::FlexEnd).justify_content(JustifyContent::SpaceBetween)) {
                    LiquidGlassButton(label: computed(move || if selected.get() {"完了"} else {"選択"}.to_string()),
                        selected: selected, action: move |()| selected.set(!selected.get()))
                    LiquidGlassButton(label: "＋", round_label: "写真を登録", action: open)
                }
            }
            Text(value: "「選択」で表示を切り替え、＋で登録シートを開きます。", style: text_style(NOTICE,MUTED))
            Heading(label: "検索フィールド")
            SearchField(query: query, placeholder: "写真名で検索", on_search: move |()| term.set(query.get()))
            View(style: panel()) {
                Show(when: move || lake.get()) { Result(name: "湖と森.jpg", image: "photo-10.jpg") }
                Show(when: move || sea.get()) { Result(name: "海辺.jpg", image: "photo-16.jpg") }
                Show(when: move || !lake.get() && !sea.get()) {
                    Text(value: "該当する写真はありません", style: text_style(BODY,MUTED))
                }
            }
        }
    }
}

#[test]
fn photo_search() {
    assert!(matches_photo("湖と森.jpg", " 森 "));
    assert!(matches_photo("湖と森.jpg", "JPG"));
    assert!(matches_photo("海辺.jpg", ""));
    assert!(!matches_photo("海辺.jpg", "湖"));
}
