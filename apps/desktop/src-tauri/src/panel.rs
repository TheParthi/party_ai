//! The quick panel: a small window beside the program the user works in, for what a shortcut asks.

use std::sync::Mutex;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, State, WebviewWindow, WindowEvent};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{
    HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos,
};

use crate::settings::Store;
use crate::windows::{self as own, MAIN, bring_forward, builder, remember_places, show_main};

pub const PANEL: &str = "panel";
const SIZE: (f64, f64) = (420.0, 600.0);

#[derive(Default)]
pub struct Waiting {
    /// The page listens. Before that, the latest request waits for it.
    ready: bool,
    intent: Option<Value>,
}
pub type Panel = Mutex<Waiting>;

/// Beside the right edge of the screen with the mouse, until the user moves it.
fn first_place(app: &AppHandle) -> Option<LogicalPosition<f64>> {
    let mouse = app.cursor_position().ok()?;
    let monitor = app.monitor_from_point(mouse.x, mouse.y).ok().flatten().or(app.primary_monitor().ok().flatten())?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let (corner, size) = (area.position.to_logical::<f64>(scale), area.size.to_logical::<f64>(scale));
    Some(LogicalPosition::new(
        corner.x + (size.width - SIZE.0 - 24.0).max(0.0),
        corner.y + ((size.height - SIZE.1) / 2.0).max(0.0),
    ))
}

/// Makes the window, hidden. It is kept afterwards, so that the next answer appears at once.
pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(PANEL) {
        return Ok(window);
    }
    let mut window = builder(app, PANEL)
        .title("QuickAssist AI – Quick panel")
        .inner_size(SIZE.0, SIZE.1)
        .min_inner_size(320.0, 240.0)
        .focused(false)
        .always_on_top(app.state::<Store>().get().panel_pinned);
    if let Some(place) = first_place(app) {
        window = window.position(place.x, place.y);
    }
    let window = window.build()?;
    let owner = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            hide(&owner);
        }
    });
    Ok(window)
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PANEL) {
        remember_places(app);
        own::hide(&window);
    }
}

/// Puts the panel in front. Without `focus` the keyboard stays with the program the user works in.
pub fn show(app: &AppHandle, focus: bool) {
    let window = match create(app) {
        Ok(window) => window,
        Err(error) => return own::report(app, &error.to_string()),
    };
    if focus {
        return bring_forward(&window);
    }
    own::show_quietly(&window);
    // Above the others for a moment is the way to the front without taking the keyboard.
    keep_above(&window, true);
    if !app.state::<Store>().get().panel_pinned {
        keep_above(&window, false);
    }
}

fn keep_above(window: &WebviewWindow, above: bool) {
    let Ok(handle) = window.hwnd() else { return };
    let place = if above { HWND_TOPMOST } else { HWND_NOTOPMOST };
    // SAFETY: the window exists as long as `window` does, and only its place among the others changes.
    let _ = unsafe { SetWindowPos(HWND(handle.0), Some(place), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
}

/// Hands a request to the page, now or as soon as it listens.
pub fn tell(app: &AppHandle, intent: Value) {
    let state = app.state::<Panel>();
    let mut waiting = state.lock().unwrap();
    if waiting.ready {
        let _ = app.emit_to(PANEL, "intent", intent);
    } else {
        waiting.intent = Some(intent);
    }
}

/// The page says whether it listens. It does not before someone has signed in.
#[tauri::command]
pub fn panel_ready(app: AppHandle, state: State<'_, Panel>, ready: bool) {
    let mut waiting = state.lock().unwrap();
    waiting.ready = ready;
    if ready && let Some(intent) = waiting.intent.take() {
        let _ = app.emit_to(PANEL, "intent", intent);
    }
}

#[tauri::command]
pub async fn panel_pin(app: AppHandle, window: WebviewWindow, pinned: bool) -> Result<(), String> {
    app.state::<Store>().change(json!({ "panelPinned": pinned }))?;
    crate::announce_settings(&app);
    keep_above(&window, pinned);
    Ok(())
}

/// Opens the conversation in the main window, where there is more room.
#[tauri::command]
pub async fn panel_expand(app: AppHandle, conversation: String) {
    hide(&app);
    show_main(&app);
    let _ = app.emit_to(MAIN, "intent", json!({ "kind": "conversation", "conversation": conversation }));
}
