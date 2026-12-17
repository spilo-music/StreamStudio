use crate::compositor::{self, Title};
use apple_cf::cv::CVPixelBuffer;
use block2::RcBlock;
use core::{cell::RefCell, ptr::NonNull};
use objc2::{MainThreadMarker, rc::Retained, runtime::ProtocolObject};
use objc2_app_kit::NSView;
use objc2_foundation::{NSPoint, NSRect, NSSize};
use objc2_metal::*;
use objc2_quartz_core::{CAMetalDrawable, CAMetalLayer, CATransaction};
use std::sync::{
    Arc,
    atomic::{AtomicU8, AtomicU32, Ordering},
};

thread_local! {
    static PREVIEW: RefCell<Option<Preview>> = const { RefCell::new(None) };
}

#[derive(serde::Deserialize, Clone, Copy)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    viewport: f64,
    viewport_height: f64,
    #[serde(default)]
    fill: bool,
}

impl Bounds {
    fn fit(self, parent: NSSize, flipped: bool, aspect: f64) -> Option<NSRect> {
        let scale = parent.width / self.viewport;
        if ![scale, self.viewport_height, self.width, self.height, aspect]
            .iter()
            .all(|n| n.is_finite() && *n > 0.0)
            || self.x < 0.0
            || self.y < 0.0
            || !self.x.is_finite()
            || !self.y.is_finite()
            || self.x + self.width > self.viewport + 1.0
            || self.y + self.height > self.viewport_height + 1.0
            || self.viewport_height * scale > parent.height + 1.0
        {
            return None;
        }
        let w = if self.fill {
            self.width
        } else {
            self.width.min(self.height * aspect)
        } * scale;
        let h = if self.fill {
            self.height * scale
        } else {
            w / aspect
        };
        let x = (self.x + self.width / 2.0) * scale - w / 2.0;
        // AppKit can include the title bar in the parent. WebView content is bottom aligned.
        let inset = parent.height - self.viewport_height * scale;
        let y = inset + (self.y + self.height / 2.0) * scale - h / 2.0;
        Some(NSRect::new(
            NSPoint::new(x, if flipped { y } else { parent.height - y - h }),
            NSSize::new(w, h),
        ))
    }
}

// Keep the full-resolution Metal drawable. Clip only its presentation in the preview panel.
fn content_frame(size: NSSize, aspect: f64, fill: bool) -> NSRect {
    if !fill {
        return NSRect::new(NSPoint::new(0., 0.), size);
    }
    let width = size.width.max(size.height * aspect);
    let height = width / aspect;
    NSRect::new(
        NSPoint::new((size.width - width) / 2., (size.height - height) / 2.),
        NSSize::new(width, height),
    )
}

struct Preview {
    content: Retained<NSView>,
    title: Option<Title>,
    view: Retained<NSView>,
    layer: Retained<CAMetalLayer>,
    device: Retained<ProtocolObject<dyn MTLDevice>>,
    queue: Retained<ProtocolObject<dyn MTLCommandQueue>>,
    textures: std::collections::VecDeque<(u32, Retained<ProtocolObject<dyn MTLTexture>>)>,
    imports: u32,
    hits: u32,
    size: (usize, usize),
    status: Arc<AtomicU8>,
    presented: Arc<AtomicU32>,
}

const READY: u8 = 0;
const PENDING: u8 = 1;
const FAILED: u8 = 2;

impl Preview {
    fn new(
        parent: &NSView,
        mtm: MainThreadMarker,
        pixels: Option<&[u8]>,
    ) -> Result<Self, &'static str> {
        let device = MTLCreateSystemDefaultDevice().ok_or("Metal unavailable")?;
        let title = pixels.map(|p| Title::new(&device, p)).transpose()?;
        let queue = device.newCommandQueue().ok_or("No Metal command queue")?;
        let layer = CAMetalLayer::new();
        layer.setDevice(Some(&device));
        layer.setPixelFormat(MTLPixelFormat::BGRA8Unorm);
        layer.setFramebufferOnly(false);
        let view = NSView::new(mtm);
        view.setClipsToBounds(true);
        let content = NSView::new(mtm);
        content.setLayer(Some(&layer));
        content.setWantsLayer(true);
        view.addSubview(&content);
        view.setHidden(true);
        parent.addSubview(&view);
        Ok(Self {
            title,
            content,
            view,
            layer,
            device,
            queue,
            textures: std::collections::VecDeque::with_capacity(8),
            imports: 0,
            hits: 0,
            size: (0, 0),
            status: Arc::default(),
            presented: Arc::default(),
        })
    }

    fn display(
        &mut self,
        parent: &NSView,
        bounds: Bounds,
        buffer: Option<CVPixelBuffer>,
    ) -> Result<bool, &'static str> {
        if self.status.load(Ordering::Acquire) == FAILED {
            return Err("Metal command failed");
        }
        if let Some(ref b) = buffer {
            self.size = (b.width(), b.height())
        }
        let (width, height) = self.size;
        if width == 0 || height == 0 {
            return Ok(false);
        }
        let Some(rect) = bounds.fit(
            parent.bounds().size,
            parent.isFlipped(),
            width as f64 / height as f64,
        ) else {
            self.view.setHidden(true);
            return Ok(false);
        };
        let pixels = NSSize::new(width as f64, height as f64);
        let content = content_frame(rect.size, width as f64 / height as f64, bounds.fill);
        if self.view.frame() != rect
            || self.content.frame() != content
            || self.layer.drawableSize() != pixels
            || self.view.isHidden()
        {
            CATransaction::begin();
            CATransaction::setDisableActions(true);
            if self.view.frame() != rect {
                self.view.setFrame(rect)
            }
            if self.content.frame() != content {
                self.content.setFrame(content)
            }
            if self.layer.drawableSize() != pixels {
                self.layer.setDrawableSize(pixels);
            }
            self.view.setHidden(false);
            CATransaction::commit();
        }
        let Some(buffer) = buffer else {
            return Ok(false);
        };
        if buffer.pixel_format() != u32::from_be_bytes(*b"BGRA") {
            return Err("Expected BGRA");
        }
        let surface = buffer.io_surface().ok_or("Frame has no IOSurface")?;
        let id = surface.id();
        let texture = if let Some((_, cached)) =
            self.textures.iter().find(|(key, _)| *key == id && id != 0)
        {
            self.hits += 1;
            cached.clone()
        } else {
            let texture = compositor::import(&self.device, &surface)?;
            // The texture retains its IOSurface, keeping the surface ID unique until eviction.
            self.imports += 1;
            if self.textures.len() == 8 {
                self.textures.pop_front();
            }
            self.textures.push_back((id, texture.clone()));
            texture
        };
        let drawable = self.layer.nextDrawable().ok_or("No Metal drawable")?;
        let output = drawable.texture();
        if (output.width(), output.height()) != (width, height) {
            return Err("Metal size mismatch");
        }
        let cmd = self
            .queue
            .commandBuffer()
            .ok_or("Metal buffer unavailable")?;
        let blit = cmd.blitCommandEncoder().ok_or("Metal blit unavailable")?;
        compositor::compose(&blit, &texture, &output, self.title.as_ref())?;
        blit.endEncoding();
        let presented = self.presented.clone();
        let on_present = RcBlock::new(move |item: NonNull<ProtocolObject<dyn MTLDrawable>>| {
            // SAFETY: Metal keeps the drawable alive for the callback. A zero timestamp means a skipped presentation.
            if unsafe { item.as_ref() }.presentedTime() > 0.0 {
                presented.fetch_add(1, Ordering::Relaxed);
            }
        });
        // SAFETY: Metal copies this block and its only captured state is an atomic counter.
        unsafe { drawable.addPresentedHandler(RcBlock::as_ptr(&on_present)) };
        cmd.presentDrawable(ProtocolObject::from_ref(&*drawable));
        let status = self.status.clone();
        let completion = RcBlock::new(
            move |command: NonNull<ProtocolObject<dyn MTLCommandBuffer>>| {
                let _retained_until_complete = &buffer;
                // SAFETY: Metal supplies a valid command buffer for the duration of this callback.
                let command = unsafe { command.as_ref() };
                let ok = command.status() == MTLCommandBufferStatus::Completed;
                if ok && crate::timings::enabled() && command.GPUStartTime() > 0. {
                    crate::timings::Stage::PreviewGpu
                        .seconds(command.GPUEndTime() - command.GPUStartTime());
                }
                status.store(if ok { READY } else { FAILED }, Ordering::Release);
            },
        );
        self.status.store(PENDING, Ordering::Release);
        // SAFETY: Metal copies the block. It captures only the retained buffer and atomic state.
        unsafe { cmd.addCompletedHandler(RcBlock::as_ptr(&completion)) };
        cmd.commit();
        Ok(true)
    }
}

pub fn render(
    window: &tauri::WebviewWindow,
    bounds: Bounds,
    pixels: Option<&[u8]>,
    frame: impl FnOnce() -> Option<CVPixelBuffer>,
) -> Result<bool, &'static str> {
    let mtm = MainThreadMarker::new().ok_or("Metal requires AppKit main thread")?;
    let ptr = window.ns_view().map_err(|_| "No native view")?;
    // SAFETY: Tauri owns this live AppKit view on the main thread for the call.
    let parent = unsafe { &*ptr.cast::<NSView>() };
    if !parent.window().is_some_and(|host| {
        host.occlusionState()
            .contains(objc2_app_kit::NSWindowOcclusionState::Visible)
    }) {
        return Ok(false);
    }
    PREVIEW.with_borrow_mut(|slot| {
        if slot.is_none() {
            *slot = Some(Preview::new(parent, mtm, pixels)?)
        }
        let preview = slot.as_mut().ok_or("Missing Metal layer")?;
        if preview.status.load(Ordering::Acquire) == PENDING {
            return Ok(false);
        }
        preview.display(parent, bounds, frame())
    })
}

pub fn clear() -> u32 {
    PREVIEW.with_borrow_mut(|slot| {
        let Some(preview) = slot.take() else { return 0 };
        if cfg!(debug_assertions) {
            println!(
                "Metal texture cache: {} imports, {} hits",
                preview.imports, preview.hits
            );
        }
        preview.view.removeFromSuperview();
        preview.presented.load(Ordering::Relaxed)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn letterboxes_portrait_video_and_rejects_offscreen_bounds() {
        let rect = Bounds {
            x: 0.,
            y: 0.,
            width: 200.,
            height: 100.,
            viewport: 200.,
            viewport_height: 120.,
            fill: false,
        };
        let size = NSSize::new(200., 120.);
        let fit = rect.fit(size, true, 0.5).unwrap();
        assert_eq!(
            (fit.origin.x, fit.origin.y, fit.size.width, fit.size.height),
            (75., 0., 50., 100.)
        );
        assert!(Bounds { y: 40., ..rect }.fit(size, true, 1.).is_none());
        assert!(
            Bounds {
                width: f64::NAN,
                ..rect
            }
            .fit(size, true, 1.)
            .is_none()
        );
    }
    #[test]
    fn fits_in_scaled_and_flipped_views() {
        let bounds = Bounds {
            x: 20.,
            y: 10.,
            width: 100.,
            height: 100.,
            viewport: 200.,
            viewport_height: 150.,
            fill: false,
        };
        let size = NSSize::new(400., 300.);
        let titled = NSSize::new(400., 332.);
        assert_eq!(bounds.fit(titled, true, 2.).unwrap().origin.y, 102.);
        assert_eq!(bounds.fit(titled, false, 2.).unwrap().origin.y, 130.);
        let frame = bounds.fit(size, true, 2.).unwrap();
        assert_eq!(
            (
                frame.origin.x,
                frame.origin.y,
                frame.size.width,
                frame.size.height
            ),
            (40., 70., 200., 100.)
        );
        assert_eq!(bounds.fit(size, false, 2.).unwrap().origin.y, 130.);
        assert!(
            Bounds {
                viewport: 0.,
                ..bounds
            }
            .fit(size, false, 1.)
            .is_none()
        );
    }
}

#[test]
fn fill_crops_the_center_without_stretching_the_frame() {
    let size = NSSize::new(100., 100.);
    let wide = content_frame(size, 2., true);
    assert_eq!(
        (wide.origin.x, wide.size.width, wide.size.height),
        (-50., 200., 100.)
    );
    let portrait = content_frame(size, 0.5, true);
    assert_eq!(
        (portrait.origin.y, portrait.size.width, portrait.size.height),
        (-50., 100., 200.)
    );
    assert_eq!(content_frame(size, 2., false).size, size);
}
