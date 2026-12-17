//! Optional loopback transport. One connection per recording, no network I/O on the encoder thread.
use std::{
    io::{self, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

struct Packet {
    kind: u8,
    ticks: i64,
    body: Vec<u8>,
}
pub struct Stream {
    tx: Option<mpsc::SyncSender<Packet>>,
    worker: Option<thread::JoinHandle<()>>,
    failed: Arc<AtomicBool>,
}
impl Stream {
    pub fn connect(port: u16, failed: Arc<AtomicBool>) -> io::Result<Self> {
        let mut socket = TcpStream::connect_timeout(
            &SocketAddrV4::new(Ipv4Addr::LOCALHOST, port).into(),
            Duration::from_secs(1),
        )?;
        socket.set_write_timeout(Some(Duration::from_millis(300)))?;
        socket.write_all(b"SSP1")?;
        let (tx, rx) = mpsc::sync_channel::<Packet>(48);
        let state = failed.clone();
        let worker = thread::Builder::new()
            .name("StudioStream".into())
            .spawn(move || {
                for packet in rx {
                    if state.load(Ordering::Acquire) {
                        break;
                    }
                    let mut header = [0u8; 13];
                    header[0] = packet.kind;
                    header[1..9].copy_from_slice(&packet.ticks.to_be_bytes());
                    header[9..].copy_from_slice(&(packet.body.len() as u32).to_be_bytes());
                    if socket
                        .write_all(&header)
                        .and_then(|_| socket.write_all(&packet.body))
                        .is_err()
                    {
                        state.store(true, Ordering::Release);
                        break;
                    }
                }
            })?;
        Ok(Self {
            tx: Some(tx),
            worker: Some(worker),
            failed,
        })
    }
    // Disconnect instead of corrupting the decoder with missing reference frames.
    pub fn send(&self, kind: u8, ticks: i64, bytes: &[u8]) {
        if self.failed.load(Ordering::Acquire) {
            return;
        }
        if bytes.len() > 16 * 1024 * 1024
            || self.tx.as_ref().is_none_or(|tx| {
                tx.try_send(Packet {
                    kind,
                    ticks,
                    body: bytes.to_vec(),
                })
                .is_err()
            })
        {
            self.failed.store(true, Ordering::Release);
        }
    }
}
impl Drop for Stream {
    fn drop(&mut self) {
        self.tx.take();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
#[test]
fn loopback_preserves_pts_and_payload() {
    use std::{io::Read, net::TcpListener};
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let stream =
        Stream::connect(listener.local_addr().unwrap().port(), Default::default()).unwrap();
    let (mut client, _) = listener.accept().unwrap();
    stream.send(b'V', 800, b"frame");
    stream.send(b'A', 0, b"pcm");
    drop(stream);
    let mut bytes = Vec::new();
    client.read_to_end(&mut bytes).unwrap();
    assert_eq!(&bytes[..5], b"SSP1V");
    assert_eq!(&bytes[5..13], &800i64.to_be_bytes());
    assert_eq!(&bytes[13..17], &5u32.to_be_bytes());
    assert_eq!(&bytes[17..23], b"frameA");
    assert_eq!(&bytes[35..], b"pcm");
}
