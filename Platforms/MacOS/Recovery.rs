//! AVAssetWriter writes each media block before its index. Only copy indexed data.
use std::{
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    os::unix::fs::OpenOptionsExt,
    path::{Path, PathBuf},
};

pub struct Pending {
    path: PathBuf,
    _lock: File,
}
impl Pending {
    pub fn begin(movie: &Path) -> io::Result<Self> {
        let path = movie.with_extension("mp4.pending");
        let file = File::options()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)?;
        file.try_lock()?;
        Ok(Self { path, _lock: file })
    }
    pub fn complete(self) {
        let _ = fs::remove_file(self.path);
    }
}

fn indexed_end(input: &mut (impl Read + Seek)) -> io::Result<u64> {
    let length = input.seek(SeekFrom::End(0))?;
    let (mut pos, mut end, mut media) = (0, 0, false);
    while length - pos >= 8 {
        input.seek(SeekFrom::Start(pos))?;
        let mut h = [0; 8];
        input.read_exact(&mut h)?;
        let mut size = u32::from_be_bytes(h[..4].try_into().unwrap()) as u64;
        if size == 1 {
            if length - pos < 16 {
                break;
            }
            let mut large = [0; 8];
            input.read_exact(&mut large)?;
            size = u64::from_be_bytes(large);
            if size < 16 {
                break;
            }
        }
        if size < 8 || size > length - pos {
            break;
        }
        let kind = &h[4..];
        if pos == 0 && kind != b"ftyp" {
            break;
        }
        match kind {
            b"mdat" => media = true,
            b"moov" if media && end == 0 => {
                end = pos + size;
                media = false
            }
            b"moof" if media && end != 0 => {
                end = pos + size;
                media = false
            }
            b"wide" | b"free" | b"ftyp" | b"skip" => {}
            _ => break,
        }
        pos += size;
    }
    Ok(end)
}

type CopyFragment = fn(io::Take<File>, &mut File) -> io::Result<u64>;

fn restore(movie: &Path, destination: &Path, copy: CopyFragment) -> io::Result<()> {
    let mut source = File::open(movie)?;
    let end = indexed_end(&mut source)?;
    if end == 0 {
        return Err(io::Error::other("No completed MP4 fragment"));
    }
    source.rewind()?;
    let mut output = File::options()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(destination)?;
    let result = copy(source.take(end), &mut output).and_then(|len| {
        if len != end {
            return Err(io::Error::other("Incomplete copy"));
        }
        output.sync_all()
    });
    if result.is_err() {
        let _ = fs::remove_file(destination);
    }
    result
}

#[derive(Default, serde::Serialize)]
pub struct Report {
    pub pending: u32,
    pub restored: u32,
    pub incomplete: u32,
    pub storage_full: bool,
}

pub fn recover(folder: &Path, inspect_only: bool) -> io::Result<Report> {
    recover_with(folder, inspect_only, |mut input, output| {
        io::copy(&mut input, output)
    })
}

fn recover_with(folder: &Path, inspect_only: bool, copy: CopyFragment) -> io::Result<Report> {
    let mut report = Report::default();
    if !folder.try_exists()? {
        return Ok(report);
    }
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let path = entry.path();
        let Some(stem) = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_suffix(".mp4.pending"))
        else {
            continue;
        };
        if !entry.file_type()?.is_file()
            || !stem
                .strip_prefix("StreamStudio-")
                .is_some_and(|s| s.parse::<u64>().is_ok())
        {
            continue;
        }
        let lock = File::options().write(true).open(&path)?;
        if lock.try_lock().is_err() {
            continue;
        }
        let movie = path.with_extension("");
        if !movie.symlink_metadata().is_ok_and(|m| m.is_file()) {
            continue;
        }
        report.pending += 1;
        if inspect_only {
            continue;
        }
        let target = folder.join(format!("{stem}.recovered.mp4"));
        match restore(&movie, &target, copy) {
            Ok(()) => {
                report.restored += 1;
                fs::remove_file(&path)?;
            }
            Err(error) => {
                report.incomplete += 1;
                report.storage_full |= matches!(
                    error.kind(),
                    io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded
                );
            }
        }
    }
    Ok(report)
}

#[test]
fn stops_at_last_index_before_partial_media() {
    let mut data = Vec::new();
    for kind in [b"ftyp", b"mdat", b"moov", b"mdat", b"moof", b"mdat"] {
        data.extend(8u32.to_be_bytes());
        data.extend(kind);
    }
    for (len, end) in [(7, 0), (23, 0), (24, 24), (39, 24), (48, 40)] {
        assert_eq!(
            indexed_end(&mut io::Cursor::new(&data[..len])).unwrap(),
            end
        );
    }
}
#[test]
fn active_and_existing_files_are_never_overwritten() {
    let dir = std::env::temp_dir().join(format!("StudioRecovery-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let movie = dir.join("StreamStudio-1.mp4");
    let pending = Pending::begin(&movie).unwrap();
    fs::write(&movie, b"broken").unwrap();
    assert_eq!(recover(&dir, false).unwrap().incomplete, 0);
    assert_eq!(recover(&dir, true).unwrap().pending, 0);
    drop(pending);
    assert_eq!(recover(&dir, true).unwrap().pending, 1);
    assert_eq!(recover(&dir, false).unwrap().incomplete, 1);
    let output = movie.with_extension("recovered.mp4");
    fs::write(&output, b"existing").unwrap();
    fs::write(&movie, b"\0\0\0\x08ftyp\0\0\0\x08mdat\0\0\0\x08moov").unwrap();
    assert_eq!(recover(&dir, false).unwrap().incomplete, 1);
    assert_eq!(fs::read(output).unwrap(), b"existing");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn full_disk_discards_partial_copy_and_allows_retry() {
    use std::io::Write;

    let dir = std::env::temp_dir().join(format!("StudioFull-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let movie = dir.join("StreamStudio-1.mp4");
    let output = movie.with_extension("recovered.mp4");
    let data = b"\0\0\0\x08ftyp\0\0\0\x08mdat\0\0\0\x08moov";
    fs::write(&movie, data).unwrap();
    drop(Pending::begin(&movie).unwrap());

    let report = recover_with(&dir, false, |_, file| {
        file.write_all(b"partial")?;
        Err(io::ErrorKind::StorageFull.into())
    })
    .unwrap();
    assert!(report.storage_full);
    assert_eq!(
        (report.pending, report.incomplete, report.restored),
        (1, 1, 0)
    );
    assert!(!output.try_exists().unwrap());
    assert_eq!(fs::read(&movie).unwrap(), data);
    let retry = recover(&dir, false).unwrap();
    assert!(!retry.storage_full);
    assert_eq!(retry.restored, 1);
    assert_eq!(fs::read(output).unwrap(), data);
    assert_eq!(recover(&dir, true).unwrap().pending, 0);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
#[ignore = "Starts and kills a separate synthetic Metal recording process"]
fn interrupted_recording() {
    check_interruption(0);
}

#[test]
#[ignore = "Requires two minutes of synthetic Metal recording and hardware H.264"]
fn interrupted_long_recording() {
    check_interruption(120);
}

#[cfg(test)]
fn check_interruption(seconds: u64) {
    let dir = std::env::temp_dir().join(format!("StudioCrash-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let mut child = std::process::Command::new(std::env::current_exe().unwrap())
        .env("TMPDIR", &dir)
        .env("STUDIO_TEST_LAYER_SECONDS", (seconds + 30).to_string())
        .args(["scene_renderer::layered_movie", "--exact", "--ignored"])
        .spawn()
        .unwrap();
    let folder = dir.join(format!("StudioLayers-{}", child.id()));
    let file = folder.join("Layers.mp4");
    let mut first = None;
    for _ in 0..200 {
        if let Some(end) = File::open(&file)
            .ok()
            .and_then(|mut f| indexed_end(&mut f).ok())
            .filter(|&n| n > 0)
        {
            first = Some(end);
            std::thread::sleep(std::time::Duration::from_secs(seconds));
            break;
        }
        if child.try_wait().unwrap().is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    child.kill().unwrap();
    child.wait().unwrap();
    let first = first.expect("No completed fragment before interruption");
    let original = folder.join("StreamStudio-1.mp4");
    fs::rename(file, &original).unwrap();
    fs::rename(
        folder.join("Layers.mp4.pending"),
        original.with_extension("mp4.pending"),
    )
    .unwrap();
    let bytes = original.metadata().unwrap().len();
    let end = indexed_end(&mut File::open(&original).unwrap()).unwrap();
    if seconds > 0 {
        assert!(end > first);
    }
    assert_eq!(recover(&folder, false).unwrap().restored, 1);
    assert_eq!(
        original
            .with_extension("recovered.mp4")
            .metadata()
            .unwrap()
            .len(),
        end
    );
    assert_eq!(recover(&folder, false).unwrap().restored, 0);
    assert_eq!(original.metadata().unwrap().len(), bytes);
    println!(
        "Recovered {}",
        original.with_extension("recovered.mp4").display()
    );
}

#[test]
fn long_timeline_ignores_truncated_extended_size_and_index() {
    let mut data = b"\0\0\0\x08ftyp".to_vec();
    for i in 0..8000 {
        data.extend_from_slice(b"\0\0\0\x01mdat");
        data.extend_from_slice(&20u64.to_be_bytes());
        data.extend_from_slice(&[0; 4]);
        data.extend_from_slice(&8u32.to_be_bytes());
        data.extend_from_slice(if i == 0 { b"moov" } else { b"moof" });
    }
    let end = data.len();
    data.extend_from_slice(b"\0\0\0\x01mdat");
    data.extend_from_slice(&16u64.to_be_bytes());
    data.extend_from_slice(b"\0\0\0\x10moof");
    for extra in [0, 8, 15, 16, 23, 24] {
        let mut input = io::Cursor::new(&data[..end + extra]);
        assert_eq!(indexed_end(&mut input).unwrap(), end as u64);
    }
}

#[test]
#[ignore = "Requires a stopped AVAssetWriter MP4 over 4 GiB and space for its recovered copy"]
fn recover_large_movie() -> io::Result<()> {
    let source = std::env::var_os("STREAMSTUDIO_TEST_MP4")
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("Set STREAMSTUDIO_TEST_MP4 to a stopped test recording"))?;
    let mut original = File::open(&source)?;
    let length = original.metadata()?.len();
    let end = indexed_end(&mut original)?;
    assert!(
        end > u32::MAX as u64,
        "No complete index beyond the 32-bit boundary"
    );
    let dir = std::env::temp_dir().join(format!("StudioLargeRecovery-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let target = dir.join("StreamStudio-1.recovered.mp4");
    restore(&source, &target, |mut input, output| {
        io::copy(&mut input, output)
    })?;
    let mut recovered = File::open(&target)?;
    assert_eq!(recovered.metadata()?.len(), end);
    assert_eq!(indexed_end(&mut recovered)?, end);
    original.rewind()?;
    recovered.rewind()?;
    let mut left = vec![0; 1024 * 1024];
    let mut right = vec![0; left.len()];
    let mut pos = 0;
    while pos < end {
        let n = (end - pos).min(left.len() as u64) as usize;
        original.read_exact(&mut left[..n])?;
        recovered.read_exact(&mut right[..n])?;
        assert!(
            left[..n] == right[..n],
            "Copy differs in block at byte {pos}"
        );
        pos += n as u64;
    }
    assert_eq!(original.metadata()?.len(), length);
    println!(
        "Verified {end} of {length} bytes. Recovered {}",
        target.display()
    );
    Ok(())
}
