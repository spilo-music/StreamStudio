//! AudioToolbox AAC-LC for the network output. The MP4 writer keeps its own audio input.
use std::ffi::c_void;
use studio_engine::publish::Publisher;
type Handle = *mut c_void;
#[repr(C)]
#[derive(Default)]
struct Format {
    rate: f64,
    id: u32,
    flags: u32,
    packet: u32,
    frames: u32,
    frame: u32,
    channels: u32,
    bits: u32,
    reserved: u32,
}
#[repr(C)]
struct Buffer {
    channels: u32,
    size: u32,
    data: Handle,
}
#[repr(C)]
struct List {
    count: u32,
    buffer: Buffer,
}
#[repr(C)]
#[derive(Default)]
struct Packet {
    offset: i64,
    frames: u32,
    size: u32,
}
type Pull = unsafe extern "C" fn(Handle, *mut u32, *mut List, *mut *mut Packet, Handle) -> i32;
#[link(name = "AudioToolbox", kind = "framework")]
unsafe extern "C" {
    fn AudioConverterNew(from: *const Format, to: *const Format, out: *mut Handle) -> i32;
    fn AudioConverterDispose(handle: Handle) -> i32;
    fn AudioConverterSetProperty(handle: Handle, id: u32, len: u32, value: *const u32) -> i32;
    fn AudioConverterFillComplexBuffer(
        handle: Handle,
        callback: Pull,
        context: Handle,
        packets: *mut u32,
        out: *mut List,
        desc: *mut Packet,
    ) -> i32;
}
struct Input {
    pcm: [u8; 4096],
    cursor: usize,
}
const EMPTY: i32 = 0x456d7074;
unsafe extern "C" fn pull(
    _: Handle,
    count: *mut u32,
    list: *mut List,
    _: *mut *mut Packet,
    context: Handle,
) -> i32 {
    // SAFETY: AudioConverter invokes this synchronously with a one-buffer interleaved format.
    unsafe {
        let input = &mut *context.cast::<Input>();
        let frames = (*count as usize).min((4096 - input.cursor) / 4);
        *count = frames as u32;
        if frames == 0 {
            return EMPTY;
        }
        *list = List {
            count: 1,
            buffer: Buffer {
                channels: 2,
                size: (frames * 4) as u32,
                data: input.pcm.as_mut_ptr().add(input.cursor).cast(),
            },
        };
        input.cursor += frames * 4;
    }
    0
}
pub struct Encoder {
    handle: Handle,
    input: Box<Input>,
    pending: Vec<u8>,
    samples: i64,
}
impl Encoder {
    pub fn new(kbps: u32) -> Result<Self, &'static str> {
        let from = Format {
            rate: 48000.,
            id: u32::from_be_bytes(*b"lpcm"),
            flags: 12,
            packet: 4,
            frames: 1,
            frame: 4,
            channels: 2,
            bits: 16,
            reserved: 0,
        };
        let to = Format {
            rate: 48000.,
            id: u32::from_be_bytes(*b"aac "),
            flags: 2,
            channels: 2,
            frames: 1024,
            ..Default::default()
        };
        let mut handle = std::ptr::null_mut();
        // SAFETY: formats match AudioStreamBasicDescription, the converter is owned until Drop.
        if unsafe { AudioConverterNew(&from, &to, &mut handle) } != 0 {
            return Err("AAC unavailable");
        }
        let enc = Self {
            handle,
            input: Box::new(Input {
                pcm: [0; 4096],
                cursor: 0,
            }),
            pending: Vec::with_capacity(8192),
            samples: 0,
        };
        let rate = kbps.clamp(64, 320) * 1000;
        // SAFETY: kAudioConverterEncodeBitRate is a UInt32.
        if unsafe { AudioConverterSetProperty(handle, u32::from_be_bytes(*b"brat"), 4, &rate) } != 0
        {
            return Err("Unsupported AAC bitrate");
        }
        Ok(enc)
    }
    pub fn set_origin(&mut self, ticks: i64) {
        self.samples = ticks;
    }
    pub fn push(&mut self, pcm: &[u8], publisher: &Publisher) -> Result<(), &'static str> {
        self.pending.extend_from_slice(pcm);
        while self.pending.len() >= 4096 {
            self.input.pcm.copy_from_slice(&self.pending[..4096]);
            self.pending.drain(..4096);
            self.input.cursor = 0;
            let mut bytes = [0u8; 8192];
            let mut out = List {
                count: 1,
                buffer: Buffer {
                    channels: 2,
                    size: 8192,
                    data: bytes.as_mut_ptr().cast(),
                },
            };
            let mut packets = 1;
            let mut desc = Packet::default();
            // SAFETY: input and destination remain alive for the synchronous converter call.
            let code = unsafe {
                AudioConverterFillComplexBuffer(
                    self.handle,
                    pull,
                    (&mut *self.input as *mut Input).cast(),
                    &mut packets,
                    &mut out,
                    &mut desc,
                )
            };
            if code != 0 && code != EMPTY {
                return Err("AAC encoding failed");
            }
            if self.input.cursor != 4096 {
                return Err("Incomplete AAC input");
            }
            if packets == 1 && desc.size != 0 {
                let offset = desc.offset as usize;
                let data = bytes
                    .get(offset..offset.saturating_add(desc.size as usize))
                    .ok_or("Invalid AAC packet")?;
                publisher.send(self.samples, false, false, data);
                self.samples += 1024;
            }
        }
        Ok(())
    }
}
impl Drop for Encoder {
    fn drop(&mut self) {
        // SAFETY: unique live converter created by AudioConverterNew.
        unsafe {
            AudioConverterDispose(self.handle);
        }
    }
}
