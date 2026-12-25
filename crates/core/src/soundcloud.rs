use std::sync::LazyLock;
use std::time::{Duration, Instant};

use futures::future::join_all;
use regex::Regex;
use serde_json::Value;
use tokio::sync::Mutex;
use url::Url;

use crate::error::{Error, Result};
use crate::json::{list, number, text};
use crate::model::{Access, Artist, Collection, Opened, Section, Source, Stream, Track, make_id};

const API: &str = "https://api-v2.soundcloud.com";
const HOME: &str = "https://soundcloud.com";
const CLIENT_ID_TTL: Duration = Duration::from_secs(12 * 3600);
/// Keeps an outage from turning every search into another attempt.
const FAILURE_TTL: Duration = Duration::from_secs(120);

static SCRIPT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"src="(https://a-v2\.sndcdn\.com/assets/[^"]+\.js)""#).unwrap());
static CLIENT_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"client_id\s*[:=]\s*"([A-Za-z0-9]{32})""#).unwrap());

pub struct SoundCloud {
    http: reqwest::Client,
    /// Set by whoever runs the server; otherwise the public web id is discovered.
    configured: Option<String>,
    discovered: Mutex<Option<(Result<String>, Instant)>>,
}

impl SoundCloud {
    pub fn new(http: reqwest::Client, client_id: Option<String>) -> Self {
        Self { http, configured: client_id, discovered: Mutex::default() }
    }

    /// The lock is held while discovering so concurrent callers share one refresh.
    async fn client_id(&self, rejected: Option<&str>) -> Result<String> {
        if let Some(id) = &self.configured {
            return Ok(id.clone());
        }
        let mut slot = self.discovered.lock().await;
        if let Some((outcome, at)) = slot.as_ref() {
            let life = if outcome.is_ok() { CLIENT_ID_TTL } else { FAILURE_TTL };
            if at.elapsed() < life && (rejected.is_none() || outcome.as_deref().ok() != rejected) {
                return outcome.clone();
            }
        }
        let outcome = self.discover().await;
        *slot = Some((outcome.clone(), Instant::now()));
        outcome
    }

    async fn discover(&self) -> Result<String> {
        let response = self.http.get(HOME).send().await?.error_for_status()?;
        if response.headers().contains_key("x-amzn-waf-action") {
            // Usual for data centres. It is their call: nothing here works around it.
            return Err(Error::Upstream("SoundCloud refuses this network; set SOUNDCLOUD_CLIENT_ID".into()));
        }
        let html = response.text().await?;
        if let Some(found) = CLIENT_ID.captures(&html) {
            return Ok(found[1].to_owned());
        }
        let scripts: Vec<&str> = SCRIPT.captures_iter(&html).filter_map(|c| c.get(1)).map(|m| m.as_str()).collect();
        for script in scripts.into_iter().rev() {
            let Ok(response) = self.http.get(script).send().await else { continue };
            let Ok(body) = response.text().await else { continue };
            if let Some(found) = CLIENT_ID.captures(&body) {
                return Ok(found[1].to_owned());
            }
        }
        Err(Error::Upstream("SoundCloud client id not found".into()))
    }

    async fn get(&self, path: &str, params: &[(&str, &str)]) -> Result<Value> {
        let url = Url::parse_with_params(&format!("{API}{path}"), params).map_err(|_| Error::Invalid("bad path"))?;
        self.get_url(url).await
    }

    async fn get_url(&self, url: Url) -> Result<Value> {
        // Stream and paging urls come from upstream JSON: never follow them elsewhere.
        if url.scheme() != "https" || url.host_str() != Some("api-v2.soundcloud.com") {
            return Err(Error::Invalid("unexpected SoundCloud url"));
        }
        let id = self.client_id(None).await?;
        let first = self.http.get(url.clone()).query(&[("client_id", &id)]).send().await?;
        let response = if matches!(first.status().as_u16(), 401 | 403) {
            let id = self.client_id(Some(&id)).await?;
            self.http.get(url).query(&[("client_id", &id)]).send().await?
        } else {
            first
        };
        Ok(response.error_for_status()?.json().await?)
    }

    pub async fn search_tracks(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let raw = self.get("/search/tracks", &[("q", query), ("limit", &limit.to_string())]).await?;
        Ok(organic(&raw).filter_map(map_track).collect())
    }

    pub async fn search_collections(&self, query: &str) -> Result<Vec<Collection>> {
        let raw = self.get("/search/playlists", &[("q", query), ("limit", "18")]).await?;
        Ok(organic(&raw).filter_map(map_collection).collect())
    }

    pub async fn search_artists(&self, query: &str) -> Result<Vec<Artist>> {
        let raw = self.get("/search/users", &[("q", query), ("limit", "12")]).await?;
        Ok(organic(&raw).filter_map(map_artist).collect())
    }

    pub async fn sections(&self) -> Result<Vec<Section>> {
        let raw = self.get("/mixed-selections", &[("limit", "8")]).await?;
        Ok(list(&raw, "/collection")
            .iter()
            .filter_map(|entry| {
                let collections: Vec<_> = list(entry, "/items/collection").iter().filter_map(map_collection).collect();
                (!collections.is_empty()).then(|| Section {
                    key: String::new(),
                    title: text(entry, "/title").unwrap_or_default(),
                    tracks: vec![],
                    collections,
                })
            })
            .collect())
    }

    async fn tracks_by_id(&self, ids: &[u64]) -> Vec<Value> {
        let batches = ids.chunks(50).map(|chunk| async move {
            let ids = chunk.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
            self.get("/tracks", &[("ids", &ids)]).await.ok()
        });
        join_all(batches)
            .await
            .into_iter()
            .flatten()
            .filter_map(|raw| if let Value::Array(items) = raw { Some(items) } else { None })
            .flatten()
            .collect()
    }

    pub async fn collection(&self, raw_id: &str) -> Result<Collection> {
        let path = if raw_id.contains("system-playlists") {
            format!("/system-playlists/{raw_id}")
        } else {
            format!("/playlists/{raw_id}")
        };
        self.hydrate(self.get(&path, &[]).await?).await
    }

    /// Playlists only embed their first tracks; the rest are bare ids.
    async fn hydrate(&self, raw: Value) -> Result<Collection> {
        let mut collection = map_collection(&raw).ok_or(Error::NotFound)?;
        let entries = list(&raw, "/tracks");
        let missing: Vec<u64> = entries
            .iter()
            .filter(|t| t.get("title").is_none())
            .map(|t| number(t, "/id"))
            .filter(|id| *id > 0)
            .take(500)
            .collect();
        let fetched = self.tracks_by_id(&missing).await;
        collection.tracks = entries
            .iter()
            .filter_map(|entry| {
                map_track(entry).or_else(|| {
                    let id = number(entry, "/id");
                    fetched.iter().find(|t| number(t, "/id") == id).and_then(map_track)
                })
            })
            .collect();
        collection.track_count = collection.track_count.max(collection.tracks.len() as u32);
        Ok(collection)
    }

    pub async fn artist(&self, raw_id: &str) -> Result<Artist> {
        let profile = format!("/users/{raw_id}");
        let (uploads, playlists) = (format!("{profile}/tracks"), format!("{profile}/playlists"));
        let (user, tracks, lists) = tokio::join!(
            self.get(&profile, &[]),
            self.get(&uploads, &[("limit", "50")]),
            self.get(&playlists, &[("limit", "20")]),
        );
        let mut artist = map_artist(&user?).ok_or(Error::NotFound)?;
        artist.tracks = tracks.map(|raw| organic(&raw).filter_map(map_track).collect()).unwrap_or_default();
        artist.collections = lists.map(|raw| organic(&raw).filter_map(map_collection).collect()).unwrap_or_default();
        Ok(artist)
    }

    /// Public likes of a profile, as a collection the listener can save.
    pub async fn likes(&self, raw_id: &str) -> Result<Collection> {
        let user = map_artist(&self.get(&format!("/users/{raw_id}"), &[]).await?).ok_or(Error::NotFound)?;
        let mut tracks = Vec::new();
        let mut raw = self.get(&format!("/users/{raw_id}/track_likes"), &[("limit", "100")]).await?;
        for _ in 0..10 {
            tracks.extend(list(&raw, "/collection").iter().filter_map(|e| map_track(e.get("track")?)));
            let Some(next) = text(&raw, "/next_href").and_then(|href| Url::parse(&href).ok()) else { break };
            raw = match self.get_url(next).await {
                Ok(page) => page,
                Err(_) => break,
            };
        }
        Ok(Collection {
            id: make_id(Source::Soundcloud, &format!("likes:{raw_id}")),
            source: Source::Soundcloud,
            title: user.name.clone(),
            subtitle: "SoundCloud likes".into(),
            artwork: user.artwork,
            track_count: tracks.len() as u32,
            url: format!("{}/likes", user.url),
            tracks,
        })
    }

    pub async fn related(&self, raw_id: &str) -> Result<Vec<Track>> {
        let raw = self.get(&format!("/tracks/{raw_id}/related"), &[("limit", "25")]).await?;
        Ok(list(&raw, "/collection").iter().filter_map(map_track).collect())
    }

    pub async fn open(&self, url: &Url) -> Result<Opened> {
        let mut target = url.clone();
        if url.host_str() == Some("on.soundcloud.com") {
            target = self.http.get(url.clone()).send().await?.url().clone();
        }
        if !matches!(target.host_str(), Some("soundcloud.com" | "www.soundcloud.com" | "m.soundcloud.com")) {
            return Err(Error::Invalid("not a SoundCloud link"));
        }
        let likes = target.path().trim_end_matches('/').ends_with("/likes");
        if likes {
            let profile = target.path().trim_end_matches('/').trim_end_matches("/likes").to_owned();
            target.set_path(&profile);
        }
        let raw = self.get("/resolve", &[("url", target.as_str())]).await?;
        match raw.get("kind").and_then(Value::as_str) {
            Some("track") => map_track(&raw).map(Opened::Track).ok_or(Error::NotFound),
            Some("playlist" | "system-playlist") => self.hydrate(raw).await.map(Opened::Collection),
            Some("user") => {
                let id = number(&raw, "/id").to_string();
                if likes {
                    self.likes(&id).await.map(Opened::Collection)
                } else {
                    self.artist(&id).await.map(Opened::Artist)
                }
            }
            _ => Err(Error::NotFound),
        }
    }

    /// The best stream SoundCloud offers for a track, and whether it is only a sample.
    pub async fn stream(&self, raw_id: &str) -> Result<(Track, Option<(Stream, bool)>)> {
        let raw = self.get(&format!("/tracks/{raw_id}"), &[]).await?;
        let track = map_track(&raw).ok_or(Error::NotFound)?;
        let authorization = text(&raw, "/track_authorization").unwrap_or_default();
        for option in transcodings(&raw) {
            let Ok(mut url) = Url::parse(&option.url) else { continue };
            url.query_pairs_mut().append_pair("track_authorization", &authorization);
            let Ok(answer) = self.get_url(url).await else { continue };
            let Some(url) = text(&answer, "/url") else { continue };
            let stream = if option.progressive { Stream::Progressive { url } } else { Stream::Hls { url } };
            return Ok((track, Some((stream, option.snipped))));
        }
        Ok((track, None))
    }
}

struct Transcoding {
    url: String,
    progressive: bool,
    snipped: bool,
}

/// Open transcodings, full ones first, then the ones that need no HLS engine.
/// DRM-protected formats are left out: those tracks play through a match.
fn transcodings(raw: &Value) -> Vec<Transcoding> {
    let mut out: Vec<Transcoding> = list(raw, "/media/transcodings")
        .iter()
        .filter_map(|entry| {
            let progressive = match entry.pointer("/format/protocol")?.as_str()? {
                "progressive" => true,
                "hls" => false,
                _ => return None,
            };
            Some(Transcoding {
                url: text(entry, "/url")?,
                progressive,
                snipped: entry.get("snipped").and_then(Value::as_bool).unwrap_or(false),
            })
        })
        .collect();
    out.sort_by_key(|t| (t.snipped, !t.progressive));
    out
}

/// Search results without the promoted entries.
fn organic(raw: &Value) -> impl Iterator<Item = &Value> {
    list(raw, "/collection").iter().filter(|entry| entry.get("promoted_urn").is_none_or(Value::is_null))
}

fn artwork(raw: &Value, pointers: &[&str]) -> Option<String> {
    let url = pointers.iter().find_map(|pointer| text(raw, pointer))?;
    Some(url.replace("-large.", "-t500x500."))
}

fn map_track(raw: &Value) -> Option<Track> {
    let id = number(raw, "/id");
    let title = text(raw, "/title")?;
    if id == 0 {
        return None;
    }
    let (length, full) = (number(raw, "/duration"), number(raw, "/full_duration"));
    let access = match raw.get("policy").and_then(Value::as_str) {
        Some("SNIP") => Access::Preview,
        Some("BLOCK") => Access::Blocked,
        _ if length > 0 && full > length * 3 / 2 => Access::Preview,
        _ => Access::Full,
    };
    Some(Track {
        id: make_id(Source::Soundcloud, &id.to_string()),
        source: Source::Soundcloud,
        title,
        artist: text(raw, "/publisher_metadata/artist")
            .or_else(|| text(raw, "/user/username"))
            .unwrap_or_default(),
        artist_id: Some(number(raw, "/user/id")).filter(|id| *id > 0).map(|id| make_id(Source::Soundcloud, &id.to_string())),
        artwork: artwork(raw, &["/artwork_url", "/user/avatar_url"]),
        duration: (full.max(length) / 1000) as u32,
        url: text(raw, "/permalink_url").unwrap_or_default(),
        access,
    })
}

fn map_collection(raw: &Value) -> Option<Collection> {
    let title = text(raw, "/title")?;
    let id = match number(raw, "/id") {
        0 => text(raw, "/urn").or_else(|| text(raw, "/id"))?,
        id => id.to_string(),
    };
    let tracks = list(raw, "/tracks");
    Some(Collection {
        id: make_id(Source::Soundcloud, &id),
        source: Source::Soundcloud,
        title,
        subtitle: text(raw, "/user/username").unwrap_or_else(|| "SoundCloud".into()),
        artwork: artwork(raw, &["/artwork_url", "/calculated_artwork_url", "/tracks/0/artwork_url"]),
        track_count: (number(raw, "/track_count") as usize).max(tracks.len()) as u32,
        url: text(raw, "/permalink_url").unwrap_or_default(),
        tracks: vec![],
    })
}

fn map_artist(raw: &Value) -> Option<Artist> {
    let id = number(raw, "/id");
    let name = text(raw, "/username")?;
    (id > 0).then(|| Artist {
        id: make_id(Source::Soundcloud, &id.to_string()),
        source: Source::Soundcloud,
        name,
        artwork: artwork(raw, &["/avatar_url"]),
        followers: number(raw, "/followers_count"),
        url: text(raw, "/permalink_url").unwrap_or_default(),
        tracks: vec![],
        collections: vec![],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn go_plus_tracks_are_previews_with_their_full_length() {
        let track = map_track(&json!({
            "id": 7, "title": "Song", "policy": "SNIP", "duration": 30000, "full_duration": 201000,
            "artwork_url": "https://i1.sndcdn.com/a-large.jpg", "user": {"id": 3, "username": "Band"}
        }))
        .unwrap();
        assert_eq!((track.access, track.duration), (Access::Preview, 201));
        assert_eq!(track.artwork.unwrap(), "https://i1.sndcdn.com/a-t500x500.jpg");
        assert_eq!(track.artist_id.unwrap(), "sc:3");
        let blocked = map_track(&json!({"id": 7, "title": "Song", "policy": "BLOCK"})).unwrap();
        assert_eq!(blocked.access, Access::Blocked);
    }

    #[test]
    fn transcodings_skip_drm_and_prefer_full_streams() {
        let raw = json!({"media": {"transcodings": [
            {"url": "a", "snipped": true, "format": {"protocol": "progressive"}},
            {"url": "b", "snipped": false, "format": {"protocol": "ctr-encrypted-hls"}},
            {"url": "c", "snipped": false, "format": {"protocol": "hls"}}
        ]}});
        let urls: Vec<_> = transcodings(&raw).into_iter().map(|t| t.url).collect();
        assert_eq!(urls, ["c", "a"]);
    }

    #[test]
    fn promoted_results_are_dropped() {
        let raw = json!({"collection": [{"id": 1, "title": "Ad", "promoted_urn": "x"}, {"id": 2, "title": "Real"}]});
        assert_eq!(organic(&raw).filter_map(map_track).count(), 1);
    }

    #[tokio::test]
    async fn never_requests_foreign_hosts() {
        let sc = SoundCloud::new(reqwest::Client::new(), None);
        let result = sc.get_url(Url::parse("https://evil.example/x").unwrap()).await;
        assert!(matches!(result, Err(Error::Invalid(_))));
    }
}
