//! Reads text from the clipboard. Only called for a click or a key press of the user; nothing here watches it.

use windows::Win32::Foundation::HGLOBAL;
use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::CF_UNICODETEXT;

/// An open clipboard, closed again when this goes out of scope.
pub struct Open(());

impl Open {
    /// Another program may have it open for a moment.
    pub fn new() -> Result<Self, String> {
        for _ in 0..20 {
            if unsafe { OpenClipboard(None) }.is_ok() {
                return Ok(Self(()));
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        Err("Another program is using the clipboard. Try again.".into())
    }

    pub fn text(&self) -> Option<String> {
        // SAFETY: the clipboard is open, and the memory is only read between lock and unlock, within its size.
        unsafe {
            let memory = HGLOBAL(GetClipboardData(CF_UNICODETEXT.0.into()).ok()?.0);
            let start = GlobalLock(memory).cast::<u16>();
            if start.is_null() {
                return None;
            }
            let letters = std::slice::from_raw_parts(start, GlobalSize(memory) / 2);
            let end = letters.iter().position(|letter| *letter == 0).unwrap_or(letters.len());
            let text = String::from_utf16_lossy(&letters[..end]);
            let _ = GlobalUnlock(memory);
            Some(text)
        }
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

/// Empty when the clipboard holds something other than text.
#[tauri::command]
pub async fn clipboard_text() -> Result<String, String> {
    Ok(Open::new()?.text().unwrap_or_default())
}
