//! Takes a picture of one monitor, or lets the user choose an area and takes a picture of exactly that area.
//!
//! Nothing is read from the screen before the user has pressed the shortcut or button for it, and for an area not before
//! they have confirmed it. While they choose, every monitor is covered by a visible dimmed layer that says what is going on.

use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmFlush, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CAPTUREBLT, CreateCompatibleBitmap, CreateCompatibleDC, DIB_RGB_COLORS,
    DeleteDC, DeleteObject, GetDC, GetDIBits, GetMonitorInfoW, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromWindow, ReleaseDC,
    SRCCOPY, SelectObject,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GWL_EXSTYLE, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, GetWindowTextLengthW, IsIconic, IsWindowVisible, SetForegroundWindow,
    WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};
use windows::core::BOOL;

use crate::panel;
use crate::settings::Store;
use crate::windows::{self as own, bring_forward, builder};

const LAYER: &str = "capture-";

/// In pixels of the whole desktop. The left and top can be negative: that is a monitor left of the main one.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Shares of the layer it was drawn on, from 0 to 1. So the scaling of the monitor does not matter.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Drawn {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

struct Attempt {
    id: u32,
    /// The window that asked, and gets the picture.
    window: String,
    /// The picture is taken when the mouse is let go, and answered without another press.
    at_once: bool,
    /// The window that had the keyboard, as a number so that it can be shared.
    keyboard: isize,
    /// Windows of ours that were in the way.
    hidden: Vec<String>,
}

#[derive(Default)]
pub struct Capture {
    next: AtomicU32,
    current: Mutex<Option<Attempt>>,
    /// The windows of other programs when the layers came, from front to back. The user can click one instead of drawing.
    windows: Mutex<Vec<Area>>,
    /// Waits for the window to fetch it.
    picture: Mutex<Option<(u32, Vec<u8>)>>,
}

fn area_on(monitor: Area, drawn: Drawn) -> Option<Area> {
    let share = |value: f64| if value.is_finite() { value.clamp(0.0, 1.0) } else { 0.0 };
    let along = |start: f64, length: f64, pixels: u32| {
        let from = (share(start) * f64::from(pixels)).round() as u32;
        let to = (share(start + length) * f64::from(pixels)).round() as u32;
        (from, to.saturating_sub(from))
    };
    let (left, width) = along(drawn.x, drawn.width, monitor.width);
    let (top, height) = along(drawn.y, drawn.height, monitor.height);
    // Smaller pictures show nothing, and the server refuses them.
    (width >= 8 && height >= 8).then_some(Area { x: monitor.x + left as i32, y: monitor.y + top as i32, width, height })
}

/// The part of `window` that is on `monitor`, as the layer over it draws.
fn part_on(monitor: Area, window: Area) -> Option<Drawn> {
    let along = |from: i32, length: u32, start: i32, pixels: u32| {
        let low = from.max(start);
        let high = (from + length as i32).min(start + pixels as i32);
        (high - low >= 8).then(|| (f64::from(low - start) / f64::from(pixels), f64::from(high - low) / f64::from(pixels)))
    };
    let (x, width) = along(window.x, window.width, monitor.x, monitor.width)?;
    let (y, height) = along(window.y, window.height, monitor.y, monitor.height)?;
    Some(Drawn { x, y, width, height })
}

/// Where the visible windows are, from front to back. Only their places: no titles and no content.
fn windows_on_screen() -> Vec<Area> {
    unsafe extern "system" fn note(window: HWND, found: LPARAM) -> BOOL {
        // SAFETY: `found` is the list below, which outlives the call. Each attribute is read into a value of its size.
        unsafe {
            let found = &mut *(found.0 as *mut Vec<Area>);
            let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), size_of::<u32>() as u32);
            let mut class = [0u16; 32];
            let length = GetClassNameW(window, &mut class).max(0) as usize;
            let is_desktop = ["Progman", "WorkerW"].contains(&String::from_utf16_lossy(&class[..length]).as_str());
            let skip = !IsWindowVisible(window).as_bool()
                || IsIconic(window).as_bool()
                || cloaked != 0
                || is_desktop
                || style & (WS_EX_TOOLWINDOW.0 | WS_EX_TRANSPARENT.0) != 0
                || GetWindowTextLengthW(window) == 0;
            let mut place = RECT::default();
            // Without the invisible border that Windows adds for resizing.
            let size = size_of::<RECT>() as u32;
            let known = |place: &mut RECT| {
                DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut *place).cast(), size)
                    .or_else(|_| GetWindowRect(window, place))
                    .is_ok()
            };
            if !skip && known(&mut place) {
                let (width, height) = (place.right - place.left, place.bottom - place.top);
                if width >= 8 && height >= 8 {
                    found.push(Area { x: place.left, y: place.top, width: width as u32, height: height as u32 });
                }
            }
        }
        BOOL(1)
    }
    let mut found = Vec::new();
    // SAFETY: `note` is called only while `EnumWindows` runs.
    let _ = unsafe { EnumWindows(Some(note), LPARAM(&raw mut found as isize)) };
    found
}

/// Reads the screen. Gives rows of red, green and blue.
pub fn read_screen(area: Area) -> Result<Vec<u8>, String> {
    let (width, height) = (area.width as i32, area.height as i32);
    let mut pixels = vec![0u8; area.width as usize * area.height as usize * 4];
    // SAFETY: every handle is released below, whatever happens in between, and `pixels` holds 4 bytes for each pixel.
    let complete = unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let before = SelectObject(memory, bitmap.into());
        let copied = BitBlt(memory, 0, 0, width, height, Some(screen), area.x, area.y, SRCCOPY | CAPTUREBLT);
        SelectObject(memory, before);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // rows from top to bottom
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let rows = GetDIBits(memory, bitmap, 0, area.height, Some(pixels.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        copied.is_ok() && rows == height
    };
    if !complete {
        return Err("Windows did not allow a picture of the screen. This happens while it is locked.".into());
    }
    Ok(pixels.as_chunks::<4>().0.iter().flat_map(|[blue, green, red, _]| [*red, *green, *blue]).collect())
}

pub fn to_png(area: Area, rgb: &[u8]) -> Result<Vec<u8>, String> {
    let mut file = Vec::new();
    let mut encoder = png::Encoder::new(&mut file, area.width, area.height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let written = encoder.write_header().and_then(|mut writer| writer.write_image_data(rgb));
    written.map_err(|error| error.to_string())?;
    Ok(file)
}

fn layers(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_iter().filter(|(label, _)| label.starts_with(LAYER)).map(|(_, window)| window).collect()
}

fn remove_layers(app: &AppHandle) {
    for layer in layers(app) {
        let _ = layer.hide();
        let _ = layer.destroy();
    }
}

/// Takes the layers away and brings our windows back. Gives the attempt that ended.
fn finish(app: &AppHandle, capture: &Capture, id: Option<u32>) -> Option<Attempt> {
    let mut current = capture.current.lock().unwrap();
    if id.is_some_and(|id| current.as_ref().is_none_or(|attempt| attempt.id != id)) {
        return None;
    }
    let attempt = current.take()?;
    drop(current);
    remove_layers(app);
    Some(attempt)
}

fn restore(app: &AppHandle, attempt: &Attempt) {
    for label in &attempt.hidden {
        if let Some(window) = app.get_webview_window(label) {
            own::show_quietly(&window);
        }
    }
    if attempt.at_once {
        panel::show(app, false);
        // SAFETY: a window that is gone by now is refused by Windows, and nothing happens.
        let _ = unsafe { SetForegroundWindow(HWND(attempt.keyboard as *mut _)) };
    } else if let Some(window) = app.get_webview_window(&attempt.window) {
        bring_forward(&window);
    }
}

fn tell(app: &AppHandle, window: &str, intent: Value) {
    if window == panel::PANEL {
        return panel::tell(app, intent);
    }
    let _ = app.emit_to(window, "intent", intent);
}

pub fn cancel(app: &AppHandle, id: Option<u32>) {
    if let Some(attempt) = finish(app, &app.state::<Capture>(), id) {
        restore(app, &attempt);
        tell(app, &attempt.window, json!({ "kind": "capture-cancelled" }));
    }
}

/// Only the bar answers `at_once`, and only if the user wants it.
fn begin(app: &AppHandle, capture: &Capture, window: &str, at_once: bool) -> Result<u32, String> {
    let at_once = at_once && window == panel::PANEL && app.state::<Store>().get().answer_captures;
    // SAFETY: only asks which window it is.
    let keyboard = unsafe { GetForegroundWindow() }.0 as isize;
    let id = capture.next.fetch_add(1, Ordering::Relaxed) + 1;
    {
        let mut current = capture.current.lock().unwrap();
        if current.is_some() {
            return Err("A picture is being taken already.".into());
        }
        *current = Some(Attempt { id, window: window.into(), at_once, keyboard, hidden: Vec::new() });
    }
    Ok(id)
}

/// Covers every monitor. The result reaches `window` as an intent.
pub async fn start(app: &AppHandle, window: &str, at_once: bool) -> Result<u32, String> {
    let capture = app.state::<Capture>();
    let id = begin(app, &capture, window, at_once)?;
    let covered = cover(app, &capture).await;
    if let Err(error) = covered {
        cancel(app, Some(id));
        return Err(format!("The screen could not be covered for choosing an area. {error}"));
    }
    tell(app, window, json!({ "kind": "capturing", "capture": id }));
    Ok(id)
}

/// Takes a picture of the monitor with the window that is being used, and nothing has to be chosen.
pub async fn whole(app: &AppHandle, window: &str, at_once: bool) -> Result<u32, String> {
    let capture = app.state::<Capture>();
    let id = begin(app, &capture, window, at_once)?;
    if let Err(error) = clear(app, &capture) {
        cancel(app, Some(id));
        return Err(error.to_string());
    }
    let Some(attempt) = finish(app, &capture, Some(id)) else { return Ok(id) };
    match monitor_of(HWND(attempt.keyboard as *mut _)) {
        Some(area) => take(app, &capture, attempt, area).await,
        None => {
            restore(app, &attempt);
            return Err("The screen was not found.".into());
        }
    }
    Ok(id)
}

/// The whole monitor that shows most of `window`. Without a window it is the main one.
fn monitor_of(window: HWND) -> Option<Area> {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: `info` says its own size, and a window that is gone gives the main monitor.
    let known = unsafe { GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTOPRIMARY), &mut info) }.as_bool();
    let RECT { left, top, right, bottom } = info.rcMonitor;
    (known && right - left >= 8 && bottom - top >= 8).then_some(Area { x: left, y: top, width: (right - left) as u32, height: (bottom - top) as u32 })
}

/// Takes our own windows out of the way.
fn clear(app: &AppHandle, capture: &Capture) -> tauri::Result<()> {
    let mut hidden = Vec::new();
    for (label, window) in app.webview_windows() {
        if !label.starts_with(LAYER) && window.is_visible()? && !window.is_minimized()? {
            own::hide(&window);
            hidden.push(label);
        }
    }
    if let Some(attempt) = capture.current.lock().unwrap().as_mut() {
        attempt.hidden = hidden;
    }
    Ok(())
}

async fn cover(app: &AppHandle, capture: &Capture) -> tauri::Result<()> {
    let monitors = app.available_monitors()?;
    clear(app, capture)?;
    *capture.windows.lock().unwrap() = windows_on_screen();
    for (number, monitor) in monitors.iter().enumerate() {
        let (position, size) = (*monitor.position(), *monitor.size());
        let layer = builder(app, &format!("{LAYER}{number}"))
            .title("Choose an area – QuickAssist AI")
            .decorations(false)
            .resizable(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .build()?;
        place(&layer, position, size)?;
    }
    if capture.current.lock().unwrap().is_none() {
        // Cancelled on the first monitor before the last one was covered.
        remove_layers(app);
    }
    Ok(())
}

/// Moving to a monitor with other scaling changes the size, so the size comes last, and the position once more.
fn place(layer: &WebviewWindow, position: PhysicalPosition<i32>, size: PhysicalSize<u32>) -> tauri::Result<()> {
    layer.set_position(position)?;
    layer.set_size(size)?;
    layer.set_position(position)
}

#[tauri::command]
pub async fn capture_start(app: AppHandle, window: WebviewWindow, at_once: bool, whole_screen: bool) -> Result<u32, String> {
    if whole_screen { whole(&app, window.label(), at_once).await } else { start(&app, window.label(), at_once).await }
}

fn place_of(window: &WebviewWindow) -> Result<Area, String> {
    let position = window.outer_position().map_err(|error| error.to_string())?;
    let size = window.inner_size().map_err(|error| error.to_string())?;
    Ok(Area { x: position.x, y: position.y, width: size.width, height: size.height })
}

/// A layer appears only when it can react, so that Escape works from the first moment. The one under the mouse gets the keyboard.
/// Gives the windows it covers, from front to back.
#[tauri::command]
pub async fn capture_ready(window: WebviewWindow, capture: State<'_, Capture>) -> Result<Vec<Drawn>, String> {
    if !window.label().starts_with(LAYER) {
        return Err("Only the layer over the screen can appear.".into());
    }
    let has_mouse = || {
        let (mouse, at, size) = (window.cursor_position().ok()?, window.outer_position().ok()?, window.inner_size().ok()?);
        let (x, y) = (mouse.x as i32 - at.x, mouse.y as i32 - at.y);
        Some((0..size.width as i32).contains(&x) && (0..size.height as i32).contains(&y))
    };
    let focused = has_mouse().unwrap_or(true);
    window.show().map_err(|error| error.to_string())?;
    if focused {
        let _ = window.set_focus();
    }
    let monitor = place_of(&window)?;
    Ok(capture.windows.lock().unwrap().iter().filter_map(|other| part_on(monitor, *other)).collect())
}

/// Whether letting go of the mouse is enough. The layer asks before it appears, because it says so to the user.
#[tauri::command]
pub async fn capture_mode(capture: State<'_, Capture>) -> Result<bool, String> {
    Ok(capture.current.lock().unwrap().as_ref().is_some_and(|attempt| attempt.at_once))
}

#[tauri::command]
pub async fn capture_cancel(app: AppHandle, id: Option<u32>) {
    cancel(&app, id);
}

/// Called by a layer when the user has confirmed what they drew on it.
#[tauri::command]
pub async fn capture_take(
    app: AppHandle,
    window: WebviewWindow,
    capture: State<'_, Capture>,
    drawn: Drawn,
) -> Result<(), String> {
    if !window.label().starts_with(LAYER) {
        return Err("Only the layer over the screen can take a picture.".into());
    }
    let monitor = place_of(&window)?;
    let Some(area) = area_on(monitor, drawn) else { return Err("This area is too small.".into()) };
    let Some(attempt) = finish(&app, &capture, None) else { return Ok(()) };
    take(&app, &capture, attempt, area).await;
    Ok(())
}

async fn take(app: &AppHandle, capture: &Capture, attempt: Attempt, area: Area) {
    // The layers and our windows must be gone from the screen before it is read.
    tokio::time::sleep(Duration::from_millis(60)).await;
    let taken = tauri::async_runtime::spawn_blocking(move || {
        for _ in 0..2 {
            let _ = unsafe { DwmFlush() };
        }
        to_png(area, &read_screen(area)?)
    });
    let taken = taken.await.map_err(|error| error.to_string()).and_then(|result| result);
    restore(app, &attempt);
    match taken {
        Ok(picture) => {
            *capture.picture.lock().unwrap() = Some((attempt.id, picture));
            tell(
                app,
                &attempt.window,
                json!({ "kind": "captured", "capture": attempt.id, "width": area.width, "height": area.height, "answer": attempt.at_once }),
            );
        }
        Err(message) => tell(app, &attempt.window, json!({ "kind": "problem", "message": message })),
    }
}

/// Hands the picture over once. Nothing of it stays here, and it is never written to disk.
#[tauri::command]
pub fn capture_picture(capture: State<'_, Capture>, id: u32) -> Result<Response, String> {
    match capture.picture.lock().unwrap().take_if(|(owner, _)| *owner == id) {
        Some((_, picture)) => Ok(Response::new(picture)),
        None => Err("The picture is no longer there. Capture it again.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONITOR: Area = Area { x: -2560, y: 100, width: 2560, height: 1440 };

    #[test]
    fn an_area_is_measured_on_its_own_monitor() {
        let drawn = Drawn { x: 0.25, y: 0.5, width: 0.5, height: 0.25 };
        assert_eq!(area_on(MONITOR, drawn), Some(Area { x: -1920, y: 820, width: 1280, height: 360 }));
        let whole = Drawn { x: -1.0, y: 0.0, width: 9.0, height: 1.0 };
        assert_eq!(area_on(MONITOR, whole), Some(MONITOR));
    }

    #[test]
    fn refuses_what_is_too_small_or_not_a_number() {
        assert_eq!(area_on(MONITOR, Drawn { x: 0.5, y: 0.5, width: 0.001, height: 0.5 }), None);
        assert_eq!(area_on(MONITOR, Drawn { x: f64::NAN, y: 0.0, width: f64::NAN, height: 1.0 }), None);
    }

    #[test]
    fn a_window_is_cut_at_the_edge_of_its_monitor() {
        let across = Area { x: -1280, y: 0, width: 2560, height: 820 };
        assert_eq!(part_on(MONITOR, across), Some(Drawn { x: 0.5, y: 0.0, width: 0.5, height: 0.5 }));
        assert_eq!(
            area_on(MONITOR, part_on(MONITOR, across).unwrap()),
            Some(Area { x: -1280, y: 100, width: 1280, height: 720 })
        );
        assert_eq!(part_on(MONITOR, Area { x: 0, y: 0, width: 900, height: 900 }), None);
    }

    #[test]
    fn without_a_window_the_main_monitor_is_meant() {
        let area = monitor_of(HWND::default()).unwrap();
        assert!((area.x, area.y) == (0, 0) && area.width >= 640 && area.height >= 480, "{area:?}");
    }

    #[test]
    fn a_picture_of_the_screen_is_a_png_of_the_right_size() {
        let area = Area { x: 0, y: 0, width: 64, height: 32 };
        let picture = to_png(area, &read_screen(area).unwrap()).unwrap();
        let reader = png::Decoder::new(std::io::Cursor::new(picture)).read_info().unwrap();
        assert_eq!((reader.info().width, reader.info().height), (64, 32));
    }
}
