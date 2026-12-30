use remio_photos::PhotoLibrary;
use whisker::{prelude::*, runtime::view::Element};

#[whisker::main]
fn app() -> Element {
    on_mount(|| {
        use whisker_status_bar::{StatusBarStyle, WhiskerStatusBar};
        if let Err(error) = WhiskerStatusBar::set_style(StatusBarStyle::Dark) {
            eprintln!("Failed to set status bar style: {error:?}");
        }
    });
    render! { PhotoLibrary }
}
