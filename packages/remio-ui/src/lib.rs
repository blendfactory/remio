use remio_tokens::*;
use whisker::{
    css::{AlignItems, Color, Cursor, FlexDirection, FontWeight, JustifyContent, Overflow},
    prelude::*,
};

pub fn text_style(size: i32, color: u32) -> Css {
    Css::new().font_size(px(size)).color(Color::hex(color))
}

#[component]
pub fn heading(label: &'static str) -> Element {
    render! { Text(value: label, style: text_style(HEADING, INK).font_weight(FontWeight::Bold)) }
}

#[component]
pub fn action_button(
    label: Signal<String>,
    action: Callback,
    #[prop(default = ButtonKind::Secondary)] kind: ButtonKind,
    #[prop(default = Signal::from(false))] disabled: Signal<bool>,
) -> Element {
    let (bg, fg) = kind.colors();
    render! {
        View(
            accessibility: computed(move || Accessibility::new().label(label.get())
                .role(AccessibilityRole::Button)
                .state(AccessibilityState::new().disabled(disabled.get()))),
            style: computed(move || Css::new().background_color(Color::hex(bg))
                .border_radius(px(BUTTON_RADIUS)).min_height(px(TARGET)).min_width(px(TARGET))
                .padding_left(px(GAP)).padding_right(px(GAP)).align_items(AlignItems::Center)
                .justify_content(JustifyContent::Center)
                .opacity(if disabled.get() { 0.55 } else { 1.0 })
                .cursor(if disabled.get() { Cursor::Default } else { Cursor::Pointer })),
            on_tap: move |_| { if !disabled.get() { action.call(); } }
        ) {
            Text(value: label, style: text_style(BODY, fg))
        }
    }
}

/// Use as the parent of adjacent choices sharing one selection.
pub fn choice_group() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Row)
        .align_items(AlignItems::Center)
        .background_color(Color::hex(MINT))
        .border_radius(px(PILL_RADIUS))
}

#[component]
pub fn choice(label: &'static str, selected: Signal<bool>, action: Callback) -> Element {
    render! {
        View(
            accessibility: computed(move || Accessibility::new().label(label)
                .role(AccessibilityRole::Button).state(AccessibilityState::new().selected(selected.get()))),
            style: computed(move || Css::new().flex_grow(1.0).flex_basis(px(0))
                .min_height(px(TARGET)).border_radius(px(PILL_RADIUS))
                .align_items(AlignItems::Center).justify_content(JustifyContent::Center)
                .cursor(Cursor::Pointer)
                .background_color(Color::hex(if selected.get() { EVERGREEN } else { MINT }))),
            on_tap: move |_| action.call()
        ) {
            Text(value: label, style: computed(move || text_style(FILE_NAME, if selected.get() { WHITE } else { INK })
                .font_weight(FontWeight::Numeric(600))))
        }
    }
}

/// A fraction between 0 and 1. Pair with a textual progress notice.
#[component]
pub fn progress_bar(progress: Signal<f32>) -> Element {
    render! {
        View(accessibility: computed(move || Accessibility::new().label(format!("{:.0}%", progress.get().clamp(0.0, 1.0) * 100.0))),
            style: css!(height: px(6), border_radius: px(3), overflow: Overflow::Hidden,
            background_color: Color::hex(MINT))) {
            View(style: computed(move || Css::new().width(percent(progress.get().clamp(0.0, 1.0) * 100.0))
                .height(px(6)).border_radius(px(3)).background_color(Color::hex(EVERGREEN))))
        }
    }
}

mod glass;
mod overlay;
pub use glass::*;
pub use overlay::*;

mod media;
pub use media::*;
