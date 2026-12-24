//! Reads the text that is selected in the program in front. Only called for a shortcut the user has pressed.
//!
//! First Windows is asked through UI Automation, the interface that screen readers use. It gives the text without touching
//! anything. The plain text boxes of older programs are asked directly. Programs that do not take part in it get Ctrl+C, and the clipboard is put back afterwards.

use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, WPARAM};
use windows::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::System::StationsAndDesktops::{
    CloseDesktop, DESKTOP_CONTROL_FLAGS, DESKTOP_READOBJECTS, GetThreadDesktop, GetUserObjectInformationW, HDESK,
    OpenInputDesktop, UOI_NAME,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetCurrentThreadId, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement, IUIAutomationTextPattern, UIA_TextPatternId,
};
use windows::Win32::UI::Controls::{EM_GETPASSWORDCHAR, EM_GETSEL};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY,
    VK_C, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, GUITHREADINFO, GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowTextW, GetWindowThreadProcessId,
    RealGetWindowClassW, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_GETTEXT,
};
use windows::core::{HSTRING, Interface};

use crate::clipboard::{Open, Saved};

/// What the pages accept. One more shows that there was more.
const MAX_CHARS: i32 = 50_000;
/// How far above the focus a program may keep its text, such as the document around a paragraph.
const LEVELS_UP: usize = 8;

const NOTHING: &str = "No selected text was found. Select some and press the keys again. If the program does not give out its text, copy it \
                       there and press Paste under Text.";
const PASSWORD: &str = "This is a password field. Party never reads those.";
const ELEVATED: &str = "This program runs as administrator, and Windows keeps its text from others. Copy the text there, then press Paste \
                        under Text.";
const KEYS_HELD: &str = "The keys were held down too long. Press them once and let go.";

#[derive(Debug, Serialize)]
pub struct Selected {
    text: String,
    title: String,
    url: String,
}

enum Found {
    Text(String),
    Password,
    /// The class of the control in focus, as the program names it.
    Nothing(String),
}

fn text_in(element: &IUIAutomationElement) -> Option<String> {
    // SAFETY: calls on interfaces that this thread holds.
    unsafe {
        let pattern: IUIAutomationTextPattern = element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
        let ranges = pattern.GetSelection().ok()?;
        let parts = (0..ranges.Length().ok()?).filter_map(|at| ranges.GetElement(at).ok()?.GetText(MAX_CHARS).ok());
        let text = parts.map(|part| part.to_string()).collect::<Vec<_>>().join("\n");
        // Some programs give a mark for each picture or field in the text.
        let text = text.replace('\u{fffc}', "").replace("\r\n", "\n").replace('\r', "\n");
        let text = text.trim();
        (!text.is_empty()).then(|| text.into())
    }
}

/// The window the user works in. A hidden desktop has none, so tests of the debug build name the one they mean.
fn window_in_front() -> (HWND, bool) {
    // SAFETY: takes nothing.
    let window = unsafe { GetForegroundWindow() };
    if cfg!(debug_assertions)
        && window.is_invalid()
        && !has_the_screen()
        && let Ok(file) = std::env::var("QUICKASSIST_TEST_SOURCE")
    {
        let title = HSTRING::from(std::fs::read_to_string(file).unwrap_or_default().trim());
        return (unsafe { FindWindowW(None, &title) }.unwrap_or_default(), true);
    }
    (window, false)
}

/// The control with the keyboard, as its own thread sees it.
fn control_of(window: HWND) -> HWND {
    let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    // SAFETY: `info` says how large it is.
    let _ = unsafe { GetGUIThreadInfo(GetWindowThreadProcessId(window, None), &mut info) };
    info.hwndFocus
}

/// `control` replaces what Windows calls the focus.
fn through_accessibility(control: Option<HWND>) -> windows::core::Result<Found> {
    // SAFETY: COM is started on this thread before it is used, and every call is checked.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let automation: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        if let Ok(limits) = automation.cast::<IUIAutomation2>() {
            // A program that hangs must not hang us.
            limits.SetConnectionTimeout(700)?;
            limits.SetTransactionTimeout(700)?;
        }
        let focus = match control {
            Some(control) => automation.ElementFromHandle(control)?,
            None => automation.GetFocusedElement()?,
        };
        if focus.CurrentIsPassword()?.as_bool() {
            return Ok(Found::Password);
        }
        let class = focus.CurrentClassName().map(|name| name.to_string()).unwrap_or_default();
        let walker = automation.ControlViewWalker()?;
        let mut element = focus;
        for _ in 0..LEVELS_UP {
            if let Some(text) = text_in(&element) {
                return Ok(Found::Text(text));
            }
            match walker.GetParentElement(&element) {
                Ok(parent) => element = parent,
                Err(_) => break,
            }
        }
        Ok(Found::Nothing(class))
    }
}

/// The plain text box of Windows, which many older programs use without UI Automation.
fn in_text_box(control: HWND) -> Option<Found> {
    let class = words_of(|buffer| unsafe { RealGetWindowClassW(control, buffer) } as i32);
    if !class.eq_ignore_ascii_case("Edit") {
        return None;
    }
    let ask = |message: u32, first: usize, second: isize| {
        let mut answer = 0;
        // SAFETY: Windows itself carries the text of `WM_GETTEXT` between the programs.
        let sent = unsafe {
            SendMessageTimeoutW(control, message, WPARAM(first), LPARAM(second), SMTO_ABORTIFHUNG, 500, Some(&mut answer))
        };
        (sent.0 != 0).then_some(answer)
    };
    if ask(EM_GETPASSWORDCHAR, 0, 0)? != 0 {
        return Some(Found::Password);
    }
    // Both ends in one number, 16 bits each. Longer texts go another way.
    let ends = ask(EM_GETSEL, 0, 0)?;
    let (from, to) = (ends & 0xFFFF, ends >> 16 & 0xFFFF);
    if from >= to || to == 0xFFFF {
        return None;
    }
    let mut letters = vec![0u16; to + 1];
    let length = ask(WM_GETTEXT, letters.len(), letters.as_mut_ptr() as isize)?.min(to);
    let text = String::from_utf16_lossy(letters.get(from..length)?);
    let text = text.trim().replace("\r\n", "\n");
    (!text.is_empty()).then_some(Found::Text(text))
}

fn is_elevated(process: HANDLE) -> Option<bool> {
    // SAFETY: the token is closed below, and `answer` is as large as we say.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(process, TOKEN_QUERY, &mut token).ok()?;
        let mut answer = TOKEN_ELEVATION::default();
        let mut length = 0;
        let size = size_of::<TOKEN_ELEVATION>() as u32;
        let read = GetTokenInformation(token, TokenElevation, Some((&raw mut answer).cast()), size, &mut length);
        let _ = CloseHandle(token);
        read.ok().map(|()| answer.TokenIsElevated != 0)
    }
}

/// Windows drops keys that a normal program sends to one that runs as administrator, without a word.
fn is_out_of_reach(window: HWND) -> bool {
    // SAFETY: the handle of the process is closed below.
    unsafe {
        if is_elevated(GetCurrentProcess()) == Some(true) {
            return false;
        }
        let mut id = 0;
        GetWindowThreadProcessId(window, Some(&mut id));
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id) else { return true };
        let elevated = is_elevated(process);
        let _ = CloseHandle(process);
        elevated != Some(false)
    }
}

fn name_of(desktop: HDESK) -> Vec<u16> {
    let mut name = [0u16; 128];
    let size = size_of_val(&name) as u32;
    // SAFETY: Windows writes at most `size` bytes.
    let _ = unsafe { GetUserObjectInformationW(HANDLE(desktop.0), UOI_NAME, Some(name.as_mut_ptr().cast()), size, None) };
    name.split(|letter| *letter == 0).next().unwrap_or_default().to_vec()
}

/// Keys that we send reach whoever has the screen. While that is not the desktop we run on, such as a locked screen, they
/// would go astray.
fn has_the_screen() -> bool {
    // SAFETY: the desktop is closed after its name was read.
    unsafe {
        let Ok(input) = OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_READOBJECTS) else { return false };
        let same = GetThreadDesktop(GetCurrentThreadId()).is_ok_and(|ours| name_of(ours) == name_of(input));
        let _ = CloseDesktop(input);
        same
    }
}

/// In a terminal, Ctrl+C without a selection ends the running program.
fn is_terminal(window_class: &str, focus_class: &str) -> bool {
    const TERMINALS: [&str; 6] =
        ["ConsoleWindowClass", "PseudoConsoleWindow", "CASCADIA_HOSTING_WINDOW_CLASS", "mintty", "PuTTY", "VirtualConsoleClass"];
    TERMINALS.contains(&window_class) || focus_class.contains("xterm") || focus_class == "TermControl"
}

fn wait_until(limit: Duration, ready: impl Fn() -> bool) -> bool {
    let end = Instant::now() + limit;
    while !ready() {
        if Instant::now() > end {
            return false;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    true
}

fn send(keys: &[INPUT]) -> bool {
    // SAFETY: plain values.
    unsafe { SendInput(keys, size_of::<INPUT>() as i32) == keys.len() as u32 }
}
fn key(code: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: code, dwFlags: flags, ..Default::default() } } }
}

fn press_copy() -> bool {
    let down = KEYBD_EVENT_FLAGS(0);
    send(&[key(VK_CONTROL, down), key(VK_C, down), key(VK_C, KEYEVENTF_KEYUP), key(VK_CONTROL, KEYEVENTF_KEYUP)])
}

/// The program in front saw Alt go down, but not the other key of our shortcut. When Alt comes up, it would take that for a
/// press of Alt alone and open its menu. A key without a meaning in between tells it otherwise.
pub fn keep_menu_shut() {
    /// Windows gives this number to no key.
    const NO_KEY: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);
    if has_the_screen() {
        send(&[key(NO_KEY, KEYBD_EVENT_FLAGS(0)), key(NO_KEY, KEYEVENTF_KEYUP)]);
    }
}

/// Has the program copy its selection, reads it, and puts back what was on the clipboard before.
fn through_clipboard(copy: impl FnOnce() -> bool) -> Result<Option<String>, String> {
    let before = Saved::take()?;
    // SAFETY: takes nothing and gives a number.
    let number = || unsafe { GetClipboardSequenceNumber() };
    let start = number();
    if !copy() {
        return Err("Windows did not allow copying from this program.".into());
    }
    if !wait_until(Duration::from_millis(800), || number() != start) {
        // Nothing was copied, so nothing has changed.
        return Ok(None);
    }
    // Programs often write several formats one after the other.
    std::thread::sleep(Duration::from_millis(30));
    let copied = number();
    let text = Open::new()?.text();
    // Whatever arrived after that is the user's and stays.
    if number() == copied {
        before.put_back()?;
    }
    Ok(text.map(|text| text.trim().replace("\r\n", "\n")).filter(|text| !text.is_empty()))
}

fn words_of(read: impl FnOnce(&mut [u16]) -> i32) -> String {
    let mut buffer = [0u16; 400];
    let length = read(&mut buffer).max(0) as usize;
    String::from_utf16_lossy(&buffer[..length.min(buffer.len())])
}

/// `copying` is told before Ctrl+C is pressed and afterwards, because that may be a shortcut of ours.
pub fn read(may_copy: bool, copying: impl Fn(bool)) -> Result<Selected, String> {
    let (window, is_test) = window_in_front();
    // SAFETY: both write no more than the buffer holds.
    let title = words_of(|buffer| unsafe { GetWindowTextW(window, buffer) });
    let window_class = words_of(|buffer| unsafe { GetClassNameW(window, buffer) });
    let selected = |text: String| {
        Ok(Selected { text: text.chars().take(MAX_CHARS as usize).collect(), title: title.clone(), url: String::new() })
    };
    let control = control_of(window);
    let found = match through_accessibility(is_test.then_some(control)) {
        Ok(Found::Nothing(class)) => Ok(in_text_box(control).unwrap_or(Found::Nothing(class))),
        other => other,
    };
    let focus_class = match found {
        Ok(Found::Text(text)) => return selected(text),
        Ok(Found::Password) => return Err(PASSWORD.into()),
        Ok(Found::Nothing(class)) => class,
        Err(_) => String::new(),
    };
    if window.is_invalid() {
        return Err(NOTHING.into());
    }
    if is_out_of_reach(window) {
        return Err(ELEVATED.into());
    }
    if !may_copy || is_terminal(&window_class, &focus_class) || !has_the_screen() {
        return Err(NOTHING.into());
    }
    // With Shift or Alt still down, Ctrl+C would be another shortcut.
    let held =
        || [VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN].iter().any(|key| unsafe { GetAsyncKeyState(key.0.into()) } < 0);
    if !wait_until(Duration::from_millis(1_500), || !held()) {
        return Err(KEYS_HELD.into());
    }
    copying(true);
    let copied = through_clipboard(press_copy);
    copying(false);
    match copied? {
        Some(text) => selected(text),
        None => Err(NOTHING.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clipboard::tests::on_a_clipboard_of_our_own;
    use crate::clipboard::write_text;

    #[test]
    fn ctrl_c_never_reaches_a_terminal() {
        assert!(is_terminal("ConsoleWindowClass", "") && is_terminal("CASCADIA_HOSTING_WINDOW_CLASS", ""));
        assert!(is_terminal("Chrome_WidgetWin_1", "xterm-helper-textarea"));
        assert!(!is_terminal("Chrome_WidgetWin_1", "inputarea monaco-mouse-cursor-text"));
    }

    #[test]
    fn the_clipboard_is_as_before_after_a_copy() {
        on_a_clipboard_of_our_own("selection::tests::the_clipboard_is_as_before_after_a_copy", || {
            write_text("mine").unwrap();
            let read = through_clipboard(|| write_text(" selected\r\ntext ").is_ok()).unwrap();
            assert_eq!(read.as_deref(), Some("selected\ntext"));
            assert_eq!(Open::new().unwrap().text().as_deref(), Some("mine"));
            // Nothing selected: the program copies nothing.
            assert_eq!(through_clipboard(|| true).unwrap(), None);
            assert_eq!(Open::new().unwrap().text().as_deref(), Some("mine"));
        });
    }
}
