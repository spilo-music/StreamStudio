//! A single Metal-backed Core Image pass produces both preview and encoder input.
use crate::{
    live_recorder::VideoHandler,
    video_sources::{Camera, Movie},
};
use apple_cf::{
    cm::{CMClock, CMTime},
    cv::{CVPixelBuffer, CVPixelBufferPool},
};
use objc2::{
    AnyThread,
    rc::{Retained, autoreleasepool},
};
use objc2_core_foundation::{CGAffineTransform, CGPoint, CGRect, CGSize};
use objc2_core_image::{CIContext, CIImage, CIVector};
use objc2_foundation::NSDictionary;
use objc2_foundation::{NSData, NSString};
use std::{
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
        self.rotation.abs() <= 180.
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
#[derive(serde::Deserialize, Debug)]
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
    dirty: bool,
    spec: Layer,
    source: Source,
    image: Option<Retained<CIImage>>,
}
enum Source {
    Screen,
    Static,
    Camera(Camera),
    Movie(Movie),
    SharedMovie(usize),
}
fn image(buffer: &CVPixelBuffer) -> Retained<CIImage> {
    // SAFETY: both bindings represent the same CVPixelBufferRef. CIImage retains its input.
    unsafe { CIImage::imageWithCVPixelBuffer(&*buffer.as_ptr().cast()) }
}
impl Node {
    fn new(spec: Layer, earlier: &[Node]) -> Result<Self> {
        if !spec.rect.valid() || !spec.effects.valid() {
            return Err("Invalid layer rectangle".into());
        }
        let mut image = None;
        let source = match spec.kind {
            Kind::Screen => Source::Screen,
            Kind::Camera => Source::Camera(Camera::open(&spec.value)?),
            // Every movie starts at scene time zero. Layers of the same file
            // can share one decoded image while retaining distinct transforms.
            Kind::Movie => match earlier.iter().position(|node| {
                matches!(node.source, Source::Movie(_)) && node.spec.value == spec.value
            }) {
                Some(index) => Source::SharedMovie(index),
                None => Source::Movie(Movie::open(&spec.value)?),
            },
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
            dirty: true,
            spec,
            source,
            image,
        })
    }
    fn update(&mut self, screen: &Slot, elapsed: f64) -> Result<()> {
        match &mut self.source {
            Source::SharedMovie(_) => return Ok(()),
            Source::Static => {}
            Source::Screen => {
                if let Some(b) = screen.take() {
                    self.dirty = true;
                    self.image = Some(image(&b))
                }
            }
            Source::Camera(cam) => {
                if let Some(b) = cam.take() {
                    self.dirty = true;
                    self.image = Some(image(&b))
                }
            }
            Source::Movie(movie) => {
                if let Some(b) = movie.take(elapsed)? {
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
struct Graph {
    cached: Option<CVPixelBuffer>,
    renders: u64,
    reuses: u64,
    nodes: Vec<Node>,
    pool: CVPixelBufferPool,
    context: Retained<CIContext>,
}
impl Graph {
    fn new(layers: Vec<Layer>) -> Result<Self> {
        if layers.is_empty() || layers.len() > 16 {
            return Err("Expected 1–16 visible sources".into());
        }
        let device = objc2_metal::MTLCreateSystemDefaultDevice().ok_or("Metal is unavailable")?;
        // SAFETY: the retained context owns this valid Metal device.
        let context = unsafe { CIContext::contextWithMTLDevice(&device) };
        let pool = CVPixelBufferPool::create(1920, 1080, u32::from_be_bytes(*b"BGRA"), 16)
            .map_err(|_| "Cannot create scene pool")?;
        let mut nodes = Vec::with_capacity(layers.len());
        for layer in layers {
            nodes.push(Node::new(layer, &nodes)?);
        }
        println!(
            "Movie video decoders: {}",
            nodes
                .iter()
                .filter(|n| matches!(n.source, Source::Movie(_)))
                .count()
        );
        Ok(Self {
            cached: None,
            renders: 0,
            reuses: 0,
            nodes,
            pool,
            context,
        })
    }
    fn draw(&mut self, screen: &Slot, elapsed: f64) -> Result<CVPixelBuffer> {
        let mut changed = false;
        for node in &mut self.nodes {
            node.update(screen, elapsed)?;
            changed |= std::mem::take(&mut node.dirty);
        }
        if !changed && let Some(last) = &self.cached {
            self.reuses += 1;
            // SAFETY: retain the immutable completed surface for the next presentation.
            return unsafe { CVPixelBuffer::from_raw_borrowed(last.as_ptr()) }
                .ok_or("Cannot retain cached frame".into());
        }
        let target = self
            .pool
            .create_pixel_buffer()
            .map_err(|_| "Scene pixel pool exhausted")?;
        // SAFETY: the graph owns the input images and an exclusive 1080p output until render completes.
        unsafe {
            let bounds = CGRect::new(CGPoint::new(0., 0.), CGSize::new(1920., 1080.));
            let mut canvas = CIImage::blackImage().imageByCroppingToRect(bounds);
            for node in self.nodes.iter().rev() {
                let source = match node.source {
                    Source::SharedMovie(index) => &self.nodes[index],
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
                let mut layer = img
                    .imageByCroppingToRect(extent)
                    .imageByApplyingTransform(fx.transform(r, extent, fit));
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
            }
            self.context.render_toCVPixelBuffer(
                &canvas.imageByCroppingToRect(bounds),
                &*target.as_ptr().cast(),
            );
        }
        self.renders += 1;
        // SAFETY: retain the rendered surface, never mutate while it is in use.
        self.cached = unsafe { CVPixelBuffer::from_raw_borrowed(target.as_ptr()) };
        Ok(target)
    }
}
pub struct Renderer {
    running: Arc<AtomicBool>,
    updates: mpsc::Sender<(String, Rect, Option<Effects>)>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Renderer {
    pub fn spawn(
        layers: Vec<Layer>,
        screen: Slot,
        preview: Slot,
        video: Option<VideoHandler>,
        errors: mpsc::Sender<String>,
    ) -> Result<Self> {
        let running = Arc::new(AtomicBool::new(true));
        let active = running.clone();
        let (updates, rx) = mpsc::channel::<(String, Rect, Option<Effects>)>();
        let (ready, wait) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("StudioScene".into())
            .spawn(move || {
                let mut graph = match autoreleasepool(|_| Graph::new(layers)) {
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
                    let result = autoreleasepool(|_| {
                        graph
                            .nodes
                            .iter_mut()
                            .filter(|n| matches!(n.source, Source::Screen | Source::Camera(_)))
                            .try_for_each(|n| n.update(&screen, waiting.elapsed().as_secs_f64()))
                    });
                    if let Err(e) = result {
                        let _ = errors.send(e);
                        return;
                    }
                    thread::sleep(Duration::from_millis(3));
                }
                let start = Instant::now();
                let clock = CMClock::host_time_clock();
                // File-only scenes can replay a few missed slots after short decoder stalls.
                // Live sources must stay on the host clock instead of replaying old input.
                let live = graph
                    .nodes
                    .iter()
                    .any(|node| matches!(node.source, Source::Camera(_) | Source::Screen));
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
                    let (pts, elapsed) = if live {
                        (clock.time(), start.elapsed().as_secs_f64())
                    } else {
                        (epoch.add(CMTime::new(n as i64, 60)), n as f64 / 60.)
                    };
                    let frame = autoreleasepool(|_| graph.draw(&screen, elapsed));
                    match frame {
                        Err(e) => {
                            let _ = errors.send(e);
                            break;
                        }
                        Ok(frame) => {
                            if let Some(v) = &video {
                                // SAFETY: retain the same pool allocation for the asynchronous encoder.
                                if let Some(copy) =
                                    unsafe { CVPixelBuffer::from_raw_borrowed(frame.as_ptr()) }
                                {
                                    v.send(copy, pts)
                                }
                            }
                            preview.publish(frame);
                        }
                    }
                    let wall = (start.elapsed().as_secs_f64() * 60.) as u64;
                    n = (n + 1).max(if live { wall } else { wall.saturating_sub(4) });
                    thread::sleep(
                        Duration::from_secs_f64(n as f64 / 60.).saturating_sub(start.elapsed()),
                    );
                }
                println!(
                    "Scene GPU renders={} cached={}",
                    graph.renders, graph.reuses
                );
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|_| "Scene worker failed")??;
        Ok(Self {
            running,
            updates,
            worker: Some(worker),
        })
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

#[test]
#[ignore = "Requires Metal and hardware H.264"]
fn layered_movie() -> std::result::Result<(), Box<dyn std::error::Error>> {
    use crate::{
        capture::{Session, Target},
        live_recorder::Inputs,
    };
    let dir = std::env::temp_dir().join(format!("StudioLayers-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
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
    let session = Session::start(
        Target::Studio,
        Some(dir.join("Layers.mp4")),
        Inputs::default(),
        vec![
            movie("Inset", 0., 0., 480., 270.),
            movie("Base", 0., 0., 1920., 1080.),
        ],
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
    thread::sleep(Duration::from_secs(3));
    println!("Layer output {}", session.stop()?.unwrap().display());
    Ok(())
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
        let slot = Slot::default();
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
        Ok(())
    })?;
    std::fs::remove_file(path)?;
    Ok(())
}
