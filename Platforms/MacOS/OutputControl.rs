//! Attach and detach sinks on the encoder thread without restarting capture.
use super::*;
use crate::network_output::Broadcast;
use studio_engine::publish::Options;

pub enum Command {
    Record(PathBuf, u32),
    Finish,
    Publish(Options, Arc<Status>),
    Disconnect,
}
pub type Reply = std::result::Result<Option<PathBuf>, String>;
pub type Request = (Command, mpsc::Sender<Reply>);

pub(crate) struct WarmEncoder {
    pub fps: Rate,
    pub scaler: Option<SharedColor>,
    pub kbps: u32,
    pub session: CompressionSession,
    pub sample: CMSampleBuffer,
}
impl WarmEncoder {
    pub fn new(
        size: (u32, u32),
        kbps: u32,
        key_seconds: u32,
        nv12: bool,
        profile: VideoProfile,
    ) -> Result<Self> {
        let fps = profile.fps;
        let resize = size != profile.size();
        let color = (nv12 || resize).then(|| SharedColor::new(size)).flatten();
        if resize {
            let transfer = &color
                .as_ref()
                .ok_or("Cannot allocate output scaler")?
                .transfer;
            transfer.set_scaling_mode(videotoolbox::ScalingMode::Letterbox)?;
            if profile.quality {
                transfer.set_downsampling_mode(videotoolbox::DownsamplingMode::Average)?;
            }
        }
        let session = encoder(size, kbps, key_seconds, fps, color.as_ref())?;
        let surface = IOSurface::create(
            size.0 as usize,
            size.1 as usize,
            u32::from_be_bytes(*b"BGRA"),
            4,
        )
        .ok_or("Cannot allocate encoder warmup")?;
        let pixel = CVPixelBuffer::create_with_io_surface(&surface)
            .map_err(|_| "Cannot wrap encoder warmup")?;
        let pixel = color
            .as_ref()
            .and_then(|color| color.convert(&pixel))
            .unwrap_or(pixel);
        let sample = futures_executor::block_on(session.encode_frame_async(
            pixel,
            fps.time(-1),
            CMTime::INVALID,
            None,
        ))?;
        Ok(Self {
            fps,
            scaler: if resize { color } else { None },
            session,
            sample,
            kbps,
        })
    }
}

type Prepared = std::result::Result<WarmEncoder, String>;
type Response = mpsc::Sender<Reply>;

// Keep session startup and writer finalization off the media clock. Only the
// recorder can attach a prepared encoder or choose the actual cut timestamp.
#[derive(Default)]
pub(super) struct Switches {
    opening: Option<(thread::JoinHandle<Prepared>, Request)>,
    finishing: Option<(thread::JoinHandle<Reply>, Response)>,
}
impl Switches {
    fn complete_close(&mut self) {
        if let Some((worker, reply)) = self.finishing.take() {
            let _ = reply.send(
                worker
                    .join()
                    .unwrap_or_else(|_| Err("File finalization failed".into())),
            );
        }
    }
    fn close(&mut self, file: FileOutput, end: i64, reply: Response) {
        // Transfer ownership only once the worker exists. On thread exhaustion
        // close inline rather than losing the recording.
        let (tx, rx) = mpsc::sync_channel::<FileOutput>(1);
        let worker = thread::Builder::new()
            .name("StudioFinalize".into())
            .spawn(move || {
                let file = rx.recv().map_err(|_| "Missing recording".to_string())?;
                objc2::rc::autoreleasepool(|_| {
                    file.finish(end).map(Some).map_err(|e| e.to_string())
                })
            });
        let file = match worker {
            Ok(worker) => match tx.send(file) {
                Ok(()) => {
                    self.finishing = Some((worker, reply));
                    return;
                }
                Err(e) => e.0,
            },
            Err(_) => file,
        };
        let _ = reply.send(file.finish(end).map(Some).map_err(|e| e.to_string()));
    }
}
impl Drop for Switches {
    fn drop(&mut self) {
        if let Some((worker, (_, reply))) = self.opening.take() {
            let _ = reply.send(Err("Recording stopped during output preparation".into()));
            let _ = worker.join();
        }
        self.complete_close();
    }
}

pub(super) struct FileOutput {
    fps: Rate,
    pub(super) scaler: Option<SharedColor>,
    pub(super) kbps: u32,
    pub(super) config: Option<apple_cf::cm::CMVideoParameterSets>,
    pub(super) encoder: CompressionSession,
    pub(super) writer: Writer,
    pending: crate::recovery::Pending,
    pub(super) video: InputId,
    audio: Option<InputId>,
    pub(super) start: i64,
    path: PathBuf,
    pub(super) closing: Option<(i64, mpsc::Sender<Reply>)>,
}
impl FileOutput {
    pub(super) fn open(
        path: PathBuf,
        warm: WarmEncoder,
        start: i64,
        sound: bool,
        stream: Option<&Stream>,
    ) -> Result<Self> {
        if path.try_exists()? {
            return Err("Recording already exists".into());
        }
        let WarmEncoder {
            fps,
            scaler,
            kbps,
            session: encoder,
            sample: warm,
        } = warm;
        let sample = &warm;
        if let Some(stream) = stream {
            let desc = sample.format_description().ok_or("Missing video format")?;
            let config = desc
                .video_parameter_sets()
                .map_err(|_| "Missing H.264 parameter sets")?;
            let mut data = vec![config.nal_unit_header_length as u8];
            for set in config.parameter_sets {
                data.extend_from_slice(&(set.len() as u32).to_be_bytes());
                data.extend_from_slice(&set);
            }
            stream.send(b'C', 0, &data);
        }
        let pending = crate::recovery::Pending::begin(&path)?;
        let writer = Writer::create(&path, FileType::Mp4)?;
        writer.set_movie_fragment_interval_seconds(1.0)?;
        let video = writer.add_video_input_from_sample(sample)?;
        // Preserve the exact frame duration instead of rounding to 600 Hz.
        writer.set_movie_time_scale(fps.track_scale())?;
        writer.set_input_media_time_scale(video, fps.track_scale())?;
        let audio = if sound {
            Some(writer.add_audio_input_pcm(RATE as f64, 2, 16)?)
        } else {
            None
        };
        writer.start_session(fps.time(start))?;
        Ok(Self {
            fps,
            scaler,
            kbps,
            config: sample
                .format_description()
                .and_then(|d| d.video_parameter_sets().ok()),
            encoder,
            writer,
            pending,
            video,
            audio,
            start,
            path,
            closing: None,
        })
    }
    fn finish(self, end: i64) -> Result<PathBuf> {
        self.writer.end_session(self.fps.time(end))?;
        self.writer.finish()?;
        if self.path.metadata()?.len() == 0 {
            return Err("Recording is empty".into());
        }
        self.pending.complete();
        Ok(self.path)
    }
}
impl Output {
    pub(super) fn write_audio(&self, pcm: &[u8], pts: CMTime) -> Result<()> {
        if let Some(file) = &self.file
            && self.sound_blocks >= blocks(file.start, file.fps)
            && let Some(track) = file.audio
        {
            append(|| file.writer.append_audio_pcm(track, pcm, BLOCK, pts))?;
        }
        Ok(())
    }
    // Video leads the mixer by DELAY blocks. Keep writing the outstanding
    // audio until both tracks reach the exact stop boundary.
    pub(super) fn drain_file(&mut self) {
        if let Some(file) = &mut self.file
            && let Some((end, _)) = &file.closing
            && self.sound_blocks >= blocks(*end, file.fps)
        {
            let mut file = self.file.take().unwrap();
            let (end, reply) = file.closing.take().unwrap();
            self.switches.close(file, end, reply);
        }
    }
    pub(super) fn finish_file(&mut self) -> Result<Option<PathBuf>> {
        self.file.take().map(|f| f.finish(self.next)).transpose()
    }
    pub(super) fn poll_switch(&mut self) {
        if self
            .switches
            .finishing
            .as_ref()
            .is_some_and(|(worker, _)| worker.is_finished())
        {
            self.switches.complete_close();
        }
        if self
            .switches
            .opening
            .as_ref()
            .is_some_and(|(worker, _)| worker.is_finished())
        {
            let (worker, (command, reply)) = self.switches.opening.take().unwrap();
            let ready = worker
                .join()
                .unwrap_or_else(|_| Err("Output preparation failed".into()));
            let result =
                ready.and_then(|warm| self.attach(command, warm).map_err(|e| e.to_string()));
            let _ = reply.send(result.map(|_| None));
        }
    }

    fn attach(&mut self, command: Command, warm: WarmEncoder) -> Result<()> {
        match command {
            Command::Record(path, _) => {
                self.file = Some(FileOutput::open(path, warm, self.next, self.audio, None)?);
            }
            Command::Publish(opts, status) => {
                let mut b = Broadcast::attach(opts, status, warm)?;
                b.audio.set_origin(self.sound_blocks * TICKS);
                self.broadcast = Some(b);
            }
            _ => return Err("Invalid output start".into()),
        }
        Ok(())
    }

    pub(super) fn change(&mut self, (command, reply): Request) {
        let result = self.request(command, reply.clone());
        if let Err(e) = result {
            let _ = reply.send(Err(e.to_string()));
        }
    }

    fn request(&mut self, command: Command, reply: Response) -> Result<()> {
        if self.switches.opening.is_some() {
            return Err("Output change already in progress".into());
        }
        let (rate, key) = match &command {
            Command::Record(_, rate) => {
                if self.file.is_some() {
                    return Err("Already recording".into());
                }
                if self.switches.finishing.is_some() {
                    return Err("Recording is closing".into());
                }
                (*rate, 2)
            }
            Command::Publish(opts, _) => {
                if self.broadcast.is_some() {
                    return Err("Already streaming".into());
                }
                (opts.bitrate, opts.key_seconds)
            }
            Command::Finish => {
                let file = self.file.as_mut().ok_or("Recording inactive")?;
                if file.closing.is_some() {
                    return Err("Recording is closing".into());
                }
                file.closing = Some((self.next, reply));
                self.stream = None;
                self.drain_file();
                return Ok(());
            }
            Command::Disconnect => {
                self.broadcast = None;
                let _ = reply.send(Ok(None));
                return Ok(());
            }
        };
        let profile = self.profile;
        let size = if matches!(command, Command::Record(..)) {
            profile.file_size()
        } else {
            profile.stream_size()
        };
        let nv12 = self.nv12;
        let worker = thread::Builder::new()
            .name("StudioPrepare".into())
            .spawn(move || {
                objc2::rc::autoreleasepool(|_| {
                    WarmEncoder::new(size, rate, key, nv12, profile).map_err(|e| e.to_string())
                })
            })?;
        self.switches.opening = Some((worker, (command, reply)));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shutdown_cancels_preparation_and_drains_finalization() {
        let (open, opened) = mpsc::channel();
        let (close, closed) = mpsc::channel();
        let path = PathBuf::from("Finalized.mp4");
        let done = path.clone();
        let switches = Switches {
            opening: Some((
                thread::spawn(|| Err("Unused encoder".into())),
                (Command::Record("NotStarted.mp4".into(), 12000), open),
            )),
            finishing: Some((thread::spawn(move || Ok(Some(done))), close)),
        };
        drop(switches);
        assert!(opened.recv().unwrap().is_err());
        assert_eq!(closed.recv().unwrap().unwrap(), Some(path));
    }
}
