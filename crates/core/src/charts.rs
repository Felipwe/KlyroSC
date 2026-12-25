use serde_json::Value;

use crate::error::{Error, Result};
use crate::json::{list, text};
use crate::model::{Access, Source, Track, make_id};

/// Most played songs of a country today (Apple's public feed). Metadata only, so
/// opening the home page costs one request instead of one search per song.
pub async fn most_played(http: &reqwest::Client, country: &str) -> Result<Vec<Track>> {
    if country.len() != 2 || !country.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err(Error::Invalid("bad country"));
    }
    let url = format!("https://rss.marketingtools.apple.com/api/v2/{}/music/most-played/50/songs.json", country.to_lowercase());
    let raw: Value = http.get(url).send().await?.error_for_status()?.json().await?;
    Ok(parse(&raw))
}

fn parse(raw: &Value) -> Vec<Track> {
    list(raw, "/feed/results")
        .iter()
        .filter_map(|song| {
            Some(Track {
                id: make_id(Source::Catalog, &text(song, "/id")?),
                source: Source::Catalog,
                title: text(song, "/name")?,
                artist: text(song, "/artistName")?,
                artist_id: None,
                artwork: text(song, "/artworkUrl100").map(|url| url.replace("100x100bb", "500x500bb")),
                duration: 0,
                url: text(song, "/url").unwrap_or_default(),
                access: Access::Match,
            })
        })
        .collect()
}
