use crate::{Artwork, Track};
use serde::{Deserialize, Serialize};

pub const KEY_MESSAGE: &str =
    "Connect to the internet so Apple Music can authorize playback of this download.";

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub enum Kind {
    Song,
    Album,
    Playlist,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub struct Pin {
    pub kind: Kind,
    pub id: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Collection {
    pub pin: Pin,
    pub title: String,
    pub artwork: Option<Artwork>,
    pub tracks: Vec<Track>,
    pub expected: usize,
}

impl Collection {
    pub fn complete(&self) -> bool {
        self.expected != 0 && self.tracks.len() == self.expected
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Progress {
    pub done: usize,
    pub songs: usize,
    pub bytes: u64,
    pub total: u64,
}
