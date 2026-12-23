//! The clipboard. Only used for a click or a key press of the user; nothing here watches it.

use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
use windows::Win32::Graphics::Gdi::{GetEnhMetaFileBits, HENHMETAFILE, SetEnhMetaFileBits};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData, GetClipboardFormatNameW, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    CF_BITMAP, CF_DIB, CF_DIBV5, CF_ENHMETAFILE, CF_HDROP, CF_METAFILEPICT, CF_OWNERDISPLAY, CF_PALETTE, CF_UNICODETEXT,
};
use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE};
use windows::core::{PCWSTR, w};

/// An open clipboard, closed again when this goes out of scope.
pub struct Open(());

impl Open {
    pub fn new() -> Result<Self, String> {
        Self::with(None)
    }

    /// Another program may have it open for a moment.
    fn with(owner: Option<HWND>) -> Result<Self, String> {
        for _ in 0..20 {
            if unsafe { OpenClipboard(owner) }.is_ok() {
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

/// Bytes. More than this is not copied just to read a selection.
const LARGEST: usize = 64 << 20;
const CANNOT_KEEP: &str = "What is on your clipboard could not be put back afterwards, so the selection was not copied. Copy the text yourself, \
                           then press Paste under Text.";
/// They describe a connection to the program that copied, which ends when the clipboard changes.
const CONNECTIONS: [&str; 8] = [
    "DataObject",
    "Ole Private Data",
    "Link Source",
    "Link Source Descriptor",
    "ObjectLink",
    "OwnerLink",
    "Embed Source",
    "FileContents",
];

/// Everything on the clipboard, to be put back later.
pub struct Saved(Vec<(u32, Vec<u8>)>);

fn name_of(format: u32) -> String {
    let mut name = [0u16; 128];
    // SAFETY: Windows writes no more than fits.
    let length = unsafe { GetClipboardFormatNameW(format, &mut name) };
    String::from_utf16_lossy(&name[..length.max(0) as usize])
}

/// SAFETY: the clipboard must be open.
unsafe fn bytes_of(format: u32) -> Option<Vec<u8>> {
    unsafe {
        let data = GetClipboardData(format).ok()?;
        if format == u32::from(CF_ENHMETAFILE.0) {
            let picture = HENHMETAFILE(data.0);
            let mut bytes = vec![0; GetEnhMetaFileBits(picture, None) as usize];
            return (GetEnhMetaFileBits(picture, Some(&mut bytes)) > 0).then_some(bytes);
        }
        let memory = HGLOBAL(data.0);
        let start = GlobalLock(memory).cast::<u8>();
        if start.is_null() {
            return None;
        }
        let bytes = std::slice::from_raw_parts(start, GlobalSize(memory)).to_vec();
        let _ = GlobalUnlock(memory);
        Some(bytes)
    }
}

/// SAFETY: the clipboard must be open and emptied by a window of ours.
unsafe fn set_bytes(format: u32, bytes: &[u8]) -> bool {
    unsafe {
        if format == u32::from(CF_ENHMETAFILE.0) {
            let picture = SetEnhMetaFileBits(bytes);
            return !picture.is_invalid() && SetClipboardData(format, Some(HANDLE(picture.0))).is_ok();
        }
        let Ok(memory) = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1)) else { return false };
        let start = GlobalLock(memory).cast::<u8>();
        if start.is_null() {
            let _ = GlobalFree(Some(memory));
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), start, bytes.len());
        let _ = GlobalUnlock(memory);
        // From here on the memory belongs to the clipboard.
        let set = SetClipboardData(format, Some(HANDLE(memory.0))).is_ok();
        if !set {
            let _ = GlobalFree(Some(memory));
        }
        set
    }
}

impl Saved {
    /// Refuses when something would be lost.
    pub fn take() -> Result<Self, String> {
        let clipboard = Open::new()?;
        let mut formats = Vec::new();
        let mut format = 0;
        loop {
            // SAFETY: the clipboard is open.
            format = unsafe { EnumClipboardFormats(format) };
            if format == 0 {
                break;
            }
            formats.push(format);
        }
        let has = |wanted: u16| formats.contains(&wanted.into());
        let is_image = has(CF_DIB.0) || has(CF_DIBV5.0);
        let (mut kept, mut size, mut lost) = (Vec::new(), 0, false);
        for format in &formats {
            let format = *format;
            let short = u16::try_from(format).unwrap_or_default();
            // Windows makes these again from the others.
            if [CF_BITMAP.0, CF_PALETTE.0].contains(&short) && is_image || short == CF_METAFILEPICT.0 && has(CF_ENHMETAFILE.0) {
                continue;
            }
            let name = name_of(format);
            if CONNECTIONS.contains(&name.as_str()) {
                // Files from inside an archive or a mail exist nowhere else.
                lost |= name == "FileContents" && !has(CF_HDROP.0);
                continue;
            }
            // Private formats and drawings of their owner are of no use to anyone else.
            let is_private = (0x0200..0x0400).contains(&format) || (CF_OWNERDISPLAY.0..=0x008E).contains(&short);
            if is_private || [CF_BITMAP.0, CF_PALETTE.0, CF_METAFILEPICT.0].contains(&short) {
                lost = true;
                continue;
            }
            // SAFETY: the clipboard is open.
            // What its owner announced but does not deliver, nobody could have pasted either.
            if let Some(bytes) = unsafe { bytes_of(format) } {
                size += bytes.len();
                kept.push((format, bytes));
            }
            if size > LARGEST {
                return Err(CANNOT_KEEP.into());
            }
        }
        drop(clipboard);
        // Some formats are only another form of the same thing. Without any of them the content would be gone.
        if (lost && kept.is_empty()) || (!formats.is_empty() && kept.is_empty()) || (lost && !is_image && !has(CF_UNICODETEXT.0))
        {
            return Err(CANNOT_KEEP.into());
        }
        Ok(Self(kept))
    }

    pub fn put_back(self) -> Result<(), String> {
        put(&self.0, true)
    }
}

/// `quietly` asks Windows not to add it to the clipboard history once more.
fn put(content: &[(u32, Vec<u8>)], quietly: bool) -> Result<(), String> {
    // SAFETY: the window lives until the clipboard is closed; Windows wants one as the owner of what is set.
    unsafe {
        let owner = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("STATIC"),
            PCWSTR::null(),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        )
        .map_err(|error| error.to_string())?;
        let done = (|| {
            let _clipboard = Open::with(Some(owner))?;
            EmptyClipboard().map_err(|error| error.to_string())?;
            let all = content.iter().fold(true, |all, (format, bytes)| set_bytes(*format, bytes) && all);
            if quietly && !content.is_empty() {
                for name in [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("CanIncludeInClipboardHistory")] {
                    set_bytes(RegisterClipboardFormatW(name), &0u32.to_ne_bytes());
                }
            }
            all.then_some(()).ok_or_else(|| "The clipboard could not be put back completely.".to_string())
        })();
        let _ = DestroyWindow(owner);
        done
    }
}

#[cfg(test)]
pub fn write_text(text: &str) -> Result<(), String> {
    let letters: Vec<u8> = text.encode_utf16().chain([0]).flat_map(u16::to_ne_bytes).collect();
    put(&[(CF_UNICODETEXT.0.into(), letters)], false)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use windows::Win32::System::StationsAndDesktops::{
        CreateDesktopW, CreateWindowStationW, DESKTOP_CONTROL_FLAGS, GetUserObjectInformationW, SetProcessWindowStation,
        SetThreadDesktop, UOI_NAME,
    };

    /// Runs `body` in a program of its own, on a window station of its own. That has another clipboard, so the one of
    /// whoever runs the tests is never touched.
    pub fn on_a_clipboard_of_our_own(test: &str, body: impl FnOnce()) {
        // Windows gives all our test programs the same station, so they take turns.
        static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
        if std::env::var("QA_CLIPBOARD_TEST").as_deref() != Ok(test) {
            let program = std::env::current_exe().unwrap();
            let _turn = TURN.lock().unwrap_or_else(|broken| broken.into_inner());
            let mut child = std::process::Command::new(program);
            let output = child.args(["--exact", test, "--nocapture"]).env("QA_CLIPBOARD_TEST", test).output().unwrap();
            let said = String::from_utf8_lossy(&output.stdout);
            assert!(output.status.success() && said.contains("1 passed"), "{said}\n{}", String::from_utf8_lossy(&output.stderr));
            return;
        }
        // SAFETY: this program has no windows yet, so it may move to another station.
        unsafe {
            const ALL: u32 = 0x1000_0000;
            let station = CreateWindowStationW(PCWSTR::null(), 0, ALL, None).unwrap();
            SetProcessWindowStation(station).unwrap();
            let mut name = [0u16; 128];
            GetUserObjectInformationW(HANDLE(station.0), UOI_NAME, Some(name.as_mut_ptr().cast()), 256, None).unwrap();
            let name = String::from_utf16_lossy(&name);
            assert!(!name.to_lowercase().starts_with("winsta0"), "this is the clipboard of the user");
            let desktop = CreateDesktopW(w!("tests"), PCWSTR::null(), None, DESKTOP_CONTROL_FLAGS(0), ALL, None).unwrap();
            SetThreadDesktop(desktop).unwrap();
            put(&[], false).unwrap();
        }
        body();
    }

    #[test]
    fn everything_comes_back_as_it_was() {
        on_a_clipboard_of_our_own("clipboard::tests::everything_comes_back_as_it_was", || {
            let html = unsafe { RegisterClipboardFormatW(w!("HTML Format")) };
            let text: Vec<u8> = "Größe\0".encode_utf16().flat_map(u16::to_ne_bytes).collect();
            let picture = [&40u32.to_ne_bytes()[..], &[0; 60]].concat();
            put(&[(CF_UNICODETEXT.0.into(), text), (html, b"<b>x</b>".to_vec()), (CF_DIB.0.into(), picture.clone())], false)
                .unwrap();
            let saved = Saved::take().unwrap();
            write_text("something else").unwrap();
            saved.put_back().unwrap();
            let clipboard = Open::new().unwrap();
            assert_eq!(clipboard.text().as_deref(), Some("Größe"));
            unsafe {
                assert_eq!(&bytes_of(html).unwrap()[..8], b"<b>x</b>");
                assert_eq!(&bytes_of(CF_DIB.0.into()).unwrap()[..picture.len()], picture);
            }
        });
    }

    #[test]
    fn an_empty_clipboard_stays_empty() {
        on_a_clipboard_of_our_own("clipboard::tests::an_empty_clipboard_stays_empty", || {
            let saved = Saved::take().unwrap();
            write_text("something else").unwrap();
            saved.put_back().unwrap();
            assert_eq!(Open::new().unwrap().text(), None);
        });
    }

    #[test]
    fn refuses_what_it_could_not_put_back() {
        on_a_clipboard_of_our_own("clipboard::tests::refuses_what_it_could_not_put_back", || {
            let contents = unsafe { RegisterClipboardFormatW(w!("FileContents")) };
            put(&[(contents, vec![1])], false).unwrap();
            assert!(Saved::take().is_err());
        });
    }
}
