use super::*;
use remio_photos::{Photo, PhotoLibrary};
use remio_ui::{IconButton, IconKind, ListItem, MediaState, StateNotice, Toast};

#[component]
pub fn photos() -> Element {
    let items = signal(
        ["photo-10.jpg", "photo-16.jpg"]
            .into_iter()
            .map(|name| Photo {
                id: name.into(),
                title: name.into(),
                src: whisker_asset::resolve(name),
            })
            .collect::<Vec<_>>(),
    );
    let toast = signal(String::new());
    let state = signal(MediaState::Loading);
    render! {
        View(style: stack()) {
            View(style: stack().height(px(340))) {
                PhotoLibrary(photos: items, logo:asset!("remio-brand.webp"), share: move |id:String| toast.set(format!("共有のデモ · {id}")))
            }
            Show(when: move || !toast.get().is_empty()) {
                Toast(message: toast, dismiss: move |()| toast.set(String::new()))
            }
            Heading(label: "アイコンと通知")
            View(style: panel()) {
                View(style: row().gap(px(4)).justify_content(JustifyContent::SpaceBetween)) {
                    IconButton(kind:IconKind::Back,label:"戻る",action:move |()| toast.set("戻る".into()))
                    IconButton(kind:IconKind::Next,label:"次へ",action:move |()| toast.set("次へ".into()))
                    IconButton(kind:IconKind::Check,label:"選択",action:move |()| toast.set("写真を選択しました".into()))
                    IconButton(kind:IconKind::Share,label:"共有",action:move |()| toast.set("共有のデモ".into()))
                    IconButton(kind:IconKind::More,label:"その他",action:move |()| toast.set("その他".into()))
                }
                ListItem(src:asset!("photo-10.jpg"),title:"湖と森.jpg",subtitle:"選択済み · 529 KB",selected:true)
                ListItem(src:"",title:"海辺.jpg",subtitle:"読み込み中")
                ListItem(src:"data:image/png;base64,AA==",title:"夕暮れ.jpg",subtitle:"画像を読み込めません",subtitle_color:Signal::from(ERROR))
            }
            Heading(label: "画面の状態")
            View(style: remio_ui::choice_group()) {
                Choice(label:"読込中",selected:computed(move || state.get()==MediaState::Loading),action:move |()| state.set(MediaState::Loading))
                Choice(label:"空",selected:computed(move || state.get()==MediaState::Empty),action:move |()| state.set(MediaState::Empty))
                Choice(label:"エラー",selected:computed(move || state.get()==MediaState::Error),action:move |()| state.set(MediaState::Error))
            }
            View(style: panel()) {
                Show(when:move || state.get()==MediaState::Loading) { StateNotice(state:MediaState::Loading,message:"写真を読み込んでいます") }
                Show(when:move || state.get()==MediaState::Empty) { StateNotice(state:MediaState::Empty,message:"写真がありません") }
                Show(when:move || state.get()==MediaState::Error) {
                    StateNotice(state:MediaState::Error,message:"写真を読み込めませんでした",retry:move |()| state.set(MediaState::Loading))
                }
            }
        }
    }
}
