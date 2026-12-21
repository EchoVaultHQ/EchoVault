//! Apple Music catalog lookup: song metadata and its enhanced-HLS master URL.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Error, Result};

const MAX_BODY_BYTES: u64 = 4 << 20;
pub(crate) const USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Song {
    pub id: String,
    pub name: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u64,
    /// Enhanced-HLS master playlist URL; `None` when the song is not streamable.
    pub enhanced_hls: Option<String>,
    pub audio_traits: Vec<String>,
}

impl Song {
    pub fn lossless(&self) -> bool {
        self.has_trait("lossless") || self.hi_res()
    }

    pub fn hi_res(&self) -> bool {
        self.has_trait("hi-res-lossless")
    }

    pub fn atmos(&self) -> bool {
        self.has_trait("atmos") || self.has_trait("spatial") || self.has_trait("dolby-atmos")
    }

    fn has_trait(&self, name: &str) -> bool {
        self.audio_traits.iter().any(|t| t == name)
    }
}

/// GET https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{id}?extend=extendedAssetUrls
pub fn song(
    agent: &ureq::Agent,
    developer_token: &str,
    media_user_token: &str,
    storefront: &str,
    id: &str,
) -> Result<Song> {
    let storefront = storefront.to_ascii_lowercase();
    if storefront.len() != 2 || !storefront.bytes().all(|b| b.is_ascii_lowercase()) {
        return Err(Error::Catalog("invalid storefront".into()));
    }
    if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::Catalog("invalid song id".into()));
    }
    if developer_token.is_empty() || !header_safe(developer_token) {
        return Err(Error::Catalog("invalid developer token".into()));
    }
    if !header_safe(media_user_token) {
        return Err(Error::Catalog("invalid media-user-token".into()));
    }
    let url = format!(
        "https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{id}?extend=extendedAssetUrls"
    );
    let body = crate::retry("catalog request", || {
        fetch_song(
            agent,
            &url,
            developer_token,
            media_user_token,
            id,
            &storefront,
        )
    })?;
    parse_song(id, &body)
}

fn fetch_song(
    agent: &ureq::Agent,
    url: &str,
    developer_token: &str,
    media_user_token: &str,
    id: &str,
    storefront: &str,
) -> Result<Vec<u8>> {
    let mut request = agent
        .get(url)
        .header("Authorization", &format!("Bearer {developer_token}"))
        .header("Origin", "https://music.apple.com")
        .header("Referer", "https://music.apple.com/")
        .header("User-Agent", USER_AGENT)
        .header("Accept", "application/json");
    if !media_user_token.is_empty() {
        request = request.header("Media-User-Token", media_user_token);
    }
    // Agents built with http_status_as_error(true) report the status as an error.
    let mut response = match request.call() {
        Ok(r) => r,
        Err(ureq::Error::StatusCode(status)) => return Err(status_error(status, id, storefront)),
        Err(e) => return Err(e.into()),
    };
    match response.status().as_u16() {
        200 => {}
        status => return Err(status_error(status, id, storefront)),
    }
    Ok(response
        .body_mut()
        .with_config()
        .limit(MAX_BODY_BYTES)
        .read_to_vec()?)
}

fn status_error(status: u16, id: &str, storefront: &str) -> Error {
    match status {
        401 | 403 => Error::Catalog("unauthorized".into()),
        404 => Error::SongUnavailable(format!("song {id} in storefront {storefront}")),
        status => Error::Status(status),
    }
}

fn parse_song(id: &str, body: &[u8]) -> Result<Song> {
    let json: Value =
        serde_json::from_slice(body).map_err(|_| Error::Catalog("invalid JSON response".into()))?;
    let Some(data) = json.get("data").and_then(|d| d.get(0)) else {
        return Err(Error::SongUnavailable(format!(
            "song {id} not in catalog response"
        )));
    };
    let attrs = data
        .get("attributes")
        .filter(|a| a.is_object())
        .ok_or_else(|| Error::Catalog("song without attributes".into()))?;
    if !attrs["playParams"].is_object() {
        return Err(Error::SongUnavailable(id.to_string()));
    }
    let text = |key| {
        attrs
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    Ok(Song {
        id: data
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_owned(),
        name: text("name"),
        artist: text("artistName"),
        album: text("albumName"),
        duration_ms: attrs
            .get("durationInMillis")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        enhanced_hls: attrs
            .pointer("/extendedAssetUrls/enhancedHls")
            .and_then(Value::as_str)
            .filter(|u| !u.is_empty())
            .map(str::to_owned),
        audio_traits: attrs
            .get("audioTraits")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default(),
    })
}

/// Visible ASCII only, so a token can never break or inject a header.
pub(crate) fn header_safe(value: &str) -> bool {
    value.bytes().all(|b| b.is_ascii_graphic())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SONG: &str = r#"{"data":[{"id":"1440833098","type":"songs","attributes":{
        "playParams":{"id":"1440833098","kind":"song"},"name":"Song","artistName":"Artist","albumName":"Album","durationInMillis":245123,
        "audioTraits":["atmos","lossless","hi-res-lossless","lossy-stereo","spatial"],
        "extendedAssetUrls":{"plus":"https://x/p.m3u8","enhancedHls":"https://aod.itunes.apple.com/P/m.m3u8"}}}]}"#;

    #[test]
    fn maps_catalog_json() {
        let s = parse_song("1", SONG.as_bytes()).unwrap();
        assert_eq!(
            s,
            Song {
                id: "1440833098".into(),
                name: "Song".into(),
                artist: "Artist".into(),
                album: "Album".into(),
                duration_ms: 245123,
                enhanced_hls: Some("https://aod.itunes.apple.com/P/m.m3u8".into()),
                audio_traits: [
                    "atmos",
                    "lossless",
                    "hi-res-lossless",
                    "lossy-stereo",
                    "spatial"
                ]
                .map(String::from)
                .into(),
            }
        );
        assert!(s.lossless() && s.hi_res());
    }

    #[test]
    fn traits_decide_lossless_and_hi_res() {
        let with = |traits: &[&str]| Song {
            id: String::new(),
            name: String::new(),
            artist: String::new(),
            album: String::new(),
            duration_ms: 0,
            enhanced_hls: None,
            audio_traits: traits.iter().map(|t| t.to_string()).collect(),
        };
        assert!(with(&["lossless"]).lossless() && !with(&["lossless"]).hi_res());
        assert!(with(&["hi-res-lossless"]).lossless() && with(&["hi-res-lossless"]).hi_res());
        assert!(!with(&["lossy-stereo", "atmos"]).lossless());
        assert!(with(&["lossy-stereo", "atmos"]).atmos());
        assert!(with(&["spatial"]).atmos());
        assert!(with(&["dolby-atmos"]).atmos());
        assert!(!with(&["lossless"]).atmos());
        assert!(!with(&[]).lossless());
    }

    #[test]
    fn sparse_and_missing_fields() {
        let s = parse_song(
            "42",
            br#"{"data":[{"attributes":{"name":"Only","playParams":{"id":"42","kind":"song"}}}]}"#,
        )
        .unwrap();
        assert_eq!(
            (s.id.as_str(), s.name.as_str(), s.duration_ms),
            ("42", "Only", 0)
        );
        assert!(s.enhanced_hls.is_none() && s.audio_traits.is_empty() && !s.lossless());
        let empty_url = r#"{"data":[{"attributes":{"playParams":{"id":"1","kind":"song"},"extendedAssetUrls":{"enhancedHls":""}}}]}"#;
        assert!(
            parse_song("1", empty_url.as_bytes())
                .unwrap()
                .enhanced_hls
                .is_none()
        );
    }

    #[test]
    fn bad_responses_are_errors() {
        assert!(matches!(
            status_error(404, "1", "us"),
            Error::SongUnavailable(_)
        ));
        for body in [
            &br#"{"data":[{"attributes":{"name":"Removed"}}]}"#[..],
            br#"{"data":[]}"#,
            br#"{}"#,
        ] {
            assert!(matches!(
                parse_song("1", body),
                Err(Error::SongUnavailable(_))
            ));
        }
        for body in [&br#"{"data":[{"id":"1"}]}"#[..], b"not json"] {
            assert!(matches!(parse_song("1", body), Err(Error::Catalog(_))));
        }
    }

    #[test]
    fn validates_input_before_any_request() {
        let agent = crate::agent();
        for (dev, mut_tok, sf, id) in [
            ("t", "", "usa", "1"),
            ("t", "", "u1", "1"),
            ("t", "", "", "1"),
            ("t", "", "us", ""),
            ("t", "", "us", "12a"),
            ("t", "", "us", "1/../2"),
            ("t", "", "us", "1?x=1"),
            ("", "", "us", "1"),
            ("t\r\nX: y", "", "us", "1"),
            ("t", "m\n", "us", "1"),
        ] {
            assert!(matches!(
                song(&agent, dev, mut_tok, sf, id),
                Err(Error::Catalog(_))
            ));
        }
    }
}
