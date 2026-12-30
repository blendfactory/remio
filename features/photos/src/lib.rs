use remio_tokens::*;
use remio_ui::{
    ActionButton, LiquidGlassButton, MediaState, StateNotice, Thumbnail, Toast, Toolbar, text_style,
};
use whisker::{
    css::{
        AlignItems, Color, Cursor, FlexDirection, FlexWrap, JustifyContent, Overflow, PositionKind,
    },
    prelude::*,
};
use whisker_image::{Image, ImageMode};

#[derive(Clone, PartialEq, Eq)]
pub struct Photo {
    pub id: String,
    pub title: String,
    pub src: String,
}

fn slide(index: usize, count: usize, dx: f64, dy: f64) -> usize {
    if dx.abs() < 40.0 || dx.abs() <= dy.abs() {
        index
    } else if dx < 0.0 {
        (index + 1).min(count.saturating_sub(1))
    } else {
        index.saturating_sub(1)
    }
}

fn column() -> Css {
    Css::new()
        .flex_direction(FlexDirection::Column)
        .gap(px(GAP))
}

fn row() -> Css {
    Css::new()
        .align_items(AlignItems::Center)
        .gap(px(SMALL_GAP))
}

#[component]
fn detail(
    photos: Signal<Vec<Photo>>,
    current: RwSignal<Option<String>>,
    close: Callback,
    can_share: bool,
    share: Callback<String>,
) -> Element {
    let index = computed(move || {
        photos
            .get()
            .iter()
            .position(|p| Some(&p.id) == current.get().as_ref())
            .unwrap_or(0)
    });
    let count = computed(move || photos.get().len());
    let photo = computed(move || photos.get().get(index.get()).cloned());
    let goto = move |i: usize| {
        if let Some(p) = photos.get().get(i) {
            current.set(Some(p.id.clone()));
        }
    };
    let start = signal(None::<(f64, f64)>);
    let info = signal(false);
    let controls = signal(true);
    let failed = signal(false);
    let guard = whisker::back::on_back(move || {
        if info.get() {
            info.set(false);
        } else {
            close.call();
        }
    });
    on_cleanup(move || drop(guard));
    render! {
        View(style: column().flex_grow(1.0).background_color(Color::hex(VIEWER)).overflow(Overflow::Hidden)) {
            View(style: Css::new().flex_grow(1.0),
                on_tap: move |_| {if info.get(){info.set(false);}else{controls.set(!controls.get());}},
                on_touchstart: move |e| start.set(Some((e.detail.x,e.detail.y))),
                on_touchcancel: move |_| start.set(None),
                on_touchend: move |e| {
                    if let Some((x,y))=start.get() {
                        start.set(None);
                        let (dx,dy)=(e.detail.x-x,e.detail.y-y);
                        if dy>70.0 && dy>dx.abs(){close.call();}
                        else {goto(slide(index.get(),count.get(),dx,dy));}
                    }
                }) {
                Image(src: computed(move || photo.get().map(|p|p.src).unwrap_or_default()),
                    mode: ImageMode::AspectFit, style: Css::new().flex_grow(1.0),
                    on_error: move |_| failed.set(true), on_load: move |_| failed.set(false))
            }
            Show(when:move || controls.get()) {
                View(style: column().position(PositionKind::Absolute).top(px(7)).left(px(14)).right(px(14))) {
                    Toolbar(title:computed(move || photo.get().map(|p|p.title).unwrap_or_default()),back:close,menu:move |()| info.set(!info.get()))
                    Show(when:move || info.get()) {
                        View(style: column().padding(px(GAP)).background_color(Color::rgba(27,37,33,0.91)).border_radius(px(INSET))) {
                            Text(value:computed(move || format!("{} / {}",index.get()+1,count.get())),style:text_style(BODY,IVORY))
                            Show(when:move || can_share) {
                                ActionButton(label:"リンクを共有",action:move |()| {
                                    info.set(false);
                                    if let Some(p)=photo.get() {share.run(p.id);}
                                })
                            }
                        }
                    }
                    Show(when: move || failed.get()) {
                        Toast(message: "写真を読み込めませんでした", error: true, dismiss: move |()| failed.set(false))
                    }
                }
                View(style: row().position(PositionKind::Absolute).bottom(px(10)).left(px(0)).right(px(0))
                    .gap(px(4)).justify_content(JustifyContent::Center).height(px(42))) {
                    ForEach(each: move || {
                        let list=photos.get();
                        let first=index.get().saturating_sub(6);
                        list.into_iter().enumerate().skip(first).take(index.get()+7-first).collect::<Vec<_>>()
                    }, key: |p:&(usize,Photo)| p.1.id.clone(), children: move |p:ReadSignal<(usize,Photo)>| render! {
                        View(style: computed(move || {
                            let offset = p.get().0 as i32 - index.get() as i32;
                            Css::new().position(PositionKind::Absolute).left(percent(50)).margin_left(px(offset*36-16))
                                .width(px(32)).height(px(36)).cursor(Cursor::Pointer).border_radius(px(6))
                                .padding(px(if offset==0 {2} else {0})).background_color(Color::hex(MINT))
                                .opacity(if offset==0 {1.0}else{0.66})
                        }),
                            accessibility: computed(move || Accessibility::new().role(AccessibilityRole::Button).label(p.get().1.title)
                                .state(AccessibilityState::new().selected(p.get().0==index.get()))),
                            on_tap:move |_| current.set(Some(p.get().1.id))) {
                            Thumbnail(src:computed(move || p.get().1.src),radius:4)
                        }
                    })
                }
            }
        }
    }
}

#[component]
pub fn photo_library(
    photos: Signal<Vec<Photo>>,
    logo: Signal<String>,
    focus: Option<RwSignal<Option<String>>>,
    share: Option<Callback<String>>,
    #[prop(default = Signal::from(false))] loading: Signal<bool>,
    #[prop(default = Signal::from(false))] failed: Signal<bool>,
    retry: Option<Callback>,
) -> Element {
    let current = focus.unwrap_or_else(|| signal(None::<String>));
    let selected = signal(Vec::<String>::new());
    let selecting = signal(false);
    let close = move |()| current.set(None);

    let visible = computed(move || {
        let mut items = photos.get();
        if selecting.get() {
            let ids = selected.get();
            items.retain(|p| ids.contains(&p.id));
        }
        items
    });
    render! {
        View(style: column().flex_grow(1.0).flex_basis(px(0))) {
            View(style: computed(move || column().flex_grow(1.0).flex_basis(px(0)).display(
                if current.get().is_none(){whisker::css::Display::Flex}else{whisker::css::Display::None}))) {
                View(style: row().height(px(56)).padding_top(px(12)).padding_left(px(14)).padding_right(px(12))
                    .justify_content(JustifyContent::SpaceBetween)) {
                    Image(src:logo,mode:ImageMode::AspectFit,style:Css::new().width(px(148)).height(px(44)))
                    LiquidGlassButton(label: computed(move || if selecting.get() {"完了"} else {"選択"}.to_owned()),
                        selected:selecting, action: move |()| {selected.set(vec![]);selecting.set(!selecting.get());})
                }
                Show(when: move || photos.get().is_empty() && !failed.get() && !loading.get()) {
                    StateNotice(state: MediaState::Empty, message: "写真がありません")
                }
                Show(when: move || loading.get()) {
                    StateNotice(state: MediaState::Loading, message: "写真を読み込んでいます")
                }
                Show(when: move || failed.get()) {
                    StateNotice(state: MediaState::Error, message: "写真を読み込めませんでした", retry: move |()| { if let Some(cb)=retry { cb.call(); } })
                }
                ScrollView(style: Css::new().flex_grow(1.0).flex_basis(px(0))) {
                    View(style: Css::new().flex_direction(FlexDirection::Row).flex_wrap(FlexWrap::Wrap)) {
                        ForEach(each: move || photos.get(), key: |p:&Photo| p.id.clone(),
                            children: move |p:ReadSignal<Photo>| render! {
                                View(style: Css::new().width(percent(33.33333)).aspect_ratio(1.0,1.0).padding(px(0.5)).cursor(Cursor::Pointer),
                                    accessibility: computed(move || Accessibility::new().role(AccessibilityRole::Button).label(p.get().title)
                                        .state(AccessibilityState::new().selected(selected.get().contains(&p.get().id)))),
                                    on_tap: move |_| {
                                        let id=p.get().id;
                                        if selecting.get() {
                                            selected.update(|ids| if ids.contains(&id){ids.retain(|v|v!=&id)}else{ids.push(id)});
                                        } else {current.set(Some(id));}
                                    }) {
                                    Thumbnail(src: computed(move || p.get().src),radius:0,
                                        selected: computed(move || selected.get().contains(&p.get().id)))
                                }
                            })
                    }
                }
                Show(when: move || selecting.get()) {
                    ActionButton(label: computed(move || format!("選択項目を表示（{}枚）",selected.get().len())), kind: ButtonKind::Primary, disabled: computed(move || visible.get().is_empty()),
                        action: move |()| current.set(visible.get().first().map(|p| p.id.clone())))
                }
            }
            Show(when: move || current.get().is_some() && !visible.get().is_empty()) {
                Detail(photos:visible,current:current,close:close, can_share:share.is_some(),share:move |id:String| {if let Some(cb)=share {cb.run(id);}})
            }
        }
    }
}

#[test]
fn swipe_respects_axis_and_boundaries() {
    assert_eq!(slide(0, 3, -50., 2.), 1);
    assert_eq!(slide(1, 3, 50., 2.), 0);
    assert_eq!(slide(1, 3, 50., 60.), 1);
    assert_eq!(slide(0, 3, 50., 2.), 0);
    assert_eq!(slide(2, 3, -50., 2.), 2);
}
