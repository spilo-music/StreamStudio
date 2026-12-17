//! Attach and detach sinks on the encoder thread without restarting capture.
use super::*;
use crate::network_output::{Broadcast, Options};

pub enum Command {
    Record(PathBuf),
    Finish,
    Publish(Options, Arc<Status>),
    Disconnect,
}
pub type Reply = std::result::Result<Option<PathBuf>, String>;
pub type Request = (Command, mpsc::Sender<Reply>);

pub(super) struct FileOutput {
    writer: Writer,
    video: InputId,
    audio: Option<InputId>,
    start: i64,
    path: PathBuf,
    closing: Option<(i64, mpsc::Sender<Reply>)>,
}
impl FileOutput {
    pub(super) fn open(
        path: PathBuf,
        sample: &CMSampleBuffer,
        start: i64,
        sound: bool,
    ) -> Result<Self> {
        if path.try_exists()? {
            return Err("Recording already exists".into());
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
    pub(super) fn write_video(&self, sample: &CMSampleBuffer) -> Result<()> {
        if let Some(file) = &self.file
            && file.closing.is_none()
        {
            append(|| file.writer.append_sample(file.video, sample))?;
        }
        Ok(())
    }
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
    pub(super) fn change(&mut self, (command, reply): Request, sample: &CMSampleBuffer) {
        let closing = matches!(command, Command::Finish);
        let result: Result<()> = (|| {
            match command {
                Command::Record(path) => {
                    if self.file.is_some() {
                        return Err("Already recording".into());
                    }
                    self.file = Some(FileOutput::open(path, sample, self.next, self.audio)?);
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
                    let config = sample
                        .format_description()
                        .ok_or("Missing video format")?
                        .video_parameter_sets()
                        .map_err(|_| "Missing AVC headers")?;
                    let mut b = Broadcast::start(
                        opts,
                        status,
                        &config.parameter_sets,
                        config.nal_unit_header_length,
                    )?;
                    b.audio.set_origin(self.sound_blocks * TICKS);
                    self.broadcast = Some(b);
                }
                Command::Disconnect => {
                    self.broadcast = None;
                    crate::network_output::set_rate(&self.encoder, 12000);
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
    pub(super) fn starting_file(&self) -> bool {
        self.file.as_ref().is_some_and(|f| f.start == self.next)
    }
}
