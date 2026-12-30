pub const IVORY: u32 = 0xfbf8f1;
pub const INK: u32 = 0x153b32;
pub const EVERGREEN: u32 = 0x225d50;
pub const MINT: u32 = 0xdcebe2;
pub const MUTED: u32 = 0x435c51;
pub const PEACH: u32 = 0xf3c6a8;
pub const ERROR: u32 = 0x8b292d;
pub const BODY: i32 = 15;
pub const HEADING: i32 = 18;
pub const GAP: i32 = 12;
pub const BUTTON_RADIUS: i32 = 11;
pub const TARGET: i32 = 44;
pub const WHITE: u32 = 0xffffff;
pub const VIEWER: u32 = 0x000000;

pub const SHEET_TITLE: i32 = 22;
pub const INPUT: i32 = 16;
pub const FILE_NAME: i32 = 14;
pub const NOTICE: i32 = 13;
pub const CAPTION: i32 = 12;

pub const SMALL_GAP: i32 = 8;
pub const INSET: i32 = 16;
pub const THUMBNAIL: i32 = 48;
pub const THUMB_RADIUS: i32 = 8;
pub const PILL_RADIUS: i32 = TARGET / 2;
pub const SHEET_RADIUS: i32 = 24;

pub const GLASS_SIZE: i32 = 48;
pub const GLASS_BLUR: i32 = 3;
pub const SEARCH_RADIUS: i32 = 26;

pub type ColorPair = (u32, u32);

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ButtonKind {
    Primary,
    Secondary,
    Destructive,
}

impl ButtonKind {
    /// Background and foreground, in that order.
    pub const fn colors(self) -> ColorPair {
        match self {
            Self::Primary => (EVERGREEN, WHITE),
            Self::Secondary => (MINT, INK),
            Self::Destructive => (ERROR, WHITE),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn luminance(rgb: u32) -> f64 {
        let linear = |shift: u32| {
            let c = f64::from((rgb >> shift) & 255) / 255.0;
            if c <= 0.04045 {
                c / 12.92
            } else {
                ((c + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0)
    }

    #[test]
    fn text_contrast_meets_aa() {
        for (bg, fg) in [
            ButtonKind::Primary.colors(),
            ButtonKind::Secondary.colors(),
            ButtonKind::Destructive.colors(),
            (IVORY, INK),
            (IVORY, MUTED),
            (IVORY, EVERGREEN),
            (IVORY, ERROR),
            (PEACH, INK),
            (WHITE, MUTED),
        ] {
            let (a, b) = (luminance(bg), luminance(fg));
            assert!(
                (a.max(b) + 0.05) / (a.min(b) + 0.05) >= 4.5,
                "{bg:06X} / {fg:06X}"
            );
        }
    }
}
