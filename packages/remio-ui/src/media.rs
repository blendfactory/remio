use super::*;
use whisker::css::PositionKind;
use whisker_image::{Image, ImageMode};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum IconKind {
    Back,
    Next,
    Check,
    More,
    Close,
    Share,
}

fn center() -> Css {
    Css::new()
        .align_items(AlignItems::Center)
        .justify_content(JustifyContent::Center)
}

// Keep the 24px paths independent of host-specific transform pivots.
// Horizontal and vertical segments are single bars. Diagonals use
// overlapping round points, one per logical pixel.
type Mark = (i32, i32, i32, i32);
fn marks(kind: IconKind) -> Vec<Mark> {
    let paths: &[Mark] = match kind {
        IconKind::Back => &[(15, 5, 8, 12), (8, 12, 15, 19)],
        IconKind::Next => &[(9, 5, 16, 12), (16, 12, 9, 19)],
        IconKind::Check => &[(4, 13, 9, 18), (9, 18, 20, 7)],
        IconKind::More => return vec![(3, 11, 3, 3), (11, 11, 3, 3), (19, 11, 3, 3)],
        IconKind::Close => &[(5, 5, 19, 19), (5, 19, 19, 5)],
        IconKind::Share => &[
            (12, 3, 12, 15),
            (7, 8, 12, 3),
            (12, 3, 17, 8),
            (5, 11, 5, 21),
            (5, 21, 19, 21),
            (19, 11, 19, 21),
        ],
    };
    let mut result = vec![];
    for &(x, y, end_x, end_y) in paths {
        let (dx, dy) = (end_x - x, end_y - y);
        if dx == 0 || dy == 0 {
            result.push((
                x.min(end_x) - 1,
                y.min(end_y) - 1,
                dx.abs() + 2,
                dy.abs() + 2,
            ));
        } else {
            for step in 0..=dx.abs() {
                let point = (x - 1 + step * dx.signum(), y - 1 + step * dy.signum(), 2, 2);
                if !result.contains(&point) {
                    result.push(point);
                }
            }
        }
    }
    result
}

#[component]
pub fn icon(kind: IconKind, #[prop(default = INK)] color: u32) -> Element {
    render! {
        View(style: Css::new().width(px(24)).height(px(24))) {
            ForEach(each: move || marks(kind), key: |mark: &Mark| *mark,
                children: move |mark: ReadSignal<Mark>| {
                    let (x,y,w,h)=mark.get_untracked();
                    render! {
                        View(style: Css::new().position(PositionKind::Absolute).left(px(x)).top(px(y))
                            .width(px(w)).height(px(h)).border_radius(px(2)).background_color(Color::hex(color)))
                    }
                })
        }
    }
}

#[component]
pub fn icon_button(
    kind: IconKind,
    label: &'static str,
    action: Callback,
    #[prop(default = false)] dark: bool,
) -> Element {
    render! {
        View(accessibility: Accessibility::new().role(AccessibilityRole::Button).label(label),
            style: center().width(px(TARGET)).height(px(TARGET)).cursor(Cursor::Pointer)
                .background_color(if dark { Color::rgba(37,51,46,0.85) } else {Color::hex(MINT)}).border_radius(px(PILL_RADIUS)),
            on_tap: move |_| action.call()) { Icon(kind: kind, color: if dark {IVORY} else {INK}) }
    }
}

#[component]
pub fn toolbar(title: Signal<String>, back: Callback, menu: Callback) -> Element {
    render! {
        View(style: Css::new().flex_direction(FlexDirection::Row).align_items(AlignItems::Center).gap(px(INSET))) {
            IconButton(kind:IconKind::Back,label:"一覧に戻る",dark:true,action:back)
            Text(value: title, max_lines: 1u32, style: text_style(FILE_NAME,IVORY).font_weight(FontWeight::Bold)
                .text_align(whisker::css::TextAlign::Center).flex_grow(1.0).flex_basis(px(0)).text_overflow(whisker::css::TextOverflow::Ellipsis))
            IconButton(kind:IconKind::More,label:"写真の操作",dark:true,action:menu)
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum MediaState {
    Loading,
    Empty,
    Error,
}

#[component]
pub fn state_notice(
    state: MediaState,
    message: Signal<String>,
    retry: Option<Callback>,
) -> Element {
    render! {
        View(style: center().flex_direction(FlexDirection::Column).gap(px(GAP)).padding(px(INSET))) {
            Show(when: move || state==MediaState::Loading) { Icon(kind: IconKind::More) }
            Text(value: message, style: text_style(BODY, if state==MediaState::Error {ERROR} else {MUTED}))
            Show(when: move || retry.is_some()) {
                ActionButton(label: "再試行", action: move |()| {if let Some(cb)=retry {cb.call();}})
            }
        }
    }
}

#[component]
pub fn toast(
    message: Signal<String>,
    dismiss: Callback,
    #[prop(default = false)] error: bool,
) -> Element {
    render! {
        View(style: Css::new().align_items(AlignItems::Center).padding_left(px(INSET)).padding_right(px(SMALL_GAP))
            .background_color(Color::hex(if error { ERROR } else {INK})).border_radius(px(BUTTON_RADIUS)).gap(px(GAP))) {
            Text(value: message, style: text_style(BODY, WHITE).flex_grow(1.0).flex_basis(px(0)))
            IconButton(kind: IconKind::Close, label: "通知を閉じる", action: dismiss)
        }
    }
}

/// The parent determines the frame. Crop the image inside it on every platform.
#[component]
pub fn thumbnail(
    src: Signal<String>,
    #[prop(default = Signal::from(false))] selected: Signal<bool>,
    #[prop(default = THUMB_RADIUS)] radius: i32,
) -> Element {
    let failed = signal(false);
    render! {
        View(style: center().flex_grow(1.0).overflow(Overflow::Hidden).background_color(Color::hex(MINT)).border_radius(px(radius))) {
            Show(when: move || src.get().is_empty()) { Icon(kind: IconKind::More) }
            Show(when: move || !src.get().is_empty()) {
                Image(src: src, mode: ImageMode::AspectFill,
                    style: Css::new().width(percent(100)).height(percent(100)),
                    on_load: move |_| failed.set(false), on_error: move |_| failed.set(true))
            }
            Show(when: move || failed.get()) {
                View(style: center().position(PositionKind::Absolute).width(percent(100)).height(percent(100)).background_color(Color::hex(MINT))) {
                    Text(value: "読込失敗", style: text_style(CAPTION,ERROR))
                }
            }
            Show(when: move || selected.get()) {
                View(style: center().position(PositionKind::Absolute).right(px(4)).top(px(4))
                    .width(px(28)).height(px(28)).border_radius(px(14)).background_color(Color::hex(EVERGREEN))) {
                    Icon(kind: IconKind::Check, color: WHITE)
                }
            }
        }
    }
}

#[component]
pub fn list_item(
    src: Signal<String>,
    title: Signal<String>,
    subtitle: Signal<String>,
    #[prop(default = Signal::from(MUTED))] subtitle_color: Signal<u32>,
    #[prop(default = Signal::from(false))] selected: Signal<bool>,
) -> Element {
    render! {
        View(style: Css::new().align_items(AlignItems::Center).gap(px(GAP))) {
            View(style: Css::new().width(px(THUMBNAIL)).height(px(THUMBNAIL)).flex_shrink(0.0)) {
                Thumbnail(src: src, selected: selected)
            }
            View(style: Css::new().flex_direction(FlexDirection::Column).flex_grow(1.0).flex_basis(px(0)).overflow(Overflow::Hidden).gap(px(4))) {
                Text(value: title, max_lines: 1u32, style: text_style(FILE_NAME,INK).font_weight(FontWeight::Bold)
                    .text_overflow(whisker::css::TextOverflow::Ellipsis)) {}
                Text(value: subtitle, style: computed(move || text_style(NOTICE,subtitle_color.get())))
            }
        }
    }
}

#[test]
fn icon_marks_have_unique_keys_and_fit_the_frame() {
    use IconKind::*;
    for kind in [Back, Next, Check, More, Close, Share] {
        let path = marks(kind);
        let keys: std::collections::HashSet<_> = path.iter().collect();
        assert_eq!(keys.len(), path.len());
        assert!(
            path.iter()
                .all(|&(x, y, w, h)| x >= 0 && y >= 0 && x + w <= 24 && y + h <= 24)
        );
    }
}
