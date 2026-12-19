//! A bounded H.264/AAC publisher. Each connection starts at an IDR with fresh headers.
use rml_rtmp::{
    handshake::{Handshake, HandshakeProcessResult as Step, PeerType},
    sessions::{
        ClientSession, ClientSessionConfig, ClientSessionEvent as Event,
        ClientSessionResult as Response, PublishRequestType,
    },
    time::RtmpTimestamp,
};
use std::{
    io::{ErrorKind, Read, Write},
    net::{TcpStream, ToSocketAddrs},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU8, AtomicU32, Ordering::*},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use url::Url;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub url: String,
    pub key: String,
    pub bitrate: u32,
    pub audio: u32,
    pub dynamic: bool,
    pub key_seconds: u32,
    pub retries: u32,
    pub delay: u32,
}
impl Options {
    pub fn target(&self) -> std::result::Result<Target, &'static str> {
        if !(96..=320).contains(&self.audio) || self.key_seconds > 10 {
            return Err("Invalid audio bitrate or keyframe interval");
        }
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
pub fn fixed_profile(bitrate: u32, key_seconds: u32, dynamic: bool) -> Option<u32> {
    (!dynamic && matches!(key_seconds, 0 | 2)).then_some(bitrate)
}

#[test]
fn only_fixed_two_second_profiles_can_share() {
    assert_eq!(fixed_profile(4000, 0, false), Some(4000));
    assert_eq!(fixed_profile(4000, 2, false), Some(4000));
    assert_eq!(fixed_profile(4000, 2, true), None);
    assert_eq!(fixed_profile(4000, 1, false), None);
}

pub struct Target {
    url: Url,
    key: String,
    kbps: u32,
    retries: u32,
    delay: u32,
    dynamic: bool,
}
impl Target {
    pub fn new(
        address: &str,
        key: String,
        kbps: u32,
        retries: u32,
        delay: u32,
        dynamic: bool,
    ) -> std::result::Result<Self, &'static str> {
        let url = Url::parse(address).map_err(|_| "Invalid stream URL")?;
        if !matches!(url.scheme(), "rtmp" | "rtmps")
            || url.host().is_none()
            || url.path().trim_matches('/').is_empty()
            || url.password().is_some()
            || !url.username().is_empty()
            || url.fragment().is_some()
            || url.query().is_some()
            || key.trim().is_empty()
            || key.len() > 4096
            || !(500..=50000).contains(&kbps)
        {
            return Err(
                "Use an RTMP(S) server with an application path, separate key and 500–50000 kbps",
            );
        }
        Ok(Self {
            url,
            key,
            kbps,
            retries: retries.min(100),
            delay: delay.clamp(1, 60),
            dynamic,
        })
    }
}
#[derive(Default)]
pub struct Status {
    state: AtomicU8,
    pub rate: AtomicU32,
    pub attempts: AtomicU32,
    pub limit: AtomicU32,
    idr: AtomicBool,
    overflow: AtomicBool,
    stop: AtomicBool,
}
impl Status {
    pub fn fail(&self) {
        self.stop.store(true, Release);
        self.state.store(3, Release);
    }
    pub fn state(&self) -> &'static str {
        match self.state.load(Acquire) {
            1 => "Live",
            2 => "Reconnecting",
            3 => "Failed",
            _ => "Starting",
        }
    }
    /// During retry backoff the transport discards every packet. Keep the
    /// encoder warm, but do not spend hardware cycles encoding those frames.
    pub fn video_suspended(&self) -> bool {
        matches!(self.state.load(Acquire), 2 | 3)
    }
    pub fn force_key(&self) -> bool {
        self.idr.swap(false, AcqRel)
    }
}
struct Frame {
    timestamp: i64,
    video: bool,
    key: bool,
    data: Vec<u8>,
    created: Instant,
}
pub struct Publisher {
    worker: Option<thread::JoinHandle<()>>,
    tx: mpsc::SyncSender<Frame>,
    pub status: Arc<Status>,
}
impl Publisher {
    pub fn start(target: Target, headers: Vec<u8>, status: Arc<Status>) -> std::io::Result<Self> {
        let (tx, rx) = mpsc::sync_channel(96);
        let worker = status.clone();
        status.limit.store(target.retries, Release);
        status.rate.store(target.kbps, Release);
        let worker = thread::Builder::new()
            .name("StudioPublish".into())
            .spawn(move || {
                let mut attempt = 0;
                while !worker.stop.load(Acquire) {
                    let connected = Instant::now();
                    let _ = publish(&target, &headers, &rx, &worker);
                    if worker.state.load(Acquire) == 1
                        && connected.elapsed() >= Duration::from_secs(60)
                    {
                        attempt = 0;
                    }
                    if worker.stop.load(Acquire) {
                        return;
                    }
                    if attempt >= target.retries {
                        worker.state.store(3, Release);
                        return;
                    }
                    attempt += 1;
                    worker.attempts.store(attempt, Release);
                    worker.state.store(2, Release);
                    for _ in 0..target.delay * 10 {
                        if worker.stop.load(Acquire) {
                            return;
                        }
                        thread::sleep(Duration::from_millis(100));
                    }
                }
            })?;
        Ok(Self {
            tx,
            status,
            worker: Some(worker),
        })
    }
    /// Close packet admission before waiting for the socket. On a stalled
    /// connection leave the cancelled worker to finish its own I/O timeout.
    pub fn finish(mut self) -> bool {
        let worker = self.worker.take();
        drop(self);
        let Some(worker) = worker else { return true };
        let deadline = Instant::now() + Duration::from_millis(300);
        while !worker.is_finished() {
            if Instant::now() >= deadline {
                return false;
            }
            thread::sleep(Duration::from_millis(2));
        }
        worker.join().is_ok()
    }
    /// True only when the live connection accepted the packet into its queue.
    pub fn send(&self, timestamp: i64, video: bool, key: bool, data: &[u8]) -> bool {
        if self.status.state.load(Acquire) != 1 {
            return false;
        }
        if self
            .tx
            .try_send(Frame {
                timestamp,
                video,
                key,
                data: data.to_vec(),
                created: Instant::now(),
            })
            .is_err()
        {
            self.status.overflow.store(true, Release);
            return false;
        }
        true
    }
}
impl Drop for Publisher {
    fn drop(&mut self) {
        self.status.stop.store(true, Release);
    }
}
trait Transport: Read + Write {}
impl<T: Read + Write> Transport for T {}
fn respond(
    session: &mut ClientSession,
    io: &mut dyn Transport,
    items: Vec<Response>,
    target: &Target,
) -> Result<bool> {
    let mut live = false;
    for item in items {
        let packet = match item {
            Response::OutboundResponse(p) => p,
            Response::RaisedEvent(Event::ConnectionRequestAccepted) => {
                let next =
                    session.request_publishing(target.key.clone(), PublishRequestType::Live)?;
                respond(session, io, vec![next], target)?;
                continue;
            }
            Response::RaisedEvent(Event::PublishRequestAccepted) => {
                live = true;
                continue;
            }
            Response::RaisedEvent(
                Event::ConnectionRequestRejected { .. } | Event::UnhandleableOnStatusCode { .. },
            ) => return Err("Publish rejected".into()),
            _ => continue,
        };
        io.write_all(&packet.bytes)?;
    }
    Ok(live)
}
fn publish(
    target: &Target,
    headers: &[u8],
    rx: &mpsc::Receiver<Frame>,
    status: &Status,
) -> Result<()> {
    let tls = target.url.scheme() == "rtmps";
    let host = target
        .url
        .host_str()
        .ok_or("Missing server")?
        .trim_matches(['[', ']']);
    let port = target.url.port().unwrap_or(if tls { 443 } else { 1935 });
    let addr = (host, port)
        .to_socket_addrs()?
        .take(4)
        .find_map(|addr| TcpStream::connect_timeout(&addr, Duration::from_secs(3)).ok())
        .ok_or("Connection failed")?;
    addr.set_nodelay(true)?;
    addr.set_write_timeout(Some(Duration::from_secs(3)))?;
    addr.set_read_timeout(Some(Duration::from_secs(4)))?;
    let socket = addr.try_clone()?;
    let mut conn: Box<dyn Transport> = if tls {
        let mut builder = native_tls::TlsConnector::builder();
        // Trust the disposable test CA only for the debug UI's loopback receiver.
        if cfg!(debug_assertions)
            && host == "127.0.0.1"
            && std::env::args().any(|a| a == "--ui-test")
            && std::env::var_os("STREAMSTUDIO_UI_TLS").is_some()
            && let Some(dir) = std::env::var_os("STREAMSTUDIO_UI_DIR")
        {
            let pem = std::fs::read(std::path::PathBuf::from(dir).join("Root.pem"))?;
            builder.add_root_certificate(native_tls::Certificate::from_pem(&pem)?);
        }
        Box::new(builder.build()?.connect(host, addr)?)
    } else {
        Box::new(addr)
    };
    let mut hs = Handshake::new(PeerType::Client);
    conn.write_all(&hs.generate_outbound_p0_and_p1()?)?;
    let mut buf = [0; 16384];
    let started = Instant::now();
    let extra = loop {
        if status.stop.load(Acquire) || started.elapsed() > Duration::from_secs(12) {
            return Err("Cancelled".into());
        }
        let n = conn.read(&mut buf)?;
        if n == 0 {
            return Err("Closed".into());
        }
        match hs.process_bytes(&buf[..n])? {
            Step::InProgress { response_bytes } => conn.write_all(&response_bytes)?,
            Step::Completed {
                response_bytes,
                remaining_bytes,
            } => {
                conn.write_all(&response_bytes)?;
                break remaining_bytes;
            }
        }
    };
    let mut config = ClientSessionConfig::new();
    config.tc_url = Some(target.url.to_string());
    let (mut client, mut pending) = ClientSession::new(config)?;
    pending.extend(client.handle_input(&extra)?);
    if status.stop.load(Acquire) {
        return Ok(());
    }
    pending.push(client.request_connection(target.url.path().trim_matches('/').to_owned())?);
    while !respond(&mut client, &mut *conn, pending, target)? {
        if status.stop.load(Acquire) || started.elapsed() > Duration::from_secs(15) {
            return Err("Cancelled".into());
        }
        let n = conn.read(&mut buf)?;
        if n == 0 {
            return Err("Closed".into());
        }
        pending = client.handle_input(&buf[..n])?;
    }
    socket.set_read_timeout(Some(Duration::from_millis(2)))?;
    while rx.try_recv().is_ok() {}
    status.overflow.store(false, Release);
    if status.stop.load(Acquire) {
        return Ok(());
    }
    status.idr.store(true, Release);
    status.state.store(1, Release);
    let mut epoch = None;
    let mut poll = Instant::now();
    let mut adjust = Instant::now();
    let mut high = Duration::ZERO;
    let mut draining = None;
    loop {
        // Dropping the last Publisher also closes tx. Drain accepted packets
        // until disconnect, but never retry or drain indefinitely on a slow link.
        if status.stop.load(Acquire)
            && (status.state.load(Acquire) != 1
                || draining.get_or_insert_with(Instant::now).elapsed()
                    >= Duration::from_millis(250))
        {
            break;
        }
        if status.overflow.load(Acquire) {
            if target.dynamic {
                reduce(status, target.kbps)
            }
            return Err("Queue overflow".into());
        }
        if poll.elapsed() >= Duration::from_millis(100) {
            poll = Instant::now();
            match conn.read(&mut buf) {
                Ok(0) => return Err("Closed".into()),
                Ok(n) => {
                    let items = client.handle_input(&buf[..n])?;
                    respond(&mut client, &mut *conn, items, target)?;
                }
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                Err(e) => return Err(e.into()),
            }
        }
        let frame = match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(f) => f,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        if epoch.is_none() {
            if !frame.video || !frame.key {
                continue;
            }
            epoch = Some(frame.timestamp);
            for item in [
                client.publish_video_data(headers.to_vec().into(), RtmpTimestamp::new(0), false)?,
                client.publish_audio_data(
                    vec![0xaf, 0, 0x11, 0x90].into(),
                    RtmpTimestamp::new(0),
                    false,
                )?,
            ] {
                respond(&mut client, &mut *conn, vec![item], target)?;
            }
        }
        let delta = frame.timestamp - epoch.unwrap_or_default();
        if delta < 0 {
            continue;
        }
        let time = RtmpTimestamp::new((delta / 48) as u32);
        let mut data = if frame.video {
            vec![if frame.key { 0x17 } else { 0x27 }, 1, 0, 0, 0]
        } else {
            vec![0xaf, 1]
        };
        data.extend_from_slice(&frame.data);
        let item = if frame.video {
            client.publish_video_data(data.into(), time, false)?
        } else {
            client.publish_audio_data(data.into(), time, false)?
        };
        respond(&mut client, &mut *conn, vec![item], target)?;
        high = high.max(frame.created.elapsed());
        if target.dynamic && adjust.elapsed() >= Duration::from_secs(2) {
            if high > Duration::from_millis(200) {
                reduce(status, target.kbps)
            } else if high < Duration::from_millis(60) {
                status.rate.store(
                    (status.rate.load(Relaxed) + target.kbps / 20).min(target.kbps),
                    Release,
                )
            }
            high = Duration::ZERO;
            adjust = Instant::now();
        }
    }
    if let Ok(items) = client.stop_publishing() {
        let _ = respond(&mut client, &mut *conn, items, target);
    }
    // Signal EOF after the final RTMP command even if another socket handle
    // remains open during an output switch. TLS owns its own close notification.
    if !tls {
        conn.flush()?;
        socket.shutdown(std::net::Shutdown::Write)?;
    }
    Ok(())
}
fn reduce(status: &Status, limit: u32) {
    status.rate.store(
        (status.rate.load(Relaxed) * 3 / 4).max(limit / 4).max(500),
        Release,
    )
}
#[test]
fn rejects_bad_targets_and_limits_reduction() {
    assert!(Target::new("https://example.com/live", "key".into(), 6000, 1, 1, true).is_err());
    let s = Status::default();
    s.rate.store(6000, Release);
    for _ in 0..10 {
        reduce(&s, 6000)
    }
    assert_eq!(s.rate.load(Acquire), 1500);
}

#[test]
fn accepts_tls_and_excludes_credentials_from_server_url() {
    let parse = |s| Target::new(s, "fixture".into(), 4000, 0, 2, true);
    assert!(parse("rtmps://host:443/live").is_ok());
    for bad in [
        "rtmp://host",
        "rtmp://host/live?key=fixture",
        "rtmps://user:pass@host/live",
        "rtmp://host/live#fixture",
    ] {
        assert!(parse(bad).is_err());
    }
}

#[test]
fn rejected_handshake_exhausts_retry_and_fails() {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let target = Target::new(
        &format!("rtmp://{}/live", server.local_addr().unwrap()),
        "fixture".into(),
        4000,
        1,
        1,
        true,
    )
    .unwrap();
    server.set_nonblocking(true).unwrap();
    let publisher = Publisher::start(target, vec![], Arc::default()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut connections = 0;
    let mut retry = false;
    while Instant::now() < deadline && publisher.status.state() != "Failed" {
        if let Ok((socket, _)) = server.accept() {
            drop(socket);
            connections += 1;
        }
        retry |= publisher.status.state() == "Reconnecting";
        thread::sleep(Duration::from_millis(10));
    }
    assert!(retry);
    assert_eq!(connections, 2);
    assert_eq!(publisher.status.attempts.load(Acquire), 1);
    assert_eq!(publisher.status.state(), "Failed");
}

#[test]
fn retry_suspends_video_until_live_keyframe() {
    let status = Status::default();
    assert!(!status.video_suspended());
    status.state.store(2, Release);
    assert!(status.video_suspended());
    status.idr.store(true, Release);
    status.state.store(1, Release);
    assert!(!status.video_suspended());
    assert!(status.force_key());
    assert!(!status.force_key());
    status.fail();
    assert!(status.video_suspended());
}

#[test]
fn packet_acceptance_requires_live_state_and_capacity() {
    let (tx, rx) = mpsc::sync_channel(1);
    let status = Arc::<Status>::default();
    let publisher = Publisher {
        worker: None,
        tx,
        status: status.clone(),
    };
    assert!(!publisher.send(0, true, true, &[0]));
    status.state.store(1, Release);
    assert!(publisher.send(800, true, true, &[1]));
    assert!(!publisher.send(1600, true, false, &[2]));
    assert!(status.overflow.load(Acquire));
    drop(publisher);
    assert_eq!(rx.recv().unwrap().timestamp, 800);
    assert!(rx.recv().is_err());
}

#[test]
fn finishing_closes_admission_and_waits_for_the_last_packet() {
    let (tx, rx) = mpsc::sync_channel::<Frame>(2);
    let status = Arc::<Status>::default();
    status.state.store(1, Release);
    let worker = thread::spawn(move || {
        assert_eq!(rx.recv().unwrap().timestamp, 800);
        assert!(rx.recv().is_err());
    });
    let publisher = Publisher {
        tx,
        status,
        worker: Some(worker),
    };
    assert!(publisher.send(800, true, true, &[1]));
    assert!(publisher.finish());
}
