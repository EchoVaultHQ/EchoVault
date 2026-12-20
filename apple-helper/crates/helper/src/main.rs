//! EchoVault Apple Music FairPlay/HLS sidecar helper (Protocol v1).
//!
//! Runs natively on Linux x86_64 or via WSL2 on Windows x86_64.
//! Speaks JSON-lines on stdin/stdout; logs strictly to stderr (secrets redacted).
//! Serves decrypted audio as lossless WAV/PCM over a random-token-authenticated
//! `127.0.0.1` loopback HTTP socket — NO decrypted audio is ever written to disk.

use ev_apple_core::DrmAuthStep;
use ev_apple_fairplay::{Account, Paths};
use ev_apple_stream::stream::{AudioStream, Codec, Track as StreamTrack, Want};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::io::{self, BufRead, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use symphonia::core::codecs::audio::AudioCodecParameters;
use symphonia::core::codecs::audio::well_known::{CODEC_ID_AAC, CODEC_ID_ALAC};
use symphonia::core::packet::Packet;
use symphonia::core::units::{Duration as SymDuration, Timestamp};

const PROTOCOL_VERSION: u32 = 1;

#[derive(Deserialize)]
struct Request {
    #[serde(default)]
    id: Option<u64>,
    #[serde(flatten)]
    cmd: Command,
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum Command {
    Hello {
        protocol_version: u32,
    },
    Ping,
    Status,
    Restore,
    SignIn {
        apple_id: String,
        password: String,
    },
    SubmitCode {
        code: String,
    },
    ResendCode,
    CancelSignIn,
    SignOut {
        #[serde(default = "default_scope")]
        scope: String,
    },
    GetAccount,
    ResolveHls {
        adam_id: String,
    },
    StreamOpen {
        track_id: String,
        #[serde(default)]
        stream_url: Option<String>,
        #[serde(default)]
        quality: Option<String>,
        #[serde(default)]
        start_ms: Option<u64>,
    },
    StreamCancel {
        #[serde(default)]
        stream_id: Option<String>,
    },
    Shutdown,
}

fn default_scope() -> String {
    "account".to_string()
}

#[derive(Serialize)]
struct ErrorEvent<'a> {
    event: &'static str,
    id: Option<u64>,
    code: &'a str,
    message: &'a str,
}

fn emit(value: &serde_json::Value) {
    let mut out = io::stdout().lock();
    if serde_json::to_writer(&mut out, value).is_ok() {
        let _ = out.write_all(b"\n");
        let _ = out.flush();
    }
}

fn emit_error(id: Option<u64>, code: &str, message: &str) {
    if let Ok(val) = serde_json::to_value(ErrorEvent {
        event: "error",
        id,
        code,
        message,
    }) {
        emit(&val);
    }
}

fn auth_step_json(id: Option<u64>, step: DrmAuthStep) -> serde_json::Value {
    match step {
        DrmAuthStep::Done => json!({ "event": "auth_step", "id": id, "step": "done" }),
        DrmAuthStep::NeedsCode => json!({ "event": "auth_step", "id": id, "step": "needs_code" }),
        DrmAuthStep::CodeRetry { expired } => json!({
            "event": "auth_step",
            "id": id,
            "step": "code_retry",
            "expired": expired,
        }),
        DrmAuthStep::Failed(message) => json!({
            "event": "auth_step",
            "id": id,
            "step": "failed",
            "message": message,
        }),
    }
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        let _ = f.read_exact(&mut bytes);
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

struct ActiveStream {
    canceller: ev_apple_stream::stream::Canceller,
    fp_cancel: ev_apple_fairplay::Canceller,
}

struct AppState {
    account: Option<Arc<Account>>,
    agent: ureq::Agent,
    streams: Mutex<HashMap<String, ActiveStream>>,
}

impl AppState {
    fn new() -> Self {
        let account = Paths::discover().map(Account::new);
        if let Some(ref acct) = account {
            acct.restore();
        }
        Self {
            account,
            agent: ev_apple_stream::agent(),
            streams: Mutex::new(HashMap::new()),
        }
    }

    fn require_account(&self) -> Result<Arc<Account>, String> {
        self.account.clone().ok_or_else(|| {
            "FairPlay runtime paths not found (libhybris-core.so or session dir missing)".to_owned()
        })
    }

    fn cancel_stream(&self, token: &str) {
        if let Some(s) = self.streams.lock().ok().and_then(|mut m| m.remove(token)) {
            s.fp_cancel.cancel();
            s.canceller.cancel();
        }
    }

    fn cancel_all_streams(&self) {
        if let Ok(mut m) = self.streams.lock() {
            for (_, s) in m.drain() {
                s.fp_cancel.cancel();
                s.canceller.cancel();
            }
        }
    }
}

fn want_from_quality(q: Option<&str>) -> Want {
    match q.unwrap_or("hires") {
        "aac" => Want::Aac,
        "lossless" => Want::Alac { hi_res: false },
        _ => Want::Alac { hi_res: true },
    }
}

fn write_wav_header(w: &mut impl Write, sample_rate: u32, channels: u16, bits: u16) -> io::Result<()> {
    let byte_rate = sample_rate * u32::from(channels) * u32::from(bits) / 8;
    let block_align = channels * bits / 8;
    // Unknown/streaming length placeholder (0xFFFFFFFF) for immediate progressive playback.
    let data_size: u32 = 0xFFFF_FFFF;
    let riff_size: u32 = 0xFFFF_FFFF;
    w.write_all(b"RIFF")?;
    w.write_all(&riff_size.to_le_bytes())?;
    w.write_all(b"WAVEfmt ")?;
    w.write_all(&16u32.to_le_bytes())?;
    w.write_all(&1u16.to_le_bytes())?; // PCM
    w.write_all(&channels.to_le_bytes())?;
    w.write_all(&sample_rate.to_le_bytes())?;
    w.write_all(&byte_rate.to_le_bytes())?;
    w.write_all(&block_align.to_le_bytes())?;
    w.write_all(&bits.to_le_bytes())?;
    w.write_all(b"data")?;
    w.write_all(&data_size.to_le_bytes())?;
    Ok(())
}

fn handle_stream_conn(
    mut conn: TcpStream,
    expected_token: &str,
    stream: &mut AudioStream<ev_apple_fairplay::Decryptor>,
) -> bool {
    let mut buf = [0u8; 2048];
    let n = match conn.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return false,
    };
    let head = String::from_utf8_lossy(&buf[..n]);
    let first_line = head.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");
    let clean_path = path.split('?').next().unwrap_or("").trim_start_matches('/');
    let raw_pcm = path.contains("format=pcm");

    if clean_path != expected_token {
        let _ = conn.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
        return false;
    }

    let content_type = if raw_pcm { "application/octet-stream" } else { "audio/wav" };
    if method.eq_ignore_ascii_case("HEAD") {
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nAccept-Ranges: none\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        let _ = conn.write_all(header.as_bytes());
        return false;
    }

    let init = stream.init().clone();
    let sample_rate = init.sample_rate;
    let channels = u16::from(init.channels.max(1));
    let bits: u16 = if matches!(stream.codec(), Codec::Alac) && init.bits == 24 {
        24
    } else {
        16
    };

    let mut params = AudioCodecParameters::new();
    match stream.codec() {
        Codec::Alac => {
            params
                .for_codec(CODEC_ID_ALAC)
                .with_extra_data(init.codec_config.clone().into());
        }
        _ => {
            params
                .for_codec(CODEC_ID_AAC)
                .with_extra_data(init.codec_config.clone().into());
        }
    }

    let mut decoder = match symphonia::default::get_codecs().make_audio_decoder(&params, &Default::default()) {
        Ok(d) => d,
        Err(err) => {
            eprintln!("stream decoder init failed (sr={sample_rate} ch={channels} bits={bits}): {err}");
            let _ = conn.write_all(b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\n\r\n");
            return true;
        }
    };

    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nAccept-Ranges: none\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    );
    if conn.write_all(header.as_bytes()).is_err() {
        return true;
    }
    if !raw_pcm && write_wav_header(&mut conn, sample_rate, channels, bits).is_err() {
        return true;
    }

    let mut out_bytes = Vec::with_capacity(16384);
    let mut total_bytes: u64 = 0;
    loop {
        match stream.next_packet() {
            Ok(Some(data)) => {
                let pkt = Packet::new(0, Timestamp::new(0), SymDuration::new(0), data);
                let decoded = match decoder.decode(&pkt) {
                    Ok(d) => d,
                    Err(err) => {
                        eprintln!("stream decode error (skipped): {err}");
                        continue;
                    }
                };
                if decoded.frames() == 0 {
                    continue;
                }
                let n = decoded.samples_interleaved();
                let mut samples = vec![0.0f32; n];
                decoded.copy_to_slice_interleaved(&mut samples);
                out_bytes.clear();
                for s in samples {
                    let clamped = s.clamp(-1.0, 1.0);
                    if bits == 24 {
                        let v = (clamped * 8_388_607.0).round() as i32;
                        out_bytes.push((v & 0xff) as u8);
                        out_bytes.push(((v >> 8) & 0xff) as u8);
                        out_bytes.push(((v >> 16) & 0xff) as u8);
                    } else {
                        let v = (clamped * 32_767.0).round() as i16;
                        out_bytes.extend_from_slice(&v.to_le_bytes());
                    }
                }
                if conn.write_all(&out_bytes).is_err() {
                    break;
                }
                total_bytes += out_bytes.len() as u64;
            }
            Ok(None) => break,
            Err(err) => {
                eprintln!("stream packet error after {total_bytes} bytes: {err}");
                break;
            }
        }
    }
    let _ = conn.flush();
    eprintln!("stream ended after {total_bytes} bytes (sr={sample_rate} ch={channels} bits={bits})");
    true
}

fn open_stream(
    state: &Arc<AppState>,
    track_id: &str,
    stream_url: Option<&str>,
    quality: Option<&str>,
    start_ms: Option<u64>,
) -> Result<serde_json::Value, String> {
    let account = state.require_account()?;
    let fp = account
        .fairplay()
        .ok_or_else(|| "FairPlay session is not active; sign in first".to_owned())?;
    let want = want_from_quality(quality);

    // Prefer device-authenticated HLS master (carries 96/192 kHz ALAC).
    let master_url = fp
        .hls_url(track_id)
        .or_else(|| stream_url.map(str::to_owned))
        .ok_or_else(|| format!("No HLS playlist available for track {track_id}"))?;

    let agent = state.agent.clone();
    let master = ev_apple_stream::hls::fetch_master(&agent, &master_url)
        .map_err(|e| format!("fetch master playlist failed: {e}"))?;

    let (variant, aac) = match want {
        Want::Alac { hi_res } => {
            let aac = master.select_aac();
            if let Some(v) = master.select_alac(hi_res) {
                (ev_apple_stream::stream::Selected::Alac(v), aac)
            } else if let Some(v) = aac.clone() {
                (ev_apple_stream::stream::Selected::Aac(v), None)
            } else {
                return Err("No ALAC or AAC variant in master playlist".into());
            }
        }
        _ => {
            let v = master
                .select_aac()
                .ok_or_else(|| "No stereo AAC variant in master playlist".to_owned())?;
            (ev_apple_stream::stream::Selected::Aac(v), None)
        }
    };

    let media = ev_apple_stream::hls::fetch_media(&agent, variant.url())
        .map_err(|e| format!("fetch media playlist failed: {e}"))?;

    let song = ev_apple_stream::catalog::Song {
        id: track_id.to_owned(),
        name: String::new(),
        artist: String::new(),
        album: String::new(),
        duration_ms: media.duration_ms(),
        enhanced_hls: Some(master_url),
        audio_traits: Vec::new(),
    };
    let track = StreamTrack {
        song,
        variant,
        media: Some(media),
        aac,
    };

    let decryptor = fp.decryptor();
    let fp_cancel = decryptor.canceller();
    let start_secs = start_ms.unwrap_or(0) as f64 / 1000.0;
    let stream = AudioStream::open_with(&agent, &track, decryptor, start_secs, None)
        .map_err(|e| format!("AudioStream open failed: {e}"))?;

    let init = stream.init().clone();
    let codec = match stream.codec() {
        Codec::Alac => "alac",
        Codec::Atmos => "atmos",
        Codec::Aac => "aac",
    };
    let canceller = stream.canceller();
    let token = random_token();
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("bind loopback failed: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("local_addr failed: {e}"))?
        .port();

    state.cancel_all_streams();
    if let Ok(mut map) = state.streams.lock() {
        map.insert(
            token.clone(),
            ActiveStream {
                canceller,
                fp_cancel,
            },
        );
    }

    let state_bg = state.clone();
    let tok_bg = token.clone();
    let mut stream = stream;
    thread::Builder::new()
        .name("ev-apple-stream".into())
        .stack_size(ev_apple_fairplay::FFI_STACK_SIZE)
        .spawn(move || {
            for incoming in listener.incoming() {
                match incoming {
                    Ok(conn) => {
                        if handle_stream_conn(conn, &tok_bg, &mut stream) {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            state_bg.cancel_stream(&tok_bg);
        })
        .map_err(|e| format!("spawn stream thread failed: {e}"))?;

    Ok(json!({
        "stream_port": port,
        "token": token,
        "codec": codec,
        "sample_rate": init.sample_rate,
        "channels": init.channels,
        "bit_depth": init.bits,
        "duration_ms": track.duration_ms(),
    }))
}

fn run_connect_stream(port_str: &str) -> i32 {
    let port: u16 = match port_str.parse() {
        Ok(p) if p > 0 => p,
        _ => {
            eprintln!("connect-stream: invalid port");
            return 2;
        }
    };
    let mut token = String::new();
    if io::stdin().lock().read_line(&mut token).is_err() {
        eprintln!("connect-stream: failed to read token");
        return 2;
    }
    let token = token.trim();
    if token.is_empty() || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        eprintln!("connect-stream: invalid token");
        return 2;
    }
    let mut conn = match TcpStream::connect(("127.0.0.1", port)) {
        Ok(c) => c,
        Err(err) => {
            eprintln!("connect-stream: connect 127.0.0.1:{port} failed: {err}");
            return 1;
        }
    };
    let req = format!(
        "GET /{token} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if conn.write_all(req.as_bytes()).is_err() {
        eprintln!("connect-stream: request write failed");
        return 1;
    }
    let _ = conn.flush();

    // Parse HTTP response header up to \r\n\r\n, then forward raw body to stdout.
    let mut header = Vec::with_capacity(1024);
    let mut tmp = [0u8; 4096];
    let body_start;
    loop {
        match conn.read(&mut tmp) {
            Ok(0) => {
                eprintln!("connect-stream: EOF before HTTP response header");
                return 1;
            }
            Ok(n) => {
                header.extend_from_slice(&tmp[..n]);
                if let Some(pos) = header.windows(4).position(|w| w == b"\r\n\r\n") {
                    body_start = pos + 4;
                    break;
                }
                if header.len() > 16384 {
                    eprintln!("connect-stream: response header too large");
                    return 1;
                }
            }
            Err(err) => {
                eprintln!("connect-stream: read error: {err}");
                return 1;
            }
        }
    }
    let status_line = String::from_utf8_lossy(&header[..body_start])
        .lines()
        .next()
        .unwrap_or("")
        .to_owned();
    if !status_line.contains(" 200 ") {
        eprintln!("connect-stream: upstream error: {status_line}");
        return 1;
    }

    let mut out = io::stdout().lock();
    if body_start < header.len() && out.write_all(&header[body_start..]).is_err() {
        return 0;
    }
    let _ = io::copy(&mut conn, &mut out);
    let _ = out.flush();
    0
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() >= 3 && args[1] == "--connect-stream" {
        std::process::exit(run_connect_stream(&args[2]));
    }

    env_logger::Builder::from_default_env()
        .target(env_logger::Target::Stderr)
        .init();

    let state = Arc::new(AppState::new());
    emit(&json!({
        "event": "ready",
        "protocol_version": PROTOCOL_VERSION,
        "backend": "libhybris",
    }));

    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let req: Request = match serde_json::from_str(&line) {
            Ok(r) => r,
            Err(err) => {
                emit_error(None, "bad_request", &format!("invalid JSON: {err}"));
                continue;
            }
        };

        let id = req.id;
        match req.cmd {
            Command::Hello { protocol_version } => {
                if protocol_version != PROTOCOL_VERSION {
                    emit_error(id, "protocol_mismatch", "protocol version mismatch");
                    continue;
                }
                emit(&json!({ "event": "ack", "id": id }));
            }
            Command::Ping => emit(&json!({ "event": "pong", "id": id })),
            Command::Status => match &state.account {
                Some(acct) => {
                    let s = acct.status();
                    emit(&json!({
                        "event": "status",
                        "id": id,
                        "available": s.available,
                        "active": s.active,
                        "restoring": s.restoring,
                        "detail": s.detail,
                    }));
                }
                None => emit(&json!({
                    "event": "status",
                    "id": id,
                    "available": false,
                    "active": false,
                    "restoring": false,
                    "detail": "FairPlay runtime paths not found",
                })),
            },
            Command::Restore => {
                if let Some(acct) = &state.account {
                    acct.restore();
                }
                emit(&json!({ "event": "ack", "id": id }));
            }
            Command::SignIn { apple_id, password } => match state.require_account() {
                Ok(acct) => {
                    let step = acct.sign_in(&apple_id, &password);
                    emit(&auth_step_json(id, step));
                }
                Err(msg) => emit_error(id, "setup", &msg),
            },
            Command::SubmitCode { code } => match state.require_account() {
                Ok(acct) => {
                    let step = acct.submit_code(&code);
                    emit(&auth_step_json(id, step));
                }
                Err(msg) => emit_error(id, "setup", &msg),
            },
            Command::ResendCode => match state.require_account() {
                Ok(acct) => {
                    let step = acct.resend_code();
                    emit(&auth_step_json(id, step));
                }
                Err(msg) => emit_error(id, "setup", &msg),
            },
            Command::CancelSignIn => {
                if let Some(acct) = &state.account {
                    acct.cancel_sign_in();
                }
                emit(&json!({ "event": "ack", "id": id }));
            }
            Command::SignOut { scope } => {
                state.cancel_all_streams();
                if let Some(acct) = &state.account {
                    let res = if scope == "device" {
                        acct.forget_device()
                    } else {
                        acct.sign_out()
                    };
                    if let Err(err) = res {
                        emit_error(id, "sign_out_failed", &err.to_string());
                        continue;
                    }
                }
                emit(&json!({ "event": "ack", "id": id }));
            }
            Command::GetAccount => match state.require_account() {
                Ok(acct) => match acct.account() {
                    Ok(info) => emit(&json!({
                        "event": "account",
                        "id": id,
                        "media_user_token": info.media_user_token,
                        "storefront_id": info.storefront_id,
                    })),
                    Err(err) => emit_error(id, "unauthorized", &err.to_string()),
                },
                Err(msg) => emit_error(id, "setup", &msg),
            },
            Command::ResolveHls { adam_id } => match state.require_account() {
                Ok(acct) => match acct.fairplay().and_then(|fp| fp.hls_url(&adam_id)) {
                    Some(url) => emit(&json!({ "event": "hls", "id": id, "url": url })),
                    None => emit_error(id, "unavailable", "no HLS URL from FairPlay session"),
                },
                Err(msg) => emit_error(id, "setup", &msg),
            },
            Command::StreamOpen {
                track_id,
                stream_url,
                quality,
                start_ms,
            } => match open_stream(
                &state,
                &track_id,
                stream_url.as_deref(),
                quality.as_deref(),
                start_ms,
            ) {
                Ok(mut info) => {
                    info["event"] = json!("stream_opened");
                    info["id"] = json!(id);
                    emit(&info);
                }
                Err(msg) => emit_error(id, "stream_failed", &msg),
            },
            Command::StreamCancel { stream_id } => {
                if let Some(tok) = stream_id {
                    state.cancel_stream(&tok);
                } else {
                    state.cancel_all_streams();
                }
                emit(&json!({ "event": "ack", "id": id }));
            }
            Command::Shutdown => {
                state.cancel_all_streams();
                emit(&json!({ "event": "ack", "id": id }));
                // Apple's Android C++ static destructors block normal exit after FairPlay loads.
                ev_apple_fairplay::exit(0);
            }
        }
    }

    state.cancel_all_streams();
    ev_apple_fairplay::exit(0);
}
