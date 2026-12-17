use apple_cf::cf::{CFDictionary, CFNumber, CFString};
use std::sync::{Arc, atomic::Ordering};
use studio_engine::publish::{Publisher, Status, Target};
use videotoolbox::prelude::CompressionSession;

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub url: String,
    pub key: String,
    pub bitrate: u32,
    pub audio: u32,
    pub dynamic: bool,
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
pub struct Broadcast {
    pub publisher: Publisher,
    pub audio: crate::aac::Encoder,
    rate: u32,
}
impl Broadcast {
    pub fn start(
        opts: Options,
        status: Arc<Status>,
        sets: &[Vec<u8>],
        width: i32,
    ) -> Result<Self, &'static str> {
        let target = opts.target()?;
        let sps = sets
            .iter()
            .find(|s| s.len() >= 4 && s[0] & 31 == 7)
            .ok_or("Missing SPS")?;
        let pps = sets
            .iter()
            .find(|s| !s.is_empty() && s[0] & 31 == 8)
            .ok_or("Missing PPS")?;
        if width != 4 {
            return Err("Unsupported AVCC header size");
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
        let publisher =
            Publisher::start(target, headers, status).map_err(|_| "Publisher unavailable")?;
        Ok(Self {
            publisher,
            audio,
            rate: 0,
        })
    }
    pub fn prepare(&mut self, encoder: &CompressionSession) -> bool {
        let status = &self.publisher.status;
        let rate = status.rate.load(Ordering::Acquire);
        if rate != self.rate {
            if set_rate(encoder, rate) {
                self.rate = rate
            } else {
                if self.rate == 0 {
                    status.fail();
                } else {
                    status.rate.store(self.rate, Ordering::Release)
                }
            }
        }
        status.force_key()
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
