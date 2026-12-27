//! Decides whether two entries from different sources are the same recording.
use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

use crate::model::Track;

/// Below this a candidate is considered a different song.
pub const THRESHOLD: f32 = 0.68;

/// Words that make a different recording. A mismatch disqualifies the candidate.
const VARIANTS: &[(&str, &[&str])] = &[
    ("remix", &["remix", "rmx", "bootleg", "mashup", "vip mix", "flip"]),
    ("live", &["live", "ao vivo", "en vivo"]),
    ("fast", &["sped up", "speed up", "nightcore"]),
    ("slow", &["slowed", "reverb"]),
    ("cover", &["cover", "tribute"]),
    ("karaoke", &["karaoke", "instrumental", "playback", "backing track"]),
    ("acoustic", &["acoustic", "acustico"]),
    ("fx", &["8d", "bass boosted"]),
];

static BRACKETS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[(\[{][^)\]}]*[)\]}]").unwrap());
static FEAT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\b(?:feat|ft|featuring)\b\.?.*$").unwrap());
static DASH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+[-–—]\s*|\s*[-–—]\s+").unwrap());
static NOISE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:official (?:music )?(?:video|audio)|lyrics?|visualizer|free (?:download|dl)|prod\.? .*)$").unwrap()
});

/// `Song - Remastered 2011`, the way Spotify and Apple name editions of the same recording.
static EDITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\s[-–—]\s[^-–—]*\b(?:re-?master(?:ed)?|mono|stereo|(?:single|album|original) version|radio edit|original mix)\b.*$").unwrap()
});

pub fn normalize(value: &str) -> String {
    let folded: String = value.nfd().filter(|c| !is_combining_mark(*c)).collect::<String>().to_lowercase();
    let spaced: String = folded.chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Drops brackets, features and upload noise: `Artist - Song (Official Video)` → `Artist - Song`.
pub fn clean_title(raw: &str) -> String {
    let title = BRACKETS.replace_all(raw, " ");
    let title = title.split('|').next().unwrap_or_default();
    let title = EDITION.replace(title, " ");
    let title = FEAT.replace(&title, " ");
    let title = NOISE.replace(title.trim(), " ");
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let title = title.trim_matches(|c: char| c.is_whitespace() || "-–—_~".contains(c));
    if title.is_empty() { raw.trim().to_owned() } else { title.to_owned() }
}

/// `Artist - Song` → both halves. Hyphenated names such as Jay-Z are kept whole.
pub fn split_dash(title: &str) -> Option<(String, String)> {
    let at = DASH.find(title)?;
    let (artist, song) = (title[..at.start()].trim(), title[at.end()..].trim());
    (!artist.is_empty() && !song.is_empty()).then(|| (artist.to_owned(), song.to_owned()))
}

static SPLIT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\s*(?:,|&|;|•|\bfeat\b|\bft\b|\bx\b|\be\b)\s*").unwrap());

pub fn primary_artist(artist: &str) -> String {
    let first = SPLIT.split(artist).next().unwrap_or(artist).trim();
    let first = first.strip_suffix(" - Topic").unwrap_or(first);
    if first.is_empty() { artist.trim().to_owned() } else { first.to_owned() }
}

/// The query used to look a track up in another source.
pub fn query_for(track: &Track) -> String {
    let title = clean_title(&track.title);
    let kept: Vec<&str> = variants(&track.title)
        .into_iter()
        .filter(|word| !normalize(&title).contains(word))
        .collect();
    let base = if split_dash(&title).is_some() && track.source != crate::model::Source::Spotify {
        title
    } else {
        format!("{} {title}", primary_artist(&track.artist))
    };
    let query = format!("{base} {}", kept.join(" "));
    query.trim().chars().take(120).collect()
}

fn variants(title: &str) -> Vec<&'static str> {
    let padded = format!(" {} ", normalize(title));
    VARIANTS
        .iter()
        .filter_map(|(_, words)| words.iter().find(|word| padded.contains(&format!(" {word} "))).copied())
        .collect()
}

fn variant_kinds(title: &str) -> HashSet<&'static str> {
    let padded = format!(" {} ", normalize(title));
    VARIANTS
        .iter()
        .filter(|(_, words)| words.iter().any(|word| padded.contains(&format!(" {word} "))))
        .map(|(kind, _)| *kind)
        .collect()
}

fn tokens(value: &str) -> HashSet<String> {
    normalize(value).split(' ').filter(|t| !t.is_empty() && *t != "the").map(str::to_owned).collect()
}

/// Shared tokens over the larger set.
fn similarity(a: &str, b: &str) -> f32 {
    let (a, b) = (tokens(a), tokens(b));
    let larger = a.len().max(b.len());
    if larger == 0 { 0.0 } else { a.intersection(&b).count() as f32 / larger as f32 }
}

/// How much of `needle` appears in `haystack`.
fn coverage(needle: &str, haystack: &str) -> f32 {
    let (needle, haystack) = (tokens(needle), tokens(haystack));
    if needle.is_empty() { 0.0 } else { needle.intersection(&haystack).count() as f32 / needle.len() as f32 }
}

/// (artist, title, swapped) readings of an entry: as given, and split from an upload title,
/// which some people write as `Song - Artist`.
fn readings(track: &Track) -> Vec<(String, String, bool)> {
    let title = clean_title(&track.title);
    let mut out = vec![(track.artist.clone(), title.clone(), false)];
    if let Some((left, right)) = split_dash(&title) {
        out.push((left.clone(), right.clone(), false));
        out.push((right, left, true));
    }
    out
}

/// The best credited artist: uploads often name a guest and not the first one.
fn artist_coverage(artists: &str, context: &str) -> f32 {
    let first = coverage(&primary_artist(artists), context);
    let any = SPLIT.split(artists).map(|artist| coverage(artist, context)).fold(0.0, f32::max);
    first.max(any * 0.9)
}

/// `Song 2` is not `Song`.
fn part_numbers(title: &str) -> Vec<String> {
    let mut numbers: Vec<String> = tokens(title).into_iter().filter(|t| t.len() <= 2 && t.bytes().all(|b| b.is_ascii_digit())).collect();
    numbers.sort();
    numbers
}

/// Words a title carries without being another version.
const HARMLESS: &[&str] = &[
    "official", "oficial", "video", "videoclipe", "clipe", "audio", "music", "lyric", "lyrics", "letra", "visualizer",
    "hd", "hq", "4k", "explicit", "feat", "ft", "featuring", "with", "prod", "by", "free", "download", "topic", "remastered",
];

/// Unexplained words in the full title, such as `(The Tik Tok Experience)`, hint at another
/// version. Not proof, so they only lose to a cleaner title.
fn surplus(wanted: &Track, candidate: &Track) -> f32 {
    let known = tokens(&format!("{} {} {}", wanted.title, wanted.artist, candidate.artist));
    let extra = tokens(&candidate.title).iter().filter(|word| !known.contains(*word) && !HARMLESS.contains(&word.as_str())).count();
    (extra as f32 * 0.03).min(0.12)
}

/// 0.0 (different) to 1.0 (certainly the same recording).
pub fn score(wanted: &Track, candidate: &Track) -> f32 {
    if variant_kinds(&wanted.title) != variant_kinds(&candidate.title) {
        return 0.0;
    }
    let duration = match (wanted.duration, candidate.duration) {
        (0, _) | (_, 0) => 0.6,
        (a, b) => {
            let diff = a.abs_diff(b) as f32;
            let tolerance = (a as f32 * 0.1).clamp(12.0, 30.0);
            if diff > tolerance {
                return 0.0;
            }
            1.0 - diff / tolerance
        }
    };
    let mut best = 0.0_f32;
    for (wanted_artist, wanted_title, wanted_swapped) in readings(wanted) {
        for (artist, title, swapped) in readings(candidate) {
            // Swapping both would compare the artists as if they were the songs.
            if (wanted_swapped && swapped) || part_numbers(&wanted_title) != part_numbers(&title) {
                continue;
            }
            let title_score = similarity(&wanted_title, &title);
            let context = format!("{artist} {} {}", candidate.artist, candidate.title);
            let artist_score = artist_coverage(&wanted_artist, &context);
            if title_score < 0.6 || artist_score < 0.5 {
                continue;
            }
            best = best.max(title_score * 0.45 + artist_score * 0.3 + duration * 0.25);
        }
    }
    best
}

/// Candidates that are the same recording, best first.
pub fn rank(wanted: &Track, candidates: Vec<Track>) -> Vec<Track> {
    let mut scored: Vec<(f32, Track)> = candidates
        .into_iter()
        .map(|candidate| (score(wanted, &candidate), candidate))
        .filter(|(score, _)| *score >= THRESHOLD)
        .collect();
    for (score, candidate) in &mut scored {
        *score -= surplus(wanted, candidate);
    }
    scored.sort_by(|a, b| b.0.total_cmp(&a.0));
    scored.into_iter().map(|(_, track)| track).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Access, Source};

    fn track(artist: &str, title: &str, duration: u32) -> Track {
        Track {
            id: "yt:x".into(),
            source: Source::Youtube,
            title: title.into(),
            artist: artist.into(),
            artist_id: None,
            artwork: None,
            duration,
            url: String::new(),
            access: Access::Full,
        }
    }

    fn same(a: &Track, b: &Track) -> bool {
        score(a, b) >= THRESHOLD
    }

    #[test]
    fn matches_reuploads_and_noisy_titles() {
        let wanted = track("The Weeknd", "Blinding Lights", 200);
        assert!(same(&wanted, &track("The Weeknd", "Blinding Lights", 201)));
        assert!(same(&wanted, &track("musicfan99", "The Weeknd - Blinding Lights (Official Audio)", 203)));
        assert!(same(&track("uploader", "Anitta - Envolver [Free Download]", 194), &track("Anitta", "Envolver", 193)));
        assert!(same(&track("Djavan", "Oceano", 270), &track("Djavan - Topic", "Oceano", 268)));
    }

    #[test]
    fn rejects_other_recordings() {
        let wanted = track("The Weeknd", "Blinding Lights", 200);
        for other in [
            track("The Weeknd", "Blinding Lights (Live)", 200),
            track("DJ X", "The Weeknd - Blinding Lights (DJ X Remix)", 200),
            track("The Weeknd", "Blinding Lights (slowed + reverb)", 201),
            track("The Weeknd", "Save Your Tears", 200),
            track("Someone Else", "Blinding Lights", 200),
            track("The Weeknd", "Blinding Lights", 300),
        ] {
            assert!(!same(&wanted, &other), "{} / {}", other.artist, other.title);
        }
    }

    #[test]
    fn a_wanted_remix_only_matches_a_remix() {
        let wanted = track("Fred", "Song (Kaytranada Remix)", 240);
        assert!(!same(&wanted, &track("Fred", "Song", 240)));
        assert!(same(&wanted, &track("Fred", "Song - Kaytranada Remix", 240)) || same(&wanted, &track("Fred", "Song (Kaytranada Remix)", 241)));
        assert!(query_for(&wanted).contains("remix"));
    }

    #[test]
    fn finds_uploads_named_backwards() {
        let wanted = track("Mc Negão Original, MC Meno K, DJ Japa NK", "Comedinha Ficou Bravo 2", 178);
        assert!(same(&wanted, &track("biel", "COMEDINHA FICOU BRAVO 2 - Negão Original, Meno K (Japa NK)", 192)));
        assert!(!same(&wanted, &track("DJ Japa NK, Mc Negão Original", "Comedinha Ficou Bravo", 178)), "part one is another song");
        let medley = track("THE BOX, MC Ryan SP, MC Meno K", "THE BOX MEDLEY FUNK 10 (feat. MC GP & Mc Negão Original)", 432);
        let upload = track("THE BOX - Topic", "THE BOX MEDLEY FUNK 10 - MC Ryan SP, MC MenoK, MC LUUKY, MC GP", 403);
        assert_eq!(rank(&medley, vec![upload]).len(), 1);
        assert!(!same(&track("up", "Drake - One", 170), &track("other", "Drake - One Dance", 173)));
    }

    #[test]
    fn editions_are_the_same_recording() {
        let wanted = track("Queen", "Bohemian Rhapsody - Remastered 2011", 354);
        assert!(same(&wanted, &track("Queen", "Bohemian Rhapsody", 355)));
    }

    #[test]
    fn ranks_best_first() {
        let wanted = track("Adele", "Hello", 295);
        let ranked = rank(&wanted, vec![track("x", "Adele - Hello", 310), track("Adele", "Hello", 295), track("Adele", "Hello", 0)]);
        assert_eq!(ranked[0].duration, 295);
        assert_eq!(ranked.len(), 3);
    }

    #[test]
    fn plain_title_beats_an_odd_edition() {
        let wanted = track("The Weeknd", "Blinding Lights", 200);
        let odd = track("The Weeknd", "Blinding Lights (The Tik Tok Experience)", 200);
        let plain = track("The Weeknd", "Blinding Lights (Official Audio)", 202);
        assert_eq!(rank(&wanted, vec![odd, plain])[0].duration, 202);
    }

    #[test]
    fn cleans_and_splits() {
        assert_eq!(clean_title("Artist - Song (Official Video) ft. Other"), "Artist - Song");
        assert!(!clean_title("(((x)))").is_empty());
        assert_eq!(split_dash("Jay-Z"), None);
        assert_eq!(split_dash("Jay-Z - 99 Problems"), Some(("Jay-Z".into(), "99 Problems".into())));
        assert_eq!(primary_artist("Future, Metro Boomin & The Weeknd"), "Future");
        assert_eq!(normalize("Ação & Reação!"), "acao reacao");
    }
}
