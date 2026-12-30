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

fn full_frame() -> Css {
    Css::new()
        .position(PositionKind::Absolute)
        .top(px(0))
        .left(px(0))
        .right(px(0))
        .bottom(px(0))
}

// Keep the image at its final layout size. The visible crop grows from the
// square thumbnail to the fitted image as its center moves into position.
fn zoom_style(
    w: f32,
    h: f32,
    ratio: f32,
    origin: Option<(f32, f32)>,
    t: f32,
    dx: f32,
    dy: f32,
) -> Css {
    use whisker::css::{ClipBox, ClipPath, TransformFn};
    let mut style = full_frame();
    let mut scale = 1.;
    let (mut x, mut y) = (dx * t, dy * t);
    if t < 1. {
        if let Some((cx, cy)) = origin {
            let side = w / 3. - 1.;
            let iw = w.min(h * ratio);
            let ih = h.min(w / ratio);
            scale = t + (1. - t) * side / iw.min(ih);
            x += (cx - w / 2.) * (1. - t);
            y += (cy - h / 2.) * (1. - t);
            let ix = (w - ((1. - t) * side + t * iw) / scale).max(0.) / 2.;
            let iy = (h - ((1. - t) * side + t * ih) / scale).max(0.) / 2.;
            style = style.clip_path(ClipPath::Inset {
                reference_box: ClipBox::BorderBox,
                offsets: [px(iy).into(), px(ix).into(), px(iy).into(), px(ix).into()],
                radii: None,
            });
        } else {
            style = style.opacity(t);
        }
    }
    style.transform([
        TransformFn::Translate(px(x).into(), px(y).into()),
        TransformFn::Scale(scale.into(), scale.into()),
    ])
}

#[component]
fn detail(
    photos: Signal<Vec<Photo>>,
    current: RwSignal<Option<String>>,
    close: Callback,
    progress: ReadSignal<f32>,
    ready: RwSignal<bool>,
    shade: RwSignal<f32>,
    origin: Signal<Option<(f32, f32)>>,
    height: Signal<f32>,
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
    let width = computed(move || whisker::viewport().get().width.max(1.0));
    let start = signal(None::<(f64, f64)>);
    let drag = signal((0f32, 0f32));
    let destination = signal((0f32, 0f32));
    let pending = signal(None::<String>);
    let settling = signal(false);
    let settle = whisker::AnimationController::new(whisker::AnimConfig::ease_out(190));
    let fraction = settle.value();
    settle.on_finish(move |done| {
        if done {
            if let Some(id) = pending.get() {
                current.set(Some(id));
            }
            pending.set(None);
            drag.set((0., 0.));
            settling.set(false);
        }
    });
    let offset = computed(move || {
        let (x, y) = drag.get();
        if !settling.get() {
            return (x, y);
        }
        let (tx, ty) = destination.get();
        (x + (tx - x) * fraction.get(), y + (ty - y) * fraction.get())
    });
    let release = move |cancelled: bool, dx: f64, dy: f64| {
        if settling.get() {
            return;
        }
        let next = if cancelled {
            index.get()
        } else {
            slide(index.get(), count.get(), dx, dy)
        };
        if next != index.get() {
            pending.set(photos.get().get(next).map(|p| p.id.clone()));
        } else if drag.get() == (0., 0.) {
            return;
        }
        destination.set(((index.get() as f32 - next as f32) * (width.get() + 12.), 0.));
        settle.set_value(0.);
        settling.set(true);
        settle.forward();
    };
    let cancel = release.clone();
    let chrome = computed(move || {
        ((progress.get() - 0.65) / 0.35).clamp(0., 1.) * (1. - offset.get().1 / 150.).clamp(0., 1.)
    });
    effect(move || shade.set(progress.get() * (1. - offset.get().1 / height.get()).clamp(0.3, 1.)));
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
        View(style: full_frame().overflow(Overflow::Hidden)) {
            View(style: computed(move || full_frame().background_color(Color::hex(VIEWER))
                .opacity(shade.get()))) {}
            View(style: full_frame(),
                on_tap: move |_| {if info.get(){info.set(false);}else{controls.set(!controls.get());}},
                on_touchstart: move |e| {
                    if !settling.get() && progress.get()>=0.999 {start.set(Some((e.detail.x,e.detail.y)));}
                },
                on_touchmove: move |e| {
                    if let Some((x,y))=start.get() {
                        let (dx,dy)=((e.detail.x-x) as f32,(e.detail.y-y) as f32);
                        if dx.abs().max(dy.abs())<5. {return;}
                        let horizontal=if drag.get()==(0.,0.) {dx.abs()>dy.abs()} else {drag.get().0!=0.};
                        if horizontal {
                            let edge=(dx>0. && index.get()==0)||(dx<0. && index.get()+1==count.get());
                            drag.set((dx.clamp(-width.get(),width.get())*if edge{0.25}else{1.},0.));
                        } else { drag.set((0.,dy.max(0.)*0.85)); }
                    }
                },
                on_touchcancel: move |_| {start.set(None);cancel(true,0.,0.);},
                on_touchend: move |e| {
                    if let Some((x,y))=start.get() {
                        start.set(None);
                        let (dx,dy)=(e.detail.x-x,e.detail.y-y);
                        if dy>70.0 && dy>dx.abs(){close.call();}
                        else {release(false,dx,dy);}
                    }
                }) {
                ForEach(each:move || {
                    let first=index.get().saturating_sub(1);
                    photos.get().into_iter().enumerate().skip(first).take(index.get()+2-first).collect::<Vec<_>>()
                },key: |p:&(usize,Photo)|p.1.id.clone(), children: move |item:ReadSignal<(usize,Photo)>| {
                    let ratio=signal(1f32);
                    let error=signal(false);
                    effect(move || {if item.get().0==index.get(){failed.set(error.get());}});
                    render! {
                        View(style: computed(move || {
                            let page=item.get().0 as i32-index.get() as i32;
                            let (dx,dy)=offset.get();
                            let w=width.get();
                            if page!=0 {
                                return full_frame().transform([whisker::css::TransformFn::TranslateX(px(page as f32*(w+12.)+dx).into())]);
                            }
                            zoom_style(w,height.get(),ratio.get(),origin.get(),progress.get(),dx,dy)
                        })) {
                            Image(src:computed(move ||item.get().1.src),mode:ImageMode::AspectFit,style:full_frame(),
                                on_error:move |_|{error.set(true);if item.get().0==index.get(){ready.set(true);}},on_load:move |e:whisker_image::ImageEvent| {
                                    error.set(false);
                                    if e.detail.height>0. && e.detail.width>0. {ratio.set((e.detail.width/e.detail.height) as f32);}
                                    if item.get().0==index.get(){ready.set(true);}
                                })
                        }
                    }
                })
            }
            Show(when:move || controls.get()) {
                View(style: computed(move || column().position(PositionKind::Absolute).top(px(7)).left(px(14)).right(px(14)).opacity(chrome.get()))) {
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
                View(style: computed(move || row().position(PositionKind::Absolute).bottom(px(10)).left(px(0)).right(px(0))
                    .gap(px(4)).justify_content(JustifyContent::Center).height(px(42)).opacity(chrome.get()))) {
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
    #[prop(default = Signal::from(0f32))] vertical_insets: Signal<f32>,
    backdrop: Option<RwSignal<f32>>,
    focus: Option<RwSignal<Option<String>>>,
    share: Option<Callback<String>>,
    #[prop(default = Signal::from(false))] loading: Signal<bool>,
    #[prop(default = Signal::from(false))] failed: Signal<bool>,
    retry: Option<Callback>,
) -> Element {
    let shade = backdrop.unwrap_or_else(|| signal(0f32));
    let current = focus.unwrap_or_else(|| signal(None::<String>));
    let scroll = signal(0f32);
    let height =
        computed(move || (whisker::viewport().get().height - vertical_insets.get()).max(1.));
    let origin = computed(move || {
        let id = current.get()?;
        let i = photos.get().iter().position(|p| p.id == id)?;
        let cell = whisker::viewport().get().width / 3.;
        let y = (56 + GAP) as f32 + (i / 3) as f32 * cell + cell / 2. - scroll.get();
        (y > 0. && y < height.get()).then_some(((i % 3) as f32 * cell + cell / 2., y))
    });
    let selected = signal(Vec::<String>::new());
    let selecting = signal(false);
    // Keep the detail mounted until the reverse animation has finished.
    let motion = whisker::AnimationController::new(whisker::AnimConfig::cubic_bezier(
        390, 0.37, 0.05, 0.31, 1.0,
    ));
    let progress = motion.value();
    let closing = signal(false);
    let ready = signal(false);
    motion.on_finish(move |finished| {
        if finished && closing.get() {
            shade.set(0.);
            ready.set(false);
            closing.set(false);
            current.set(None);
        }
    });
    let open = motion.clone();
    let showing = computed(move || current.get().is_some());
    effect(move || {
        if showing.get() && ready.get() && !closing.get() {
            open.forward();
        }
    });
    let close = move |()| {
        if !closing.get() {
            closing.set(true);
            motion.reverse();
        }
    };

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
            View(style: computed(move || column().flex_grow(1.0).flex_basis(px(0)).background_color(Color::hex(IVORY)).display(
                if shade.get() < 1.0 || !showing.get(){whisker::css::Display::Flex}else{whisker::css::Display::None}))) {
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
                ScrollView(on_scroll:move |e|scroll.set(e.detail.scroll_top as f32),style: Css::new().flex_grow(1.0).flex_basis(px(0))) {
                    View(style: Css::new().flex_direction(FlexDirection::Row).flex_wrap(FlexWrap::Wrap)) {
                        ForEach(each: move || photos.get(), key: |p:&Photo| p.id.clone(),
                            children: move |p:ReadSignal<Photo>| render! {
                                View(style: computed(move || Css::new().width(percent(33.33333)).aspect_ratio(1.0,1.0).padding(px(0.5)).cursor(Cursor::Pointer)
                                    .opacity(if ready.get() && current.get().as_ref()==Some(&p.get().id) {0.}else{1.})),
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
                Detail(photos:visible,current:current,close:close.clone(),progress:progress,ready:ready,shade:shade, origin:origin,height:height, can_share:share.is_some(),share:move |id:String| {if let Some(cb)=share {cb.run(id);}})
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
