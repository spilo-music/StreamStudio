//! A single Metal-backed Core Image pass produces both preview and encoder input.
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
use objc2_core_image::{CIContext, CIImage};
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
#[derive(serde::Deserialize, Debug)]
pub enum Kind {
    Screen,
    Bitmap,
    Camera,
    Movie,
}
#[derive(serde::Deserialize, Debug)]
pub struct Layer {
    pub name: String,
    pub kind: Kind,
    pub value: String,
    pub rect: Rect,
}
struct Node {
    spec: Layer,
    source: Source,
    image: Option<Retained<CIImage>>,
}
enum Source {
    Screen,
    Static,
    Camera(Camera),
    Movie(Movie),
}
fn image(buffer: &CVPixelBuffer) -> Retained<CIImage> {
    // SAFETY: both bindings represent the same CVPixelBufferRef. CIImage retains its input.
    unsafe { CIImage::imageWithCVPixelBuffer(&*buffer.as_ptr().cast()) }
}
impl Node {
    fn new(spec: Layer) -> Result<Self> {
        if !spec.rect.valid() {
            return Err("Invalid layer rectangle".into());
        }
        let mut image = None;
        let source = match spec.kind {
            Kind::Screen => Source::Screen,
            Kind::Camera => Source::Camera(Camera::open(&spec.value)?),
            Kind::Movie => Source::Movie(Movie::open(&spec.value)?),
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
            spec,
            source,
            image,
        })
    }
    fn update(&mut self, screen: &Slot, elapsed: f64) -> Result<()> {
        match &mut self.source {
            Source::Static => {}
            Source::Screen => {
                if let Some(b) = screen.take() {
                    self.image = Some(image(&b))
                }
            }
            Source::Camera(cam) => {
                if let Some(b) = cam.take() {
                    self.image = Some(image(&b))
                }
            }
            Source::Movie(movie) => {
                if let Some(b) = movie.take(elapsed)? {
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
        let nodes = layers.into_iter().map(Node::new).collect::<Result<_>>()?;
        Ok(Self {
            nodes,
            pool,
            context,
        })
    }
    fn draw(&mut self, screen: &Slot, elapsed: f64) -> Result<CVPixelBuffer> {
        let target = self
            .pool
            .create_pixel_buffer()
            .map_err(|_| "Scene pixel pool exhausted")?;
        // SAFETY: the graph owns the input images and an exclusive 1080p output until render completes.
        unsafe {
            let bounds = CGRect::new(CGPoint::new(0., 0.), CGSize::new(1920., 1080.));
            let mut canvas = CIImage::blackImage().imageByCroppingToRect(bounds);
            for node in self.nodes.iter_mut().rev() {
                node.update(screen, elapsed)?;
                let Some(img) = node.image.as_ref() else {
                    continue;
                };
                let extent = img.extent();
                let r = node.spec.rect;
                let mut a = r.width / extent.size.width;
                let mut d = r.height / extent.size.height;
                if !a.is_finite() || !d.is_finite() {
                    return Err("Invalid source dimensions".into());
                }
                let (mut x, mut y) = (r.x, 1080. - r.height - r.y);
                // Fit unmodified full-canvas video sources without stretching ultrawide displays.
                if r.width == 1920. && r.height == 1080. && !matches!(node.source, Source::Static) {
                    a = a.min(d);
                    d = a;
                    x += (r.width - a * extent.size.width) * 0.5;
                    y += (r.height - d * extent.size.height) * 0.5;
                }
                let transform = CGAffineTransform {
                    a,
                    b: 0.,
                    c: 0.,
                    d,
                    tx: x - a * extent.origin.x,
                    ty: y - d * extent.origin.y,
                };
                canvas = img
                    .imageByApplyingTransform(transform)
                    .imageByCompositingOverImage(&canvas);
            }
            self.context.render_toCVPixelBuffer(
                &canvas.imageByCroppingToRect(bounds),
                &*target.as_ptr().cast(),
            );
        }
        Ok(target)
    }
}
pub struct Renderer {
    running: Arc<AtomicBool>,
    updates: mpsc::Sender<(String, Rect)>,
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
        let (updates, rx) = mpsc::channel::<(String, Rect)>();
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
                let mut n = 0u64;
                while active.load(Ordering::Acquire) {
                    for (name, rect) in rx.try_iter() {
                        if let Some(node) =
                            graph.nodes.iter_mut().find(|node| node.spec.name == name)
                        {
                            node.spec.rect = rect
                        }
                    }
                    let pts = clock.time();
                    let frame =
                        autoreleasepool(|_| graph.draw(&screen, start.elapsed().as_secs_f64()));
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
                    n = (n + 1).max((start.elapsed().as_secs_f64() * 60.) as u64);
                    thread::sleep(
                        Duration::from_secs_f64(n as f64 / 60.).saturating_sub(start.elapsed()),
                    );
                }
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|_| "Scene worker failed")??;
        Ok(Self {
            running,
            updates,
            worker: Some(worker),
        })
    }
    pub fn move_layer(&self, name: String, rect: Rect) -> Result<()> {
        if !rect.valid() {
            return Err("Invalid layer bounds".into());
        }
        self.updates
            .send((name, rect))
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
    )?;
    thread::sleep(Duration::from_secs(3));
    println!("Layer output {}", session.stop()?.unwrap().display());
    Ok(())
}
