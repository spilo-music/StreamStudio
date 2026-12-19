use objc2::MainThreadMarker;
use objc2_app_kit::{NSOpenPanel, NSSavePanel};
use objc2_foundation::{NSArray, NSString};
use std::{
    fs::File,
    io::{Read, Write},
    path::Path,
};

const LIMIT: usize = 4 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;
fn save(path: &Path, data: &str) -> Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    if data.len() > LIMIT {
        return Err("Profile exceeds 4 MiB".into());
    }
    let mut file = File::options()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("Choose a new profile filename ({e})"))?;
    if let Err(e) = file
        .write_all(data.as_bytes())
        .and_then(|_| file.sync_all())
    {
        let _ = std::fs::remove_file(path);
        return Err(e.to_string());
    }
    Ok(())
}
fn load(path: &Path) -> Result<String> {
    if !path.is_file() {
        return Err("Select a profile file".into());
    }
    let mut data = String::new();
    File::open(path)
        .and_then(|file| file.take(LIMIT as u64 + 1).read_to_string(&mut data))
        .map_err(|e| e.to_string())?;
    if data.len() > LIMIT {
        return Err("Profile exceeds 4 MiB".into());
    }
    Ok(data)
}
#[allow(deprecated)]
pub fn export(data: &str) -> Result<bool> {
    let panel = NSSavePanel::savePanel(MainThreadMarker::new().ok_or("Main thread required")?);
    panel.setNameFieldStringValue(&NSString::from_str("StreamStudioProfile.json"));
    panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&[NSString::from_str(
        "json",
    )])));
    if panel.runModal() != 1 {
        return Ok(false);
    }
    let path = panel
        .URL()
        .and_then(|u| u.path())
        .ok_or("Missing destination")?;
    save(Path::new(&path.to_string()), data)?;
    Ok(true)
}
#[allow(deprecated)]
pub fn import() -> Result<Option<String>> {
    let panel = NSOpenPanel::openPanel(MainThreadMarker::new().ok_or("Main thread required")?);
    panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&[NSString::from_str(
        "json",
    )])));
    if panel.runModal() != 1 {
        return Ok(None);
    }
    let path = panel.URL().and_then(|u| u.path()).ok_or("Missing file")?;
    load(Path::new(&path.to_string())).map(Some)
}
#[test]
fn round_trip_never_overwrites_an_existing_profile() {
    let path = std::env::temp_dir().join(format!("StudioProfile-{}.json", std::process::id()));
    save(&path, "{\"title\":\"Élő\"}").unwrap();
    assert!(save(&path, "{}").is_err());
    assert_eq!(load(&path).unwrap(), "{\"title\":\"Élő\"}");
    std::fs::remove_file(path).unwrap();
    assert!(save(&std::env::temp_dir(), "x".repeat(LIMIT + 1).as_str()).is_err());
}
