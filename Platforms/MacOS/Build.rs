fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::var("CARGO_CFG_TARGET_OS")? == "macos" {
        let swift = std::process::Command::new("xcrun")
            .args(["--find", "swiftc"])
            .output()?;
        if !swift.status.success() {
            return Err("Install the Apple Command Line Tools with Swift".into());
        }
        let compiler = String::from_utf8(swift.stdout)?;
        let tools = std::path::Path::new(compiler.trim())
            .ancestors()
            .nth(2)
            .ok_or("Cannot locate the Swift runtime")?;
        println!(
            "cargo:rustc-link-search=native={}",
            tools.join("lib/swift/macosx").display()
        );
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
        println!("cargo:rerun-if-env-changed=DEVELOPER_DIR");
    }
    Ok(())
}
