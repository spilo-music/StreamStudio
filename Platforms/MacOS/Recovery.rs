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
fn restore(movie: &Path, destination: &Path) -> io::Result<()> {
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
    let result = io::copy(&mut source.take(end), &mut output).and_then(|len| {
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
}

pub fn recover(folder: &Path, inspect_only: bool) -> io::Result<Report> {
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
        match restore(&movie, &target) {
            Ok(()) => {
                report.restored += 1;
                fs::remove_file(&path)?;
            }
            Err(_) => report.incomplete += 1,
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
#[ignore = "Starts and kills a separate synthetic Metal recording process"]
fn interrupted_recording() {
    let dir = std::env::temp_dir().join(format!("StudioCrash-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let mut child = std::process::Command::new(std::env::current_exe().unwrap())
        .env("TMPDIR", &dir)
        .args(["scene_renderer::layered_movie", "--exact", "--ignored"])
        .spawn()
        .unwrap();
    let folder = dir.join(format!("StudioLayers-{}", child.id()));
    let file = folder.join("Layers.mp4");
    for _ in 0..200 {
        if File::open(&file).is_ok_and(|mut f| indexed_end(&mut f).is_ok_and(|n| n > 0)) {
            break;
        }
        if child.try_wait().unwrap().is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    child.kill().unwrap();
    child.wait().unwrap();
    let original = folder.join("StreamStudio-1.mp4");
    fs::rename(file, &original).unwrap();
    fs::rename(
        folder.join("Layers.mp4.pending"),
        original.with_extension("mp4.pending"),
    )
    .unwrap();
    let bytes = original.metadata().unwrap().len();
    assert_eq!(recover(&folder, false).unwrap().restored, 1);
    assert_eq!(recover(&folder, false).unwrap().restored, 0);
    assert_eq!(original.metadata().unwrap().len(), bytes);
    println!(
        "Recovered {}",
        original.with_extension("recovered.mp4").display()
    );
}
