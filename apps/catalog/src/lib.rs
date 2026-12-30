use remio_tokens::*;
use remio_ui::{ActionButton, Choice, Heading, ProgressBar, text_style};
use whisker::{
    css::{AlignItems, Color, FlexDirection, FontWeight, JustifyContent, Overflow},
    prelude::*,
};
use whisker_asset::asset;
use whisker_image::{Image, ImageMode};
use whisker_router::{Outlet, Router, routes};
use whisker_safe_area::safe_area_insets;

mod controls;
mod foundations;
mod photos;
mod search;
use remio_ui::{BottomSheet, ConfirmDialog};
use search::Search;

#[derive(Clone, Copy, PartialEq)]
enum Overlay {
    Closed,
    Sheet,
    Delete,
}

use controls::{Buttons, Upload};
use foundations::{Palette, Typography};
use photos::Photos;

fn row() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Row)
        .align_items(AlignItems::Center)
        .gap(px(GAP))
}

fn stack() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Column)
        .gap(px(GAP))
}

fn panel() -> Css {
    stack()
        .padding(px(INSET))
        .background_color(Color::hex(WHITE))
        .border_radius(px(SHEET_RADIUS))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Page {
    Colors,
    Type,
    Buttons,
    Search,
    Upload,
    Photos,
}

#[whisker::main]
fn app() -> Element {
    on_mount(|| {
        use whisker_status_bar::{StatusBarStyle, WhiskerStatusBar};
        if let Err(error) = WhiskerStatusBar::set_style(StatusBarStyle::Dark) {
            eprintln!("Failed to set status bar style: {error:?}");
        }
    });
    // Whisker's Android back dispatcher is installed by Router.
    render! {
        Router(routes: routes! {
            Stack { Route(path: "", component: Catalog) }
        }) { Outlet {} }
    }
}

#[component]
fn catalog() -> Element {
    let insets = safe_area_insets();
    let overlay = signal(Overlay::Closed);
    let last = signal("ボタンを押して動作を確認できます");
    let state = signal(controls::Stage::Ready);
    let close = move |()| overlay.set(Overlay::Closed);
    let open = move |()| overlay.set(Overlay::Sheet);
    let page = signal(Page::Colors);
    render! {
        View(style: computed(move || stack().flex_grow(1.0).align_items(AlignItems::Center)
            .padding_top(px(insets.get().top as f32 + 16.0))
            .padding_left(px(insets.get().leading as f32)).padding_right(px(insets.get().trailing as f32))
            .padding_bottom(px(insets.get().bottom as f32))
            .background_color(Color::hex(IVORY)))) {
            View(style: stack().width(percent(100)).max_width(px(540))
                .padding_left(px(INSET)).padding_right(px(INSET))) {
                View(style: row().justify_content(JustifyContent::SpaceBetween)) {
                    View(accessibility: Accessibility::new().label("Remio"), style: css!(width: px(148), height: px(44))) {
                        Image(src: asset!("remio-brand.webp"), mode: ImageMode::AspectFit, style: css!(flex_grow: 1.0))
                    }
                    Text(value: "UI カタログ", style: text_style(FILE_NAME, MUTED).font_weight(FontWeight::Bold))
                }
                View(style: remio_ui::choice_group()) {
                    Choice(label: "配色", selected: computed(move || page.get()==Page::Colors), action: move |()| page.set(Page::Colors))
                    Choice(label: "文字", selected: computed(move || page.get()==Page::Type), action: move |()| page.set(Page::Type))
                    Choice(label: "ボタン", selected: computed(move || page.get()==Page::Buttons), action: move |()| page.set(Page::Buttons))
                    Choice(label: "検索", selected: computed(move || page.get()==Page::Search), action: move |()| page.set(Page::Search))
                    Choice(label: "登録", selected: computed(move || page.get()==Page::Upload), action: move |()| page.set(Page::Upload))
                    Choice(label: "写真", selected: computed(move || page.get()==Page::Photos), action: move |()| page.set(Page::Photos))
                }
            }
            ScrollView(style: Css::new().width(percent(100)).max_width(px(540)).flex_grow(1.0).flex_basis(px(0))) {
                View(style: stack().padding(px(INSET)).padding_top(px(SMALL_GAP)).padding_bottom(px(40))) {
                    Show(when: move || page.get()==Page::Colors) { Palette {} }
                    Show(when: move || page.get()==Page::Type) { Typography {} }
                    Show(when: move || page.get()==Page::Buttons) { Buttons(last: last, delete: move |()| overlay.set(Overlay::Delete)) }
                    Show(when: move || page.get()==Page::Search) { Search(open: open) }
                    Show(when: move || page.get()==Page::Upload) { Upload(state: state, open: open) }
                    Show(when: move || page.get()==Page::Photos) { Photos {} }
                }
            }
            Show(when: move || overlay.get()==Overlay::Sheet) {
                BottomSheet(title: "写真を登録", on_close: close) {
                    controls::Queue(state: state)
                }
            }
            Show(when: move || overlay.get()==Overlay::Delete) {
                ConfirmDialog(title: "写真を削除しますか？", message: "デモのため写真は削除されません。",
                    confirm_label: "削除する", kind: ButtonKind::Destructive, on_cancel: close,
                    on_confirm: move |()| { last.set("削除を確認しました"); close(()); })
            }
        }
    }
}
