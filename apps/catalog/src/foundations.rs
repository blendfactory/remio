use super::*;

#[component]
fn swatch(name: &'static str, usage: &'static str, color: u32) -> Element {
    render! {
        View(style: row()) {
            View(style: css!(width: px(48), height: px(48), border_radius: px(BUTTON_RADIUS), background_color: Color::hex(color)))
            View(style: stack().gap(px(2)).flex_grow(1.0)) {
                Text(value: name, style: text_style(BODY, INK).font_weight(FontWeight::Bold))
                Text(value: usage, style: text_style(NOTICE, MUTED))
            }
            Text(value: format!("#{color:06X}"), style: text_style(NOTICE, MUTED))
        }
    }
}

#[component]
pub fn palette() -> Element {
    render! {
        View(style: stack()) {
            Heading(label: "ブランドカラー")
            View(style: panel()) {
                Swatch(name: "Evergreen", usage: "主要な操作・選択中", color: EVERGREEN)
                Swatch(name: "Mint", usage: "補助ボタン・背景", color: MINT)
                Swatch(name: "Peach", usage: "アクセント", color: PEACH)
                Swatch(name: "Ivory", usage: "ライブラリの背景", color: IVORY)
            }
            Heading(label: "文字と写真")
            View(style: panel()) {
                Swatch(name: "Ink", usage: "見出し・本文", color: INK)
                Swatch(name: "Muted", usage: "補足説明", color: MUTED)
                Swatch(name: "Error", usage: "エラー・削除", color: ERROR)
                Swatch(name: "Black", usage: "写真ビューアの背景", color: VIEWER)
            }
        }
    }
}

#[component]
fn sample(
    name: &'static str,
    example: &'static str,
    size: i32,
    #[prop(default = false)] bold: bool,
) -> Element {
    render! {
        View(style: stack().gap(px(4))) {
            Text(value: format!("{name}  ·  {size} px"), style: text_style(CAPTION, MUTED))
            Text(value: example, style: text_style(size, INK).font_weight(FontWeight::Numeric(if bold {700} else {400})))
        }
    }
}

#[component]
pub fn typography() -> Element {
    render! {
        View(style: stack()) {
            Heading(label: "文字サイズ")
            View(style: panel().gap(px(INSET))) {
                Sample(name: "シート見出し", example: "写真を登録", size: SHEET_TITLE, bold: true)
                Sample(name: "見出し", example: "写真の情報", size: HEADING, bold: true)
                Sample(name: "検索入力", example: "夏休みの写真", size: INPUT)
                Sample(name: "本文・ボタン", example: "写真を選択してください", size: BODY)
                Sample(name: "ファイル名", example: "IMG_0428.HEIC", size: FILE_NAME, bold: true)
                Sample(name: "補足説明", example: "可逆 AVIF で保存済み", size: NOTICE)
                Sample(name: "写真ラベル", example: "2026年8月12日", size: CAPTION)
            }
        }
    }
}
