use remio_photos::PhotoLibrary;
use whisker::{prelude::*, runtime::view::Element};

#[whisker::main]
fn app() -> Element {
    render! { PhotoLibrary }
}
