#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Desktop shell: runs the XmrSC server on loopback and shows it in the system webview.
mod moving;
mod presence;
mod update;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tokio::net::TcpListener;
use xmrsc_server::{Config, serve};

/// Fixed, because the library is stored per origin and the port is part of it.
/// The others are only used while something else holds the first one.
const PORTS: std::ops::Range<u16> = 47619..47629;

/// Rooms need a server everybody can reach.
const PUBLIC: &str = "https://xmrsc-production.up.railway.app";

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn control(app: &AppHandle, action: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(format!("dispatchEvent(new CustomEvent('xmrsc:control', {{ detail: '{action}' }}))"));
    }
}

async fn listen() -> std::io::Result<TcpListener> {
    let mut last = None;
    for port in PORTS {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(listener) => return Ok(listener),
            Err(error) => last = Some(error),
        }
    }
    Err(last.expect("the port range is not empty"))
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[
            &item("show", "Abrir XmrSC")?,
            &item("toggle", "Tocar / pausar")?,
            &item("next", "Próxima")?,
            &item("previous", "Anterior")?,
            &item("quit", "Sair")?,
        ],
    )?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("XmrSC")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show(app),
            "quit" => app.exit(0),
            action => control(app, action),
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let listener = tauri::async_runtime::block_on(listen())?;
            let port = listener.local_addr()?.port();
            let moved = app.path().app_data_dir()?.join("moved");
            // YouTube refuses to play inside a page opened by IP address.
            let host = if moved.exists() { "localhost" } else { "127.0.0.1" };
            let extension = presence::routes().merge(update::routes(app.handle().clone())).merge(moving::routes(moved));
            let config = Config {
                desktop: true,
                jam_server: Some(PUBLIC.into()),
                extension: Some(extension),
                ..Config::from_env()
            };
            tauri::async_runtime::spawn(serve(listener, config, std::future::pending()));

            let handle = app.handle().clone();
            let homes = ["localhost", "127.0.0.1"].map(|host| format!("http://{host}:{port}/"));
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(format!("http://{host}:{port}/").parse()?))
                .title("XmrSC")
                .inner_size(1240.0, 800.0)
                .min_inner_size(420.0, 560.0)
                // Songs change by themselves, long after the last click.
                .additional_browser_args(
                    "--autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
                )
                // Frames report here too on some systems, hence YouTube.
                .on_navigation(move |url| {
                    homes.iter().any(|home| url.as_str().starts_with(home))
                        || matches!(url.host_str(), Some("www.youtube.com" | "www.youtube-nocookie.com"))
                        || url.as_str() == "about:blank"
                })
                .on_new_window(move |url, _| {
                    if url.scheme() == "https" {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing keeps the music going; "Sair" in the tray quits.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("XmrSC failed to start");
}
