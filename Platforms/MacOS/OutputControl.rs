//! Attach and detach sinks on the encoder thread without restarting capture.
use super::*;
use crate::network_output::{Broadcast, Options};

pub enum Command {
    Record(PathBuf, u32),
    Finish,
    Publish(Options, Arc<Status>),
    Disconnect,
}
pub type Reply = std::result::Result<Option<PathBuf>, String>;
pub type Request = (Command, mpsc::Sender<Reply>);

pub(super) struct FileOutput {
    pub(super) encoder: CompressionSession,
    pub(super) writer: Writer,
    pub(super) video: InputId,
    audio: Option<InputId>,
    pub(super) start: i64,
    path: PathBuf,
    pub(super) closing: Option<(i64, mpsc::Sender<Reply>)>,
}
impl FileOutput {
    pub(super) fn open(
        path: PathBuf,
        size: (u32, u32),
        kbps: u32,
        start: i64,
        sound: bool,
        stream: Option<&Stream>,
    ) -> Result<Self> {
        if path.try_exists()? {
            return Err("Recording already exists".into());
        }
        let encoder = encoder(size, kbps, 2)?;
        let surface = IOSurface::create(
            size.0 as usize,
            size.1 as usize,
            u32::from_be_bytes(*b"BGRA"),
            4,
        )
        .ok_or("Recording warmup unavailable")?;
        let warm = encoder.encode(&surface, CMTime::new(-1, FPS))?;
        let sample = warm.cm_sample_buffer().ok_or("Missing H.264 format")?;
        if let Some(stream) = stream {
            let desc = warm
                .cm_sample_buffer()
                .and_then(|b| b.format_description())
                .ok_or("Missing video format")?;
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
        let writer = Writer::create(&path, FileType::Mp4)?;
        let video = writer.add_video_input_from_sample(sample)?;
        let audio = if sound {
            Some(writer.add_audio_input_pcm(RATE as f64, 2, 16)?)
        } else {
            None
        };
        writer.start_session(CMTime::new(start, FPS))?;
        Ok(Self {
            encoder,
            writer,
            video,
            audio,
            start,
            path,
            closing: None,
        })
    }
    fn finish(self, end: i64) -> Result<PathBuf> {
        self.writer.end_session(CMTime::new(end, FPS))?;
        self.writer.finish()?;
        if self.path.metadata()?.len() == 0 {
            return Err("Recording is empty".into());
        }
        Ok(self.path)
    }
}
impl Output {
    pub(super) fn write_audio(&self, pcm: &[u8], pts: CMTime) -> Result<()> {
        if let Some(file) = &self.file
            && self.sound_blocks >= file.start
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
            && self.sound_blocks >= *end
        {
            let mut file = self.file.take().unwrap();
            let (end, reply) = file.closing.take().unwrap();
            let _ = reply.send(file.finish(end).map(Some).map_err(|e| e.to_string()));
        }
    }
    pub(super) fn finish_file(&mut self) -> Result<Option<PathBuf>> {
        self.file.take().map(|f| f.finish(self.next)).transpose()
    }
    pub(super) fn change(&mut self, (command, reply): Request) {
        let closing = matches!(command, Command::Finish);
        let result: Result<()> = (|| {
            match command {
                Command::Record(path, kbps) => {
                    if self.file.is_some() {
                        return Err("Already recording".into());
                    }
                    self.file = Some(FileOutput::open(
                        path, self.size, kbps, self.next, self.audio, None,
                    )?);
                }
                Command::Finish => {
                    let file = self.file.as_mut().ok_or("Recording inactive")?;
                    if file.closing.is_some() {
                        return Err("Recording is closing".into());
                    }
                    file.closing = Some((self.next, reply.clone()));
                    self.stream = None;
                }
                Command::Publish(opts, status) => {
                    if self.broadcast.is_some() {
                        return Err("Already streaming".into());
                    }
                    let mut b = Broadcast::start(opts, status, self.size)?;
                    b.audio.set_origin(self.sound_blocks * TICKS);
                    self.broadcast = Some(b);
                }
                Command::Disconnect => {
                    self.broadcast = None;
                }
            }
            Ok(())
        })();
        if result.is_ok() && closing {
            self.drain_file();
        } else {
            let _ = reply.send(result.map(|_| None).map_err(|e| e.to_string()));
        }
    }
}
