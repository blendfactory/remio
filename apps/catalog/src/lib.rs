use remio_tokens::*;
use remio_ui::{ActionButton, Heading};
use std::rc::Rc;
use whisker::{
    css::{AlignItems, Color, FlexDirection, JustifyContent, Overflow},
    prelude::*,
    runtime::view::Element,
};
use whisker_asset::asset;
use whisker_image::{Image, ImageMode};

fn slide(index: usize, dx: f64, dy: f64) -> usize {
    if dx.abs() < 40.0 || dx.abs() <= dy.abs() {
        index
    } else if dx < 0.0 {
        1
    } else {
        0
    }
}

#[whisker::main]
fn app() -> Element {
    on_mount(|| {
        use whisker_status_bar::{StatusBarStyle, WhiskerStatusBar};
        if let Err(error) = WhiskerStatusBar::set_style(StatusBarStyle::Dark) {
            eprintln!("Failed to set status bar style: {error:?}");
        }
    });
    let index = signal(0usize);
    let start = signal(None::<(f64, f64)>);
    render! {
        View(style: css!(flex_grow: 1.0, flex_direction: FlexDirection::Column,
            background_color: Color::hex(IVORY), align_items: AlignItems::Center,
            justify_content: JustifyContent::Center, gap: px(GAP))) {
            Heading(label: "Remio")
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
                ActionButton(label: "前の写真", primary: false, action: Rc::new(move || index.set(0)) as Rc<dyn Fn()>)
                ActionButton(label: "次の写真", primary: true, action: Rc::new(move || index.set(1)) as Rc<dyn Fn()>)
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
