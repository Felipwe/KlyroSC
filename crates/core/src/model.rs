use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Soundcloud,
    Youtube,
    Spotify,
    /// Metadata only (charts). Always played through a match.
    Catalog,
}

impl Source {
    pub fn prefix(self) -> &'static str {
        match self {
            Self::Soundcloud => "sc",
            Self::Youtube => "yt",
            Self::Spotify => "sp",
            Self::Catalog => "ct",
        }
    }
}

/// `sc:123`, `yt:dQw4w9WgXcQ`: one id space for every source.
pub fn make_id(source: Source, raw: &str) -> String {
    format!("{}:{raw}", source.prefix())
}

pub fn split_id(id: &str) -> Option<(Source, &str)> {
    let (prefix, raw) = id.split_once(':')?;
    let source = match prefix {
        "sc" => Source::Soundcloud,
        "yt" => Source::Youtube,
        "sp" => Source::Spotify,
        "ct" => Source::Catalog,
        _ => return None,
    };
    // Raw ids end up in upstream paths, so only a safe alphabet is accepted.
    let safe = !raw.is_empty()
        && raw.len() <= 160
        && raw.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':'));
    safe.then_some((source, raw))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    #[default]
    Full,
    /// The source only serves a 30 s sample (Go+).
    Preview,
    /// The source refuses to play it here.
    Blocked,
    /// The source has no audio for us; it is played through a match.
    Match,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub source: Source,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub artist_id: Option<String>,
    #[serde(default)]
    pub artwork: Option<String>,
    /// Seconds; 0 when unknown.
    #[serde(default)]
    pub duration: u32,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub access: Access,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub source: Source,
    pub title: String,
    pub subtitle: String,
    pub artwork: Option<String>,
    pub track_count: u32,
    pub url: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Artist {
    pub id: String,
    pub source: Source,
    pub name: String,
    pub artwork: Option<String>,
    pub followers: u64,
    pub url: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tracks: Vec<Track>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub collections: Vec<Collection>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub tracks: Vec<Track>,
    pub collections: Vec<Collection>,
    pub artists: Vec<Artist>,
    /// Sources that failed, so the UI can say so instead of looking empty.
    pub failed: Vec<Source>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", content = "item", rename_all = "lowercase")]
pub enum Opened {
    Track(Track),
    Collection(Collection),
    Artist(Artist),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    /// Stable key (`charts`, `trending`) translated by the UI, or empty.
    pub key: String,
    pub title: String,
    pub tracks: Vec<Track>,
    pub collections: Vec<Collection>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Stream {
    Hls { url: String },
    Progressive { url: String },
    /// Played by the official YouTube embed on the listener's side.
    Youtube { id: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Playback {
    pub stream: Stream,
    /// What is really playing. Differs from the request when it was matched.
    pub via: Track,
    pub matched: bool,
    pub preview: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricLine {
    pub time: f64,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Lyrics {
    pub synced: Vec<LyricLine>,
    pub plain: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_round_trip_and_reject_path_tricks() {
        let id = make_id(Source::Youtube, "dQw4w9WgXcQ");
        assert_eq!(split_id(&id), Some((Source::Youtube, "dQw4w9WgXcQ")));
        assert!(split_id("sc:soundcloud:system-playlists:x").is_some());
        for bad in ["", "sc:", "zz:1", "sc:../me", "sc:1?x=2", "yt:a/b"] {
            assert_eq!(split_id(bad), None, "{bad}");
        }
    }
}
