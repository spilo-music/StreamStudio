use apple_cf::{
    cm::CMTime,
    iosurface::{IOSurface, IOSurfaceLockOptions},
};
use avassetwriter::prelude::{FileType, Writer};
use std::path::Path;
use studio_engine::test_signal::{self, FPS, FRAMES, HEIGHT, RATE, WIDTH};
use videotoolbox::prelude::{Codec, CompressionSession, HardwareAcceleration};

pub fn write(path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let surface = IOSurface::create(WIDTH, HEIGHT, u32::from_be_bytes(*b"BGRA"), 4)
        .ok_or("Cannot allocate the calibration surface")?;
    let encoder = CompressionSession::builder(WIDTH as i32, HEIGHT as i32, Codec::H264)
        .with_hardware_acceleration(HardwareAcceleration::Required)
        .with_real_time(true)
        .with_allow_frame_reordering(false)
        .with_average_bit_rate(6_000_000)
        .with_expected_frame_rate(FPS.into())
        .with_max_keyframe_interval(FPS as i32)
        .build()?;
    let writer = Writer::create(path, FileType::Mp4)?;
    let mut tracks = None;
    for frame in 0..FRAMES {
        {
            let mut guard = surface
                .lock(IOSurfaceLockOptions::NONE)
                .map_err(|status| format!("Cannot lock calibration surface ({status})"))?;
            let stride = guard.bytes_per_row();
            // SAFETY: this private surface is locked exclusively between synchronous encodes.
            // No slice survives the lock or is shared with the encoder.
            let bytes = unsafe { guard.as_slice_mut() }.ok_or("Cannot map calibration surface")?;
            test_signal::paint(frame, bytes, stride)?;
        }
        let pts = CMTime::new(frame.into(), FPS as i32);
        let encoded = encoder.encode(&surface, pts)?;
        let sample = encoded.cm_sample_buffer().ok_or("Missing video sample")?;
        let (video, sound) = match tracks {
            Some(ids) => ids,
            None => {
                let ids = (
                    writer.add_video_input_from_sample(sample)?,
                    writer.add_audio_input_pcm(RATE.into(), 2, 16)?,
                );
                writer.start_session(pts)?;
                tracks = Some(ids);
                ids
            }
        };
        writer.append_sample(video, sample)?;
        let (offset, bytes) = test_signal::audio(frame).ok_or("Invalid audio timestamp")?;
        writer.append_audio_pcm(
            sound,
            &bytes,
            bytes.len() / 4,
            CMTime::new(offset.try_into()?, RATE as i32),
        )?;
    }
    writer.finish()?;
    if path.metadata()?.len() == 0 {
        return Err("Calibration produced an empty file".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires a hardware H.264 encoder on macOS"]
    fn encode_calibration_clip() -> Result<(), Box<dyn std::error::Error>> {
        let dir = std::env::temp_dir().join(format!(
            "StreamStudioTest-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos()
        ));
        std::fs::create_dir(&dir)?;
        let path = dir.join("Calibration.mp4");
        super::write(&path)?;
        let size = path.metadata()?.len();
        assert!(super::write(&path).is_err());
        assert_eq!(path.metadata()?.len(), size);
        println!("Calibration file {}", path.display());
        Ok(())
    }
}
