//! Listening rooms. Everything lives in memory: a room disappears a while after it
//! empties, and nobody needs an account. Each listener resolves audio on their own side, so a
//! room only carries "this track, at this position".
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket};
use futures::{SinkExt, StreamExt};
use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use xmrsc_core::model::Track;

pub const MAX_MESSAGE: usize = 128 * 1024;
const MAX_ROOMS: usize = 500;
const MAX_MEMBERS: usize = 8;
const MAX_QUEUE: usize = 100;
/// An empty room waits this long, so a dropped connection does not end the Jam.
const EMPTY_LIFE: Duration = Duration::from_secs(600);
/// Clients ping every 20 s, but browsers slow a hidden page down to once a minute.
const SILENCE: Duration = Duration::from_secs(150);
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

#[derive(Debug, Clone, Serialize)]
struct Member {
    id: u32,
    name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    track: Option<Track>,
    #[serde(default)]
    queue: Vec<Track>,
    playing: bool,
    position: f64,
    /// Server clock (ms) when `position` was true.
    #[serde(default)]
    at: u64,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
enum Incoming {
    Hello {
        name: String,
        /// Identifies the same listener across reconnections.
        #[serde(default)]
        key: String,
        /// Was already in this room: it is reopened if the server restarted meanwhile.
        #[serde(default)]
        back: bool,
    },
    State { state: State },
    /// Guests add songs even when only the host controls playback.
    Add { track: Track },
    Open { open: bool },
    Chat { text: String },
    Ping,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
enum Outgoing {
    /// `empty`: nothing is playing yet, so the newcomer may bring their song.
    Welcome { id: u32, now: u64, empty: bool },
    Room { host: u32, open: bool, members: Vec<Member> },
    State { by: u32, now: u64, state: State },
    Chat { from: Member, text: String },
    Pong { now: u64 },
    Error { error: &'static str },
}

struct Seat {
    member: Member,
    key: String,
    outbox: mpsc::Sender<Outgoing>,
}

struct Room {
    /// Last time somebody was here.
    seen: Instant,
    seats: Vec<Seat>,
    next_id: u32,
    host: u32,
    /// Whether guests may control playback.
    open: bool,
    state: State,
}

impl Room {
    fn new() -> Self {
        Self { seen: Instant::now(), seats: vec![], next_id: 1, host: 0, open: true, state: State::default() }
    }

    fn send(&self, message: &Outgoing) {
        for seat in &self.seats {
            // A listener too slow to drain its outbox misses updates rather than blocking the room.
            let _ = seat.outbox.try_send(message.clone());
        }
    }

    fn announce(&self) {
        let members = self.seats.iter().map(|seat| seat.member.clone()).collect();
        self.send(&Outgoing::Room { host: self.host, open: self.open, members });
    }

    fn broadcast_state(&self, by: u32) {
        self.send(&Outgoing::State { by, now: now(), state: self.state.clone() });
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_millis() as u64)
}

fn tidy(text: &str, limit: usize) -> String {
    text.chars().filter(|c| !c.is_control()).take(limit).collect::<String>().trim().to_owned()
}

fn is_code(code: &str) -> bool {
    code.len() == 6 && code.bytes().all(|byte| ALPHABET.contains(&byte))
}

/// Drops abandoned rooms and tells whether another one fits.
fn has_space(rooms: &mut HashMap<String, Room>) -> bool {
    rooms.retain(|_, room| !room.seats.is_empty() || room.seen.elapsed() < EMPTY_LIFE);
    rooms.len() < MAX_ROOMS
}

#[derive(Default, Clone)]
pub struct Jams(Arc<Mutex<HashMap<String, Room>>>);

impl Jams {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Room>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn create(&self) -> Option<String> {
        let mut rooms = self.lock();
        if !has_space(&mut rooms) {
            return None;
        }
        let mut rng = rand::rng();
        loop {
            let code: String = (0..6).map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char).collect();
            if !rooms.contains_key(&code) {
                rooms.insert(code.clone(), Room::new());
                return Some(code);
            }
        }
    }

    fn join(&self, code: &str, name: &str, key: &str, back: bool, outbox: mpsc::Sender<Outgoing>) -> Result<u32, &'static str> {
        let mut rooms = self.lock();
        if back && !rooms.contains_key(code) && is_code(code) && has_space(&mut rooms) {
            rooms.insert(code.to_owned(), Room::new());
        }
        let room = rooms.get_mut(code).ok_or("not_found")?;
        // Somebody reconnecting takes their old seat before the server notices it is dead.
        let old = room.seats.iter().position(|seat| !key.is_empty() && seat.key == key);
        let old = old.map(|at| room.seats.remove(at).member.id);
        if room.seats.len() >= MAX_MEMBERS {
            return Err("full");
        }
        let id = room.next_id;
        room.next_id += 1;
        if room.seats.is_empty() || old == Some(room.host) {
            room.host = id;
        }
        let name = Some(tidy(name, 24)).filter(|name| !name.is_empty()).unwrap_or_else(|| format!("#{id}"));
        let _ = outbox.try_send(Outgoing::Welcome { id, now: now(), empty: room.state.track.is_none() });
        if room.state.track.is_some() {
            let _ = outbox.try_send(Outgoing::State { by: 0, now: now(), state: room.state.clone() });
        }
        room.seats.push(Seat { member: Member { id, name }, key: key.chars().take(64).collect(), outbox });
        room.announce();
        Ok(id)
    }

    fn leave(&self, code: &str, id: u32) {
        let mut rooms = self.lock();
        let Some(room) = rooms.get_mut(code) else { return };
        let before = room.seats.len();
        room.seats.retain(|seat| seat.member.id != id);
        if room.seats.len() == before {
            return; // The seat was already taken over by a reconnection.
        }
        room.seen = Instant::now();
        if let Some(next) = room.seats.first() {
            if room.host == id {
                room.host = next.member.id;
            }
            room.announce();
        }
    }

    fn handle(&self, code: &str, id: u32, message: Incoming) {
        let mut rooms = self.lock();
        let Some(room) = rooms.get_mut(code) else { return };
        let allowed = room.open || room.host == id;
        match message {
            Incoming::State { mut state } if allowed => {
                state.queue.truncate(MAX_QUEUE);
                state.position = if state.position.is_finite() { state.position.max(0.0) } else { 0.0 };
                state.at = now();
                room.state = state;
                room.broadcast_state(id);
            }
            Incoming::Add { track } if room.state.queue.len() < MAX_QUEUE => {
                if room.state.track.is_none() {
                    room.state = State { track: Some(track), playing: true, at: now(), ..State::default() };
                } else {
                    room.state.queue.push(track);
                }
                room.broadcast_state(0);
            }
            Incoming::Open { open } if room.host == id => {
                room.open = open;
                room.announce();
            }
            Incoming::Chat { text } => {
                let text = tidy(&text, 500);
                let from = room.seats.iter().find(|seat| seat.member.id == id).map(|seat| seat.member.clone());
                if let Some(from) = from.filter(|_| !text.is_empty()) {
                    room.send(&Outgoing::Chat { from, text });
                }
            }
            Incoming::Ping => {
                if let Some(seat) = room.seats.iter().find(|seat| seat.member.id == id) {
                    let _ = seat.outbox.try_send(Outgoing::Pong { now: now() });
                }
            }
            _ => {}
        }
    }
}

fn parse(message: &Message) -> Option<Incoming> {
    serde_json::from_str(message.to_text().ok()?).ok()
}

fn encode(message: &Outgoing) -> Message {
    Message::Text(serde_json::to_string(message).unwrap_or_default().into())
}

pub async fn run(jams: &Jams, code: String, socket: WebSocket) {
    let code = code.to_uppercase();
    let (mut sink, mut stream) = socket.split();
    let hello = tokio::time::timeout(Duration::from_secs(10), stream.next()).await;
    let Ok(Some(Ok(first))) = hello else { return };
    let Some(Incoming::Hello { name, key, back }) = parse(&first) else { return };

    let (outbox, mut inbox) = mpsc::channel(32);
    let id = match jams.join(&code, &name, &key, back, outbox) {
        Ok(id) => id,
        Err(error) => {
            let _ = sink.send(encode(&Outgoing::Error { error })).await;
            let _ = sink.close().await;
            return;
        }
    };

    // 20 messages at once, then 5 per second.
    let (mut budget, mut refilled) = (20.0_f64, Instant::now());
    loop {
        tokio::select! {
            outgoing = inbox.recv() => {
                let Some(message) = outgoing else { break };
                if sink.send(encode(&message)).await.is_err() { break }
            }
            incoming = tokio::time::timeout(SILENCE, stream.next()) => {
                let Ok(Some(Ok(message))) = incoming else { break };
                if matches!(message, Message::Close(_)) { break }
                budget = (budget + refilled.elapsed().as_secs_f64() * 5.0).min(20.0);
                refilled = Instant::now();
                if budget < 1.0 { continue }
                budget -= 1.0;
                if let Some(message) = parse(&message) {
                    jams.handle(&code, id, message);
                }
            }
        }
    }
    jams.leave(&code, id);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str) -> Track {
        serde_json::from_str(&format!(r#"{{"id":"{id}","source":"youtube","title":"t","artist":"a"}}"#)).unwrap()
    }

    fn enter(jams: &Jams, code: &str) -> (u32, mpsc::Receiver<Outgoing>) {
        let (tx, rx) = mpsc::channel(32);
        (jams.join(code, "Ana", "", false, tx).unwrap(), rx)
    }

    fn play(id: &str) -> Incoming {
        Incoming::State { state: State { track: Some(track(id)), playing: true, position: 5.0, ..State::default() } }
    }

    #[test]
    fn host_moves_on_and_empty_rooms_wait_a_while() {
        let jams = Jams::default();
        let code = jams.create().unwrap();
        let (a, _ra) = enter(&jams, &code);
        let (b, _rb) = enter(&jams, &code);
        assert_eq!(jams.lock()[&code].host, a);
        jams.leave(&code, a);
        assert_eq!(jams.lock()[&code].host, b);
        jams.leave(&code, b);
        let (c, _rc) = enter(&jams, &code);
        assert_eq!(jams.lock()[&code].host, c, "the room survives being empty for a moment");
        jams.leave(&code, c);
        jams.lock().get_mut(&code).unwrap().seen = Instant::now().checked_sub(EMPTY_LIFE * 2).unwrap();
        jams.create().unwrap();
        assert!(!jams.lock().contains_key(&code));
    }

    #[test]
    fn reconnecting_keeps_the_seat_and_the_host() {
        let jams = Jams::default();
        let code = jams.create().unwrap();
        let join = |key: &str, back| {
            let (tx, rx) = mpsc::channel(32);
            jams.join(&code, "Ana", key, back, tx).map(|id| (id, rx))
        };
        let (old, _r1) = join("a", false).unwrap();
        let (_guest, _r2) = join("b", false).unwrap();
        let (new, _r3) = join("a", true).unwrap();
        jams.leave(&code, old);
        assert_eq!(jams.lock()[&code].seats.len(), 2);
        assert_eq!(jams.lock()[&code].host, new);
        // After a restart of the server only who was there can reopen the room.
        jams.lock().clear();
        assert!(join("c", false).is_err());
        assert!(join("a", true).is_ok());
        let (tx, _rx) = mpsc::channel(4);
        assert_eq!(jams.join("../bad", "x", "a", true, tx), Err("not_found"));
    }

    #[test]
    fn closed_rooms_only_obey_the_host_but_take_requests() {
        let jams = Jams::default();
        let code = jams.create().unwrap();
        let (host, _rh) = enter(&jams, &code);
        let (guest, _rg) = enter(&jams, &code);
        jams.handle(&code, guest, Incoming::Open { open: false });
        assert!(jams.lock()[&code].open, "a guest cannot lock the room");
        jams.handle(&code, host, Incoming::Open { open: false });
        jams.handle(&code, host, play("yt:a"));
        jams.handle(&code, guest, play("yt:b"));
        jams.handle(&code, guest, Incoming::Add { track: track("yt:c") });
        let rooms = jams.lock();
        let state = &rooms[&code].state;
        assert_eq!(state.track.as_ref().unwrap().id, "yt:a");
        assert_eq!(state.queue[0].id, "yt:c");
    }

    #[test]
    fn rooms_have_a_size() {
        let jams = Jams::default();
        let code = jams.create().unwrap();
        let seats: Vec<_> = (0..MAX_MEMBERS).map(|_| enter(&jams, &code)).collect();
        let (tx, _rx) = mpsc::channel(4);
        assert_eq!(jams.join(&code, "x", "", false, tx), Err("full"));
        assert_eq!(seats.len(), 8);
    }

    #[test]
    fn late_guests_receive_what_is_playing() {
        let jams = Jams::default();
        let code = jams.create().unwrap();
        let (host, _rh) = enter(&jams, &code);
        jams.handle(&code, host, play("yt:a"));
        let (_, mut inbox) = enter(&jams, &code);
        assert!(matches!(inbox.try_recv(), Ok(Outgoing::Welcome { .. })));
        assert!(matches!(inbox.try_recv(), Ok(Outgoing::State { state, .. }) if state.playing && state.at > 0));
    }
}
