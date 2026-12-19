use crate::FrameTime;
use crate::live_recorder::control::WarmEncoder;
use apple_cf::cf::{CFDictionary, CFNumber, CFString};
use apple_cf::cm::{CMSampleBuffer, CMVideoParameterSets};
use apple_cf::{cm::CMTime, cv::CVPixelBuffer};
use std::sync::mpsc;
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use studio_engine::publish::{Publisher, Status, Target};
use videotoolbox::prelude::{CompressionSession, FrameProperties};

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub url: String,
    pub key: String,
    pub bitrate: u32,
    pub audio: u32,
    pub dynamic: bool,
    pub key_seconds: u32,
    pub retries: u32,
    pub delay: u32,
}
impl Options {
    pub fn target(&self) -> Result<Target, &'static str> {
        Target::new(
            &self.url,
            self.key.clone(),
            self.bitrate,
            self.retries,
            self.delay,
            self.dynamic,
        )
    }
}
enum Video {
    Raw(CVPixelBuffer, std::time::Instant),
    Shared(CMSampleBuffer),
}

fn fixed_profile(bitrate: u32, key_seconds: u32, dynamic: bool) -> Option<u32> {
    (!dynamic && matches!(key_seconds, 0 | 2)).then_some(bitrate)
}

#[test]
fn only_fixed_two_second_profiles_can_share() {
    assert_eq!(fixed_profile(4000, 0, false), Some(4000));
    assert_eq!(fixed_profile(4000, 2, false), Some(4000));
    assert_eq!(fixed_profile(4000, 2, true), None);
    assert_eq!(fixed_profile(4000, 1, false), None);
}

pub struct Broadcast {
    raw_pending: Arc<AtomicUsize>,
    worker: std::thread::JoinHandle<()>,
    fixed_kbps: Option<u32>,
    config: CMVideoParameterSets,
    sharing: bool,
    pub publisher: Arc<Publisher>,
    pub audio: crate::aac::Encoder,
    frames: mpsc::SyncSender<(Video, i64)>,
    drops: Arc<std::sync::atomic::AtomicU64>,
}
impl Broadcast {
    pub(crate) fn attach(
        opts: Options,
        status: Arc<Status>,
        warm: WarmEncoder,
    ) -> super::live_recorder::Result<Self> {
        let target = opts.target()?;
        let WarmEncoder {
            fps,
            scaler,
            session: encoder,
            sample: warm,
            ..
        } = warm;
        let config = warm
            .format_description()
            .ok_or("Missing video format")?
            .video_parameter_sets()
            .map_err(|_| "Missing AVC headers")?;
        let sets = &config.parameter_sets;
        let width = config.nal_unit_header_length;
        let sps = sets
            .iter()
            .find(|s| s.len() >= 4 && s[0] & 31 == 7)
            .ok_or("Missing SPS")?;
        let pps = sets
            .iter()
            .find(|s| !s.is_empty() && s[0] & 31 == 8)
            .ok_or("Missing PPS")?;
        if width != 4 {
            return Err("Unsupported AVCC header size".into());
        }
        let mut headers = vec![0x17, 0, 0, 0, 0, 1, sps[1], sps[2], sps[3], 255, 225];
        for (index, set) in [sps, pps].iter().enumerate() {
            if index == 1 {
                headers.push(1)
            }
            headers.extend_from_slice(
                &u16::try_from(set.len())
                    .map_err(|_| "Invalid parameter set")?
                    .to_be_bytes(),
            );
            headers.extend_from_slice(set);
        }
        let audio = crate::aac::Encoder::new(opts.audio)?;
        let publisher = Arc::new(Publisher::start(target, headers, status.clone())?);
        let sender = publisher.clone();
        // Absorb short bursts while the file writer catches up. Keep this
        // below the shared pixel pool capacity so conversion stays bounded.
        let (frames, rx) = mpsc::sync_channel::<(Video, i64)>(crate::live_recorder::STUDIO_QUEUE);
        let drops = Arc::<std::sync::atomic::AtomicU64>::default();
        let skipped = drops.clone();
        let raw_pending = Arc::<AtomicUsize>::default();
        let pending = raw_pending.clone();
        let mut rate = opts.bitrate;
        let worker = std::thread::Builder::new()
            .name("StudioNetworkVideo".into())
            .spawn(move || {
                crate::live_recorder::media_priority();
                let mut count = 0u64;
                let mut suspended = 0u64;
                let mut rejected = 0u64;
                let mut shared = 0u64;
                let mut resume = false;
                while let Ok((buffer, index)) = rx.recv() {
                    if matches!(buffer, Video::Raw(..)) {
                        pending.fetch_sub(1, Ordering::Relaxed);
                    }
                    if status.video_suspended() {
                        suspended += 1;
                        skipped.fetch_add(1, Ordering::Relaxed);
                        continue;
                    }
                    let encoded = match buffer {
                        Video::Shared(sample) => {
                            shared += 1;
                            resume = true;
                            Some(sample)
                        }
                        Video::Raw(buffer, queued) => {
                            crate::timings::Stage::StreamQueue.from(queued);
                            let buffer = if let Some(scaler) = &scaler {
                                let Some(scaled) = scaler.convert(&buffer) else {
                                    status.fail();
                                    break;
                                };
                                scaled
                            } else {
                                buffer
                            };
                            let next = status.rate.load(Ordering::Acquire);
                            if rate != next {
                                if set_rate(&encoder, next) {
                                    rate = next
                                } else {
                                    status.rate.store(rate, Ordering::Release)
                                }
                            }
                            let force = status.force_key() || count == 0 || resume;
                            resume = false;
                            crate::timings::Stage::StreamEncode.measure(|| {
                                futures_executor::block_on(
                                    encoder.encode_frame_async(
                                        buffer,
                                        fps.time(index),
                                        CMTime::INVALID,
                                        FrameProperties::new()
                                            .with_force_key_frame(force)
                                            .to_dictionary(),
                                    ),
                                )
                            }).ok()
                        }
                    };
                    let Some(block) = encoded.and_then(|sample| sample.data_buffer()) else {
                        status.fail();
                        break;
                    };
                    // SAFETY: the retained block owns immutable encoder output until send copies it.
                    let fragmented;
                    let data = if let Some(bytes) = unsafe { block.as_slice() } {
                        bytes
                    } else if let Some(bytes) = block.copy_data_bytes(0, block.data_length()) {
                        fragmented = bytes;
                        &fragmented
                    } else {
                        status.fail();
                        break;
                    };
                    if sender.send(crate::video_profile::samples(index, fps), true, idr(data), data) {
                        count += 1;
                    } else {
                        rejected += 1;
                        skipped.fetch_add(1, Ordering::Relaxed);
                    }
                }
                println!(
                    "Network video frames={count} skipped={} suspended={suspended} rejected={rejected} shared={shared}",
                    skipped.load(Ordering::Relaxed)
                );
            })?;
        Ok(Self {
            worker,
            raw_pending,
            fixed_kbps: fixed_profile(opts.bitrate, opts.key_seconds, opts.dynamic),
            config,
            sharing: false,
            publisher,
            audio,
            frames,
            drops,
        })
    }
    // Final shutdown only. Switching off a stream while recording must
    // never block the file writer on network cleanup.
    pub fn finish(self) {
        drop(self.frames);
        if self.worker.join().is_err() {
            eprintln!("Network video worker failed during shutdown");
        }
        if let Ok(publisher) = Arc::try_unwrap(self.publisher)
            && !publisher.finish()
        {
            eprintln!("Network publisher did not finish within the shutdown window");
        }
    }
    pub fn backlog(&self) -> usize {
        if self.publisher.status.video_suspended() {
            0
        } else {
            self.raw_pending.load(Ordering::Relaxed)
        }
    }
    pub fn skipped(&self) -> u64 {
        self.drops.load(Ordering::Relaxed)
    }
    pub fn matches_file(&self, kbps: u32, config: Option<&CMVideoParameterSets>) -> bool {
        self.fixed_kbps == Some(kbps) && config == Some(&self.config)
    }
    pub fn shared_key(&self) -> bool {
        self.publisher.status.force_key() || !self.sharing
    }
    pub fn submit_shared(&mut self, sample: CMSampleBuffer, index: i64) {
        self.sharing = self.frames.try_send((Video::Shared(sample), index)).is_ok();
        if !self.sharing {
            self.drops.fetch_add(1, Ordering::Relaxed);
        }
    }
    pub fn submit(&mut self, buffer: &CVPixelBuffer, index: i64) {
        self.sharing = false;
        // Reserve before publication so a fast receiver cannot underflow.
        self.raw_pending.fetch_add(1, Ordering::Relaxed);
        // SAFETY: retain the pool allocation until the network encoder has consumed it.
        if let Some(frame) = unsafe { CVPixelBuffer::from_raw_borrowed(buffer.as_ptr()) }
            && self
                .frames
                .try_send((Video::Raw(frame, std::time::Instant::now()), index))
                .is_ok()
        {
            return;
        }
        self.raw_pending.fetch_sub(1, Ordering::Relaxed);
        self.drops.fetch_add(1, Ordering::Relaxed);
    }
}
pub fn set_rate(encoder: &CompressionSession, rate: u32) -> bool {
    let dict = CFDictionary::from_pairs(&[(
        &CFString::new("AverageBitRate"),
        &CFNumber::from_i64(i64::from(rate) * 1000),
    )]);
    encoder.set_properties(&dict).is_ok()
}
pub fn idr(mut bytes: &[u8]) -> bool {
    while bytes.len() >= 5 {
        let len = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
        if len == 0 || len > bytes.len() - 4 {
            return false;
        }
        if bytes[4] & 31 == 5 {
            return true;
        }
        bytes = &bytes[4 + len..];
    }
    false
}
