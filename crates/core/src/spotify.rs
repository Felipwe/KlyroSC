//! Spotify catalogue: links work without any key (public embed page); search needs
//! the free `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`. Audio is always a match.
use std::sync::LazyLock;
use std::time::{Duration, Instant};

use regex::Regex;
use serde_json::Value;
use tokio::sync::Mutex;
use url::Url;

use crate::error::{Error, Result};
use crate::json::{list, number, text};
use crate::model::{Access, Artist, Collection, Opened, SearchResults, Source, Track, make_id};

static NEXT_DATA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?s)<script id="__NEXT_DATA__"[^>]*>(.*?)</script>"#).unwrap());

#[derive(Clone)]
pub struct Credentials {
    pub id: String,
    pub secret: String,
}

pub struct Spotify {
    http: reqwest::Client,
    credentials: Option<Credentials>,
    token: Mutex<Option<(String, Instant)>>,
}

impl Spotify {
    pub fn new(http: reqwest::Client, credentials: Option<Credentials>) -> Self {
        Self { http, credentials, token: Mutex::default() }
    }

    pub fn can_search(&self) -> bool {
        self.credentials.is_some()
    }

    async fn token(&self) -> Result<String> {
        let credentials = self.credentials.as_ref().ok_or(Error::NotConfigured(Source::Spotify))?;
        let mut slot = self.token.lock().await;
        if let Some((token, until)) = slot.as_ref()
            && *until > Instant::now()
        {
            return Ok(token.clone());
        }
        let raw: Value = self
            .http
            .post("https://accounts.spotify.com/api/token")
            .basic_auth(&credentials.id, Some(&credentials.secret))
            .form(&[("grant_type", "client_credentials")])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let token = text(&raw, "/access_token").ok_or_else(|| Error::Upstream("Spotify gave no token".into()))?;
        let life = number(&raw, "/expires_in").saturating_sub(60);
        *slot = Some((token.clone(), Instant::now() + Duration::from_secs(life)));
        Ok(token)
    }

    pub async fn search(&self, query: &str) -> Result<SearchResults> {
        let raw: Value = self
            .http
            .get("https://api.spotify.com/v1/search")
            .query(&[("q", query), ("type", "track,album,artist"), ("limit", "10")])
            .bearer_auth(self.token().await?)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(SearchResults {
            tracks: list(&raw, "/tracks/items").iter().filter_map(map_api_track).collect(),
            collections: list(&raw, "/albums/items").iter().filter_map(map_api_album).collect(),
            artists: list(&raw, "/artists/items").iter().filter_map(map_api_artist).collect(),
            failed: vec![],
        })
    }

    async fn entity(&self, kind: &str, id: &str) -> Result<Value> {
        let html = self
            .http
            .get(format!("https://open.spotify.com/embed/{kind}/{id}"))
            .send()
            .await?
            .error_for_status()?
            .text()
            .await?;
        parse_entity(&html)
    }

    /// Raw ids keep their kind (`playlist:37i9…`) because Spotify needs it to look them up.
    pub async fn collection(&self, raw_id: &str) -> Result<Collection> {
        let (kind, id) = raw_id.split_once(':').ok_or(Error::NotFound)?;
        if !matches!(kind, "playlist" | "album" | "artist") {
            return Err(Error::NotFound);
        }
        map_entity(kind, id, &self.entity(kind, id).await?)
    }

    pub async fn open(&self, url: &Url) -> Result<Opened> {
        let target = if matches!(url.host_str(), Some("spotify.link" | "spotify.app.link")) {
            self.http.get(url.clone()).send().await?.url().clone()
        } else {
            url.clone()
        };
        if target.host_str() != Some("open.spotify.com") {
            return Err(Error::Invalid("not a Spotify link"));
        }
        let (kind, id) = parse_path(target.path()).ok_or(Error::Invalid("unsupported Spotify link"))?;
        let entity = self.entity(&kind, &id).await?;
        if kind == "track" {
            return map_entity_track(&id, &entity).map(Opened::Track).ok_or(Error::NotFound);
        }
        map_entity(&kind, &id, &entity).map(Opened::Collection)
    }
}

/// `/intl-pt/track/ID` → (`track`, `ID`)
fn parse_path(path: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty() && !p.starts_with("intl-") && *p != "embed").collect();
    let [kind, id, ..] = parts.as_slice() else { return None };
    let ok = matches!(*kind, "track" | "album" | "playlist" | "artist") && id.len() == 22 && id.chars().all(|c| c.is_ascii_alphanumeric());
    ok.then(|| ((*kind).to_owned(), (*id).to_owned()))
}

fn parse_entity(html: &str) -> Result<Value> {
    let data = NEXT_DATA.captures(html).ok_or_else(|| Error::Upstream("Spotify embed changed".into()))?;
    let mut data: Value = serde_json::from_str(&data[1]).map_err(|_| Error::Upstream("Spotify embed changed".into()))?;
    data.pointer_mut("/props/pageProps/state/data/entity").map(Value::take).ok_or(Error::NotFound)
}

fn cover(entity: &Value) -> Option<String> {
    let images = [list(entity, "/coverArt/sources"), list(entity, "/visualIdentity/image")].concat();
    images
        .iter()
        .max_by_key(|image| number(image, "/width").max(number(image, "/maxWidth")))
        .and_then(|image| text(image, "/url"))
}

fn spotify_track(id: &str, title: String, artist: String, artwork: Option<String>, millis: u64) -> Track {
    Track {
        id: make_id(Source::Spotify, id),
        source: Source::Spotify,
        title,
        artist,
        artist_id: None,
        artwork,
        duration: (millis / 1000) as u32,
        url: format!("https://open.spotify.com/track/{id}"),
        access: Access::Match,
    }
}

fn names(value: &Value, pointer: &str) -> String {
    list(value, pointer).iter().filter_map(|artist| text(artist, "/name")).collect::<Vec<_>>().join(", ")
}

fn map_entity_track(id: &str, entity: &Value) -> Option<Track> {
    let title = text(entity, "/name").or_else(|| text(entity, "/title"))?;
    Some(spotify_track(id, title, names(entity, "/artists"), cover(entity), number(entity, "/duration")))
}

fn map_entity(kind: &str, id: &str, entity: &Value) -> Result<Collection> {
    let title = text(entity, "/name").or_else(|| text(entity, "/title")).ok_or(Error::NotFound)?;
    let artwork = cover(entity);
    // Only albums share one cover; playlist rows come without artwork.
    let row_art = if kind == "album" { artwork.clone() } else { None };
    let tracks: Vec<Track> = list(entity, "/trackList")
        .iter()
        .filter_map(|row| {
            let uri = text(row, "/uri")?;
            let id = uri.strip_prefix("spotify:track:")?;
            let artist = text(row, "/subtitle").unwrap_or_default().replace('\u{a0}', " ");
            Some(spotify_track(id, text(row, "/title")?, artist, row_art.clone(), number(row, "/duration")))
        })
        .collect();
    Ok(Collection {
        id: make_id(Source::Spotify, &format!("{kind}:{id}")),
        source: Source::Spotify,
        title,
        subtitle: text(entity, "/subtitle").unwrap_or_else(|| "Spotify".into()),
        artwork,
        track_count: tracks.len() as u32,
        url: format!("https://open.spotify.com/{kind}/{id}"),
        tracks,
    })
}

fn map_api_track(raw: &Value) -> Option<Track> {
    let id = text(raw, "/id")?;
    Some(spotify_track(&id, text(raw, "/name")?, names(raw, "/artists"), text(raw, "/album/images/0/url"), number(raw, "/duration_ms")))
}

fn map_api_album(raw: &Value) -> Option<Collection> {
    let id = text(raw, "/id")?;
    Some(Collection {
        url: format!("https://open.spotify.com/album/{id}"),
        id: make_id(Source::Spotify, &format!("album:{id}")),
        source: Source::Spotify,
        title: text(raw, "/name")?,
        subtitle: names(raw, "/artists"),
        artwork: text(raw, "/images/0/url"),
        track_count: number(raw, "/total_tracks") as u32,
        tracks: vec![],
    })
}

fn map_api_artist(raw: &Value) -> Option<Artist> {
    let id = text(raw, "/id")?;
    Some(Artist {
        url: format!("https://open.spotify.com/artist/{id}"),
        id: make_id(Source::Spotify, &format!("artist:{id}")),
        source: Source::Spotify,
        name: text(raw, "/name")?,
        artwork: text(raw, "/images/0/url"),
        followers: number(raw, "/followers/total"),
        tracks: vec![],
        collections: vec![],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_links_with_locale() {
        let id = "4uLU6hMCjMI75M1A2tKUQC";
        assert_eq!(parse_path(&format!("/intl-pt/track/{id}")), Some(("track".into(), id.into())));
        assert_eq!(parse_path("/track/../../x"), None);
        assert_eq!(parse_path(&format!("/episode/{id}")), None);
    }

    #[test]
    fn reads_an_embedded_playlist() {
        let html = r#"<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{
            "name":"Mix","subtitle":"Ana","coverArt":{"sources":[{"url":"https://i/s.jpg","width":64},{"url":"https://i/l.jpg","width":640}]},
            "trackList":[{"uri":"spotify:track:4uLU6hMCjMI75M1A2tKUQC","title":"Song","subtitle":"A, B","duration":212000},{"uri":"spotify:episode:x","title":"Pod"}]
        }}}}}}</script>"#;
        let list = map_entity("playlist", "x", &parse_entity(html).unwrap()).unwrap();
        assert_eq!((list.title.as_str(), list.tracks.len()), ("Mix", 1));
        assert_eq!((list.tracks[0].artist.as_str(), list.tracks[0].duration), ("A,\u{20}B", 212));
        assert_eq!(list.artwork.as_deref(), Some("https://i/l.jpg"));
        assert_eq!(list.tracks[0].access, Access::Match);
    }
}
