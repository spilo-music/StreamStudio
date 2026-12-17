//! Opaque BGRA layers shared by the preview drawable and VideoToolbox output.
use apple_cf::iosurface::IOSurface;
use objc2::{rc::Retained, runtime::ProtocolObject};
use objc2_io_surface::IOSurfaceRef;
use objc2_metal::*;
use std::ptr::NonNull;

type Texture = Retained<ProtocolObject<dyn MTLTexture>>;
type Device = Retained<ProtocolObject<dyn MTLDevice>>;
const W: usize = 384;
const H: usize = 48;
const ZERO: MTLOrigin = MTLOrigin { x: 0, y: 0, z: 0 };

fn descriptor(device: &Device, w: usize, h: usize) -> Retained<MTLTextureDescriptor> {
    // SAFETY: all callers pass nonzero sizes from a BGRA surface or a fixed bitmap.
    let d = unsafe {
        MTLTextureDescriptor::texture2DDescriptorWithPixelFormat_width_height_mipmapped(
            MTLPixelFormat::BGRA8Unorm,
            w,
            h,
            false,
        )
    };
    d.setStorageMode(if device.hasUnifiedMemory() {
        MTLStorageMode::Shared
    } else {
        MTLStorageMode::Managed
    });
    d
}
pub fn import(device: &Device, s: &IOSurface) -> Result<Texture, &'static str> {
    // SAFETY: the IOSurface stays alive through import and the Metal texture retains it.
    let source = unsafe { &*s.as_ptr().cast::<IOSurfaceRef>() };
    device
        .newTextureWithDescriptor_iosurface_plane(
            &descriptor(device, s.width(), s.height()),
            source,
            0,
        )
        .ok_or("Cannot import BGRA surface")
}
pub struct Title(Texture);
impl Title {
    pub fn new(device: &Device, pixels: &[u8]) -> Result<Self, &'static str> {
        if pixels.len() != W * H * 4 {
            return Err("Invalid title dimensions");
        }
        let texture = device
            .newTextureWithDescriptor(&descriptor(device, W, H))
            .ok_or("Cannot allocate title")?;
        let region = MTLRegion {
            origin: ZERO,
            size: MTLSize {
                width: W,
                height: H,
                depth: 1,
            },
        };
        // SAFETY: replaceRegion reads exactly H packed rows synchronously.
        unsafe {
            texture.replaceRegion_mipmapLevel_withBytes_bytesPerRow(
                region,
                0,
                NonNull::from(&pixels[0]).cast(),
                W * 4,
            )
        }
        Ok(Self(texture))
    }
}
pub fn compose(
    blit: &ProtocolObject<dyn MTLBlitCommandEncoder>,
    source: &Texture,
    output: &Texture,
    title: Option<&Title>,
) -> Result<(), &'static str> {
    let (width, height) = (output.width(), output.height());
    if source.width() != width || source.height() != height {
        return Err("Metal size mismatch");
    }
    // SAFETY: source and output have the same size, BGRA format and one mip level.
    unsafe {
        blit.copyFromTexture_sourceSlice_sourceLevel_sourceOrigin_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(source,0,0,ZERO,MTLSize{width,height,depth:1},output,0,0,ZERO)
    }
    if let Some(title) = title {
        if width < W + 32 || height < H + 32 {
            return Err("Display too small for title");
        }
        let at = MTLOrigin {
            x: 16,
            y: height - H - 16,
            z: 0,
        };
        // SAFETY: both regions are inside their respective BGRA textures.
        unsafe {
            blit.copyFromTexture_sourceSlice_sourceLevel_sourceOrigin_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(&title.0,0,0,ZERO,MTLSize{width:W,height:H,depth:1},output,0,0,at)
        }
    }
    Ok(())
}

pub struct Composite {
    device: Device,
    queue: Retained<ProtocolObject<dyn MTLCommandQueue>>,
    title: Title,
    target: IOSurface,
    pixel: apple_cf::cv::CVPixelBuffer,
    texture: Texture,
    cache: std::collections::VecDeque<(u32, Texture)>,
}
impl Composite {
    pub fn new(w: usize, h: usize, pixels: &[u8]) -> Result<Self, &'static str> {
        let device = MTLCreateSystemDefaultDevice().ok_or("Metal unavailable")?;
        let queue = device
            .newCommandQueue()
            .ok_or("Cannot create compositor queue")?;
        let target = IOSurface::create(w, h, u32::from_be_bytes(*b"BGRA"), 4)
            .ok_or("Cannot allocate composite")?;
        let texture = import(&device, &target)?;
        let pixel = apple_cf::cv::CVPixelBuffer::create_with_io_surface(&target)
            .map_err(|_| "Cannot wrap composite")?;
        let title = Title::new(&device, pixels)?;
        Ok(Self {
            device,
            queue,
            target,
            pixel,
            texture,
            title,
            cache: Default::default(),
        })
    }
    pub fn pixel(&self) -> &apple_cf::cv::CVPixelBuffer {
        &self.pixel
    }
    // VideoToolbox completes each synchronous encode before the next write.
    pub fn render(&mut self, source: &IOSurface) -> Result<&IOSurface, &'static str> {
        let id = source.id();
        let texture = if let Some((_, t)) = self.cache.iter().find(|(k, _)| id != 0 && *k == id) {
            t.clone()
        } else {
            let t = import(&self.device, source)?;
            if self.cache.len() == 8 {
                self.cache.pop_front();
            }
            self.cache.push_back((id, t.clone()));
            t
        };
        let cmd = self
            .queue
            .commandBuffer()
            .ok_or("Missing composite command")?;
        let blit = cmd
            .blitCommandEncoder()
            .ok_or("Missing composite encoder")?;
        compose(&blit, &texture, &self.texture, Some(&self.title))?;
        blit.endEncoding();
        cmd.commit();
        cmd.waitUntilCompleted();
        if cmd.status() != MTLCommandBufferStatus::Completed {
            return Err("Metal composite failed");
        }
        Ok(&self.target)
    }
}
