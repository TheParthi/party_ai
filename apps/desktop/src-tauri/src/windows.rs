//! The application's windows and its icon in the notification area.

use ::windows::Win32::Foundation::HWND;
use ::windows::Win32::UI::WindowsAndMessaging::{SHOW_WINDOW_CMD, SW_HIDE, SW_RESTORE, SW_SHOW, SW_SHOWNOACTIVATE, ShowWindow};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

use crate::settings::Store;
use crate::{listening, panel, shortcuts};

pub const MAIN: &str = "main";
/// Whether a window is open is not remembered: that is what `start_minimized` is for.
pub const REMEMBERED: StateFlags = StateFlags::POSITION.union(StateFlags::SIZE).union(StateFlags::MAXIMIZED);

/// The application's own pages. Everything else opens in the browser.
fn is_own_page(url: &Url) -> bool {
    match url.host_str() {
        Some("tauri.localhost") => true,
        Some("localhost") => cfg!(debug_assertions) && url.port() == Some(5190),
        _ => url.scheme() == "about",
    }
}

pub fn builder<'a>(app: &'a AppHandle, label: &str) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("QuickAssist AI")
        .visible(false)
        .zoom_hotkeys_enabled(true)
        .on_navigation(is_own_page)
}

/// Made hidden, and shown when its page is ready, so that it never appears empty.
pub fn create_main(app: &AppHandle, show: bool) -> tauri::Result<()> {
    let window = builder(app, MAIN)
        .inner_size(1100.0, 760.0)
        .min_inner_size(380.0, 560.0)
        .center()
        .on_page_load(move |window, load| {
            if show && load.event() == PageLoadEvent::Finished {
                bring_forward(&window);
            }
        })
        .build()?;
    let app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            match app.state::<Store>().get().close_to_tray {
                Some(true) => hide_main(&app),
                Some(false) => quit(&app),
                // The window explains the two ways and asks.
                None => drop(app.emit_to(MAIN, "close-requested", ())),
            }
        }
    });
    Ok(())
}

/// All showing and hiding goes through these. Tauri keeps a record of its own of what is visible and cannot show a
/// window without giving it the keyboard; mixing both ways, it would think that nothing is left to do.
fn put(window: &WebviewWindow, how: SHOW_WINDOW_CMD) {
    if let Ok(handle) = window.hwnd() {
        // SAFETY: the window exists as long as `window` does.
        let _ = unsafe { ShowWindow(HWND(handle.0), how) };
    }
}

pub fn hide(window: &WebviewWindow) {
    put(window, SW_HIDE);
}

/// The keyboard stays where it is.
pub fn show_quietly(window: &WebviewWindow) {
    put(window, SW_SHOWNOACTIVATE);
}

pub fn bring_forward(window: &WebviewWindow) {
    put(window, if window.is_minimized().unwrap_or(false) { SW_RESTORE } else { SW_SHOW });
    let _ = window.set_focus();
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        bring_forward(&window);
    }
}

pub fn remember_places(app: &AppHandle) {
    let _ = app.save_window_state(REMEMBERED);
}

/// Something went wrong where no window is open to say so.
pub fn report(app: &AppHandle, message: &str) {
    show_main(app);
    let _ = app.emit_to(MAIN, "intent", serde_json::json!({ "kind": "problem", "message": message }));
}

fn hide_main(app: &AppHandle) {
    // Nobody could see any more that it listens.
    app.state::<listening::Listening>().end(app);
    if let Some(window) = app.get_webview_window(MAIN) {
        remember_places(app);
        hide(&window);
    }
}

fn quit(app: &AppHandle) {
    remember_places(app);
    app.exit(0);
}

/// The tick beside "Shortcuts" in the menu of the icon.
struct ShortcutsItem(CheckMenuItem<Wry>);

pub fn show_shortcuts_state(app: &AppHandle, on: bool) {
    if let Some(item) = app.try_state::<ShortcutsItem>() {
        let _ = item.0.set_checked(on);
    }
}

pub fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let on = app.state::<Store>().get().shortcuts_on;
    let shortcuts_item = CheckMenuItem::with_id(app, "shortcuts", "Shortcuts", true, on, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Open QuickAssist", true, None::<&str>)?,
            &MenuItem::with_id(app, "panel", "Quick panel", true, None::<&str>)?,
            &shortcuts_item,
            &MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
        ],
    )?;
    app.manage(ShortcutsItem(shortcuts_item));
    TrayIconBuilder::with_id("tray")
        .icon(app.default_window_icon().expect("the icon is part of the program").clone())
        .tooltip("QuickAssist AI")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "settings" => {
                show_main(app);
                let _ = app.emit_to(MAIN, "intent", serde_json::json!({ "kind": "settings" }));
            }
            "panel" => panel::show(app, true),
            "shortcuts" => {
                let on = !app.state::<Store>().get().shortcuts_on;
                if let Err(message) = shortcuts::turn(app, on).map(drop) {
                    report(app, &message);
                }
            }
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// While it listens, the taskbar and the icon beside the clock say so.
pub fn show_listening(app: &AppHandle, on: bool) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.set_title(if on { "Listening - QuickAssist AI" } else { "QuickAssist AI" });
    }
    if let Some(tray) = app.tray_by_id("tray") {
        let _ = tray.set_tooltip(Some(if on { "QuickAssist AI is listening" } else { "QuickAssist AI" }));
    }
}

/// The answer to "What should the close button do?", which is then remembered.
#[tauri::command]
pub fn close_main(app: AppHandle, store: State<'_, Store>, keep_running: bool) -> Result<(), String> {
    store.change(serde_json::json!({ "closeToTray": keep_running }))?;
    if keep_running {
        hide_main(&app);
    } else {
        quit(&app);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_show_own_pages_only() {
        let own = |url: &str| is_own_page(&url.parse().unwrap());
        assert!(own("http://tauri.localhost/"));
        assert!(!own("https://example.com/"));
        assert!(!own("https://tauri.localhost.example.com/"));
        assert!(!own("file:///c:/windows/win.ini"));
        assert!(!own("http://localhost:8200/"));
    }
}
