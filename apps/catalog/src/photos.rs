use super::*;

fn slide(index: usize, dx: f64, dy: f64) -> usize {
    if dx.abs() < 40.0 || dx.abs() <= dy.abs() {
        index
    } else if dx < 0.0 {
        1
    } else {
        0
    }
}

#[component]
pub fn photos() -> Element {
    let index = signal(0usize);
    let start = signal(None::<(f64, f64)>);
    render! {
        View(style: css!(flex_direction: FlexDirection::Column,
            background_color: Color::hex(IVORY), align_items: AlignItems::Center,
            justify_content: JustifyContent::Center, gap: px(GAP))) {
            Heading(label: "写真プレビュー")
            View(
                style: css!(width: px(280), height: px(280), border_radius: px(16), overflow: Overflow::Hidden),
                on_touchstart: move |e| start.set(Some((e.detail.x, e.detail.y))),
                on_touchcancel: move |_| start.set(None),
                on_touchend: move |e| {
                    if let Some((x,y)) = start.get() {
                        index.set(slide(index.get(),e.detail.x-x,e.detail.y-y));
                        start.set(None);
                    }
                }
            ) {
                Image(src: computed(move || if index.get()==0 {asset!("photo-10.jpg")} else {asset!("photo-16.jpg")}),
                    mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0))
            }
            Text(value: computed(move || format!("{} / 2", index.get()+1)), style: css!(font_size: px(BODY), color: Color::hex(MUTED)))
            View(style: css!(flex_direction: FlexDirection::Row, gap: px(GAP))) {
                ActionButton(label: "前の写真", disabled: computed(move || index.get()==0), action: move |()| index.set(0))
                ActionButton(label: "次の写真", kind: ButtonKind::Primary, disabled: computed(move || index.get()==1), action: move |()| index.set(1))
            }
        }
    }
}

#[test]
fn horizontal_swipe_only() {
    assert_eq!(slide(0, -50., 2.), 1);
    assert_eq!(slide(1, 50., 2.), 0);
    assert_eq!(slide(1, 50., 60.), 1);
    assert_eq!(slide(0, -10., 0.), 0);
}
