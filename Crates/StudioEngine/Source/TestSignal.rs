//! Two seconds of moving color bars with synchronized white flashes and 1 kHz pips.
use super::MediaClock;

pub const WIDTH: usize = 1920;
pub const HEIGHT: usize = 1080;
pub const FPS: u32 = 60;
pub const RATE: u32 = 48000;
pub const FRAMES: u32 = FPS * 2;
const CLOCK: MediaClock = MediaClock {
    numerator: FPS,
    denominator: 1,
    rate: RATE,
};
const BARS: [[u8; 4]; 8] = [
    [190, 190, 190, 255],
    [0, 190, 190, 255],
    [190, 190, 0, 255],
    [0, 190, 0, 255],
    [190, 0, 190, 255],
    [0, 0, 190, 255],
    [190, 0, 0, 255],
    [16, 16, 16, 255],
];

/// Writes a BGRA image into a strided surface without touching row padding.
pub fn paint(frame: u32, data: &mut [u8], stride: usize) -> Result<(), &'static str> {
    if frame >= FRAMES || stride < WIDTH * 4 || data.len() / stride < HEIGHT {
        return Err("Invalid test surface");
    }
    let phase = (frame % FPS) as usize;
    let (first, rest) = data.split_at_mut(stride);
    let line = &mut first[..WIDTH * 4];
    for (band, color) in line
        .as_chunks_mut::<{ WIDTH * 4 / BARS.len() }>()
        .0
        .iter_mut()
        .zip(BARS)
    {
        for pixel in band.as_chunks_mut::<4>().0 {
            *pixel = color;
        }
    }
    let marker = phase * WIDTH / FPS as usize;
    line[marker * 4..(marker + 12) * 4].fill(255);
    for row in rest.chunks_exact_mut(stride).take(HEIGHT - 1) {
        row[..line.len()].copy_from_slice(line);
    }
    if phase == FPS as usize / 2 {
        for row in data.chunks_exact_mut(stride).take(HEIGHT / 4) {
            row[..WIDTH * 4].fill(255);
        }
    }
    Ok(())
}

/// Returns the start sample and interleaved stereo PCM16 bytes for one frame.
pub fn audio(frame: u32) -> Option<(u64, Vec<u8>)> {
    if frame >= FRAMES {
        return None;
    }
    let start = CLOCK.sample_at(frame.into())?;
    let end = CLOCK.sample_at(u64::from(frame) + 1)?;
    let mut pcm = Vec::with_capacity((end - start) as usize * 4);
    for n in start..end {
        let phase = (n % u64::from(RATE)) as u32;
        let x = if (RATE / 2..RATE / 2 + RATE / 20).contains(&phase) {
            (4096.0 * (std::f64::consts::TAU * f64::from(phase % 48) / 48.0).sin()) as i16
        } else {
            0
        };
        pcm.extend_from_slice(&x.to_le_bytes());
        pcm.extend_from_slice(&x.to_le_bytes());
    }
    Some((start, pcm))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stereo_pips_match_flash_boundaries() {
        let mut count = 0;
        for i in 0..FRAMES {
            let (start, bytes) = audio(i).unwrap();
            assert_eq!(start, count);
            assert_eq!(bytes.iter().any(|b| *b != 0), (30..33).contains(&(i % FPS)));
            count += (bytes.len() / 4) as u64;
        }
        assert_eq!(count, 96000);
        assert!(audio(FRAMES).is_none());
    }
    #[test]
    fn flash_preserves_padding_and_ends_after_one_frame() {
        let stride = WIDTH * 4 + 32;
        let mut data = vec![7; stride * HEIGHT];
        paint(30, &mut data, stride).unwrap();
        assert_eq!(data[0], 255);
        assert_eq!(data[WIDTH * 4], 7);
        paint(31, &mut data, stride).unwrap();
        assert_eq!(data[0], 190);
        assert!(paint(0, &mut data, 0).is_err());
    }
}
