//! XmrSC engine: one catalogue over SoundCloud, YouTube Music and Spotify.
mod charts;
pub mod error;
mod json;
mod lyrics;
pub mod matching;
pub mod model;
mod soundcloud;
mod spotify;
mod youtube;

use std::collections::HashSet;
use std::time::Duration;

use moka::future::Cache;
use url::Url;

pub use error::{Error, Result};
use model::*;
use soundcloud::SoundCloud;
pub use spotify::Credentials;
use spotify::Spotify;
use youtube::YouTube;

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

/// Optional keys. Without them everything still runs, with the limits noted in the README.
#[derive(Clone, Default)]
pub struct Keys {
    pub soundcloud: Option<String>,
    pub spotify: Option<Credentials>,
}

pub struct Engine {
    http: reqwest::Client,
    soundcloud: SoundCloud,
    youtube: YouTube,
    spotify: Spotify,
    home: Cache<String, Vec<Section>>,
    searches: Cache<String, SearchResults>,
    collections: Cache<String, Collection>,
    artists: Cache<String, Artist>,
    matches: Cache<String, Vec<Track>>,
    lyrics: Cache<String, Lyrics>,
}

fn cache<V: Clone + Send + Sync + 'static>(entries: u64, minutes: u64) -> Cache<String, V> {
    Cache::builder().max_capacity(entries).time_to_live(Duration::from_secs(minutes * 60)).build()
}

/// Alternates sources so none of them buries the others.
fn interleave<T>(lists: Vec<Vec<T>>) -> Vec<T> {
    let mut iters: Vec<_> = lists.into_iter().map(Vec::into_iter).collect();
    let mut out = Vec::new();
    loop {
        let before = out.len();
        out.extend(iters.iter_mut().filter_map(Iterator::next));
        if out.len() == before {
            return out;
        }
    }
}

/// A source counts as failed only when none of its searches answered.
fn gather(tracks: Result<Vec<Track>>, collections: Result<Vec<Collection>>, artists: Result<Vec<Artist>>) -> Result<SearchResults> {
    match (tracks, collections, artists) {
        (Err(error), Err(_), Err(_)) => Err(error),
        (tracks, collections, artists) => Ok(SearchResults {
            tracks: tracks.unwrap_or_default(),
            collections: collections.unwrap_or_default(),
            artists: artists.unwrap_or_default(),
            failed: vec![],
        }),
    }
}

impl Engine {
    pub fn new(keys: Keys) -> Result<Self> {
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        Ok(Self {
            soundcloud: SoundCloud::new(http.clone(), keys.soundcloud),
            youtube: YouTube::new(http.clone()),
            spotify: Spotify::new(http.clone(), keys.spotify),
            http,
            home: cache(64, 45),
            searches: cache(1_000, 15),
            collections: cache(300, 15),
            artists: cache(300, 30),
            matches: cache(5_000, 6 * 60),
            lyrics: cache(1_000, 24 * 60),
        })
    }

    pub fn spotify_search(&self) -> bool {
        self.spotify.can_search()
    }

    pub async fn home(&self, country: &str) -> Result<Vec<Section>> {
        let key = country.to_lowercase();
        if let Some(hit) = self.home.get(&key).await {
            return Ok(hit);
        }
        let (charts, mixes) = tokio::join!(charts::most_played(&self.http, &key), self.soundcloud.sections());
        let mut sections = Vec::new();
        let complete = charts.is_ok() && mixes.is_ok();
        match charts {
            Ok(tracks) if !tracks.is_empty() => {
                sections.push(Section { key: "charts".into(), title: String::new(), tracks, collections: vec![] });
            }
            Ok(_) => {}
            Err(error) => tracing::warn!(%error, "charts unavailable"),
        }
        match mixes {
            Ok(mixes) => sections.extend(mixes),
            Err(error) if sections.is_empty() => return Err(error),
            Err(error) => tracing::warn!(%error, "SoundCloud selections unavailable"),
        }
        if complete {
            self.home.insert(key, sections.clone()).await;
        }
        Ok(sections)
    }

    /// Searches one source, or all of them at once.
    pub async fn search(&self, query: &str, only: Option<Source>) -> Result<SearchResults> {
        let query = query.trim();
        if query.is_empty() || query.chars().count() > 200 {
            return Err(Error::Invalid("bad query"));
        }
        let key = format!("{only:?}:{}", query.to_lowercase());
        if let Some(hit) = self.searches.get(&key).await {
            return Ok(hit);
        }
        let wants = |source| only.is_none_or(|only| only == source);
        let youtube = async {
            if !wants(Source::Youtube) {
                return None;
            }
            let (tracks, collections, artists) = tokio::join!(
                self.youtube.search_songs(query),
                self.youtube.search_albums(query),
                self.youtube.search_artists(query)
            );
            Some(gather(tracks, collections, artists))
        };
        let soundcloud = async {
            if !wants(Source::Soundcloud) {
                return None;
            }
            let (tracks, collections, artists) = tokio::join!(
                self.soundcloud.search_tracks(query, 30),
                self.soundcloud.search_collections(query),
                self.soundcloud.search_artists(query)
            );
            Some(gather(tracks, collections, artists))
        };
        let spotify = async {
            if only != Some(Source::Spotify) && !(only.is_none() && self.spotify.can_search()) {
                return None;
            }
            Some(self.spotify.search(query).await)
        };
        let (youtube, soundcloud, spotify) = tokio::join!(youtube, soundcloud, spotify);

        let (mut results, mut failed, mut last) = (Vec::new(), Vec::new(), None);
        for (source, result) in [(Source::Youtube, youtube), (Source::Soundcloud, soundcloud), (Source::Spotify, spotify)] {
            match result {
                Some(Ok(found)) => results.push(found),
                Some(Err(error)) => {
                    tracing::warn!(?source, %error, "search failed");
                    failed.push(source);
                    last = Some(error);
                }
                None => {}
            }
        }
        if results.is_empty() {
            return Err(last.unwrap_or(Error::Invalid("bad source")));
        }
        let (mut tracks, mut collections, mut artists) = (vec![], vec![], vec![]);
        for found in results {
            tracks.push(found.tracks);
            collections.push(found.collections);
            artists.push(found.artists);
        }
        let merged = SearchResults {
            tracks: interleave(tracks),
            collections: interleave(collections),
            artists: interleave(artists),
            failed,
        };
        if merged.failed.is_empty() {
            self.searches.insert(key, merged.clone()).await;
        }
        Ok(merged)
    }

    /// Opens a pasted link from any supported service.
    pub async fn open(&self, link: &str) -> Result<Opened> {
        let url = Url::parse(link.trim()).map_err(|_| Error::Invalid("bad link"))?;
        if url.scheme() != "https" {
            return Err(Error::Invalid("bad link"));
        }
        match url.host_str().unwrap_or_default() {
            "soundcloud.com" | "www.soundcloud.com" | "m.soundcloud.com" | "on.soundcloud.com" => self.soundcloud.open(&url).await,
            "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com" | "youtu.be" => self.youtube.open(&url).await,
            "open.spotify.com" | "spotify.link" | "spotify.app.link" => self.spotify.open(&url).await,
            _ => Err(Error::Invalid("unsupported link")),
        }
    }

    pub async fn collection(&self, id: &str) -> Result<Collection> {
        if let Some(hit) = self.collections.get(id).await {
            return Ok(hit);
        }
        let found = match split_id(id).ok_or(Error::NotFound)? {
            (Source::Soundcloud, raw) => match raw.strip_prefix("likes:") {
                Some(user) => self.soundcloud.likes(user).await?,
                None => self.soundcloud.collection(raw).await?,
            },
            (Source::Youtube, raw) => self.youtube.collection(raw).await?,
            (Source::Spotify, raw) => self.spotify.collection(raw).await?,
            (Source::Catalog, _) => return Err(Error::NotFound),
        };
        self.collections.insert(id.to_owned(), found.clone()).await;
        Ok(found)
    }

    pub async fn artist(&self, id: &str) -> Result<Artist> {
        if let Some(hit) = self.artists.get(id).await {
            return Ok(hit);
        }
        let found = match split_id(id).ok_or(Error::NotFound)? {
            (Source::Soundcloud, raw) => self.soundcloud.artist(raw).await?,
            (Source::Youtube, raw) => self.youtube.artist(raw).await?,
            (Source::Spotify, raw) => {
                let top = self.spotify.collection(raw).await?;
                Artist {
                    id: id.to_owned(),
                    source: Source::Spotify,
                    name: top.title,
                    artwork: top.artwork,
                    followers: 0,
                    url: top.url,
                    tracks: top.tracks,
                    collections: vec![],
                }
            }
            (Source::Catalog, _) => return Err(Error::NotFound),
        };
        self.artists.insert(id.to_owned(), found.clone()).await;
        Ok(found)
    }

    /// Similar songs, used by the automatic radio.
    pub async fn related(&self, track: &Track) -> Result<Vec<Track>> {
        match split_id(&track.id).ok_or(Error::NotFound)? {
            (Source::Soundcloud, raw) => self.soundcloud.related(raw).await,
            (Source::Youtube, raw) => self.youtube.related(raw).await,
            _ => {
                let matched = self.candidates(track).await;
                let seed = matched.iter().find(|t| t.source == Source::Youtube).ok_or(Error::NotFound)?;
                let (_, raw) = split_id(&seed.id).ok_or(Error::NotFound)?;
                self.youtube.related(raw).await
            }
        }
    }

    pub async fn lyrics(&self, track: &Track) -> Result<Lyrics> {
        let key = format!("{}|{}|{}", track.artist, track.title, track.duration);
        if let Some(hit) = self.lyrics.get(&key).await {
            return Ok(hit);
        }
        let found = lyrics::fetch(&self.http, track).await?;
        self.lyrics.insert(key, found.clone()).await;
        Ok(found)
    }

    /// The same recording in the sources that can play it, best first.
    async fn candidates(&self, track: &Track) -> Vec<Track> {
        let key = format!("{}|{}|{}", track.artist, track.title, track.duration);
        if let Some(hit) = self.matches.get(&key).await {
            return hit;
        }
        let query = matching::query_for(track);
        let (songs, videos, uploads) = tokio::join!(
            self.youtube.search_songs(&query),
            self.youtube.search_videos(&query),
            self.soundcloud.search_tracks(&query, 20)
        );
        let complete = songs.is_ok() && videos.is_ok() && uploads.is_ok();
        let mut seen = HashSet::new();
        let pool: Vec<Track> = [songs, videos, uploads]
            .into_iter()
            .flat_map(|found| {
                found.unwrap_or_else(|error| {
                    tracing::warn!(%error, "match search failed");
                    vec![]
                })
            })
            .filter(|t| t.access == Access::Full && seen.insert(t.id.clone()))
            .collect();
        let ranked = matching::rank(track, pool);
        if complete {
            self.matches.insert(key, ranked.clone()).await;
        }
        ranked
    }

    /// Finds something playable for a track.
    ///
    /// The original is used whenever its source serves it in full. Otherwise, with
    /// `allow_match`, the same recording is looked up in the other sources. `exclude`
    /// lists ids that already failed on the listener's side.
    pub async fn play(&self, track: &Track, allow_match: bool, exclude: &[String]) -> Result<Playback> {
        let (source, raw) = split_id(&track.id).ok_or(Error::Invalid("bad track id"))?;
        let mut sample = None;
        let mut wanted = track.clone();
        if !exclude.contains(&track.id) {
            match source {
                Source::Youtube => {
                    let stream = Stream::Youtube { id: raw.to_owned() };
                    return Ok(Playback { stream, via: wanted, matched: false, preview: false });
                }
                Source::Soundcloud => match self.soundcloud.stream(raw).await {
                    Ok((fresh, Some((stream, false)))) => {
                        return Ok(Playback { stream, via: fresh, matched: false, preview: false });
                    }
                    Ok((fresh, Some((stream, true)))) => {
                        wanted = fresh.clone();
                        sample = Some(Playback { stream, via: fresh, matched: false, preview: true });
                    }
                    Ok((fresh, None)) => wanted = fresh,
                    Err(error) => tracing::warn!(%error, "SoundCloud stream failed"),
                },
                Source::Spotify | Source::Catalog => {}
            }
        }
        if allow_match || matches!(source, Source::Spotify | Source::Catalog) {
            let mut options = self.candidates(&wanted).await;
            // The embed refused one: it probably refuses the next too (region, label), so
            // the other source goes first.
            if exclude.iter().any(|id| id.starts_with("yt:")) {
                options.sort_by_key(|option| option.source == Source::Youtube);
            }
            for option in options.into_iter().filter(|t| t.id != track.id && !exclude.contains(&t.id)).take(6) {
                let Some((source, raw)) = split_id(&option.id) else { continue };
                let stream = if source == Source::Youtube {
                    Stream::Youtube { id: raw.to_owned() }
                } else {
                    match self.soundcloud.stream(raw).await {
                        Ok((_, Some((stream, false)))) => stream,
                        _ => continue,
                    }
                };
                return Ok(Playback { stream, via: option, matched: true, preview: false });
            }
        }
        sample.ok_or(Error::Unplayable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interleaves_uneven_lists() {
        assert_eq!(interleave(vec![vec![1, 4], vec![2], vec![3, 5, 6]]), [1, 2, 3, 4, 5, 6]);
    }

    #[tokio::test]
    async fn only_known_https_links_are_opened() {
        let engine = Engine::new(Keys::default()).unwrap();
        for link in ["http://soundcloud.com/a/b", "https://127.0.0.1/", "file:///etc/passwd", "https://soundcloud.com.evil.example/a", "x"] {
            assert!(matches!(engine.open(link).await, Err(Error::Invalid(_))), "{link}");
        }
    }
}
