use remio_tokens::*;
use remio_ui::Heading;
use whisker::{
    css::{AlignItems, Color, FlexDirection, JustifyContent},
    prelude::*,
    runtime::view::Element,
};

#[component]
pub fn photo_library() -> Element {
    render! {
        View(style: css!(flex_grow: 1.0, flex_direction: FlexDirection::Column,
            background_color: Color::hex(IVORY), align_items: AlignItems::Center,
            justify_content: JustifyContent::Center, gap: px(GAP))) {
            Heading(label: "Remio")
            Text(value: "写真ライブラリはまだ接続されていません", style: css!(font_size: px(BODY), color: Color::hex(MUTED)))
        }
    }
}
