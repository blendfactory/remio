use super::*;
use whisker::css::{BackdropFilter, Border, BorderStyle, TextAlign, TransformFn};
use whisker_input::{Input, InputRef, ReturnKey};

fn translucent(rgb: u32, alpha: f32) -> Color {
    Color::rgba((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, alpha)
}

fn glass_surface(color: Color, radius: i32) -> Css {
    Css::new()
        .background_color(color)
        .border_radius(px(radius))
        .border(
            Border::new()
                .width(px(1))
                .style(BorderStyle::Solid)
                .color(translucent(WHITE, 0.7)),
        )
        .backdrop_filter(BackdropFilter::blur(px(GLASS_BLUR)))
        .align_items(AlignItems::Center)
        .justify_content(JustifyContent::Center)
}

/// Supply an accessible name for a single-glyph round button.
#[component]
pub fn liquid_glass_button(
    label: Signal<String>,
    action: Callback,
    #[prop(default = Signal::from(false))] selected: Signal<bool>,
    round_label: Option<&'static str>,
) -> Element {
    let pressed = signal(false);
    let round = round_label.is_some();
    render! {
        View(accessibility: computed(move || Accessibility::new()
            .label(round_label.map(str::to_owned).unwrap_or_else(|| label.get()))
            .role(AccessibilityRole::Button).state(AccessibilityState::new().selected(selected.get()))),
            style: Css::new().cursor(Cursor::Pointer),
            on_touchstart: move |_| pressed.set(true),
            on_touchcancel: move |_| pressed.set(false),
            on_touchend: move |_| pressed.set(false),
            on_tap: move |_| action.call()) {
            View(style: computed(move || {
                let tint = if pressed.get() { translucent(PEACH, 0.94) }
                    else if selected.get() { translucent(MINT, 0.92) }
                    else { translucent(IVORY, 0.82) };
                let base = glass_surface(tint,GLASS_SIZE/2);
                let sized = if round {base.width(px(GLASS_SIZE)).height(px(GLASS_SIZE))}
                    else {base.min_width(px(64)).min_height(px(TARGET)).padding_left(px(INSET)).padding_right(px(INSET))};
                let scale: f32 = if pressed.get() {1.15} else {1.0};
                sized.transform([TransformFn::Scale(scale.into(),scale.into())])
            })) {
                Text(value: label, style: text_style(if round {SHEET_TITLE} else {BODY},INK).min_width(px(32)).text_align(TextAlign::Center).font_weight(FontWeight::Bold))
            }
        }
    }
}

#[component]
pub fn search_field(
    query: RwSignal<String>,
    placeholder: &'static str,
    on_search: Callback,
    #[prop(default = 0)] max_length: u32,
) -> Element {
    let field = InputRef::new();
    let submit = move || {
        field.blur();
        on_search.call();
    };
    render! {
        View(style: glass_surface(translucent(INK, 0.91), SEARCH_RADIUS)
            .flex_direction(FlexDirection::Row).padding_left(px(INSET)).padding_right(px(4)).min_height(px(SEARCH_RADIUS*2))) {
            Input(text: query, max_length: max_length, input_ref: field, placeholder: placeholder, placeholder_color: "#dcebe2",
                return_key: ReturnKey::Search, on_submit: move |_:String| submit(),
                style: text_style(INPUT,WHITE).flex_grow(1.0).flex_basis(px(0)).height(px(TARGET)))
            Show(when: move || !query.get().is_empty()) {
                View(accessibility: Accessibility::new().role(AccessibilityRole::Button).label("検索をクリア"),
                    style: Css::new().width(px(TARGET)).height(px(TARGET)).cursor(Cursor::Pointer)
                        .align_items(AlignItems::Center).justify_content(JustifyContent::Center),
                    on_tap: move |_| { query.set(String::new()); field.clear(); on_search.call(); }) {
                    Text(value: "×", style: text_style(SHEET_TITLE,WHITE).width(px(32)).text_align(TextAlign::Center))
                }
            }
            View(accessibility: Accessibility::new().role(AccessibilityRole::Button).label("検索"),
                style: Css::new().background_color(Color::hex(MINT)).border_radius(px(PILL_RADIUS)).height(px(TARGET))
                    .padding_left(px(INSET)).padding_right(px(INSET)).align_items(AlignItems::Center).cursor(Cursor::Pointer),
                on_tap: move |_| submit()) {
                Text(value: "検索", style: text_style(BODY,INK))
            }
        }
    }
}
