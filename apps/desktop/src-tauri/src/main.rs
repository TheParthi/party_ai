//! Party for Windows. The interface is a web page in `../src`; this program gives it what a page cannot have:
//! a safe place for the session, the tray icon, pictures of the screen and sound.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod capture;
mod clipboard;
mod keys;
mod listening;
mod panel;
mod selection;
mod session;
mod settings;
mod shortcuts;
mod vault;
mod windows;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;

use settings::{Settings, Store, next_revision};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Shown {
    revision: u64,
    #[serde(flatten)]
    settings: Settings,
    /// Kept by Windows, where the user can change it too (Task Manager, Startup apps).
    start_with_windows: bool,
    version: &'static str,
}

fn shown(app: &AppHandle) -> Shown {
    Shown {
        revision: next_revision(),
        settings: app.state::<Store>().get(),
        start_with_windows: app.autolaunch().is_enabled().unwrap_or(false),
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// Tells every window.
fn announce_settings(app: &AppHandle) -> Shown {
    let now = shown(app);
    let _ = app.emit("settings-changed", &now);
    now
}

#[tauri::command]
fn settings_get(app: AppHandle) -> Shown {
    shown(&app)
}

#[tauri::command]
fn settings_change(app: AppHandle, store: State<'_, Store>, mut change: Value) -> Result<Shown, String> {
    // Changing the server also ends the session, and shortcuts must be checked and registered.
    if ["backendUrl", "shortcuts", "shortcutsOn", "barPlace"].iter().any(|name| change.get(name).is_some()) {
        return Err("This setting has a command of its own.".into());
    }
    if let Some(wanted) = change.as_object_mut().and_then(|change| change.remove("startWithWindows")) {
        let entry = app.autolaunch();
        let done = if wanted == Value::Bool(true) { entry.enable() } else { entry.disable() };
        done.map_err(|_| "Windows did not allow this. Your organization may control which programs start with Windows.")?;
    }
    store.change(change)?;
    Ok(announce_settings(&app))
}

fn main() {
    let mut context = tauri::generate_context!();
    let mut start_entry = "Party".to_string();
    // Tests and a second account get settings, a session and a window of their own.
    if let Ok(profile) = std::env::var("QUICKASSIST_PROFILE")
        && !profile.is_empty()
        && profile.chars().all(|letter| letter.is_ascii_alphanumeric() || letter == '-')
    {
        start_entry = format!("{start_entry} ({profile})");
        let identifier = &mut context.config_mut().identifier;
        *identifier = format!("{identifier}.{profile}");
    }
    let identifier = context.config().identifier.clone();

    tauri::Builder::default()
        // First of all: a second start only shows the window of the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| panel::show(app, true)))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(windows::REMEMBERED)
                // The bar has a place of its own, because its size changes with what it shows.
                .with_filter(|label| label == windows::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_autostart::Builder::new().app_name(start_entry).build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            settings_get,
            settings_change,
            windows::close_main,
            windows::quit_app,
            windows::begin,
            session::session_load,
            session::session_auth,
            session::session_set_user,
            session::session_sign_in,
            session::session_sign_in_with_browser,
            session::session_stop_waiting,
            session::session_renew,
            session::session_sign_out,
            session::session_forget,
            session::session_set_backend,
            session::http_request,
            session::http_abort,
            capture::capture_start,
            capture::capture_cancel,
            capture::capture_ready,
            capture::capture_mode,
            capture::capture_take,
            capture::capture_picture,
            clipboard::clipboard_text,
            panel::panel_ready,
            panel::panel_fit,
            panel::panel_home,
            panel::panel_hide,
            panel::panel_expand,
            shortcuts::panel_state,
            shortcuts::shortcuts_get,
            shortcuts::shortcuts_turn,
            shortcuts::shortcuts_check,
            shortcuts::shortcuts_set,
            shortcuts::shortcuts_reset,
            shortcuts::shortcuts_mode,
            audio::microphones,
            audio::microphone_test_start,
            audio::microphone_test_stop,
            listening::listen_start,
            listening::listen_order,
        ])
        .setup(move |app| {
            let store = Store::open(app.path().app_config_dir()?.join("settings.json"));
            let settings = store.get();
            app.manage(session::Session::new(vault::Vault::new(&identifier), &settings.backend_url));
            app.manage(store);
            app.manage(capture::Capture::default());
            app.manage(audio::MicrophoneTest::default());
            app.manage(listening::Listening::default());
            app.manage(panel::Panel::default());
            app.manage(shortcuts::Shortcuts::start(app.handle()));
            windows::create_tray(app.handle())?;
            // The first start explains itself in the large window. After that the bar is enough.
            windows::create_main(app.handle(), !settings.welcomed)?;
            panel::create(app.handle())?;
            if settings.welcomed && !settings.start_minimized {
                panel::show_when_ready(app.handle());
            }
            if settings.shortcuts_on {
                app.state::<shortcuts::Shortcuts>().apply(&app.state::<Store>());
            }
            Ok(())
        })
        .run(context)
        .expect("Party could not start");
}
