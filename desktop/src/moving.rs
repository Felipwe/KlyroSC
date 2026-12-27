//! Version 3.0 opened the interface at `127.0.0.1`, where YouTube refuses to play. It is now
//! opened at `localhost`, but the browser keeps a separate library per address: on the first
//! start the old page hands its data over through here.
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::{DefaultBodyLimit, State};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::Value;

#[derive(Clone)]
struct Moving {
    data: Arc<Mutex<Value>>,
    done: PathBuf,
}

pub fn routes(done: PathBuf) -> Router {
    Router::new()
        .route("/api/desktop/moving", get(take).post(leave))
        .route("/api/desktop/moved", post(finish))
        .layer(DefaultBodyLimit::max(200 * 1024 * 1024))
        .with_state(Moving { data: Arc::default(), done })
}

async fn leave(State(moving): State<Moving>, Json(data): Json<Value>) {
    *moving.data.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = data;
}

async fn take(State(moving): State<Moving>) -> Json<Value> {
    Json(moving.data.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone())
}

/// Only after the new address saved everything; until then the next start tries again.
async fn finish(State(moving): State<Moving>, Json(_): Json<Value>) {
    if let Some(folder) = moving.done.parent() {
        let _ = std::fs::create_dir_all(folder);
    }
    let _ = std::fs::write(&moving.done, "");
    *moving.data.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Value::Null;
}
