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

fn settings() -> Retained<NSDictionary<NSString, AnyObject>> {
    let bgra = NSNumber::numberWithUnsignedInt(u32::from_be_bytes(*b"BGRA"));
    NSDictionary::from_slices(
        &[&*NSString::from_str("PixelFormatType")],
        &[&*bgra as &AnyObject],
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
            output.setVideoSettings(Some(&settings()));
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

pub struct Movie {
    reader: Retained<AVAssetReader>,
    output: Retained<AVAssetReaderTrackOutput>,
    path: String,
    pub transform: CGAffineTransform,
    duration: f64,
    epoch: f64,
    pending: Option<(f64, CVPixelBuffer)>,
    done: bool,
}
impl Movie {
    #[allow(deprecated)]
    pub fn open(path: &str) -> Result<Self> {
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
            let reader =
                AVAssetReader::assetReaderWithAsset_error(&asset).map_err(|e| e.to_string())?;
            let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                &track,
                Some(&settings()),
            );
            if !reader.canAddOutput(&output) {
                return Err("Unsupported video format".into());
            }
            reader.addOutput(&output);
            if !reader.startReading() {
                return Err("Cannot decode video".into());
            }
            Ok(Self {
                reader,
                output,
                path: path.into(),
                transform,
                duration,
                epoch: 0.,
                pending: None,
                done: false,
            })
        }
    }
    pub fn take(&mut self, time: f64) -> Result<Option<CVPixelBuffer>> {
        if time - self.epoch >= self.duration {
            let epoch = time - (time - self.epoch) % self.duration;
            *self = Self::open(&self.path)?;
            self.epoch = epoch;
        }
        let mut frame = None;
        for _ in 0..8 {
            if self.pending.is_none() && !self.done {
                // SAFETY: this reader has started and is accessed serially.
                unsafe {
                    if let Some(s) = self.output.copyNextSampleBuffer() {
                        let pts = s.presentation_time_stamp().seconds();
                        self.pending = Some((pts, pixel(&s).ok_or("Missing video image")?));
                    } else {
                        if self.reader.status() == AVAssetReaderStatus::Failed {
                            return Err("Video decode failed".into());
                        }
                        self.done = true;
                    }
                }
            }
            if self
                .pending
                .as_ref()
                .is_none_or(|(pts, _)| *pts > time - self.epoch + 1e-9)
            {
                break;
            }
            frame = self.pending.take().map(|(_, image)| image);
        }
        Ok(frame)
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
