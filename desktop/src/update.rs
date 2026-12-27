//! Self-update from the GitHub releases. The app is a single file, so updating is swapping
//! that file: the new version starts the next time the app opens, or right away if asked.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::AppHandle;
use tokio::sync::Mutex;

const LATEST: &str = "https://api.github.com/repos/Felipwe/KlyroSC/releases/latest";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const MAX_SIZE: usize = 300 * 1024 * 1024;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    /// `sha256:…`, computed by GitHub.
    digest: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
enum Status {
    Current,
    /// Already on disk: it runs from the next start.
    Ready { version: String },
    /// This kind of install cannot replace itself.
    Manual { version: String, url: String },
    Failed,
}

type Failure = Box<dyn std::error::Error + Send + Sync>;

#[derive(Clone)]
struct Updater {
    app: AppHandle,
    /// The version already installed by this run; also keeps two checks from overlapping.
    installed: Arc<Mutex<Option<String>>>,
}

pub fn routes(app: AppHandle) -> Router {
    // Both take JSON on purpose: a web page cannot send it here without the browser asking first.
    Router::new()
        .route("/api/desktop/update", post(update))
        .route("/api/desktop/restart", post(restart))
        .with_state(Updater { app, installed: Arc::default() })
}

async fn restart(State(updater): State<Updater>, Json(_): Json<Value>) {
    updater.app.request_restart();
}

async fn update(State(updater): State<Updater>, Json(_): Json<Value>) -> Json<Status> {
    let mut installed = updater.installed.lock().await;
    Json(run(&mut installed).await.unwrap_or_else(|error| {
        eprintln!("update failed: {error}");
        Status::Failed
    }))
}

fn latest_url() -> String {
    // Lets a development build be tested against a fake release.
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var("XMRSC_UPDATE_URL") {
        return url;
    }
    LATEST.into()
}

async fn run(installed: &mut Option<String>) -> Result<Status, Failure> {
    let http = reqwest::Client::builder()
        .user_agent("XmrSC")
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .build()?;
    let release: Release = http.get(latest_url()).send().await?.error_for_status()?.json().await?;
    let version = release.tag_name.trim_start_matches('v').to_owned();
    if !is_newer(&version, installed.as_deref().unwrap_or(VERSION)) {
        return Ok(match installed {
            Some(version) => Status::Ready { version: version.clone() },
            None => Status::Current,
        });
    }
    let manual = Status::Manual { version: version.clone(), url: release.html_url };
    let Some(target) = target() else { return Ok(manual) };
    let Some(asset) = release.assets.iter().find(|asset| fits(&asset.name)) else {
        // The release may still be receiving its files.
        return Ok(installed.clone().map_or(Status::Current, |version| Status::Ready { version }));
    };
    let expected = asset.digest.as_deref().and_then(|digest| digest.strip_prefix("sha256:")).ok_or("no digest")?;
    let mut response = http.get(&asset.browser_download_url).send().await?.error_for_status()?;
    let mut file = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        file.extend_from_slice(&chunk);
        if file.len() > MAX_SIZE {
            return Err("the file is too large".into());
        }
    }
    verify(&file, expected)?;
    if let Err(error) = install(&target, &file) {
        // For example, a folder this user cannot write to.
        eprintln!("could not replace the app: {error}");
        return Ok(manual);
    }
    *installed = Some(version.clone());
    Ok(Status::Ready { version })
}

fn verify(file: &[u8], expected: &str) -> Result<(), Failure> {
    let actual: String = Sha256::digest(file).iter().map(|byte| format!("{byte:02x}")).collect();
    if actual.eq_ignore_ascii_case(expected) { Ok(()) } else { Err("the file does not match its digest".into()) }
}

fn numbers(version: &str) -> Option<Vec<u32>> {
    let parts: Option<Vec<u32>> = version.split('.').map(|part| part.parse().ok()).collect();
    parts.filter(|parts| parts.len() == 3)
}

/// Pre-releases and odd names are never installed.
fn is_newer(candidate: &str, current: &str) -> bool {
    matches!((numbers(candidate), numbers(current)), (Some(candidate), Some(current)) if candidate > current)
}

/// The release file that can replace the running one.
fn fits(name: &str) -> bool {
    if cfg!(all(windows, target_arch = "x86_64")) {
        name == "xmrsc-desktop_windows_x64.exe"
    } else {
        name.ends_with("_amd64.AppImage")
    }
}

/// The file to replace, when this install can do it by itself.
fn target() -> Option<PathBuf> {
    if cfg!(all(windows, target_arch = "x86_64")) {
        std::env::current_exe().ok()
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        std::env::var_os("APPIMAGE").map(PathBuf::from)
    } else {
        None
    }
}

fn install(target: &Path, file: &[u8]) -> std::io::Result<()> {
    // Written next to the app: a rename only works inside the same disk.
    let fresh = target.with_extension("update");
    std::fs::write(&fresh, file)?;
    let result = swap(target, &fresh);
    let _ = std::fs::remove_file(&fresh);
    result
}

#[cfg(windows)]
fn swap(_: &Path, fresh: &Path) -> std::io::Result<()> {
    // Windows does not let a running program be overwritten; this moves it aside first.
    self_replace::self_replace(fresh)
}

#[cfg(unix)]
fn swap(target: &Path, fresh: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(fresh, std::fs::Permissions::from_mode(0o755))?;
    std::fs::rename(fresh, target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_newer_final_versions() {
        assert!(is_newer("3.1.0", "3.0.9"));
        assert!(is_newer("3.10.0", "3.9.0"));
        for old in ["3.0.9", "3.0.0", "2.16.2", "4.0.0-beta", "4", "nightly", ""] {
            assert!(!is_newer(old, "3.0.9"), "{old}");
        }
    }

    #[test]
    fn damaged_files_are_refused() {
        let digest = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
        assert!(verify(b"hello", digest).is_ok());
        assert!(verify(b"hellO", digest).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn replaces_the_file() {
        let app = std::env::temp_dir().join(format!("xmrsc-{}.AppImage", std::process::id()));
        std::fs::write(&app, "old").unwrap();
        install(&app, b"new").unwrap();
        assert_eq!(std::fs::read(&app).unwrap(), b"new");
        assert!(!app.with_extension("update").exists());
        std::fs::remove_file(app).unwrap();
    }

    /// Runs a copy of this test program that replaces its own file while running, which is
    /// what Windows makes difficult.
    #[test]
    fn a_running_program_replaces_itself() {
        if std::env::var_os("XMRSC_REPLACE_SELF").is_some() {
            return install(&std::env::current_exe().unwrap(), b"new version").unwrap();
        }
        let folder = std::env::temp_dir().join(format!("xmrsc-swap-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let copy = folder.join("app.exe");
        std::fs::copy(std::env::current_exe().unwrap(), &copy).unwrap();
        let ran = std::process::Command::new(&copy)
            .args(["a_running_program_replaces_itself", "--test-threads=1"])
            .env("XMRSC_REPLACE_SELF", "1")
            .status()
            .unwrap();
        assert!(ran.success());
        assert_eq!(std::fs::read(&copy).unwrap(), b"new version");
        let _ = std::fs::remove_dir_all(folder);
    }
}
