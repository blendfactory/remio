use remio_photos::{Photo, PhotoLibrary};
use remio_tokens::*;
use whisker::css::{Color, FlexDirection};
use whisker::{prelude::*, runtime::view::Element};
use whisker_router::{Outlet, Router, routes};

#[whisker::main]
fn app() -> Element {
    render! { Router(routes: routes! { Stack { Route(path: "", component: Gallery) } }) { Outlet {} } }
}

#[component]
fn gallery() -> Element {
    let insets = whisker_safe_area::safe_area_insets();
    let focus = signal(None::<String>);
    effect(move || {
        use whisker_status_bar::{StatusBarStyle, WhiskerStatusBar};
        let style = if focus.get().is_some() {
            StatusBarStyle::Light
        } else {
            StatusBarStyle::Dark
        };
        if let Err(error) = WhiskerStatusBar::set_style(style) {
            eprintln!("Failed to set status bar style: {error:?}");
        }
    });
    let photos = signal(
        ["10", "16", "28", "29", "42", "54"]
            .into_iter()
            .map(|id| {
                let title = format!("photo-{id}.jpg");
                Photo {
                    id: id.into(),
                    src: whisker_asset::resolve(&title),
                    title,
                }
            })
            .collect::<Vec<_>>(),
    );
    render! {
        View(style: computed(move || Css::new().flex_direction(FlexDirection::Column).flex_grow(1.0)
            .padding_top(px(insets.get().top as f32))
            .padding_bottom(px(insets.get().bottom as f32)).background_color(Color::hex(if focus.get().is_some(){VIEWER}else{IVORY})))) {
            PhotoLibrary(photos: photos,focus:focus,logo:whisker_asset::asset!("remio-brand.webp"))
        }
    }
}
