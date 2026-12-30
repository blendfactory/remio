use remio_tokens::*;
use std::rc::Rc;
use whisker::{
    css::{AlignItems, Color, JustifyContent},
    prelude::*,
    runtime::view::Element,
};

#[component]
pub fn action_button(label: &'static str, primary: bool, action: Rc<dyn Fn()>) -> Element {
    let (bg, fg) = if primary {
        (EVERGREEN, 0xffffff)
    } else {
        (MINT, INK)
    };
    render! {
        View(style: css!(background_color: Color::hex(bg), border_radius: px(BUTTON_RADIUS),
            min_height: px(TARGET), padding: (px(8), px(20)),
            align_items: AlignItems::Center, justify_content: JustifyContent::Center),
            on_tap: { let callback = action.clone(); move |_| callback() }) {
            Text(value: label, style: css!(font_size: px(BODY), color: Color::hex(fg)))
        }
    }
}

#[component]
pub fn heading(label: &'static str) -> Element {
    render! {
        Text(value: label, style: css!(font_size: px(HEADING), color: Color::hex(INK)))
    }
}
