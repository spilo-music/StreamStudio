//! Optional, lossless frame cache for short, compressible, looping media.
use super::{Decoder, TimedImage};
use apple_cf::cv::{CVPixelBuffer, CVPixelBufferPool};
use objc2_core_foundation::{CFDictionary, CFRetained};
use objc2_core_video::{CVAttachmentMode, CVBuffer};
use std::time::{Duration, Instant};

const LZ4_RAW: u32 = 0x101;
const MAX_BYTES: usize = 16 * 1024 * 1024;

#[link(name = "compression")]
unsafe extern "C" {
    fn compression_encode_buffer(
        dst: *mut u8,
        capacity: usize,
        src: *const u8,
        size: usize,
        scratch: *mut u8,
        algorithm: u32,
    ) -> usize;
    fn compression_decode_buffer(
        dst: *mut u8,
        capacity: usize,
        src: *const u8,
        size: usize,
        scratch: *mut u8,
        algorithm: u32,
    ) -> usize;
}

struct Frame {
    pts: f64,
    planes: [Box<[u8]>; 2],
    metadata: Option<CFRetained<CFDictionary>>,
}

pub(super) struct Cache {
    pool: CVPixelBufferPool,
    frames: Vec<Frame>,
    index: usize,
    cycle: u64,
    duration: f64,
    width: usize,
}

fn cv(frame: &CVPixelBuffer) -> &CVBuffer {
    // SAFETY: CVPixelBuffer is a CVBuffer subtype retained by frame.
    unsafe { &*frame.as_ptr().cast() }
}

impl Cache {
    // Abort on a size, layout or startup budget miss. The caller rewinds
    // the reader in that case and uses normal streaming decode.
    pub(super) fn build(decoder: &mut Decoder) -> Option<Self> {
        let start = Instant::now();
        let mut frames = Vec::new();
        let mut remaining = MAX_BYTES;
        let mut scratch = vec![0u8; 256 * 1024];
        let mut size = None;
        loop {
            let (pts, frame) = objc2::rc::autoreleasepool(|_| decoder.next()).ok()?;
            if decoder.epoch > 0. {
                break;
            }
            let dimensions = (frame.width(), frame.height());
            if start.elapsed() > Duration::from_secs(2)
                || frames.len() >= 180
                || *size.get_or_insert(dimensions) != dimensions
                || dimensions.0 > 1920
                || dimensions.1 > 1080
                || !dimensions.1.is_multiple_of(2)
                || !dimensions.0.is_multiple_of(2)
                || frame.pixel_format() != u32::from_be_bytes(*b"420v")
                || frame.plane_count() != 2
            {
                return None;
            }
            let lock = frame.lock_read_only().ok()?;
            let mut compress = |plane| {
                // Only tightly packed NV12 planes are eligible. Never read row padding.
                if lock.bytes_per_row_of_plane(plane) != dimensions.0
                    || lock.height_of_plane(plane) != dimensions.1 >> plane
                {
                    return None;
                }
                // SAFETY: lock owns read access to this plane for the entire call.
                let bytes = unsafe { lock.plane_data(plane) }?;
                // SAFETY: input and output are disjoint, with their actual capacities.
                let len = unsafe {
                    compression_encode_buffer(
                        scratch.as_mut_ptr(),
                        scratch.len(),
                        bytes.as_ptr(),
                        bytes.len(),
                        std::ptr::null_mut(),
                        LZ4_RAW,
                    )
                };
                if len == 0 {
                    return None;
                }
                remaining = remaining.checked_sub(len)?;
                Some(Box::from(&scratch[..len]))
            };
            frames.push(Frame {
                pts,
                planes: [compress(0)?, compress(1)?],
                metadata: cv(&frame).attachments(CVAttachmentMode::ShouldPropagate),
            });
        }
        let (width, height) = size?;
        let pool =
            CVPixelBufferPool::create(width, height, u32::from_be_bytes(*b"420v"), 16).ok()?;
        let check = pool.create_pixel_buffer().ok()?;
        if check.plane_count() != 2
            || (0..2).any(|p| {
                check.bytes_per_row_of_plane(p) != width || check.height_of_plane(p) != height >> p
            })
        {
            return None;
        }
        println!(
            "Movie cache frames={} bytes={}",
            frames.len(),
            MAX_BYTES - remaining
        );
        Some(Self {
            pool,
            frames,
            index: 0,
            cycle: 0,
            duration: decoder.duration,
            width,
        })
    }

    pub(super) fn next(&mut self) -> Option<TimedImage> {
        let frame = &self.frames[self.index];
        let target = self.pool.create_pixel_buffer().ok()?;
        {
            let mut lock = target.lock_read_write().ok()?;
            for (p, bytes) in frame.planes.iter().enumerate() {
                if lock.bytes_per_row_of_plane(p) != self.width {
                    return None;
                }
                let size = self.width.checked_mul(lock.height_of_plane(p))?;
                let dst = lock.base_address_of_plane_mut(p)?;
                // SAFETY: target is exclusively owned and locked. Each plane
                // has exactly size writable bytes and the source is immutable.
                let written = unsafe {
                    compression_decode_buffer(
                        dst,
                        size,
                        bytes.as_ptr(),
                        bytes.len(),
                        std::ptr::null_mut(),
                        LZ4_RAW,
                    )
                };
                if written != size {
                    return None;
                }
            }
        }
        cv(&target).remove_all_attachments();
        if let Some(metadata) = &frame.metadata {
            // SAFETY: metadata was copied from this decoded frame by Core Video.
            unsafe { cv(&target).set_attachments(metadata, CVAttachmentMode::ShouldPropagate) };
        }
        let pts = self.cycle as f64 * self.duration + frame.pts;
        self.index += 1;
        if self.index == self.frames.len() {
            self.index = 0;
            self.cycle += 1;
        }
        Some((pts, target))
    }
}

#[test]
#[ignore = "Requires AVFoundation and hardware H.264"]
fn lossless_replay_preserves_both_planes_and_timestamps() -> Result<(), Box<dyn std::error::Error>>
{
    let path = std::env::temp_dir().join(format!("LoopVideo-{}.mp4", std::process::id()));
    crate::calibration::write(&path)?;
    objc2::rc::autoreleasepool(|_| -> Result<(), String> {
        let open = || Decoder::open(path.to_str().unwrap()).map(|pair| pair.0);
        let mut cache = Cache::build(&mut open()?).ok_or("Fixture did not fit cache")?;
        assert_eq!(cache.frames.len(), 120);
        let mut reference = open()?;
        for _ in 0..121 {
            objc2::rc::autoreleasepool(|_| -> Result<(), String> {
                let (t, original) = reference.next()?;
                let (s, restored) = cache.next().ok_or("Missing cached image")?;
                assert!((s - t).abs() < 1e-8);
                let a = original
                    .lock_read_only()
                    .map_err(|_| "Cannot lock original")?;
                let b = restored
                    .lock_read_only()
                    .map_err(|_| "Cannot lock restored")?;
                for plane in 0..2 {
                    // SAFETY: both NV12 images remain read locked for this comparison.
                    unsafe {
                        let bytes = a.plane_data(plane).ok_or("Missing plane")?;
                        assert!(Some(bytes) == b.plane_data(plane));
                    }
                }
                Ok(())
            })?;
        }
        Ok(())
    })?;
    std::fs::remove_file(path)?;
    Ok(())
}
