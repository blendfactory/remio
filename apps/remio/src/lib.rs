use remio_photos::{Photo, PhotoLibrary};
use remio_tokens::*;
use whisker::css::{Color, FlexDirection};
use whisker::{prelude::*, runtime::view::Element};
use whisker_router::{Outlet, Router, routes};

#[whisker::main]
fn app() -> Element {
    render! { Router(routes: routes! { Stack { Route(path: "", component: Gallery) } }) { Outlet {} } }
}

fn backdrop_color(progress: f32) -> Color {
    let channel = |shift: u32| {
        let from = ((IVORY >> shift) & 255) as f32;
        let to = ((VIEWER >> shift) & 255) as f32;
        (from + (to - from) * progress).round() as u8
    };
    Color::rgba(channel(16), channel(8), channel(0), 1.)
}

#[component]
fn gallery() -> Element {
    let insets = whisker_safe_area::safe_area_insets();
    let darkness = signal(0f32);
    let dark = computed(move || darkness.get() > 0.5);
    effect(move || {
        use whisker_status_bar::{StatusBarStyle, WhiskerStatusBar};
        let style = if dark.get() {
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
            .padding_bottom(px(insets.get().bottom as f32)).background_color(backdrop_color(darkness.get())))) {
            PhotoLibrary(photos: photos, vertical_insets:computed(move || (insets.get().top + insets.get().bottom) as f32),backdrop:darkness,logo:whisker_asset::asset!("remio-brand.webp"))
        }
    }
}
