//! Native macOS capture, rendering, audio and encoding. No desktop runtime required.
#![cfg(target_os = "macos")]
use studio_engine::video_profile;

pub(crate) trait FrameTime {
    fn time(self, index: i64) -> apple_cf::cm::CMTime;
}
impl FrameTime for video_profile::Rate {
    fn time(self, index: i64) -> apple_cf::cm::CMTime {
        let (value, scale) = self.timestamp(index);
        apple_cf::cm::CMTime::new(value, scale)
    }
}

#[path = "Aac.rs"]
mod aac;
#[path = "Calibration.rs"]
pub mod calibration;
#[path = "ScreenCapture.rs"]
pub mod capture;
#[path = "ColorEffects.rs"]
mod color_effects;
#[path = "MetalCompositor.rs"]
mod compositor;
#[path = "LiveRecorder.rs"]
pub mod live_recorder;
#[path = "MetalPreview.rs"]
pub mod metal_preview;
#[path = "MovieAudio.rs"]
mod movie_audio;
#[path = "NetworkOutput.rs"]
pub mod network_output;
#[path = "SceneRenderer.rs"]
pub mod scene_renderer;
#[path = "FrameTimings.rs"]
mod timings;
#[path = "VideoSources.rs"]
pub mod video_sources;

#[path = "SessionControl.rs"]
pub mod session_control;

#[path = "ProfileFiles.rs"]
pub mod profile_files;

#[path = "Recovery.rs"]
pub mod recovery;
