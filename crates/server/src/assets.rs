use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use rust_embed::{EmbeddedFile, RustEmbed};

#[derive(RustEmbed)]
#[folder = "../../ui/dist"]
struct Ui;

fn digest(file: &EmbeddedFile) -> String {
    file.metadata.sha256_hash()[..8].iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Changes whenever the interface does, so open pages know they are old.
pub fn build() -> String {
    Ui::get("index.html").map(|file| digest(&file)).unwrap_or_default()
}

pub async fn serve(uri: Uri, headers: HeaderMap) -> Response {
    let path = uri.path().trim_start_matches('/');
    if path.starts_with("api/") {
        return StatusCode::NOT_FOUND.into_response();
    }
    match Ui::get(path) {
        Some(file) => respond(path, file, &headers),
        // A missing file is a 404; anything else is a page of the app.
        None if path.rsplit('/').next().is_some_and(|name| name.contains('.')) => StatusCode::NOT_FOUND.into_response(),
        None => match Ui::get("index.html") {
            Some(file) => respond("index.html", file, &headers),
            None => (StatusCode::SERVICE_UNAVAILABLE, "The interface was not built: run `npm run build` in ui/.").into_response(),
        },
    }
}

fn respond(path: &str, file: EmbeddedFile, headers: &HeaderMap) -> Response {
    let etag = format!("\"{}\"", digest(&file));
    let cache = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    let base = [(header::ETAG, etag.clone()), (header::CACHE_CONTROL, cache.to_owned())];
    if headers.get(header::IF_NONE_MATCH).is_some_and(|seen| seen.as_bytes() == etag.as_bytes()) {
        return (StatusCode::NOT_MODIFIED, base).into_response();
    }
    let mime = mime_guess::from_path(path).first_or_octet_stream().to_string();
    (base, [(header::CONTENT_TYPE, mime)], file.data).into_response()
}
