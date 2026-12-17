//! Single-client SSP1 diagnostic. No files are created and no data leaves loopback.
use std::{
    io::Read,
    net::{Ipv4Addr, TcpListener},
    time::Duration,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port: u16 = std::env::args()
        .nth(1)
        .ok_or("Pass a loopback port")?
        .parse()?;
    if port < 1024 {
        return Err("Choose a port from 1024 to 65535".into());
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
    println!("Listening on {}", listener.local_addr()?);
    let (mut client, _) = listener.accept()?;
    client.set_read_timeout(Some(Duration::from_secs(8)))?;
    let mut magic = [0; 4];
    client.read_exact(&mut magic)?;
    if &magic != b"SSP1" {
        return Err("Invalid stream".into());
    }
    let mut counts = [0i64; 2];
    let mut config = false;
    let mut header = [0; 13];
    while client.read(&mut header[..1])? != 0 {
        client.read_exact(&mut header[1..])?;
        let pts = i64::from_be_bytes(header[1..9].try_into()?);
        let size = u32::from_be_bytes(header[9..].try_into()?) as usize;
        if size == 0 || size > 16 * 1024 * 1024 {
            return Err("Invalid packet size".into());
        }
        let mut data = vec![0; size];
        client.read_exact(&mut data)?;
        if !config {
            if header[0] != b'C' || pts != 0 || data.len() < 10 || ![1, 2, 4].contains(&data[0]) {
                return Err("Missing H.264 configuration".into());
            }
            config = true;
            continue;
        }
        let index = match header[0] {
            b'V' => 0,
            b'A' if size == 3200 => 1,
            _ => return Err("Invalid media packet".into()),
        };
        if pts != counts[index] * 800 {
            return Err("Timestamp discontinuity".into());
        }
        counts[index] += 1;
        if index == 0 && counts[0] % 60 == 0 {
            println!("Video {} · audio {}", counts[0], counts[1]);
        }
    }
    if counts[0] == 0 || counts[0] != counts[1] {
        return Err("Incomplete recording".into());
    }
    println!(
        "Received {} video frames and {} stereo blocks",
        counts[0], counts[1]
    );
    Ok(())
}
