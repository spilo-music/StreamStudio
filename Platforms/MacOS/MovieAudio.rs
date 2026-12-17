//! Pull local tracks on the writer's sample clock. Each reader holds at most
//! one undecoded packet beyond the current mix interval.
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_av_foundation::*;
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use std::ptr::NonNull;
use studio_engine::audio::{Mixer, RATE};
type Result<T> = std::result::Result<T, String>;

pub struct Track {
    path: String,
    gain: f32,
    duration: f64,
    cycle: u64,
    reader: Retained<AVAssetReader>,
    output: Retained<AVAssetReaderTrackOutput>,
    until: i64,
    samples: Vec<[f32; 2]>,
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
            let reader =
                AVAssetReader::assetReaderWithAsset_error(&asset).map_err(|e| e.to_string())?;
            let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                &track,
                Some(&settings),
            );
            if !reader.canAddOutput(&output) {
                return Err("Unsupported movie audio".into());
            }
            reader.addOutput(&output);
            if !reader.startReading() {
                return Err("Cannot decode movie audio".into());
            }
            Ok(Some(Self {
                path: path.into(),
                gain,
                duration,
                cycle: 0,
                reader,
                output,
                until: 0,
                samples: Vec::new(),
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
                *self = Self::open(&self.path, self.gain)?.ok_or("Audio track disappeared")?;
                self.cycle = cycle;
                self.until = limit;
                continue;
            }
            // SAFETY: the decoder is serial. Validate the packet length before
            // copying into the initialized, correctly aligned stereo slice.
            unsafe {
                let Some(sample) = self.output.copyNextSampleBuffer() else {
                    if self.reader.status() == AVAssetReaderStatus::Failed {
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
