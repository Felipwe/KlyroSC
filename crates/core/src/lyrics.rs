use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::error::Result;
use crate::json::{number, text};
use crate::matching::{clean_title, primary_artist, rank, split_dash};
use crate::model::{Access, LyricLine, Lyrics, Source, Track};

static STAMP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[(\d+):(\d+(?:\.\d+)?)\]").unwrap());

pub async fn fetch(http: &reqwest::Client, wanted: &Track) -> Result<Lyrics> {
    let title = clean_title(&wanted.title);
    let (artist, title) = split_dash(&title).unwrap_or_else(|| (primary_artist(&wanted.artist), title));
    let raw: Value = http
        .get("https://lrclib.net/api/search")
        .query(&[("track_name", title.as_str()), ("artist_name", artist.as_str())])
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(pick(wanted, raw.as_array().map_or(&[], Vec::as_slice)))
}

/// The best synced version, or else the best plain one.
fn pick(wanted: &Track, records: &[Value]) -> Lyrics {
    let candidates: Vec<Track> = records
        .iter()
        .enumerate()
        .filter_map(|(index, record)| {
            Some(Track {
                id: index.to_string(),
                source: Source::Catalog,
                title: text(record, "/trackName")?,
                artist: text(record, "/artistName")?,
                artist_id: None,
                artwork: None,
                duration: number(record, "/duration") as u32,
                url: String::new(),
                access: Access::Full,
            })
        })
        .collect();
    let mut plain = None;
    for candidate in rank(wanted, candidates) {
        let record = &records[candidate.id.parse::<usize>().unwrap_or(0)];
        let synced = text(record, "/syncedLyrics").map(|lrc| parse(&lrc)).unwrap_or_default();
        if !synced.is_empty() {
            return Lyrics { synced, plain: None };
        }
        plain = plain.or_else(|| text(record, "/plainLyrics"));
    }
    Lyrics { synced: vec![], plain }
}

fn parse(lrc: &str) -> Vec<LyricLine> {
    let mut lines: Vec<LyricLine> = Vec::new();
    for raw in lrc.lines() {
        let words = STAMP.replace_all(raw, "").trim().to_owned();
        for stamp in STAMP.captures_iter(raw) {
            let (minutes, seconds) = (stamp[1].parse::<f64>(), stamp[2].parse::<f64>());
            if let (Ok(minutes), Ok(seconds)) = (minutes, seconds) {
                lines.push(LyricLine { time: minutes * 60.0 + seconds, text: words.clone() });
            }
        }
    }
    lines.sort_by(|a, b| a.time.total_cmp(&b.time));
    lines
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_repeated_stamps_in_order() {
        let lines = parse("[ar:x]\n[00:10.50][01:00.00]Refrão\n[00:05.00] Oi");
        let got: Vec<_> = lines.iter().map(|l| (l.time, l.text.as_str())).collect();
        assert_eq!(got, [(5.0, "Oi"), (10.5, "Refrão"), (60.0, "Refrão")]);
    }

    #[test]
    fn prefers_synced_and_ignores_other_songs() {
        let wanted: Track = serde_json::from_value(json!({"id": "sc:1", "source": "soundcloud", "title": "Hello", "artist": "Adele", "duration": 295})).unwrap();
        let lyrics = pick(&wanted, &[
            json!({"trackName": "Hello", "artistName": "Lionel Richie", "duration": 250, "syncedLyrics": "[00:01.00]no"}),
            json!({"trackName": "Hello", "artistName": "Adele", "duration": 295, "plainLyrics": "plain"}),
            json!({"trackName": "Hello", "artistName": "Adele", "duration": 296, "syncedLyrics": "[00:01.00]yes"}),
        ]);
        assert_eq!(lyrics.synced[0].text, "yes");
    }
}
