use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;

use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use xmrsc_core::model::{Artist, Collection, Lyrics, Opened, Playback, SearchResults, Section, Source, Track};

use crate::{AppState, jam};

type App = State<Arc<AppState>>;
type Reply<T> = Result<Json<T>, Failure>;

pub struct Failure(xmrsc_core::Error);

impl From<xmrsc_core::Error> for Failure {
    fn from(error: xmrsc_core::Error) -> Self {
        Self(error)
    }
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        use xmrsc_core::Error::*;
        let (status, code) = match &self.0 {
            NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Invalid(_) => (StatusCode::BAD_REQUEST, "invalid"),
            Unplayable => (StatusCode::UNPROCESSABLE_ENTITY, "unplayable"),
            NotConfigured(_) => (StatusCode::NOT_IMPLEMENTED, "not_configured"),
            Upstream(detail) => {
                tracing::warn!(%detail, "upstream failure");
                (StatusCode::BAD_GATEWAY, "upstream")
            }
        };
        (status, Json(json!({ "error": code }))).into_response()
    }
}

pub fn routes(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/home", get(home))
        .route("/api/search", get(search))
        .route("/api/open", get(open))
        .route("/api/collection/{id}", get(collection))
        .route("/api/artist/{id}", get(artist))
        .route("/api/play", post(play))
        .route("/api/related", post(related))
        .route("/api/lyrics", post(lyrics))
        .route("/api/jam", post(create_jam))
        .route("/api/jam/{code}", get(join_jam))
        .layer(middleware::from_fn_with_state(state.clone(), rate_limit))
        // Registered after the limiter: health checks must always answer.
        .route("/api/health", get(|| async { Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })) }))
        .route("/api/config", get(config))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .with_state(state)
}

fn client_ip(state: &AppState, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    state
        .trust_proxy
        .then(|| headers.get("x-real-ip")?.to_str().ok()?.parse().ok())
        .flatten()
        .unwrap_or(peer.ip())
}

async fn rate_limit(State(state): App, ConnectInfo(peer): ConnectInfo<SocketAddr>, request: Request, next: Next) -> Response {
    // A web page could point its own domain at the desktop app: only loopback names are served.
    let local = |host: &str| host.starts_with("127.0.0.1:") || host.starts_with("localhost:");
    if state.desktop && !request.headers().get("host").and_then(|host| host.to_str().ok()).is_some_and(local) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !state.desktop && !state.limiter.allow(client_ip(&state, request.headers(), peer)) {
        return (StatusCode::TOO_MANY_REQUESTS, Json(json!({ "error": "rate_limited" }))).into_response();
    }
    next.run(request).await
}

async fn config(State(state): App) -> Json<Value> {
    Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "desktop": state.desktop,
        "spotifySearch": state.engine.spotify_search(),
    }))
}

#[derive(Deserialize)]
struct HomeQuery {
    country: String,
}

async fn home(State(state): App, Query(query): Query<HomeQuery>) -> Reply<Vec<Section>> {
    Ok(Json(state.engine.home(&query.country).await?))
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
    source: Option<Source>,
}

async fn search(State(state): App, Query(query): Query<SearchQuery>) -> Reply<SearchResults> {
    Ok(Json(state.engine.search(&query.q, query.source).await?))
}

#[derive(Deserialize)]
struct OpenQuery {
    url: String,
}

async fn open(State(state): App, Query(query): Query<OpenQuery>) -> Reply<Opened> {
    Ok(Json(state.engine.open(&query.url).await?))
}

async fn collection(State(state): App, Path(id): Path<String>) -> Reply<Collection> {
    Ok(Json(state.engine.collection(&id).await?))
}

async fn artist(State(state): App, Path(id): Path<String>) -> Reply<Artist> {
    Ok(Json(state.engine.artist(&id).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlayRequest {
    track: Track,
    #[serde(default)]
    allow_match: bool,
    #[serde(default)]
    exclude: Vec<String>,
}

async fn play(State(state): App, Json(request): Json<PlayRequest>) -> Reply<Playback> {
    Ok(Json(state.engine.play(&request.track, request.allow_match, &request.exclude).await?))
}

async fn related(State(state): App, Json(track): Json<Track>) -> Reply<Vec<Track>> {
    Ok(Json(state.engine.related(&track).await?))
}

async fn lyrics(State(state): App, Json(track): Json<Track>) -> Reply<Lyrics> {
    Ok(Json(state.engine.lyrics(&track).await?))
}

async fn create_jam(State(state): App) -> Response {
    match state.jams.create() {
        Some(code) => Json(json!({ "code": code })).into_response(),
        None => (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "full" }))).into_response(),
    }
}

async fn join_jam(State(state): App, Path(code): Path<String>, upgrade: WebSocketUpgrade) -> Response {
    upgrade
        .max_message_size(jam::MAX_MESSAGE)
        .on_upgrade(move |socket| async move { jam::run(&state.jams, code, socket).await })
}
