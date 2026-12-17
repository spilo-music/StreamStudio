//! AVFoundation objects stay on the scene worker. Only retained pixel buffers
//! cross the serial camera delegate queue.
use apple_cf::cv::CVPixelBuffer;
use objc2::{
    AnyThread, DefinedClass, MainThreadMarker, define_class, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool, ProtocolObject},
};
use objc2_av_foundation::*;
use objc2_core_foundation::CGAffineTransform;
use objc2_core_media::CMSampleBuffer;
use objc2_foundation::{
    NSArray, NSDictionary, NSNumber, NSObject, NSObjectProtocol, NSString, NSURL,
};
use std::{
    path::Path,
    sync::{Arc, mpsc},
    time::Duration,
};

type Result<T> = std::result::Result<T, String>;
type Slot = Arc<studio_engine::LatestFrame<CVPixelBuffer>>;

#[derive(serde::Serialize)]
pub struct CameraInfo {
    pub id: String,
    pub name: String,
}

#[allow(deprecated)]
pub fn cameras() -> Result<Vec<CameraInfo>> {
    // SAFETY: video device enumeration does not open a capture session.
    unsafe {
        let video = AVMediaTypeVideo.ok_or("Video capture unavailable")?;
        Ok(AVCaptureDevice::devicesWithMediaType(video)
            .iter()
            .filter_map(|d| {
                let name = d.localizedName().to_string();
                let id = d.uniqueID().to_string();
                (!name.to_lowercase().contains("obs virtual camera"))
                    .then_some(CameraInfo { id, name })
            })
            .collect())
    }
}

#[allow(deprecated)]
pub fn pick_movie() -> Result<Option<String>> {
    let panel = objc2_app_kit::NSOpenPanel::openPanel(
        MainThreadMarker::new().ok_or("File chooser requires the main thread")?,
    );
    let types = ["mp4", "mov", "m4v"].map(NSString::from_str);
    panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&types)));
    if panel.runModal() != 1 {
        return Ok(None);
    }
    Ok(panel.URL().and_then(|u| u.path()).map(|v| v.to_string()))
}

fn settings(format: [u8; 4]) -> Retained<NSDictionary<NSString, AnyObject>> {
    let pixel_format = NSNumber::numberWithUnsignedInt(u32::from_be_bytes(format));
    NSDictionary::from_slices(
        &[&*NSString::from_str("PixelFormatType")],
        &[&*pixel_format as &AnyObject],
    )
}

fn pixel(sample: &CMSampleBuffer) -> Option<CVPixelBuffer> {
    // SAFETY: video outputs supply CVPixelBuffer images. The wrapper retains
    // the borrowed Core Video reference before the sample is released.
    unsafe {
        let image = sample.image_buffer()?;
        CVPixelBuffer::from_raw_borrowed(std::ptr::from_ref(&*image).cast_mut().cast())
    }
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "StudioCameraDelegate"]
    #[ivars=Slot]
    struct Delegate;
    unsafe impl NSObjectProtocol for Delegate {}
    unsafe impl AVCaptureVideoDataOutputSampleBufferDelegate for Delegate {
        #[unsafe(method(captureOutput:didOutputSampleBuffer:fromConnection:))]
        unsafe fn receive(
            &self,
            _output: &AVCaptureOutput,
            sample: &CMSampleBuffer,
            _connection: &AVCaptureConnection,
        ) {
            if let Some(frame) = pixel(sample) {
                self.ivars().publish(frame);
            }
        }
    }
);

pub struct Camera {
    session: Retained<AVCaptureSession>,
    delegate: Retained<Delegate>,
    output: Retained<AVCaptureVideoDataOutput>,
}
impl Camera {
    pub fn open(id: &str) -> Result<Self> {
        if !cameras()?.iter().any(|d| d.id == id) {
            return Err("Select an available camera".into());
        }
        // SAFETY: creation and teardown run on the same worker. The delegate
        // and session stay retained until callbacks have been disconnected.
        unsafe {
            let video = AVMediaTypeVideo.ok_or("Camera unavailable")?;
            let (tx, rx) = mpsc::channel();
            let callback = block2::RcBlock::new(move |granted: Bool| {
                let _ = tx.send(granted.as_bool());
            });
            AVCaptureDevice::requestAccessForMediaType_completionHandler(video, &callback);
            if rx.recv_timeout(Duration::from_secs(60)) != Ok(true) {
                return Err("Allow camera access in macOS Privacy & Security".into());
            }
            let device = AVCaptureDevice::deviceWithUniqueID(&NSString::from_str(id))
                .ok_or("Camera disconnected")?;
            let session = AVCaptureSession::new();
            let input = AVCaptureDeviceInput::deviceInputWithDevice_error(&device)
                .map_err(|e| e.to_string())?;
            if !session.canAddInput(&input) {
                return Err("Camera input unavailable".into());
            }
            session.addInput(&input);
            let output = AVCaptureVideoDataOutput::new();
            output.setAlwaysDiscardsLateVideoFrames(true);
            if !session.canAddOutput(&output) {
                return Err("Camera output unavailable".into());
            }
            session.addOutput(&output);
            output.setVideoSettings(Some(&settings(*b"BGRA")));
            let delegate = Delegate::alloc().set_ivars(Slot::default());
            let delegate: Retained<Delegate> = msg_send![super(delegate), init];
            let queue = dispatch2::DispatchQueue::new("StudioCamera", None);
            output.setSampleBufferDelegate_queue(
                Some(ProtocolObject::from_ref(&*delegate)),
                Some(&queue),
            );
            session.startRunning();
            if !session.isRunning() {
                return Err("Camera could not start".into());
            }
            Ok(Self {
                session,
                delegate,
                output,
            })
        }
    }
    pub fn take(&self) -> Option<CVPixelBuffer> {
        self.delegate.ivars().take()
    }
}
impl Drop for Camera {
    fn drop(&mut self) {
        // SAFETY: all objects are still retained during shutdown.
        unsafe {
            self.output.setSampleBufferDelegate_queue(None, None);
            self.session.stopRunning()
        }
    }
}

// Readers are single-use. Preserve the loaded asset and track across loop
// boundaries instead of synchronously reopening the file on the media clock.
pub(crate) struct LoopReader {
    pub reader: Retained<AVAssetReader>,
    pub output: Retained<AVAssetReaderTrackOutput>,
}
impl LoopReader {
    pub fn new(
        asset: &AVAsset,
        track: &AVAssetTrack,
        settings: &NSDictionary<NSString, AnyObject>,
    ) -> Result<Self> {
        // SAFETY: reader and track belong to the same local asset. Consumers only
        // read sample data, retaining the CVPixelBuffer or copying the PCM.
        unsafe {
            let reader =
                AVAssetReader::assetReaderWithAsset_error(asset).map_err(|e| e.to_string())?;
            let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                track,
                Some(settings),
            );
            output.setAlwaysCopiesSampleData(false);
            if !reader.canAddOutput(&output) {
                return Err("Unsupported movie track".into());
            }
            reader.addOutput(&output);
            if !reader.startReading() {
                return Err("Cannot decode movie track".into());
            }
            Ok(Self { reader, output })
        }
    }
    pub fn rewind(&mut self) -> Result<()> {
        // SAFETY: the previous reader remains alive until the replacement starts.
        unsafe {
            let settings = self
                .output
                .outputSettings()
                .ok_or("Missing decoder settings")?;
            *self = Self::new(&self.reader.asset(), &self.output.track(), &settings)?;
        }
        Ok(())
    }
}

#[path = "MovieCache.rs"]
mod movie_cache;

type TimedImage = (f64, CVPixelBuffer);

pub struct Movie {
    pub transform: CGAffineTransform,
    frames: mpsc::Receiver<Result<TimedImage>>,
    pending: Option<TimedImage>,
}

enum MovieSource {
    Streaming(Decoder),
    Cached(movie_cache::Cache),
}

impl MovieSource {
    fn open(path: &str, preload: bool) -> Result<(Self, CGAffineTransform)> {
        let (mut decoder, transform) = Decoder::open(path)?;
        if preload && decoder.duration <= 3. {
            if let Some(cache) = movie_cache::Cache::build(&mut decoder) {
                return Ok((Self::Cached(cache), transform));
            }
            decoder.epoch = 0.;
            decoder.reader.rewind()?;
        }
        Ok((Self::Streaming(decoder), transform))
    }

    fn next(&mut self) -> Result<TimedImage> {
        objc2::rc::autoreleasepool(|_| match self {
            Self::Cached(cache) => cache
                .next()
                .ok_or_else(|| "Cannot restore movie frame".into()),
            Self::Streaming(decoder) => decoder.next(),
        })
    }
}

impl Movie {
    pub fn open(path: &str, preload: bool) -> Result<Self> {
        let path = path.to_owned();
        let (ready, wait) = mpsc::sync_channel(1);
        let (tx, frames) = mpsc::sync_channel(8);
        std::thread::Builder::new()
            .name("StudioMovie".into())
            .spawn(move || {
                crate::live_recorder::media_priority();
                let opened = objc2::rc::autoreleasepool(|_| MovieSource::open(&path, preload));
                let (mut decoder, transform) = match opened {
                    Ok(pair) => pair,
                    Err(e) => {
                        let _ = ready.send(Err(e));
                        return;
                    }
                };
                // Prime a small window before the media clock starts. Pausing or
                // replacing the scene blocks or disconnects this bounded producer.
                for _ in 0..4 {
                    match decoder.next() {
                        Ok(frame) => {
                            if tx.send(Ok(frame)).is_err() {
                                return;
                            }
                        }
                        Err(e) => {
                            let _ = ready.send(Err(e));
                            return;
                        }
                    }
                }
                if ready.send(Ok(transform)).is_err() {
                    return;
                }
                loop {
                    let frame = decoder.next();
                    let failed = frame.is_err();
                    if tx.send(frame).is_err() || failed {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        let transform = wait.recv().map_err(|_| "Movie worker stopped")??;
        Ok(Self {
            transform,
            frames,
            pending: None,
        })
    }
    pub fn take(&mut self, time: f64, live: bool) -> Result<Option<CVPixelBuffer>> {
        let mut current = None;
        for _ in 0..16 {
            if self.pending.is_none() {
                // A movie decoder must never stall screen or camera presentation.
                let result = if current.is_none() && !live {
                    self.frames
                        .recv_timeout(Duration::from_secs(2))
                        .map_err(|_| "Movie decoder unavailable")?
                } else {
                    match self.frames.try_recv() {
                        Ok(next) => next,
                        Err(mpsc::TryRecvError::Empty) => break,
                        Err(mpsc::TryRecvError::Disconnected) => {
                            return Err("Movie worker stopped".into());
                        }
                    }
                };
                self.pending = Some(result?);
            }
            if self
                .pending
                .as_ref()
                .is_some_and(|(pts, _)| *pts > time + 1e-9)
            {
                break;
            }
            current = self.pending.take().map(|(_, frame)| frame);
        }
        Ok(current)
    }
}

struct Decoder {
    reader: LoopReader,
    duration: f64,
    epoch: f64,
}

impl Decoder {
    #[allow(deprecated)]
    fn open(path: &str) -> Result<(Self, CGAffineTransform)> {
        validate_movie(path)?;
        // SAFETY: only local video tracks are added to this worker-owned reader.
        unsafe {
            let url = NSURL::fileURLWithPath(&NSString::from_str(path));
            let asset = AVURLAsset::URLAssetWithURL_options(&url, None);
            let track = asset
                .tracksWithMediaType(AVMediaTypeVideo.ok_or("No video support")?)
                .firstObject()
                .ok_or("File has no readable video track")?;
            let duration = asset.duration().seconds();
            if !duration.is_finite() || duration <= 0. {
                return Err("Invalid video duration".into());
            }
            let transform = track.preferredTransform();
            // Core Image consumes native bi-planar YUV without an intermediate BGRA conversion.
            let decoder = LoopReader::new(&asset, &track, &settings(*b"420v"))?;
            Ok((
                Self {
                    reader: decoder,
                    duration,
                    epoch: 0.,
                },
                transform,
            ))
        }
    }

    fn next(&mut self) -> Result<TimedImage> {
        for _ in 0..2 {
            // SAFETY: all AVAssetReader calls stay on the owning decoder thread.
            unsafe {
                if let Some(sample) = self.reader.output.copyNextSampleBuffer() {
                    let pts = sample.presentation_time_stamp().seconds();
                    if !pts.is_finite() {
                        return Err("Invalid movie timestamp".into());
                    }
                    return Ok((
                        self.epoch + pts,
                        pixel(&sample).ok_or("Missing video image")?,
                    ));
                }
                if self.reader.reader.status() == AVAssetReaderStatus::Failed {
                    return Err("Video decode failed".into());
                }
            }
            self.reader.rewind()?;
            self.epoch += self.duration;
        }
        Err("No movie frames".into())
    }
}

pub fn validate_movie(path: &str) -> Result<()> {
    let file = Path::new(path);
    if !file.is_absolute()
        || !file.is_file()
        || !matches!(
            file.extension()
                .and_then(|v| v.to_str())
                .unwrap_or_default()
                .to_lowercase()
                .as_str(),
            "mov" | "mp4" | "m4v"
        )
    {
        return Err("Choose a local MP4, MOV or M4V video".into());
    }
    Ok(())
}

pub fn probe_camera(name: &str) -> Result<()> {
    let devices = cameras()?;
    let mut found = devices.iter().filter(|d| d.name == name);
    let device = found.next().ok_or("Requested camera is unavailable")?;
    if found.next().is_some() {
        return Err("Ambiguous camera name".into());
    }
    let camera = Camera::open(&device.id)?;
    let start = std::time::Instant::now();
    let mut count = 0;
    while start.elapsed() < Duration::from_secs(5) {
        if let Some(frame) = camera.take() {
            if count == 0 {
                println!("Camera dimensions: {} x {}", frame.width(), frame.height());
            }
            count += 1;
        }
        std::thread::sleep(Duration::from_millis(3));
    }
    println!("Camera frames in five seconds: {count}");
    if count < 2 {
        return Err("No continuous camera signal".into());
    }
    Ok(())
}
