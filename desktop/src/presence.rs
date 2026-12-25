//! Discord Rich Presence. Runs on its own thread because the client blocks.
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::routing::post;
use axum::{Json, Router};
use discord_rich_presence::activity::{Activity, ActivityType, Assets, Button, Timestamps};
use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use serde::Deserialize;

const APPLICATION: &str = "1534276410074599624";

#[derive(Deserialize)]
struct Playing {
    title: String,
    artist: String,
    artwork: Option<String>,
    url: String,
    position: f64,
    duration: f64,
}

pub fn routes() -> Router {
    let (sender, receiver) = channel();
    std::thread::spawn(move || run(&receiver));
    Router::new().route("/api/desktop/presence", post(update)).with_state(sender)
}

async fn update(State(sender): State<Sender<Option<Playing>>>, Json(playing): Json<Option<Playing>>) -> Json<bool> {
    Json(sender.send(playing).is_ok())
}

fn run(updates: &Receiver<Option<Playing>>) {
    let application = std::env::var("XMRSC_DISCORD_ID").unwrap_or_else(|_| APPLICATION.into());
    let mut client: Option<DiscordIpcClient> = None;
    while let Ok(mut playing) = updates.recv() {
        // Only the latest state matters.
        while let Ok(newer) = updates.try_recv() {
            playing = newer;
        }
        if client.is_none() {
            let mut fresh = DiscordIpcClient::new(&application);
            // Discord may simply not be open; the next song tries again.
            client = fresh.connect().is_ok().then_some(fresh);
        }
        let Some(connected) = client.as_mut() else { continue };
        let sent = match &playing {
            Some(playing) => connected.set_activity(activity(playing)),
            None => connected.clear_activity(),
        };
        if sent.is_err() {
            client = None;
        }
    }
}

fn activity(playing: &Playing) -> Activity<'_> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_millis() as i64);
    let start = now - (playing.position * 1000.0) as i64;
    let mut times = Timestamps::new().start(start);
    if playing.duration > 0.0 {
        times = times.end(start + (playing.duration * 1000.0) as i64);
    }
    let mut activity = Activity::new()
        .activity_type(ActivityType::Listening)
        .details(playing.title.as_str())
        .state(playing.artist.as_str())
        .timestamps(times);
    if let Some(artwork) = &playing.artwork {
        activity = activity.assets(Assets::new().large_image(artwork.as_str()).large_text("XmrSC"));
    }
    if playing.url.starts_with("https://") {
        activity = activity.buttons(vec![Button::new("Ouvir", playing.url.as_str())]);
    }
    activity
}
