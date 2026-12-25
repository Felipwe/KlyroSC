//! YouTube Music catalogue. Only metadata is read here: audio is played by the
//! official YouTube embed in the listener's browser.
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};
use url::Url;

use crate::error::{Error, Result};
use crate::json::{find_all, list, text};
use crate::model::{Access, Artist, Collection, Opened, Source, Track, make_id};

const API: &str = "https://music.youtube.com/youtubei/v1";
const SONGS: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA==";
const VIDEOS: &str = "EgWKAQIQAWoKEAkQChAFEAMQBA==";
const ALBUMS: &str = "EgWKAQIYAWoKEAkQChAFEAMQBA==";
const ARTISTS: &str = "EgWKAQIgAWoKEAkQChAFEAMQBA==";

static TIME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:(\d+):)?(\d{1,2}):(\d{2})$").unwrap());
static COUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^[\d.,]+[KMB]? (?:plays|views)$").unwrap());
static VIDEO_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]{11}$").unwrap());

pub struct YouTube {
    http: reqwest::Client,
}

impl YouTube {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http }
    }

    async fn call(&self, endpoint: &str, mut body: Value) -> Result<Value> {
        body["context"] = json!({"client": {"clientName": "WEB_REMIX", "clientVersion": "1.20261201.01.00", "hl": "en"}});
        let response = self
            .http
            .post(format!("{API}/{endpoint}?prettyPrint=false"))
            .header("Origin", "https://music.youtube.com")
            .json(&body)
            .send()
            .await?;
        Ok(response.error_for_status()?.json().await?)
    }

    async fn search(&self, query: &str, params: &str) -> Result<Value> {
        self.call("search", json!({"query": query, "params": params})).await
    }

    pub async fn search_songs(&self, query: &str) -> Result<Vec<Track>> {
        Ok(rows(&self.search(query, SONGS).await?))
    }

    pub async fn search_videos(&self, query: &str) -> Result<Vec<Track>> {
        Ok(rows(&self.search(query, VIDEOS).await?))
    }

    pub async fn search_albums(&self, query: &str) -> Result<Vec<Collection>> {
        let raw = self.search(query, ALBUMS).await?;
        Ok(find_all(&raw, "musicResponsiveListItemRenderer").into_iter().filter_map(map_album_row).collect())
    }

    pub async fn search_artists(&self, query: &str) -> Result<Vec<Artist>> {
        let raw = self.search(query, ARTISTS).await?;
        Ok(find_all(&raw, "musicResponsiveListItemRenderer").into_iter().filter_map(map_artist_row).collect())
    }

    pub async fn collection(&self, raw_id: &str) -> Result<Collection> {
        let browse = if raw_id.starts_with("MPRE") || raw_id.starts_with("VL") {
            raw_id.to_owned()
        } else {
            format!("VL{raw_id}")
        };
        let raw = self.call("browse", json!({"browseId": browse})).await?;
        let header = ["musicResponsiveHeaderRenderer", "musicDetailHeaderRenderer"]
            .into_iter()
            .find_map(|key| find_all(&raw, key).into_iter().next())
            .ok_or(Error::NotFound)?;
        let title = runs(header, "/title").ok_or(Error::NotFound)?;
        let artwork = thumbnail(header);
        let subtitle = runs(header, "/straplineTextOne").or_else(|| runs(header, "/subtitle")).unwrap_or_default();
        let shelf = ["musicPlaylistShelfRenderer", "musicShelfRenderer"]
            .into_iter()
            .find_map(|key| find_all(&raw, key).into_iter().next());
        let mut tracks = shelf.map(rows).unwrap_or_default();
        for track in &mut tracks {
            // Album rows leave out what the header already says.
            if track.artist.is_empty() {
                track.artist = subtitle.clone();
            }
            if track.artwork.is_none() {
                track.artwork = artwork.clone();
            }
        }
        Ok(Collection {
            id: make_id(Source::Youtube, raw_id),
            source: Source::Youtube,
            title,
            subtitle,
            artwork,
            track_count: tracks.len() as u32,
            url: format!("https://music.youtube.com/browse/{browse}"),
            tracks,
        })
    }

    pub async fn artist(&self, raw_id: &str) -> Result<Artist> {
        let raw = self.call("browse", json!({"browseId": raw_id})).await?;
        let header = ["musicImmersiveHeaderRenderer", "musicVisualHeaderRenderer", "musicHeaderRenderer"]
            .into_iter()
            .find_map(|key| find_all(&raw, key).into_iter().next())
            .ok_or(Error::NotFound)?;
        Ok(Artist {
            id: make_id(Source::Youtube, raw_id),
            source: Source::Youtube,
            name: runs(header, "/title").ok_or(Error::NotFound)?,
            artwork: thumbnail(header),
            followers: 0,
            url: format!("https://music.youtube.com/channel/{raw_id}"),
            tracks: rows(&raw),
            collections: find_all(&raw, "musicTwoRowItemRenderer").into_iter().filter_map(map_card).collect(),
        })
    }

    /// The automatic radio of a video: also how its own metadata is read.
    async fn panel(&self, video_id: &str) -> Result<Vec<Track>> {
        let raw = self.call("next", json!({"videoId": video_id, "playlistId": format!("RDAMVM{video_id}"), "isAudioOnly": true})).await?;
        Ok(find_all(&raw, "playlistPanelVideoRenderer").into_iter().filter_map(map_panel).collect())
    }

    pub async fn related(&self, video_id: &str) -> Result<Vec<Track>> {
        let own = make_id(Source::Youtube, video_id);
        Ok(self.panel(video_id).await?.into_iter().filter(|track| track.id != own).collect())
    }

    pub async fn track(&self, video_id: &str) -> Result<Track> {
        let own = make_id(Source::Youtube, video_id);
        self.panel(video_id).await?.into_iter().find(|track| track.id == own).ok_or(Error::NotFound)
    }

    pub async fn open(&self, url: &Url) -> Result<Opened> {
        let query = |name: &str| url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
        let mut path = url.path_segments().into_iter().flatten().filter(|part| !part.is_empty());
        let (first, second) = (path.next().unwrap_or_default(), path.next().unwrap_or_default());
        let video = match (url.host_str(), first) {
            (Some("youtu.be"), id) => Some(id.to_owned()),
            (_, "shorts" | "embed" | "live") => Some(second.to_owned()),
            _ => query("v"),
        };
        if let Some(id) = video.filter(|id| VIDEO_ID.is_match(id)) {
            return self.track(&id).await.map(Opened::Track);
        }
        match (first, query("list")) {
            (_, Some(id)) => self.collection(&safe(&id)?).await.map(Opened::Collection),
            ("browse", _) => self.collection(&safe(second)?).await.map(Opened::Collection),
            ("channel", _) => self.artist(&safe(second)?).await.map(Opened::Artist),
            _ => Err(Error::Invalid("unsupported YouTube link")),
        }
    }
}

fn safe(id: &str) -> Result<String> {
    let ok = !id.is_empty() && id.len() < 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c));
    if ok { Ok(id.to_owned()) } else { Err(Error::Invalid("bad YouTube id")) }
}

/// Joins the `runs` of a formatted string.
fn runs(value: &Value, pointer: &str) -> Option<String> {
    let joined: String = list(value, &format!("{pointer}/runs")).iter().filter_map(|run| run["text"].as_str()).collect();
    (!joined.trim().is_empty()).then(|| joined.trim().to_owned())
}

fn seconds(value: &str) -> Option<u32> {
    let parts = TIME.captures(value.trim())?;
    let part = |i: usize| parts.get(i).and_then(|m| m.as_str().parse::<u32>().ok()).unwrap_or(0);
    Some(part(1) * 3600 + part(2) * 60 + part(3))
}

/// The largest thumbnail, asked for at 544px when the CDN allows resizing.
fn thumbnail(value: &Value) -> Option<String> {
    static SIZE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"=w\d+-h\d+.*$").unwrap());
    let largest = find_all(value, "thumbnails").into_iter().next()?.as_array()?.last()?;
    let url = text(largest, "/url")?;
    Some(SIZE.replace(&url, "=w544-h544-l90-rj").into_owned())
}

fn watch_url(id: &str) -> String {
    format!("https://music.youtube.com/watch?v={id}")
}

fn rows(raw: &Value) -> Vec<Track> {
    find_all(raw, "musicResponsiveListItemRenderer").into_iter().filter_map(map_row).collect()
}

fn page_id(run: &Value) -> Option<String> {
    text(run, "/navigationEndpoint/browseEndpoint/browseId")
}

const COLUMN: &str = "/musicResponsiveListItemFlexColumnRenderer/text";

fn map_row(row: &Value) -> Option<Track> {
    let columns = list(row, "/flexColumns");
    let first = columns.first()?;
    let id = text(row, "/playlistItemData/videoId").or_else(|| {
        text(first, &format!("{COLUMN}/runs/0/navigationEndpoint/watchEndpoint/videoId"))
    })?;
    let title = runs(first, COLUMN)?;
    let details: Vec<&Value> = columns[1..].iter().flat_map(|column| list(column, &format!("{COLUMN}/runs"))).collect();
    let words = || details.iter().filter_map(|run| run["text"].as_str());
    let duration = text(row, "/fixedColumns/0/musicResponsiveListItemFixedColumnRenderer/text/runs/0/text")
        .as_deref()
        .and_then(seconds)
        .or_else(|| words().find_map(seconds))
        .unwrap_or(0);
    let linked: Vec<(&str, String)> = details
        .iter()
        .filter_map(|run| Some((run["text"].as_str()?, page_id(run)?)))
        .filter(|(_, id)| id.starts_with("UC"))
        .collect();
    let artist = if linked.is_empty() {
        // Unlinked artists come as plain text before the first separator.
        words()
            .take_while(|word| word.trim() != "•" || matches!(word.trim(), "Song" | "Video"))
            .filter(|word| !matches!(word.trim(), "Song" | "Video") && seconds(word).is_none() && !COUNT.is_match(word.trim()))
            .collect::<String>()
            .trim()
            .to_owned()
    } else {
        linked.iter().map(|(name, _)| *name).collect::<Vec<_>>().join(", ")
    };
    Some(Track {
        url: watch_url(&id),
        id: make_id(Source::Youtube, &id),
        source: Source::Youtube,
        title,
        artist,
        artist_id: linked.first().map(|(_, id)| make_id(Source::Youtube, id)),
        artwork: row.get("thumbnail").and_then(thumbnail),
        duration,
        access: Access::Full,
    })
}

fn map_panel(row: &Value) -> Option<Track> {
    let id = text(row, "/videoId")?;
    let byline = list(row, "/longBylineText/runs");
    let artist: String = byline.iter().filter_map(|run| run["text"].as_str()).take_while(|word| word.trim() != "•").collect();
    Some(Track {
        url: watch_url(&id),
        id: make_id(Source::Youtube, &id),
        source: Source::Youtube,
        title: runs(row, "/title")?,
        artist,
        artist_id: byline.iter().filter_map(page_id).find(|id| id.starts_with("UC")).map(|id| make_id(Source::Youtube, &id)),
        artwork: row.get("thumbnail").and_then(thumbnail),
        duration: runs(row, "/lengthText").as_deref().and_then(seconds).unwrap_or(0),
        access: Access::Full,
    })
}

fn collection(id: String, title: String, subtitle: String, artwork: Option<String>) -> Collection {
    Collection {
        url: format!("https://music.youtube.com/browse/{id}"),
        id: make_id(Source::Youtube, &id),
        source: Source::Youtube,
        title,
        subtitle,
        artwork,
        track_count: 0,
        tracks: vec![],
    }
}

fn map_album_row(row: &Value) -> Option<Collection> {
    let id = page_id(row).filter(|id| id.starts_with("MPRE") || id.starts_with("VL"))?;
    let columns = list(row, "/flexColumns");
    let subtitle = columns.get(1).and_then(|column| runs(column, COLUMN)).unwrap_or_default();
    Some(collection(id, runs(columns.first()?, COLUMN)?, subtitle, row.get("thumbnail").and_then(thumbnail)))
}

fn map_card(card: &Value) -> Option<Collection> {
    let id = page_id(card).filter(|id| id.starts_with("MPRE") || id.starts_with("VL"))?;
    Some(collection(id, runs(card, "/title")?, runs(card, "/subtitle").unwrap_or_default(), card.get("thumbnailRenderer").and_then(thumbnail)))
}

fn map_artist_row(row: &Value) -> Option<Artist> {
    let id = page_id(row).filter(|id| id.starts_with("UC"))?;
    Some(Artist {
        url: format!("https://music.youtube.com/channel/{id}"),
        id: make_id(Source::Youtube, &id),
        source: Source::Youtube,
        name: runs(list(row, "/flexColumns").first()?, COLUMN)?,
        artwork: row.get("thumbnail").and_then(thumbnail),
        followers: 0,
        tracks: vec![],
        collections: vec![],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(runs: Value) -> Value {
        json!({"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": runs}}})
    }

    #[test]
    fn reads_a_song_row() {
        let raw = json!({"contents": [{"musicResponsiveListItemRenderer": {
            "playlistItemData": {"videoId": "abcdefghijk"},
            "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                {"url": "https://lh3.googleusercontent.com/x=w60-h60-l90-rj"}, {"url": "https://lh3.googleusercontent.com/x=w120-h120-l90-rj"}
            ]}}},
            "flexColumns": [
                column(json!([{"text": "Envolver"}])),
                column(json!([
                    {"text": "Anitta", "navigationEndpoint": {"browseEndpoint": {"browseId": "UCabc"}}},
                    {"text": " • "}, {"text": "Envolver", "navigationEndpoint": {"browseEndpoint": {"browseId": "MPREb"}}},
                    {"text": " • "}, {"text": "3:14"}
                ]))
            ]
        }}]});
        let track = &rows(&raw)[0];
        assert_eq!((track.title.as_str(), track.artist.as_str(), track.duration), ("Envolver", "Anitta", 194));
        assert_eq!(track.artist_id.as_deref(), Some("yt:UCabc"));
        assert!(track.artwork.as_ref().unwrap().ends_with("=w544-h544-l90-rj"));
    }

    #[test]
    fn reads_an_album_row_without_artist() {
        let raw = json!({"musicResponsiveListItemRenderer": {
            "playlistItemData": {"videoId": "abcdefghijk"},
            "flexColumns": [column(json!([{"text": "Track 1"}])), column(json!([])), column(json!([{"text": "60M plays"}]))],
            "fixedColumns": [{"musicResponsiveListItemFixedColumnRenderer": {"text": {"runs": [{"text": "1:02:03"}]}}}]
        }});
        let track = &rows(&raw)[0];
        assert_eq!((track.artist.as_str(), track.duration), ("", 3723));
    }

    #[test]
    fn parses_times_only() {
        assert_eq!(seconds("3:07"), Some(187));
        assert_eq!(seconds("2024"), None);
    }
}
