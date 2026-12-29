//! EchoVault's Spotify helper. One JSON object per line:
//!   in:  {"id":1,"cmd":"search","arg":"..."}
//!   out: {"id":1,"ok":true,"data":...} | {"id":1,"ok":false,"error":"..."} | {"event":"ended",...}
//! Audio goes from here straight to the sound card; no audio is written to disk.

use std::sync::Arc;

use futures_util::{StreamExt, stream};
use librespot::core::{Session, SessionConfig, SpotifyUri, authentication::Credentials, cache::Cache};
use librespot::metadata::{Metadata, Playlist, Track};
use librespot::oauth::OAuthClientBuilder;
use librespot::playback::{
    audio_backend,
    config::{AudioFormat, Bitrate, PlayerConfig},
    mixer::{Mixer, MixerConfig, softmixer::SoftMixer},
    player::{Player, PlayerEvent},
};
use librespot::protocol::playlist4_external::SelectedListContent;
use protobuf::Message;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::Mutex;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// Most songs or playlists one request describes. Each costs a metadata call.
const LIMIT: usize = 100;
const PARALLEL: usize = 8;

struct Conn {
    session: Session,
    player: Arc<Player>,
}

struct App {
    dir: String,
    mixer: Arc<SoftMixer>,
    conn: Mutex<Option<Arc<Conn>>>,
}

fn emit(value: Value) {
    println!("{value}");
}

impl App {
    fn cache(&self) -> Result<Cache> {
        // credentials only: no audio cache
        Ok(Cache::new(Some(&self.dir), None, None, None)?)
    }

    /// The live connection, made from the saved sign-in, or from a browser sign-in when allowed.
    async fn conn(&self, may_sign_in: bool) -> Result<Arc<Conn>> {
        let mut held = self.conn.lock().await;
        if let Some(conn) = held.as_ref().filter(|c| !c.session.is_invalid()) {
            return Ok(conn.clone());
        }
        let cache = self.cache()?;
        let config = SessionConfig::default();
        let credentials = match cache.credentials() {
            Some(saved) => saved,
            None if may_sign_in => {
                let token = OAuthClientBuilder::new(&config.client_id, "http://127.0.0.1:8898/login", vec!["streaming"])
                    .open_in_browser()
                    .build()?
                    .get_access_token_async()
                    .await?;
                Credentials::with_access_token(token.access_token)
            }
            None => return Err("signed-out".into()),
        };
        let session = Session::new(config, Some(cache));
        session.connect(credentials, true).await?;

        let backend = audio_backend::find(None).ok_or("no audio backend")?;
        let player = Player::new(
            PlayerConfig { bitrate: Bitrate::Bitrate320, ..Default::default() },
            session.clone(),
            self.mixer.get_soft_volume(),
            move || backend(None, AudioFormat::default()),
        );
        let mut events = player.get_player_event_channel();
        tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                let (name, uri, position) = match event {
                    PlayerEvent::Playing { track_id, position_ms, .. } => ("playing", track_id, position_ms),
                    PlayerEvent::Paused { track_id, position_ms, .. } => ("paused", track_id, position_ms),
                    PlayerEvent::Seeked { track_id, position_ms, .. } => ("seeked", track_id, position_ms),
                    PlayerEvent::PositionCorrection { track_id, position_ms, .. } => ("seeked", track_id, position_ms),
                    PlayerEvent::EndOfTrack { track_id, .. } => ("ended", track_id, 0),
                    PlayerEvent::Unavailable { track_id, .. } => ("unavailable", track_id, 0),
                    _ => continue,
                };
                if let Ok(uri) = uri.to_uri() {
                    emit(json!({ "event": name, "uri": uri, "positionMs": position }));
                }
            }
        });
        let conn = Arc::new(Conn { session, player });
        *held = Some(conn.clone());
        Ok(conn)
    }

    async fn run(&self, cmd: &str, arg: &Value) -> Result<Value> {
        let text = arg.as_str().unwrap_or_default();
        let number = arg.as_u64().unwrap_or_default();
        if cmd == "status" {
            return Ok(json!({ "signedIn": self.cache()?.credentials().is_some() }));
        }
        if cmd == "volume" {
            self.mixer.set_volume((number.min(100) * u64::from(u16::MAX) / 100) as u16);
            return Ok(Value::Null);
        }
        let conn = self.conn(cmd == "signIn").await?;
        let session = &conn.session;
        Ok(match cmd {
            "signIn" => Value::Null,
            "search" => {
                let query: Vec<&str> = text.split_whitespace().collect();
                // a ':' would start a new part of the URI
                let query = query.join("+").replace(':', "%3A");
                tracks(session, context(session, &format!("spotify:search:{query}")).await?).await
            }
            "liked" => {
                let uri = format!("spotify:user:{}:collection", session.username());
                tracks(session, context(session, &uri).await?).await
            }
            "playlist" => {
                let playlist = Playlist::get(session, &SpotifyUri::from_uri(text)?).await?;
                tracks(session, playlist.tracks().filter_map(|uri| uri.to_uri().ok()).collect()).await
            }
            "playlists" => playlists(session).await?,
            "play" => {
                let uri = SpotifyUri::from_uri(arg["uri"].as_str().unwrap_or_default())?;
                conn.player.load(uri, true, arg["positionMs"].as_u64().unwrap_or(0) as u32);
                Value::Null
            }
            "pause" => {
                conn.player.pause();
                Value::Null
            }
            "resume" => {
                conn.player.play();
                Value::Null
            }
            "stop" => {
                conn.player.stop();
                Value::Null
            }
            "seek" => {
                conn.player.seek(number as u32);
                Value::Null
            }
            _ => return Err("unknown command".into()),
        })
    }
}

/// Track URIs of a context (search results, liked songs), up to `LIMIT`.
async fn context(session: &Session, uri: &str) -> Result<Vec<String>> {
    let context = session.spclient().get_context(uri).await?;
    let mut uris = Vec::new();
    for mut page in context.pages {
        // a page can arrive as a link to its songs
        if page.tracks.is_empty() && !page.page_url().is_empty() {
            let body = session.spclient().get_next_page(page.page_url()).await?;
            page = protobuf_json_mapping::parse_from_str(&String::from_utf8(body.to_vec())?)?;
        }
        uris.extend(page.tracks.iter().map(|t| t.uri().to_string()).filter(|u| u.starts_with("spotify:track:")));
        if uris.len() >= LIMIT {
            break;
        }
    }
    Ok(uris)
}

/// Describes each song; one that cannot be read is left out.
async fn tracks(session: &Session, uris: Vec<String>) -> Value {
    let found: Vec<Value> = stream::iter(uris.into_iter().take(LIMIT))
        .map(|uri| async move {
            let track = Track::get(session, &SpotifyUri::from_uri(&uri).ok()?).await.ok()?;
            let artists: Vec<&str> = track.artists.iter().map(|a| a.name.as_str()).collect();
            let cover = track.album.covers.iter().max_by_key(|i| i.width);
            Some(json!({
                "uri": uri,
                "title": track.name,
                "artist": artists.join(", "),
                "album": track.album.name,
                "duration": f64::from(track.duration) / 1000.0,
                "cover": cover.and_then(|i| i.id.to_base16().ok()).map(|id| format!("https://i.scdn.co/image/{id}")),
            }))
        })
        .buffered(PARALLEL)
        .filter_map(|t| async move { t })
        .collect()
        .await;
    Value::Array(found)
}

async fn playlists(session: &Session) -> Result<Value> {
    let body = session.spclient().get_rootlist(0, Some(LIMIT)).await?;
    let list = SelectedListContent::parse_from_bytes(&body)?;
    let uris: Vec<String> = list
        .contents
        .items
        .iter()
        .map(|i| i.uri().to_string())
        .filter(|u| u.starts_with("spotify:playlist:"))
        .collect();
    let found: Vec<Value> = stream::iter(uris)
        .map(|uri| async move {
            let playlist = Playlist::get(session, &SpotifyUri::from_uri(&uri).ok()?).await.ok()?;
            Some(json!({ "uri": uri, "name": playlist.name() }))
        })
        .buffered(PARALLEL)
        .filter_map(|p| async move { p })
        .collect()
        .await;
    Ok(Value::Array(found))
}

#[tokio::main]
async fn main() -> Result<()> {
    // stderr: stdout carries the protocol
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn")).init();
    let dir = std::env::args().nth(1).ok_or("usage: echovault-spotify <data dir>")?;
    let mixer = Arc::new(SoftMixer::open(MixerConfig::default())?);
    let app = Arc::new(App { dir, mixer, conn: Mutex::new(None) });

    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    // the app closing our input ends the helper
    while let Some(line) = lines.next_line().await? {
        let Ok(request) = serde_json::from_str::<Value>(&line) else { continue };
        let app = app.clone();
        let answer = async move {
            let id = request["id"].clone();
            match app.run(request["cmd"].as_str().unwrap_or_default(), &request["arg"]).await {
                Ok(data) => emit(json!({ "id": id, "ok": true, "data": data })),
                Err(error) => emit(json!({ "id": id, "ok": false, "error": error.to_string() })),
            }
        };
        tokio::spawn(answer);
    }
    Ok(())
}
