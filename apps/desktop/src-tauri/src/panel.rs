//! The bar: a small window above all others, for what a shortcut asks. It has no frame, and is always exactly as large as
//! what it shows, so that it covers nothing else.
//!
//! It is an ordinary window. Everybody who sees the screen sees it, in a picture, a recording or a shared screen too.

use std::sync::Mutex;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, State, WebviewWindow, WindowEvent};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos};

use crate::listening::Listening;
use crate::settings::Store;
use crate::windows::{self as own, MAIN, bring_forward, builder, remember_places, show_main};

pub const PANEL: &str = "panel";
pub const TITLE: &str = "QuickAssist AI – Quick panel";
/// Between the bar and the upper edge of the screen.
const GAP: f64 = 6.0;
/// How far a shortcut moves the bar.
const STEP: f64 = 40.0;

#[derive(Default)]
pub struct Bar {
    /// The page listens. Before that, the latest request waits for it.
    ready: bool,
    intent: Option<Value>,
    /// It appears as soon as the page has said how large it is.
    show_when_sized: bool,
    is_sized: bool,
    /// Middle of the upper edge, in pixels of the whole desktop. It stays where it is when the size changes.
    anchor: Option<(i32, i32)>,
    /// Where we put the window ourselves. Any other place is one the user has chosen.
    put_at: Option<(i32, i32)>,
    size: (i32, i32),
}
pub type Panel = Mutex<Bar>;

/// The upper left corner for a window of this size, inside the monitor.
fn corner(anchor: (i32, i32), size: (i32, i32), area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (left, top, width, height) = area;
    let x = (anchor.0 - size.0 / 2).min(left + width - size.0).max(left);
    let y = anchor.1.min(top + height - size.1).max(top);
    (x, y)
}

fn area_of(monitor: &Monitor) -> (i32, i32, i32, i32) {
    let area = monitor.work_area();
    (area.position.x, area.position.y, area.size.width as i32, area.size.height as i32)
}

/// The monitor with this point. A monitor that is no longer there gives the main one.
fn monitor_at(app: &AppHandle, (x, y): (i32, i32)) -> Option<Monitor> {
    app.monitor_from_point(f64::from(x), f64::from(y)).ok().flatten()
}

fn top_of(monitor: &Monitor) -> (i32, i32) {
    let (left, top, width, _) = area_of(monitor);
    (left + width / 2, top + (GAP * monitor.scale_factor()) as i32)
}

/// Makes the window, hidden. It is kept afterwards, so that the next answer appears at once.
pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(PANEL) {
        return Ok(window);
    }
    app.state::<Panel>().lock().unwrap().anchor = app.state::<Store>().get().bar_place;
    let window = builder(app, PANEL)
        .title(TITLE)
        .inner_size(480.0, 60.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .skip_taskbar(true)
        .focused(false)
        .always_on_top(true)
        .build()?;
    let owner = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            hide(&owner);
        }
        WindowEvent::Moved(PhysicalPosition { x, y }) => {
            let state = owner.state::<Panel>();
            let mut bar = state.lock().unwrap();
            if bar.is_sized && bar.put_at != Some((*x, *y)) {
                bar.put_at = Some((*x, *y));
                bar.anchor = Some((x + bar.size.0 / 2, *y));
            }
        }
        _ => {}
    });
    Ok(window)
}

/// Gives the window its size around the anchor, in one step so that it does not jump.
fn place(app: &AppHandle, window: &WebviewWindow) {
    let state = app.state::<Panel>();
    let (anchor, size) = {
        let bar = state.lock().unwrap();
        (bar.anchor, bar.size)
    };
    let main = || app.primary_monitor().ok().flatten();
    let known = anchor.and_then(|at| monitor_at(app, at).map(|monitor| (at, monitor)));
    let Some((anchor, monitor)) = known.or_else(|| main().map(|monitor| (top_of(&monitor), monitor))) else { return };
    let (x, y) = corner(anchor, size, area_of(&monitor));
    state.lock().unwrap().put_at = Some((x, y));
    let Ok(handle) = window.hwnd() else { return };
    // SAFETY: the window exists as long as `window` does. The lock is free, because Windows reports the move at once.
    let _ = unsafe { SetWindowPos(HWND(handle.0), Some(HWND_TOPMOST), x, y, size.0, size.1, SWP_NOACTIVATE) };
}

/// Moves the bar one step, and never off its screen. `remember_place` keeps it when the bar is hidden or the program ends.
pub fn nudge(app: &AppHandle, (right, down): (i32, i32)) {
    let Some(window) = app.get_webview_window(PANEL).filter(|_| is_shown(app)) else { return };
    let step = (STEP * window.scale_factor().unwrap_or(1.0)) as i32;
    {
        let state = app.state::<Panel>();
        let mut bar = state.lock().unwrap();
        let Some((x, y)) = bar.put_at else { return };
        // From where the window is, and not from the anchor, which can lie further out than the screen lets the window go.
        bar.anchor = Some((x + bar.size.0 / 2 + right * step, y + down * step));
    }
    place(app, &window);
}

pub fn remember_place(app: &AppHandle) {
    let anchor = app.state::<Panel>().lock().unwrap().anchor;
    let store = app.state::<Store>();
    if store.get().bar_place != anchor {
        let _ = store.change(json!({ "barPlace": anchor }));
    }
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PANEL) {
        remember_places(app);
        own::hide(&window);
    }
}

pub fn is_shown(app: &AppHandle) -> bool {
    app.get_webview_window(PANEL).is_some_and(|window| window.is_visible().unwrap_or(false))
}

/// Hides it or brings it back. What it shows, and an answer that is being written, go on meanwhile.
///
/// While it listens it only becomes small: nobody should forget that it does.
pub fn toggle(app: &AppHandle) {
    if !is_shown(app) {
        show(app, false);
    } else if app.state::<Listening>().is_from(PANEL) {
        tell(app, json!({ "kind": "tuck" }));
    } else {
        hide(app);
    }
}

pub fn show_when_ready(app: &AppHandle) {
    let state = app.state::<Panel>();
    let mut bar = state.lock().unwrap();
    bar.show_when_sized = !bar.is_sized;
    let is_sized = bar.is_sized;
    drop(bar);
    if is_sized {
        show(app, false);
    }
}

/// Puts the bar in front. Without `focus` the keyboard stays with the program the user works in.
pub fn show(app: &AppHandle, focus: bool) {
    let window = match create(app) {
        Ok(window) => window,
        Err(error) => return own::report(app, &error.to_string()),
    };
    if focus {
        bring_forward(&window);
    } else {
        own::show_quietly(&window);
    }
    if let Ok(handle) = window.hwnd() {
        // Another window that stays in front may have come since.
        let keep = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        // SAFETY: the window exists as long as `window` does, and only its place among the others changes.
        let _ = unsafe { SetWindowPos(HWND(handle.0), Some(HWND_TOPMOST), 0, 0, 0, 0, keep) };
    }
}

/// Hands a request to the page, now or as soon as it listens.
pub fn tell(app: &AppHandle, intent: Value) {
    let state = app.state::<Panel>();
    let mut bar = state.lock().unwrap();
    if bar.ready {
        let _ = app.emit_to(PANEL, "intent", intent);
    } else {
        bar.intent = Some(intent);
    }
}

/// The page says whether it listens. It does not before someone has signed in.
#[tauri::command]
pub fn panel_ready(app: AppHandle, state: State<'_, Panel>, ready: bool) {
    let mut bar = state.lock().unwrap();
    bar.ready = ready;
    if ready && let Some(intent) = bar.intent.take() {
        let _ = app.emit_to(PANEL, "intent", intent);
    }
}

/// The page says how large it is, in its own units.
#[tauri::command]
pub async fn panel_fit(app: AppHandle, window: WebviewWindow, width: f64, height: f64) -> Result<(), String> {
    if window.label() != PANEL {
        return Err("Only the bar has the size of what it shows.".into());
    }
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let pixels = |value: f64| (value.clamp(40.0, 4_000.0) * scale).ceil() as i32;
    let show_now = {
        let state = app.state::<Panel>();
        let mut bar = state.lock().unwrap();
        bar.size = (pixels(width), pixels(height));
        bar.is_sized = true;
        std::mem::take(&mut bar.show_when_sized)
    };
    place(&app, &window);
    if show_now {
        show(&app, false);
    }
    Ok(())
}

/// Back to the middle of the upper edge of the main screen.
#[tauri::command]
pub async fn panel_home(app: AppHandle, window: WebviewWindow) {
    app.state::<Panel>().lock().unwrap().anchor = None;
    if window.label() == PANEL {
        place(&app, &window);
    }
    remember_place(&app);
}

#[tauri::command]
pub async fn panel_hide(app: AppHandle) {
    toggle(&app);
}

/// Opens the large window, with a conversation if there is one.
#[tauri::command]
pub async fn panel_expand(app: AppHandle, conversation: Option<String>) {
    show_main(&app);
    if let Some(conversation) = conversation {
        let _ = app.emit_to(MAIN, "intent", json!({ "kind": "conversation", "conversation": conversation }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_grows_around_its_place_and_stays_on_the_screen() {
        let screen = (0, 0, 1920, 1032);
        assert_eq!(corner((960, 6), (400, 60), screen), (760, 6));
        assert_eq!(corner((960, 6), (600, 700), screen), (660, 6));
        assert_eq!(corner((1900, 500), (600, 700), screen), (1320, 332));
        assert_eq!(corner((-1500, 100), (600, 2_000), (-1920, 0, 1920, 1080)), (-1800, 0));
    }
}
