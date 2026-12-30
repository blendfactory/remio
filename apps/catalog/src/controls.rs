use super::*;

#[component]
pub fn buttons() -> Element {
    let last = signal("ボタンを押して動作を確認できます");
    let locked = signal(false);
    render! {
        View(style: stack()) {
            Heading(label: "アクションボタン")
            View(style: panel()) {
                View(style: remio_ui::choice_group()) {
                    Choice(label: "通常", selected: computed(move || !locked.get()), action: move |()| locked.set(false))
                    Choice(label: "無効", selected: computed(move || locked.get()), action: move |()| locked.set(true))
                }
                Text(value: "主要な操作", style: text_style(NOTICE,MUTED))
                ActionButton(label: "アップロード", kind: ButtonKind::Primary, disabled: locked, action: move |()| last.set("アップロードを押しました"))
                Text(value: "補助的な操作", style: text_style(NOTICE,MUTED))
                ActionButton(label: "キャンセル", disabled: locked, action: move |()| last.set("キャンセルを押しました"))
                Text(value: "取り消せない操作", style: text_style(NOTICE,MUTED))
                ActionButton(label: "削除する", kind: ButtonKind::Destructive, disabled: locked, action: move |()| last.set("削除するを押しました"))
                Text(value: computed(move || last.get().to_string()), style: text_style(NOTICE,MUTED))
            }
            Heading(label: "サイズと余白")
            View(style: panel()) {
                Text(value: format!("最小タップ領域   {TARGET} × {TARGET} px"), style: text_style(BODY, INK))
                Text(value: format!("角丸   {BUTTON_RADIUS} px    ／    ボタン間隔   {SMALL_GAP} px"), style: text_style(BODY, INK))
                View(style: row().gap(px(SMALL_GAP))) {
                    ActionButton(label: "戻る", action: move |()| last.set("戻るを押しました"))
                    ActionButton(label: "確認する", kind: ButtonKind::Primary, action: move |()| last.set("確認するを押しました"))
                }
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Ready,
    Failed,
    Saved,
}

#[component]
fn entry(image: &'static str, name: &'static str, stage: Signal<Stage>) -> Element {
    render! {
        View(style: row().gap(px(10))) {
            View(style: css!(width: px(THUMBNAIL), height: px(THUMBNAIL), overflow: Overflow::Hidden,
                background_color: Color::hex(MINT), border_radius: px(THUMB_RADIUS))) {
                Image(src: whisker_asset::resolve(image), mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0))
            }
            View(style: stack().gap(px(3))) {
                Text(value: name, style: text_style(FILE_NAME, INK).font_weight(FontWeight::Bold))
                Text(value: computed(move || match stage.get() {
                    Stage::Ready => "変換済み",
                    Stage::Failed => "送信に失敗しました",
                    Stage::Saved => "可逆 AVIF で保存済み",
                }.to_string()), style: computed(move || text_style(NOTICE, match stage.get(){
                    Stage::Ready => MUTED, Stage::Failed => ERROR, Stage::Saved => EVERGREEN
                })))
            }
        }
    }
}

#[component]
pub fn upload() -> Element {
    let state = signal(Stage::Ready);
    render! {
        View(style: stack()) {
            Heading(label: "登録状態のプレビュー")
            View(style: row().gap(px(SMALL_GAP))) {
                View(style: css!(background_color: Color::hex(PEACH), border_radius: px(THUMB_RADIUS), padding: (px(4), px(8)))) {
                    Text(value: "デモ", style: text_style(CAPTION, INK).font_weight(FontWeight::Bold))
                }
                Text(value: "写真の送信や保存は行いません。", style: text_style(NOTICE, MUTED))
            }
            View(style: remio_ui::choice_group()) {
                Choice(label: "送信前", selected: computed(move || state.get()==Stage::Ready), action: move |()| state.set(Stage::Ready))
                Choice(label: "一部失敗", selected: computed(move || state.get()==Stage::Failed), action: move |()| state.set(Stage::Failed))
                Choice(label: "完了", selected: computed(move || state.get()==Stage::Saved), action: move |()| state.set(Stage::Saved))
            }
            View(style: panel().background_color(Color::hex(MINT))) {
                View(style: panel().background_color(Color::hex(IVORY))) {
                    Text(value: "写真を登録", style: text_style(SHEET_TITLE, INK).font_weight(FontWeight::Bold))
                    Entry(image: "photo-10.jpg", name: "湖と森.jpg", stage: computed(move || if state.get()==Stage::Ready {Stage::Ready} else {Stage::Saved}))
                    Entry(image: "photo-16.jpg", name: "海辺.jpg", stage: state)
                    ProgressBar(progress: computed(move || match state.get(){Stage::Ready=>0.0, Stage::Failed=>0.5, Stage::Saved=>1.0}))
                    Text(value: computed(move || match state.get(){
                        Stage::Ready=>"2枚の写真を選択中", Stage::Failed=>"2枚中1枚を保存しました", Stage::Saved=>"2枚とも保存しました"
                    }.to_string()), style: text_style(NOTICE, MUTED))
                    ActionButton(label: computed(move || match state.get(){
                        Stage::Ready=>"アップロード", Stage::Failed=>"再試行", Stage::Saved=>"最初に戻る"
                    }.to_string()), kind: ButtonKind::Primary, action: move |()| state.set(if state.get()==Stage::Saved {Stage::Ready} else {Stage::Saved}))
                }
            }
        }
    }
}
