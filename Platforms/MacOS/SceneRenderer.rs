//! A single Metal-backed Core Image pass produces both preview and encoder input.
use crate::FrameTime;
use crate::timings::Stage;
use crate::video_profile::{Rate, VideoProfile};
use crate::{
    live_recorder::VideoHandler,
    video_sources::{Camera, Movie},
};
use apple_cf::{
    cm::CMClock,
    cv::{CVPixelBuffer, CVPixelBufferPool},
};
use objc2::{
    AnyThread,
    rc::{Retained, autoreleasepool},
};
use objc2_core_foundation::{CGAffineTransform, CGPoint, CGRect, CGSize};
use objc2_core_image::{CIContext, CIImage, CIRenderDestination, CIRenderTask, CIVector};
use objc2_foundation::NSDictionary;
use objc2_foundation::{NSData, NSString};
use objc2_metal::MTLDevice;
use std::{
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, String>;
type Slot = Arc<studio_engine::LatestFrame<CVPixelBuffer>>;
// Retain at most four of the seven capture buffers. Arrival time uses the
// renderer's monotonic clock, so a late wake never borrows a future frame.
type Arrivals<T> = std::collections::VecDeque<(Instant, T)>;
#[derive(Clone, Default)]
pub struct History(Arc<std::sync::Mutex<ScreenQueue>>);
#[derive(Default)]
pub struct Screens(std::collections::HashMap<String, (History, Slot)>);
impl Screens {
    pub fn insert(&mut self, key: String, history: History) {
        self.0.insert(key, (history, Slot::default()));
    }
    #[cfg(test)]
    pub(crate) fn camera_slot(&mut self, key: String) -> Slot {
        let slot = Slot::default();
        self.0.insert(key, (History::default(), slot.clone()));
        slot
    }
    fn deliver(&self, deadline: Instant) -> bool {
        let mut changed = false;
        for (history, slot) in self.0.values() {
            changed |= history.deliver(slot, deadline);
        }
        changed
    }
}
const RECOVERY: u64 = 3;
#[derive(Default)]
struct ScreenQueue {
    epoch: Option<(Instant, Rate)>,
    frames: Arrivals<CVPixelBuffer>,
}

fn enqueue<T>(
    queue: &mut Arrivals<T>,
    epoch: Option<(Instant, Rate)>,
    now: Instant,
    frame: T,
) -> Option<(Instant, T)> {
    // At 120 Hz, keep just the latest arrival per output interval.
    let slot = |t: Instant, origin: Instant, fps: Rate| {
        fps.slot(t.saturating_duration_since(origin).as_nanos())
    };
    let stale = if let (Some((t, fps)), Some((last, _))) = (epoch, queue.back())
        && *last >= t
        && slot(*last, t, fps) == slot(now, t, fps)
    {
        queue.pop_back()
    } else if queue.len() > RECOVERY as usize {
        queue.pop_front()
    } else {
        None
    };
    queue.push_back((now, frame));
    stale
}

#[test]
fn oversampling_preserves_four_distinct_screen_intervals() {
    let t = Instant::now();
    let mut q = Arrivals::new();
    for ms in [1, 5, 18, 24, 39, 42, 55, 59, 68, 70] {
        enqueue(
            &mut q,
            Some((t, Rate::DEFAULT)),
            t + Duration::from_millis(ms),
            ms,
        );
    }
    assert_eq!(
        q.into_iter().map(|(_, i)| i).collect::<Vec<_>>(),
        [24, 42, 59, 70]
    );
}

fn select_frame<T>(queue: &mut Arrivals<T>, deadline: Instant) -> Option<T> {
    let i = queue.iter().rposition(|(time, _)| *time <= deadline)?;
    queue.drain(..=i).next_back().map(|(_, frame)| frame)
}
impl History {
    pub fn push(&self, frame: CVPixelBuffer) {
        if let Ok(mut q) = self.0.try_lock() {
            let epoch = q.epoch;
            let stale = enqueue(&mut q.frames, epoch, Instant::now(), frame);
            drop(q);
            drop(stale);
        }
    }
    fn deliver(&self, slot: &Slot, deadline: Instant) -> bool {
        let frame = self
            .0
            .lock()
            .ok()
            .and_then(|mut q| select_frame(&mut q.frames, deadline));
        if let Some(frame) = frame {
            slot.publish(frame);
            true
        } else {
            false
        }
    }
}
#[cfg(test)]
#[test]
fn screen_deadlines_keep_future_buffers_and_never_replay() {
    let t = Instant::now();
    let mut q: Arrivals<_> = (1..=3).map(|i| (t + Duration::from_millis(i), i)).collect();
    assert_eq!(select_frame(&mut q, t), None);
    let due = t + Duration::from_millis(2);
    assert_eq!(select_frame(&mut q, due), Some(2));
    assert_eq!(select_frame(&mut q, due), None);
    assert_eq!(
        select_frame(&mut q, due + Duration::from_millis(1)),
        Some(3)
    );
}

#[derive(serde::Deserialize, Clone, Copy, Debug)]
pub struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
impl Rect {
    fn valid(self) -> bool {
        self.x.abs() <= 16384.
            && self.y.abs() <= 16384.
            && (1.0..=16384.).contains(&self.width)
            && (1.0..=16384.).contains(&self.height)
    }
}
#[derive(Clone, Copy, Debug, serde::Deserialize)]
pub struct Effects {
    #[serde(flatten)]
    color: crate::color_effects::Color,
    rotation: f64,
    opacity: f64,
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}
impl Default for Effects {
    fn default() -> Self {
        Self {
            color: Default::default(),
            rotation: 0.,
            opacity: 100.,
            left: 0.,
            right: 0.,
            top: 0.,
            bottom: 0.,
        }
    }
}
impl Effects {
    fn valid(self) -> bool {
        self.color.valid()
            && self.rotation.abs() <= 180.
            && (0.0..=100.).contains(&self.opacity)
            && [self.left, self.right, self.top, self.bottom]
                .iter()
                .all(|v| *v >= 0.)
            && self.left + self.right <= 99.
            && self.top + self.bottom <= 99.
    }
    fn crop(self, e: CGRect) -> CGRect {
        CGRect::new(
            CGPoint::new(
                e.origin.x + e.size.width * self.left / 100.,
                e.origin.y + e.size.height * self.bottom / 100.,
            ),
            CGSize::new(
                e.size.width * (100. - self.left - self.right) / 100.,
                e.size.height * (100. - self.top - self.bottom) / 100.,
            ),
        )
    }
    // Core Image uses bottom-left coordinates. Positive UI angles are clockwise.
    fn transform(self, r: Rect, e: CGRect, fit: bool) -> CGAffineTransform {
        let (mut sx, mut sy) = (r.width / e.size.width, r.height / e.size.height);
        if fit {
            sx = sx.min(sy);
            sy = sx;
        }
        let (sin, cos) = (-self.rotation.to_radians()).sin_cos();
        let (a, b, c, d) = (cos * sx, sin * sx, -sin * sy, cos * sy);
        let (x, y) = (
            e.origin.x + e.size.width / 2.,
            e.origin.y + e.size.height / 2.,
        );
        CGAffineTransform {
            a,
            b,
            c,
            d,
            tx: r.x + r.width / 2. - a * x - c * y,
            ty: 1080. - r.y - r.height / 2. - b * x - d * y,
        }
    }
}
#[derive(serde::Deserialize, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Screen,
    Bitmap,
    Camera,
    Movie,
}
#[derive(serde::Deserialize, Debug)]
pub struct Layer {
    #[serde(default)]
    pub effects: Effects,
    pub gain: Option<f32>,
    pub name: String,
    pub kind: Kind,
    pub value: String,
    pub rect: Rect,
}
struct Node {
    filters: std::cell::RefCell<crate::color_effects::Filters>,
    cached_layer: Option<Retained<CIImage>>,
    dirty: bool,
    spec: Layer,
    source: Source,
    image: Option<Retained<CIImage>>,
}
enum Source {
    Screen,
    Static,
    Camera(Rc<Camera>),
    Movie(Movie),
    Shared(usize),
}
fn image(buffer: &CVPixelBuffer) -> Retained<CIImage> {
    // SAFETY: both bindings represent the same CVPixelBufferRef. CIImage retains its input.
    unsafe { CIImage::imageWithCVPixelBuffer(&*buffer.as_ptr().cast()) }
}
fn live_inputs<'a>(
    layers: impl Iterator<Item = &'a Layer>,
) -> std::collections::HashSet<(&'a Kind, &'a str)> {
    layers
        .filter(|l| matches!(l.kind, Kind::Screen | Kind::Camera))
        .map(|l| (&l.kind, l.value.as_str()))
        .collect()
}

impl Node {
    fn new(spec: Layer, earlier: &[Node], preload: bool, previous: &[Node]) -> Result<Self> {
        if !spec.rect.valid() || !spec.effects.valid() {
            return Err("Invalid layer rectangle".into());
        }
        let same_input = |n: &Node| n.spec.kind == spec.kind && n.spec.value == spec.value;
        let old = previous.iter().find(|n| same_input(n));
        let mut image = None;
        let source = match spec.kind {
            // Share only the raw frame. Each occurrence keeps its own transform and effects.
            Kind::Screen | Kind::Camera | Kind::Movie
                if let Some(i) = earlier.iter().position(same_input) =>
            {
                Source::Shared(i)
            }
            Kind::Screen => {
                image = old.and_then(|n| n.image.clone());
                Source::Screen
            }
            // The test producer publishes directly into a latest-frame slot.
            #[cfg(test)]
            Kind::Camera if spec.value.starts_with("fixture-camera-") => Source::Screen,
            Kind::Camera => {
                if let Some(Node {
                    source: Source::Camera(camera),
                    image: last,
                    ..
                }) = old
                {
                    image = last.clone();
                    Source::Camera(camera.clone())
                } else {
                    Source::Camera(Rc::new(Camera::open(&spec.value)?))
                }
            }
            Kind::Movie => Source::Movie(Movie::open(&spec.value, preload)?),
            Kind::Bitmap => {
                let encoded = spec
                    .value
                    .strip_prefix("data:image/png;base64,")
                    .filter(|s| s.len() <= 2_000_000)
                    .ok_or("Expected a PNG layer")?;
                let data = NSData::initWithBase64EncodedString_options(
                    NSData::alloc(),
                    &NSString::from_str(encoded),
                    objc2_foundation::NSDataBase64DecodingOptions::empty(),
                )
                .ok_or("Invalid layer data")?;
                // SAFETY: CIImage decodes retained immutable data and reports invalid images with nil.
                image =
                    Some(unsafe { CIImage::imageWithData(&data) }.ok_or("Invalid layer image")?);
                Source::Static
            }
        };
        Ok(Self {
            filters: Default::default(),
            cached_layer: None,
            dirty: true,
            spec,
            source,
            image,
        })
    }
    fn update(&mut self, screen: &Screens, elapsed: f64, live: bool) -> Result<()> {
        match &mut self.source {
            Source::Shared(_) => return Ok(()),
            Source::Static => {}
            Source::Screen => {
                let (_, slot) = screen
                    .0
                    .get(&self.spec.value)
                    .ok_or("Missing screen input")?;
                if let Some(b) = slot.take() {
                    self.dirty = true;
                    self.image = Some(image(&b))
                } else if self.image.is_some() {
                    Stage::ScreenReuse.count();
                }
            }
            Source::Camera(cam) => {
                if let Some(b) = cam.take() {
                    self.dirty = true;
                    self.image = Some(image(&b))
                }
            }
            Source::Movie(movie) => {
                if let Some(b) = movie.take(elapsed, live)? {
                    self.dirty = true;
                    // SAFETY: preferredTransform is supplied by the selected video track.
                    self.image =
                        Some(unsafe { image(&b).imageByApplyingTransform(movie.transform) });
                }
            }
        }
        if self.image.is_none() && elapsed > 5. {
            return Err(format!("No frames from {}", self.spec.name));
        }
        Ok(())
    }
}
#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Transition {
    Cut,
    Fade,
    Slide,
    Swipe,
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind")]
pub enum Action {
    Pause,
    Play,
    Restart,
    Switch {
        layers: Vec<Layer>,
        transition: Transition,
        duration: u32,
    },
}
struct Blend {
    old: Retained<CIImage>,
    style: Transition,
    start: f64,
    duration: f64,
}
impl Blend {
    fn apply(&self, current: Retained<CIImage>, t: f64) -> Retained<CIImage> {
        let p = ((t - self.start) / self.duration).clamp(0., 1.);
        let shift = |tx| CGAffineTransform {
            a: 1.,
            b: 0.,
            c: 0.,
            d: 1.,
            tx,
            ty: 0.,
        };
        // SAFETY: images are retained on the scene worker, and the transforms are finite.
        unsafe {
            match self.style {
                Transition::Cut => current,
                Transition::Fade => {
                    let alpha = CIVector::vectorWithX_Y_Z_W(0., 0., 0., 1. - p);
                    let params = NSDictionary::from_slices(
                        &[&*NSString::from_str("inputAVector")],
                        &[&*alpha as &objc2::runtime::AnyObject],
                    );
                    self.old
                        .imageByApplyingFilter_withInputParameters(
                            &NSString::from_str("CIColorMatrix"),
                            &params,
                        )
                        .imageByCompositingOverImage(&current)
                }
                Transition::Slide => current
                    .imageByCroppingToRect(CGRect::new(
                        CGPoint::new(0., 0.),
                        CGSize::new(1920., 1080.),
                    ))
                    .imageByApplyingTransform(shift(1920. * (1. - p)))
                    .imageByCompositingOverImage(
                        &self.old.imageByApplyingTransform(shift(-1920. * p)),
                    ),
                Transition::Swipe => self
                    .old
                    .imageByCroppingToRect(CGRect::new(
                        CGPoint::new(1920. * p, 0.),
                        CGSize::new(1920. * (1. - p), 1080.),
                    ))
                    .imageByCompositingOverImage(&current),
            }
        }
    }
}
#[derive(Default)]
struct Timeline {
    offset: f64,
    paused: Option<f64>,
}
impl Timeline {
    fn position(&self, t: f64) -> f64 {
        self.paused.unwrap_or(t) - self.offset
    }
    fn pause(&mut self, t: f64, paused: bool) {
        if paused {
            self.paused.get_or_insert(t);
        } else if let Some(start) = self.paused.take() {
            self.offset += t - start;
        }
    }
}
type Reply = mpsc::Sender<Result<()>>;
impl Graph {
    fn change(&mut self, action: Action, t: f64) -> Result<crate::movie_audio::Change> {
        use crate::movie_audio::Change;
        match action {
            Action::Pause | Action::Play => {
                let pause = matches!(action, Action::Pause);
                self.timeline.pause(t, pause);
                return Ok(Change::Pause(pause));
            }
            Action::Restart => {
                let movies = self
                    .nodes
                    .iter()
                    .enumerate()
                    .filter(|(_, n)| matches!(n.source, Source::Movie(_)))
                    .map(|(i, n)| Movie::open(&n.spec.value, false).map(|movie| (i, movie)))
                    .collect::<Result<Vec<_>>>()?;
                for (i, movie) in movies {
                    self.nodes[i].source = Source::Movie(movie);
                    self.nodes[i].image = None;
                    self.nodes[i].dirty = true;
                }
            }
            Action::Switch {
                layers,
                transition,
                duration,
            } => {
                if layers.is_empty() || layers.len() > 16 || duration > 5000 {
                    return Err("Invalid scene or transition length".into());
                }
                if live_inputs(self.nodes.iter().map(|n| &n.spec)) != live_inputs(layers.iter()) {
                    return Err("Keep the same live inputs when switching scenes".into());
                }
                let mut next = Vec::new();
                for layer in layers {
                    next.push(Node::new(layer, &next, false, &self.nodes)?);
                }
                self.blend = if matches!(transition, Transition::Cut) || duration == 0 {
                    None
                } else {
                    self.cached.as_ref().map(|frame| Blend {
                        old: self.resize(image(frame), true),
                        style: transition,
                        start: t,
                        duration: duration as f64 / 1000.,
                    })
                };
                self.nodes = next;
            }
        }
        self.timeline = Timeline {
            offset: t,
            paused: None,
        };
        Ok(Change::Reset(
            self.nodes
                .iter()
                .filter(|n| matches!(n.spec.kind, Kind::Movie))
                .map(|n| (n.spec.value.clone(), n.spec.gain.unwrap_or(1.)))
                .collect(),
        ))
    }
}

// One worker finishes live draws in submission order, including cached frames.
// The rendezvous bounds the pipeline to one active draw and one being prepared.
struct RenderJob {
    task: Retained<CIRenderTask>,
    _destination: Retained<CIRenderDestination>,
    _canvas: Retained<CIImage>,
    start: Instant,
}
// SAFETY: the task and destination are exclusively transferred after submission.
// The receiver only waits once, then releases them. The graph is immutable
// CIImage data, and the pixel buffer cannot be published before the wait.
unsafe impl Send for RenderJob {}

struct Frame {
    target: CVPixelBuffer,
    job: Option<RenderJob>,
}
impl Frame {
    fn finish(self) -> Result<CVPixelBuffer> {
        if let Some(job) = self.job {
            // SAFETY: all inputs and the target remain retained until the task finishes.
            unsafe {
                let info = job
                    .task
                    .waitUntilCompletedAndReturnError()
                    .map_err(|e| e.to_string())?;
                Stage::SceneGpu.seconds(info.kernelExecutionTime());
            }
            Stage::Render.from(job.start);
        }
        Ok(self.target)
    }
    fn publish(
        self,
        pts: apple_cf::cm::CMTime,
        preview: &Slot,
        video: Option<&VideoHandler>,
        live: bool,
    ) -> Result<()> {
        let start = self.job.as_ref().map(|job| job.start);
        let frame = self.finish()?;
        if let Some(v) = video {
            if live && start.is_some_and(|t| t.elapsed() >= Duration::from_millis(12)) {
                v.limit_preview();
            }
            // SAFETY: the completed surface is immutable and retained for both consumers.
            let copy = unsafe { CVPixelBuffer::from_raw_borrowed(frame.as_ptr()) }
                .ok_or("Cannot retain encoder frame")?;
            v.send_rendered(copy, pts, !live);
        }
        preview.publish(frame);
        Ok(())
    }
}

struct Graph {
    profile: VideoProfile,
    timeline: Timeline,
    blend: Option<Blend>,
    cached: Option<CVPixelBuffer>,
    renders: u64,
    reuses: u64,
    nodes: Vec<Node>,
    pool: CVPixelBufferPool,
    context: Retained<CIContext>,
}
impl Graph {
    #[cfg(test)]
    fn new(layers: Vec<Layer>) -> Result<Self> {
        Self::with_profile(layers, Default::default())
    }
    // Transitions reuse a rendered output. Undo its fit before blending in scene coordinates.
    fn resize(&self, image: Retained<CIImage>, inverse: bool) -> Retained<CIImage> {
        let (w, h) = self.profile.size();
        if (w, h) == (1920, 1080) {
            return image;
        }
        let (w, h) = (f64::from(w), f64::from(h));
        let s = (w / 1920.).min(h / 1080.);
        let (x, y) = ((w - 1920. * s) / 2., (h - 1080. * s) / 2.);
        let (a, tx, ty, width, height) = if inverse {
            (1. / s, -x / s, -y / s, 1920., 1080.)
        } else {
            (s, x, y, w, h)
        };
        let bounds = CGRect::new(CGPoint::new(0., 0.), CGSize::new(width, height));
        // SAFETY: validated positive sizes give a finite, invertible transform.
        unsafe {
            let scaled = image.imageByApplyingTransform_highQualityDownsample(
                CGAffineTransform {
                    a,
                    b: 0.,
                    c: 0.,
                    d: a,
                    tx,
                    ty,
                },
                a < 1. && self.profile.quality,
            );
            scaled
                .imageByCompositingOverImage(&CIImage::blackImage().imageByCroppingToRect(bounds))
                .imageByCroppingToRect(bounds)
        }
    }
    fn with_profile(layers: Vec<Layer>, profile: VideoProfile) -> Result<Self> {
        if layers.is_empty() || layers.len() > 16 {
            return Err("Expected 1–16 visible sources".into());
        }
        let device = objc2_metal::MTLCreateSystemDefaultDevice().ok_or("Metal is unavailable")?;
        // SAFETY: the retained context owns this valid Metal device.
        let context = unsafe {
            // Moving sources rarely reuse intermediate pixels. Keep immutable
            // layer caching in Graph and let Core Image recycle its scratch space.
            let cache = objc2_foundation::NSNumber::numberWithBool(false);
            let options = NSDictionary::from_slices(
                &[objc2_core_image::kCIContextCacheIntermediates],
                &[&*cache as &objc2::runtime::AnyObject],
            );
            let queue = device
                .newCommandQueue()
                .ok_or("Cannot create scene command queue")?;
            CIContext::contextWithMTLCommandQueue_options(&queue, Some(&options))
        };
        let pool = CVPixelBufferPool::create(
            profile.size().0 as _,
            profile.size().1 as _,
            u32::from_be_bytes(*b"BGRA"),
            crate::live_recorder::STUDIO_QUEUE + 5,
        )
        .map_err(|_| "Cannot create scene pool")?;
        let mut nodes = Vec::with_capacity(layers.len());
        for layer in layers {
            // Bound preloading to one movie per initial scene. Scene switches
            // and restarts use streaming decode to avoid blocking live output.
            let preload = !nodes
                .iter()
                .any(|node: &Node| matches!(node.source, Source::Movie(_)));
            nodes.push(Node::new(layer, &nodes, preload, &[])?);
        }
        println!(
            "Movie video decoders: {}",
            nodes
                .iter()
                .filter(|n| matches!(n.source, Source::Movie(_)))
                .count()
        );
        Ok(Self {
            profile,
            timeline: Default::default(),
            blend: None,
            cached: None,
            renders: 0,
            reuses: 0,
            nodes,
            pool,
            context,
        })
    }
    fn has_live_input(&self) -> bool {
        self.nodes
            .iter()
            .any(|node| matches!(node.source, Source::Camera(_) | Source::Screen))
    }
    fn draw(&mut self, screen: &Screens, elapsed: f64) -> Result<CVPixelBuffer> {
        self.submit(screen, elapsed)?.finish()
    }
    fn submit(&mut self, screen: &Screens, elapsed: f64) -> Result<Frame> {
        let source_start = Instant::now();
        let mut changed = self.blend.is_some();
        if self
            .blend
            .as_ref()
            .is_some_and(|b| elapsed >= b.start + b.duration)
        {
            self.blend = None;
        }
        let live = self.has_live_input();
        for node in &mut self.nodes {
            node.update(
                screen,
                if matches!(node.source, Source::Movie(_)) {
                    self.timeline.position(elapsed)
                } else {
                    elapsed
                },
                live,
            )?;
        }
        // Shared inputs always point to an earlier owner. Walk backwards so
        // every occurrence sees the owner's dirty flag before it is cleared.
        for i in (0..self.nodes.len()).rev() {
            let refresh =
                matches!(self.nodes[i].source, Source::Shared(owner) if self.nodes[owner].dirty);
            let node = &mut self.nodes[i];
            if std::mem::take(&mut node.dirty) || refresh {
                node.cached_layer = None;
                changed = true;
            }
        }
        Stage::Sources.from(source_start);
        if !changed && let Some(last) = &self.cached {
            self.reuses += 1;
            // SAFETY: the original render always precedes reuse in the same FIFO.
            let target = unsafe { CVPixelBuffer::from_raw_borrowed(last.as_ptr()) }
                .ok_or("Cannot retain cached frame")?;
            return Ok(Frame { target, job: None });
        }
        let render_start = Instant::now();
        let target = self
            .pool
            .create_pixel_buffer()
            .map_err(|_| "Scene pixel pool exhausted")?;
        // SAFETY: the graph owns the input images and an exclusive 1080p output until render completes.
        let job = unsafe {
            let bounds = CGRect::new(CGPoint::new(0., 0.), CGSize::new(1920., 1080.));
            let mut canvas = CIImage::blackImage().imageByCroppingToRect(bounds);
            for i in (0..self.nodes.len()).rev() {
                let node = &self.nodes[i];
                if let Some(layer) = &node.cached_layer {
                    canvas = layer.imageByCompositingOverImage(&canvas);
                    continue;
                }
                let source = match node.source {
                    Source::Shared(index) => &self.nodes[index],
                    _ => node,
                };
                let Some(img) = source.image.as_ref() else {
                    continue;
                };
                let fx = node.spec.effects;
                if fx.opacity == 0. {
                    continue;
                }
                let r = node.spec.rect;
                let extent = fx.crop(img.extent());
                if !(extent.size.width > 0. && extent.size.height > 0.) {
                    return Err("Invalid layer image".into());
                }
                let fit =
                    r.width == 1920. && r.height == 1080. && !matches!(node.source, Source::Static);
                let transform = fx.transform(r, extent, fit);
                let mut layer =
                    if fx.left == 0. && fx.top == 0. && fx.right == 0. && fx.bottom == 0. {
                        img.imageByApplyingTransform(transform)
                    } else {
                        img.imageByCroppingToRect(extent)
                            .imageByApplyingTransform(transform)
                    };
                layer = node.filters.borrow_mut().apply(fx.color, layer);
                if fx.opacity < 100. {
                    let alpha = CIVector::vectorWithX_Y_Z_W(0., 0., 0., fx.opacity / 100.);
                    let params = NSDictionary::from_slices(
                        &[&*NSString::from_str("inputAVector")],
                        &[&*alpha as &objc2::runtime::AnyObject],
                    );
                    layer = layer.imageByApplyingFilter_withInputParameters(
                        &NSString::from_str("CIColorMatrix"),
                        &params,
                    );
                }
                canvas = layer.imageByCompositingOverImage(&canvas);
                // CIImage is immutable. Keep one transformed image per layer
                // while the same input frame remains current (e.g. 30 Hz camera).
                self.nodes[i].cached_layer = Some(layer);
            }
            if let Some(blend) = &self.blend {
                canvas = blend.apply(canvas, elapsed)
            }
            let canvas = self.resize(canvas.imageByCroppingToRect(bounds), false);
            let pixel = &*target.as_ptr().cast();
            let dest =
                CIRenderDestination::initWithPixelBuffer(CIRenderDestination::alloc(), pixel);
            let task = self
                .context
                .startTaskToRender_toDestination_error(&canvas, &dest)
                .map_err(|e| e.to_string())?;
            RenderJob {
                task,
                _canvas: canvas,
                _destination: dest,
                start: render_start,
            }
        };
        Stage::RenderSubmit.from(render_start);
        self.renders += 1;
        // SAFETY: reuse on the same ordered Metal queue. No CPU access before completion.
        self.cached = unsafe { CVPixelBuffer::from_raw_borrowed(target.as_ptr()) };
        Ok(Frame {
            target,
            job: Some(job),
        })
    }
}
pub struct Renderer {
    actions: mpsc::SyncSender<(Action, Reply)>,
    running: Arc<AtomicBool>,
    updates: mpsc::Sender<(String, Rect, Option<Effects>)>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Renderer {
    pub fn spawn(
        layers: Vec<Layer>,
        screen: Screens,
        preview: Slot,
        video: Option<VideoHandler>,
        errors: mpsc::Sender<String>,
        profile: VideoProfile,
    ) -> Result<Self> {
        let fps = profile.fps.value();
        let running = Arc::new(AtomicBool::new(true));
        let active = running.clone();
        let (updates, rx) = mpsc::channel::<(String, Rect, Option<Effects>)>();
        let (actions, commands) = mpsc::sync_channel::<(Action, Reply)>(8);
        let (ready, wait) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("StudioScene".into())
            .spawn(move || {
                crate::live_recorder::media_priority();
                let mut graph = match autoreleasepool(|_| Graph::with_profile(layers, profile)) {
                    Ok(graph) => graph,
                    Err(e) => {
                        let _ = ready.send(Err(e));
                        return;
                    }
                };
                // Prime the decoder, pixel pool and Metal kernels before starting the media clock.
                if let Err(e) = autoreleasepool(|_| graph.draw(&screen, 0.0)) {
                    let _ = ready.send(Err(e));
                    return;
                }
                if ready.send(Ok(())).is_err() {
                    return;
                }
                let waiting = Instant::now();
                while graph.nodes.iter().any(|n| {
                    matches!(n.source, Source::Screen | Source::Camera(_)) && n.image.is_none()
                }) {
                    if !active.load(Ordering::Acquire) {
                        return;
                    }
                    screen.deliver(Instant::now());
                    let result = autoreleasepool(|_| {
                        graph
                            .nodes
                            .iter_mut()
                            .filter(|n| matches!(n.source, Source::Screen | Source::Camera(_)))
                            .try_for_each(|n| {
                                n.update(&screen, waiting.elapsed().as_secs_f64(), true)
                            })
                    });
                    if let Err(e) = result {
                        let _ = errors.send(e);
                        return;
                    }
                    thread::sleep(Duration::from_millis(3));
                }
                let live = graph.has_live_input();
                // The initial draw preceded SCStream startup. Compile the actual
                // live graph (including the first captured image) before epoch.
                if live {
                    // Start presenting real surfaces before the recording epoch.
                    // Keep media paused at zero while Metal allocates its drawables.
                    for _ in 0..8 {
                        if !active.load(Ordering::Acquire) {
                            return;
                        }
                        screen.deliver(Instant::now());
                        match autoreleasepool(|_| graph.draw(&screen, 0.)) {
                            Ok(frame) => preview.publish(frame),
                            Err(e) => {
                                let _ = errors.send(e);
                                return;
                            }
                        }
                        thread::sleep(Duration::from_secs_f64(1. / 60.));
                    }
                }
                let (send, receive) = mpsc::sync_channel::<(Frame, apple_cf::cm::CMTime)>(0);
                let worker = if live {
                    let output = video.clone();
                    let latest = preview.clone();
                    let failures = errors.clone();
                    match thread::Builder::new()
                        .name("StudioRenderFinish".into())
                        .spawn(move || {
                            crate::live_recorder::media_priority();
                            for (frame, pts) in receive {
                                if let Err(e) = autoreleasepool(|_| {
                                    frame.publish(pts, &latest, output.as_ref(), true)
                                }) {
                                    let _ = failures.send(e);
                                    break;
                                }
                            }
                        }) {
                        Ok(worker) => Some(worker),
                        Err(e) => {
                            let _ = errors.send(e.to_string());
                            return;
                        }
                    }
                } else {
                    None
                };
                let start = Instant::now();
                let clock = CMClock::host_time_clock();
                let screen_clock = live
                    && !graph
                        .nodes
                        .iter()
                        .any(|n| matches!(n.spec.kind, Kind::Camera));
                if screen_clock {
                    for (history, _) in screen.0.values() {
                        if let Ok(mut q) = history.0.lock() {
                            q.epoch = Some((start, profile.fps));
                        }
                    }
                }
                let epoch = clock.time().convert_scale(48000);
                let mut n = 0u64;
                while active.load(Ordering::Acquire) {
                    for (name, rect, effects) in rx.try_iter() {
                        if let Some(node) =
                            graph.nodes.iter_mut().find(|node| node.spec.name == name)
                        {
                            node.dirty = true;
                            node.spec.rect = rect;
                            if let Some(effects) = effects {
                                node.spec.effects = effects
                            }
                        }
                    }
                    if screen_clock {
                        // Only catch up with distinct images available by
                        // their deadlines. Missing slots remain visible in PTS.
                        let wall = (start.elapsed().as_secs_f64() * fps) as u64;
                        n = n.max(wall.saturating_sub(RECOVERY));
                        while !screen.deliver(start + Duration::from_secs_f64(n as f64 / fps))
                            && n < wall
                        {
                            n += 1;
                        }
                    } else if live {
                        screen.deliver(Instant::now());
                    }
                    let (pts, elapsed) = if live && !screen_clock {
                        (clock.time(), start.elapsed().as_secs_f64())
                    } else {
                        (epoch.add(profile.fps.time(n as i64)), n as f64 / fps)
                    };
                    for (action, reply) in commands.try_iter() {
                        let result =
                            autoreleasepool(|_| graph.change(action, elapsed)).map(|change| {
                                if let Some(v) = &video {
                                    let _ = v.changes.send((pts, change));
                                }
                            });
                        let _ = reply.send(result);
                    }
                    let result = autoreleasepool(|_| -> Result<()> {
                        let frame = graph.submit(&screen, elapsed)?;
                        if live {
                            if n < fps.ceil() as u64
                                && let Some(v) = &video
                            {
                                v.limit_preview();
                            }
                            if let Err(mpsc::SendError((orphan, _))) =
                                Stage::RenderHandoff.measure(|| send.send((frame, pts)))
                            {
                                // A failed consumer cannot wait for this last task.
                                // Drain it before tearing down the pool and context.
                                orphan.finish()?;
                                return Err("Render worker stopped".into());
                            }
                            Ok(())
                        } else {
                            frame.publish(pts, &preview, video.as_ref(), false)
                        }
                    });
                    if let Err(e) = result {
                        let _ = errors.send(e);
                        break;
                    }
                    let wall = (start.elapsed().as_secs_f64() * fps) as u64;
                    n = (n + 1).max(if screen_clock {
                        wall.saturating_sub(RECOVERY)
                    } else if live {
                        wall
                    } else {
                        wall.saturating_sub(crate::live_recorder::MOVIE_WINDOW as u64)
                    });
                    let due = start + Duration::from_secs_f64(n as f64 / fps);
                    crate::timings::wait_until(due);
                    Stage::LateWake.from(due);
                }
                drop(send);
                if let Some(worker) = worker
                    && worker.join().is_err()
                {
                    let _ = errors.send("Render worker failed".into());
                }
                println!(
                    "Scene GPU renders={} cached={}",
                    graph.renders, graph.reuses
                );
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|_| "Scene worker failed")??;
        Ok(Self {
            actions,
            running,
            updates,
            worker: Some(worker),
        })
    }
    pub fn action(&self, action: Action) -> Result<mpsc::Receiver<Result<()>>> {
        let (reply, rx) = mpsc::channel();
        self.actions
            .try_send((action, reply))
            .map_err(|_| "Scene command unavailable")?;
        Ok(rx)
    }
    pub fn move_layer(&self, name: String, rect: Rect, effects: Option<Effects>) -> Result<()> {
        if !rect.valid() || effects.is_some_and(|fx| !fx.valid()) {
            return Err("Invalid layer bounds".into());
        }
        self.updates
            .send((name, rect, effects))
            .map_err(|_| "Scene stopped".into())
    }
}
impl Drop for Renderer {
    fn drop(&mut self) {
        self.running.store(false, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
pub(crate) fn test_movies(
    dir: &std::path::Path,
) -> std::result::Result<Vec<Layer>, Box<dyn std::error::Error>> {
    let source = dir.join("Source.mp4");
    crate::calibration::write(&source)?;
    let movie = |name: &str, x, y, width, height| Layer {
        name: name.into(),
        gain: Some(0.5),
        effects: Effects::default(),
        kind: Kind::Movie,
        value: source.to_string_lossy().into(),
        rect: Rect {
            x,
            y,
            width,
            height,
        },
    };
    Ok(vec![
        movie("Inset", 0., 0., 480., 270.),
        movie("Base", 0., 0., 1920., 1080.),
    ])
}

#[test]
#[ignore = "Requires Metal and hardware H.264"]
fn layered_movie() -> std::result::Result<(), Box<dyn std::error::Error>> {
    use crate::{
        capture::{Session, Target},
        live_recorder::Inputs,
    };
    let dir = std::env::temp_dir().join(format!("StudioLayers-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let session = Session::start(
        Target::Studio,
        Some(dir.join("Layers.mp4")),
        Inputs::default(),
        test_movies(&dir)?,
    )?;
    thread::sleep(Duration::from_secs(2));
    session.renderer.as_ref().unwrap().move_layer(
        "Inset".into(),
        Rect {
            x: 960.,
            y: 540.,
            width: 960.,
            height: 540.,
        },
        None,
    )?;
    let seconds =
        std::env::var("STUDIO_TEST_LAYER_SECONDS").map_or(Ok(3), |value| value.parse::<u64>())?;
    thread::sleep(Duration::from_secs(seconds));
    println!("Layer output {}", session.stop()?.unwrap().display());
    Ok(())
}

#[cfg(test)]
fn test_input(kind: Kind, id: &str, x: f64) -> Layer {
    Layer {
        name: format!("{id}-{x}"),
        kind,
        value: id.into(),
        gain: None,
        rect: Rect {
            x,
            y: 0.,
            width: 960.,
            height: 540.,
        },
        effects: Effects::default(),
    }
}

#[cfg(test)]
pub(crate) fn load_layers(ids: &[String; 4]) -> Vec<Layer> {
    ids.iter()
        .enumerate()
        .map(|(i, id)| {
            let kind = if i < 2 { Kind::Screen } else { Kind::Camera };
            let mut layer = test_input(kind, id, (i % 2) as f64 * 960.);
            layer.rect.y = (i / 2) as f64 * 540.;
            layer
        })
        .collect()
}

#[test]
fn live_switch_compares_distinct_devices_by_kind_and_id() {
    let a = [
        test_input(Kind::Camera, "1", 0.),
        test_input(Kind::Screen, "1", 0.),
        test_input(Kind::Camera, "2", 0.),
    ];
    let b = [&a[2], &a[1], &a[0], &a[2]];
    assert_eq!(live_inputs(a.iter()), live_inputs(b.into_iter()));
    assert_ne!(
        live_inputs(a.iter()),
        live_inputs([&a[1], &a[2]].into_iter())
    );
    let c = test_input(Kind::Camera, "3", 0.);
    assert_ne!(
        live_inputs(a.iter()),
        live_inputs([&a[0], &a[1], &c].into_iter())
    );
}

#[test]
fn rejects_empty_crop_and_out_of_range_effects() {
    let mut fx = Effects::default();
    assert!(fx.valid());
    fx.left = 50.;
    fx.right = 50.;
    assert!(!fx.valid());
    fx.right = 49.;
    assert!(fx.valid());
    fx.opacity = f64::NAN;
    assert!(!fx.valid());
    fx.opacity = 50.;
    fx.rotation = 181.;
    assert!(!fx.valid());
}

#[test]
#[ignore = "Requires Metal and hardware H.264"]
fn transformed_pixels() -> std::result::Result<(), Box<dyn std::error::Error>> {
    use screencapturekit::cv::CVPixelBufferLockFlags;
    let path = std::env::temp_dir().join(format!("Transform-{}.mp4", std::process::id()));
    crate::calibration::write(&path)?;
    autoreleasepool(|_| -> Result<()> {
        let mut graph = Graph::new(vec![Layer {
            kind: Kind::Movie,
            name: "Bars".into(),
            value: path.to_string_lossy().to_string(),
            gain: None,
            rect: Rect {
                x: 660.,
                y: 240.,
                width: 600.,
                height: 600.,
            },
            effects: Effects {
                rotation: 90.,
                left: 50.,
                ..Default::default()
            },
        }])?;
        let slot = Screens::default();
        let read = |b: &CVPixelBuffer, x: usize, y: usize| -> [u8; 3] {
            let bytes = b.lock(CVPixelBufferLockFlags::READ_ONLY).unwrap();
            // SAFETY: tested points are within the read-locked 1920x1080 BGRA surface.
            let p = bytes.bytes_per_row() * y + x * 4;
            unsafe { bytes.as_slice() }.unwrap()[p..p + 3]
                .try_into()
                .unwrap()
        };
        let first = graph.draw(&slot, 0.)?;
        let red = read(&first, 960, 465);
        let blue = read(&first, 960, 615);
        println!("Rotated crop BGRA red={red:?} blue={blue:?}");
        assert!(red[2] > 130 && red[0] < 40 && blue[0] > 130 && blue[2] < 40);
        for _ in 0..60 {
            drop(graph.draw(&slot, 0.)?);
        }
        assert_eq!((graph.renders, graph.reuses), (1, 60));
        // Freeze the decoded fixture, then force a canvas redraw without a layer edit.
        graph.nodes[0].source = Source::Static;
        graph.nodes[0].dirty = true;
        let frozen = read(&graph.draw(&slot, 0.)?, 960, 465);
        assert!(graph.nodes[0].cached_layer.is_some());
        graph.cached = None;
        assert_eq!(read(&graph.draw(&slot, 0.)?, 960, 465), frozen);
        graph.nodes[0].spec.effects.opacity = 50.;
        graph.nodes[0].dirty = true;
        let half = read(&graph.draw(&slot, 0.)?, 960, 465);
        assert!(half[2] > 50 && half[2] < red[2] - 10);
        graph.nodes[0].spec.effects.opacity = 0.;
        graph.nodes[0].dirty = true;
        assert_eq!(read(&graph.draw(&slot, 0.)?, 960, 465), [0, 0, 0]);
        println!(
            "Opacity 50% {half:?} renders={} cache hits={}",
            graph.renders, graph.reuses
        );
        graph.nodes[0].spec.effects.opacity = 100.;
        graph.nodes[0].spec.effects.color.key = 2;
        graph.nodes[0].spec.effects.color.strength = 95.;
        graph.nodes[0].dirty = true;
        let keyed = graph.draw(&slot, 0.)?;
        assert!(read(&keyed, 960, 615)[0] < 20);
        assert!(read(&keyed, 960, 465)[2] > 130);
        graph.nodes[0].spec.effects.color.saturation = 0.;
        graph.nodes[0].dirty = true;
        let mono = read(&graph.draw(&slot, 0.)?, 960, 465);
        println!("Blue removed, desaturated red {mono:?}");
        assert!(mono[0].abs_diff(mono[2]) < 5 && mono[0] > 25);
        // Route two distinct synthetic screen frames through the live compositor.
        let mut screens = Screens::default();
        for (key, frame) in [("1", first), ("2", keyed)] {
            let history = History::default();
            history.push(frame);
            screens.insert(key.into(), history);
        }
        assert!(screens.deliver(Instant::now()));
        let left = || test_input(Kind::Screen, "1", 0.);
        let right = || test_input(Kind::Screen, "2", 960.);
        let mut duplicate = left();
        duplicate.rect.y = 540.;
        duplicate.name = "Repeat".into();
        let mut live = Graph::new(vec![left(), right(), duplicate])?;
        assert!(matches!(live.nodes[2].source, Source::Shared(0)));
        let frame = live.draw(&screens, 0.)?;
        assert!(read(&frame, 480, 307)[0] > 130);
        assert!(read(&frame, 1440, 307)[0] < 20);
        assert!(read(&frame, 480, 847)[0] > 130);
        let unchanged = live.nodes[1].cached_layer.clone().unwrap();
        let original = live.nodes[0].image.clone();
        live.nodes[0].image = live.nodes[1].image.clone();
        live.nodes[0].dirty = true;
        let pending = live.submit(&screens, 0.5)?;
        let repeated = live.submit(&screens, 0.6)?;
        assert!(pending.job.is_some() && repeated.job.is_none());
        let updated = thread::spawn(move || {
            autoreleasepool(|_| -> Result<CVPixelBuffer> {
                let updated = pending.finish()?;
                assert_eq!(updated.as_ptr(), repeated.finish()?.as_ptr());
                Ok(updated)
            })
        })
        .join()
        .unwrap()?;
        assert!(read(&updated, 480, 307)[0] < 20);
        assert!(read(&updated, 480, 847)[0] < 20);
        assert!(std::ptr::eq(
            &*unchanged,
            live.nodes[1].cached_layer.as_deref().unwrap()
        ));
        live.nodes[0].image = original;
        live.nodes[0].dirty = true;
        drop(live.draw(&screens, 0.75)?);
        let switch = |layers| Action::Switch {
            layers,
            transition: Transition::Cut,
            duration: 0,
        };
        assert!(live.change(switch(vec![left()]), 1.).is_err());
        assert_eq!(live.nodes.len(), 3);
        live.change(switch(vec![right(), left()]), 2.)?;
        let frame = live.draw(&screens, 2.)?;
        assert!(read(&frame, 480, 307)[0] > 130);
        assert!(read(&frame, 1440, 307)[0] < 20);
        assert_eq!(read(&frame, 480, 847), [0, 0, 0]);
        Ok(())
    })?;
    std::fs::remove_file(path)?;
    Ok(())
}

#[test]
fn media_pause_does_not_advance_the_playhead() {
    let mut clock = Timeline::default();
    clock.pause(1., true);
    clock.pause(2., true);
    assert_eq!(clock.position(4.), 1.);
    clock.pause(5., false);
    assert_eq!(clock.position(6.), 2.);
}
