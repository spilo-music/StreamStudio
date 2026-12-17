//! Pull local tracks on the writer's sample clock. Each reader holds at most
//! one undecoded packet beyond the current mix interval.
use objc2::runtime::AnyObject;
use objc2_av_foundation::*;
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use std::ptr::NonNull;
use studio_engine::audio::{Mixer, RATE};
type Result<T> = std::result::Result<T, String>;

pub struct Track {
    decoder: crate::video_sources::LoopReader,
    gain: f32,
    duration: f64,
    cycle: u64,
    until: i64,
    samples: Vec<[f32; 2]>,
    // At most 1.84 MiB per track. Preserve silent gaps between packets.
    loop_pcm: Option<Vec<[f32; 2]>>,
}

impl Track {
    #[allow(deprecated)]
    pub fn open(path: &str, gain: f32) -> Result<Option<Self>> {
        crate::video_sources::validate_movie(path)?;
        if !gain.is_finite() || !(0.0..=2.0).contains(&gain) {
            return Err("Invalid media volume".into());
        }
        if gain == 0. {
            return Ok(None);
        }
        // SAFETY: local assets and readers stay on the writer thread. The settings
        // request interleaved little-endian Float32 stereo, eight bytes per frame.
        unsafe {
            let url = NSURL::fileURLWithPath(&NSString::from_str(path));
            let asset = AVURLAsset::URLAssetWithURL_options(&url, None);
            let Some(track) = asset
                .tracksWithMediaType(AVMediaTypeAudio.ok_or("Audio unavailable")?)
                .firstObject()
            else {
                return Ok(None);
            };
            let duration = asset.duration().seconds();
            if !duration.is_finite() || duration < 1. / 60. {
                return Err("Invalid movie duration".into());
            }
            let keys = [
                "AVFormatIDKey",
                "AVSampleRateKey",
                "AVNumberOfChannelsKey",
                "AVLinearPCMBitDepthKey",
                "AVLinearPCMIsFloatKey",
                "AVLinearPCMIsBigEndianKey",
                "AVLinearPCMIsNonInterleaved",
            ]
            .map(NSString::from_str);
            let values = [u32::from_be_bytes(*b"lpcm"), RATE as u32, 2, 32, 1, 0, 0]
                .map(NSNumber::numberWithUnsignedInt);
            let settings = NSDictionary::from_slices(
                &keys.each_ref().map(|k| &**k),
                &values.each_ref().map(|v| &**v as &AnyObject),
            );
            let decoder = crate::video_sources::LoopReader::new(&asset, &track, &settings)?;
            Ok(Some(Self {
                decoder,
                gain,
                duration,
                cycle: 0,
                until: 0,
                samples: Vec::new(),
                loop_pcm: (duration <= 5.)
                    .then(|| vec![[0.; 2]; (duration * RATE as f64).ceil() as usize]),
            }))
        }
    }
    fn boundary(&self, n: u64) -> i64 {
        (n as f64 * self.duration * RATE as f64).round() as i64
    }
    pub fn mix_until(&mut self, mixer: &mut Mixer, end: i64) -> Result<()> {
        while self.until < end {
            let limit = self.boundary(self.cycle + 1);
            if self.until >= limit {
                let cycle = self.cycle + 1;
                if self.loop_pcm.is_none() {
                    self.decoder.rewind()?;
                }
                self.cycle = cycle;
                self.until = limit;
                continue;
            }
            if self.cycle > 0
                && let Some(cache) = &self.loop_pcm
            {
                let start = self.boundary(self.cycle);
                let next = end.min(limit);
                let from = (self.until - start) as usize;
                let to = ((next - start) as usize).min(cache.len());
                if from < to {
                    mixer.mix(self.until, RATE as u32, self.gain, &cache[from..to]);
                }
                self.until = next;
                continue;
            }
            // SAFETY: the decoder is serial. Validate the packet length before
            // copying into the initialized, correctly aligned stereo slice.
            unsafe {
                let Some(sample) = self.decoder.output.copyNextSampleBuffer() else {
                    if self.decoder.reader.status() == AVAssetReaderStatus::Failed {
                        return Err("Movie audio decode failed".into());
                    }
                    self.until = limit;
                    continue;
                };
                let pts = sample.presentation_time_stamp().seconds();
                let count = sample.num_samples() as usize;
                if !pts.is_finite() || count == 0 || count > RATE * 2 {
                    return Err("Invalid audio packet".into());
                }
                let data = sample.data_buffer().ok_or("Missing movie PCM")?;
                self.samples.resize(count, [0.; 2]);
                let bytes = count * 8;
                if data.data_length() != bytes
                    || data.copy_data_bytes(0, bytes, NonNull::from(&mut self.samples[0]).cast())
                        != 0
                {
                    return Err("Unexpected movie PCM layout".into());
                }
                let start = self.boundary(self.cycle) + (pts * RATE as f64).round() as i64;
                let skip = (self.until - start).clamp(0, count as i64) as usize;
                let take = (limit - start).clamp(0, count as i64) as usize;
                if take > skip {
                    if let Some(cache) = &mut self.loop_pcm {
                        cache[(start + skip as i64) as usize..(start + take as i64) as usize]
                            .copy_from_slice(&self.samples[skip..take]);
                    }
                    mixer.mix(
                        start + skip as i64,
                        RATE as u32,
                        self.gain,
                        &self.samples[skip..take],
                    )
                }
                self.until = self.until.max((start + count as i64).min(limit));
            }
        }
        Ok(())
    }
}

// Commands are applied at the corresponding output block, including the writer's
// delay for late microphone packets. Pending decoder samples stay on a private clock.
pub enum Change {
    Pause(bool),
    Reset(Vec<(String, f32)>),
}
#[derive(Default)]
pub struct Playback {
    tracks: Vec<Track>,
    mixer: Mixer,
    block: i64,
    paused: bool,
}
impl Playback {
    pub fn open(files: &[(String, f32)]) -> Result<Self> {
        let mut result = Self::default();
        for (path, gain) in files {
            if let Some(track) = Track::open(path, *gain)? {
                result.tracks.push(track)
            }
        }
        Ok(result)
    }
    pub fn change(&mut self, change: Change) -> Result<()> {
        match change {
            Change::Pause(on) => self.paused = on,
            Change::Reset(files) => *self = Self::open(&files)?,
        }
        Ok(())
    }
    pub fn render(&mut self, output: &mut Mixer, pts: i64) -> Result<()> {
        use studio_engine::audio::BLOCK;
        if self.paused || self.tracks.is_empty() {
            return Ok(());
        }
        self.block += 1;
        for track in &mut self.tracks {
            track.mix_until(&mut self.mixer, self.block * BLOCK as i64)?
        }
        let mut samples = [[0.; 2]; BLOCK];
        self.mixer.drain(&mut samples);
        output.mix(pts, RATE as u32, 1., &samples);
        Ok(())
    }
}

#[test]
#[ignore = "Requires AVFoundation and hardware H.264"]
fn short_loop_replays_pcm_without_drift() -> std::result::Result<(), Box<dyn std::error::Error>> {
    use studio_engine::audio::BLOCK;
    let path = std::env::temp_dir().join(format!("LoopAudio-{}.mp4", std::process::id()));
    crate::calibration::write(&path)?;
    objc2::rc::autoreleasepool(|_| -> Result<()> {
        let mut track = Track::open(path.to_str().unwrap(), 0.6)?.unwrap();
        let mut mixer = Mixer::default();
        let mut first = Vec::new();
        for i in 0..360 {
            track.mix_until(&mut mixer, (i + 1) * BLOCK as i64)?;
            let mut pcm = [0; BLOCK * 4];
            mixer.render(&mut pcm);
            if i < 120 {
                first.push(pcm);
            } else {
                assert_eq!(first[(i % 120) as usize], pcm);
            }
        }
        assert!(mixer.peak > 0.01);
        assert_eq!((mixer.late, mixer.early), (0, 0));
        assert_eq!(track.cycle, 2);
        Ok(())
    })?;
    std::fs::remove_file(path)?;
    Ok(())
}
