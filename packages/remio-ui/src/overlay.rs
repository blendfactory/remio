use super::*;
use whisker::css::PositionKind;
use whisker_safe_area::safe_area_insets;

fn cover() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Column)
        .position(PositionKind::Absolute)
        .top(px(0))
        .bottom(px(0))
        .left(px(0))
        .right(px(0))
}

#[component]
fn modal(on_close: Callback, bottom: bool, children: Children) -> Element {
    let guard = whisker::back::on_back(move || on_close.call());
    on_cleanup(move || drop(guard));
    let body = signal(children.clone());
    let insets = safe_area_insets();
    render! {
        View(style: computed(move || cover().z_index(10).align_items(AlignItems::Center)
            .padding_left(px(insets.get().leading as f32)).padding_right(px(insets.get().trailing as f32))
            .justify_content(if bottom {JustifyContent::FlexEnd} else {JustifyContent::Center}))) {
            View(style: cover().background_color(Color::rgba(19,26,22,0.68)), on_tap: move |_| on_close.call()) {}
            {(body.get())()}
        }
    }
}

/// Mount conditionally at the screen root, outside scrolling content.
#[component]
pub fn bottom_sheet(title: &'static str, on_close: Callback, children: Children) -> Element {
    let body = signal(children.clone());
    let insets = safe_area_insets();
    render! {
        Modal(on_close: on_close, bottom: true) {
            View(style: computed(move || Css::new().flex_direction(FlexDirection::Column).width(percent(100)).max_width(px(540)).max_height(percent(85))
                .background_color(Color::hex(IVORY)).border_top_left_radius(px(SHEET_RADIUS)).border_top_right_radius(px(SHEET_RADIUS))
                .padding(px(INSET)).padding_bottom(px(INSET as f32 + insets.get().bottom as f32)).gap(px(GAP)))) {
                View(style: Css::new().flex_direction(FlexDirection::Row).align_items(AlignItems::Center)
                    .justify_content(JustifyContent::SpaceBetween)) {
                    Text(value: title, style: text_style(SHEET_TITLE,INK).font_weight(FontWeight::Bold))
                    ActionButton(label: "閉じる", action: on_close)
                }
                ScrollView(style: Css::new().flex_shrink(1.0)) { {(body.get())()} }
            }
        }
    }
}

#[component]
pub fn confirm_dialog(
    title: &'static str,
    message: Signal<String>,
    #[prop(default = Signal::from(false))] busy: Signal<bool>,
    confirm_label: &'static str,
    on_confirm: Callback,
    on_cancel: Callback,
    #[prop(default = ButtonKind::Primary)] kind: ButtonKind,
) -> Element {
    render! {
        Modal(on_close: on_cancel, bottom: false) {
            View(style: Css::new().flex_direction(FlexDirection::Column).width(percent(90)).max_width(px(400)).padding(px(INSET)).gap(px(GAP))
                .background_color(Color::hex(IVORY)).border_radius(px(INSET))) {
                Heading(label: title)
                Text(value: message, style: text_style(BODY,MUTED))
                View(style: Css::new().flex_direction(FlexDirection::Row).gap(px(SMALL_GAP)).justify_content(JustifyContent::FlexEnd)) {
                    ActionButton(label: "キャンセル", disabled: busy, action: on_cancel)
                    ActionButton(label: confirm_label, kind: kind, disabled: busy, action: on_confirm)
                }
            }
        }
    }
}
