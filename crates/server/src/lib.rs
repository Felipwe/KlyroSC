//! HTTP surface of XmrSC. The same server runs on the web and inside the desktop app.
mod api;
mod assets;
mod jam;
mod limit;

use std::sync::Arc;

use axum::Router;
use axum::extract::Request;
use axum::http::{HeaderValue, header};
use axum::middleware::{self, Next};
use axum::response::Response;
use tokio::net::TcpListener;
use tower_http::compression::CompressionLayer;
use xmrsc_core::{Credentials, Engine, Keys};

/// Optional extra routes, used by the desktop app for its native features.
pub type Extension = Router;

#[derive(Default)]
pub struct Config {
    pub keys: Keys,
    /// Behind a proxy that sets `X-Real-IP` (Railway): rate limits use it.
    pub trust_proxy: bool,
    pub desktop: bool,
    pub extension: Option<Extension>,
}

impl Config {
    pub fn from_env() -> Self {
        let var = |name| std::env::var(name).ok().filter(|value| !value.trim().is_empty());
        Self {
            keys: Keys {
                soundcloud: var("SOUNDCLOUD_CLIENT_ID"),
                spotify: var("SPOTIFY_CLIENT_ID")
                    .zip(var("SPOTIFY_CLIENT_SECRET"))
                    .map(|(id, secret)| Credentials { id, secret }),
            },
            trust_proxy: var("TRUST_PROXY").as_deref() == Some("1"),
            ..Self::default()
        }
    }
}

pub(crate) struct AppState {
    pub engine: Engine,
    pub jams: jam::Jams,
    pub limiter: limit::Limiter,
    pub trust_proxy: bool,
    pub desktop: bool,
}

pub fn router(config: Config) -> xmrsc_core::Result<Router> {
    let state = Arc::new(AppState {
        engine: Engine::new(config.keys)?,
        jams: jam::Jams::default(),
        limiter: limit::Limiter::new(60.0, 4.0),
        trust_proxy: config.trust_proxy,
        desktop: config.desktop,
    });
    let mut app = api::routes(state);
    if let Some(extension) = config.extension {
        app = app.merge(extension);
    }
    Ok(app.fallback(assets::serve).layer(middleware::from_fn(security_headers)).layer(CompressionLayer::new()))
}

pub async fn serve(
    listener: TcpListener,
    config: Config,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    let app = router(config).map_err(std::io::Error::other)?;
    axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>())
        .with_graceful_shutdown(shutdown)
        .await
}

const POLICY: &str = "default-src 'self'; \
    script-src 'self' https://www.youtube.com; \
    style-src 'self' 'unsafe-inline'; \
    img-src 'self' https: data: blob:; \
    media-src https: blob:; \
    connect-src 'self' https: wss: ws:; \
    worker-src 'self' blob:; \
    frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; \
    object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/// Third-party plugins run in this document: scripts, but no network and no origin.
const PLUGIN_POLICY: &str = "sandbox allow-scripts; default-src 'none'; \
    script-src 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'";

async fn security_headers(request: Request, next: Next) -> Response {
    let sandbox = request.uri().path() == "/plugin-host.html";
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    let policy = if sandbox { PLUGIN_POLICY } else { POLICY };
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(policy));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    // The YouTube embed refuses to play without a referrer.
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("strict-origin-when-cross-origin"));
    response
}
