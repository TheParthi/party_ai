//! Key combinations: reading them, and saying which should be left to Windows and to other programs.

use windows::Win32::UI::Input::KeyboardAndMouse::{HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_SHIFT, VkKeyScanW};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Keys {
    pub modifiers: HOT_KEY_MODIFIERS,
    /// The virtual key code.
    pub code: u32,
}

const NAMED: &[(&str, u32)] = &[
    ("Enter", 0x0D),
    ("Esc", 0x1B),
    ("Space", 0x20),
    ("PageUp", 0x21),
    ("PageDown", 0x22),
    ("End", 0x23),
    ("Home", 0x24),
    ("Left", 0x25),
    ("Up", 0x26),
    ("Right", 0x27),
    ("Down", 0x28),
    ("Insert", 0x2D),
    ("Delete", 0x2E),
];

fn code_of(name: &str, modifiers: HOT_KEY_MODIFIERS) -> Option<u32> {
    if let Some((_, code)) = NAMED.iter().find(|(known, _)| *known == name) {
        return Some(*code);
    }
    match name.as_bytes() {
        [letter] if letter.is_ascii_uppercase() || letter.is_ascii_digit() => Some(u32::from(*letter)),
        [b'F', digits @ ..] if !digits.is_empty() && digits[0] != b'0' => {
            let number: u32 = name[1..].parse().ok()?;
            (1..=24).contains(&number).then_some(0x6F + number)
        }
        [mark] if mark.is_ascii_punctuation() => code_of_mark(*mark, modifiers),
        _ => None,
    }
}

/// Marks such as `,` lie on other keys in other countries, so the keyboard of this computer says which one it is.
fn code_of_mark(mark: u8, modifiers: HOT_KEY_MODIFIERS) -> Option<u32> {
    // SAFETY: takes a character and gives a number.
    let [code, state] = unsafe { VkKeyScanW(mark.into()) }.to_le_bytes();
    // Bit 1 of the state is Shift. The others are Ctrl and Alt, which would make it a character of AltGr; no key at all is 0xFF.
    (state <= 1 && (state == 1) == modifiers.contains(MOD_SHIFT)).then_some(code.into())
}

/// Reads `Ctrl+Alt+Shift+A`, with the modifiers in this order.
pub fn parse(text: &str) -> Result<Keys, String> {
    // The last part is the key, and it may be the plus itself.
    let (before, name) = match text.strip_suffix("++") {
        Some(before) => (before, "+"),
        None => text.rsplit_once('+').unwrap_or(("", text)),
    };
    let mut parts: Vec<&str> = before.split('+').filter(|_| !before.is_empty()).collect();
    if parts.contains(&"Win") {
        return Err("Windows keeps combinations with the Windows key for itself.".into());
    }
    let mut modifiers = HOT_KEY_MODIFIERS(0);
    for (known, flag) in [("Ctrl", MOD_CONTROL), ("Alt", MOD_ALT), ("Shift", MOD_SHIFT)] {
        if parts.first() == Some(&known) {
            parts.remove(0);
            modifiers |= flag;
        }
    }
    match code_of(name, modifiers) {
        Some(code) if parts.is_empty() => Ok(Keys { modifiers, code }),
        _ => {
            Err("This key cannot be used. Use a letter, a digit, a mark, a function key, Space, an arrow or an editing key."
                .into())
        }
    }
}

/// Why these keys may not be used at all.
pub fn refusal(text: &str, keys: Keys) -> Option<&'static str> {
    let is_function_key = (0x70..=0x87).contains(&keys.code);
    match text {
        "F12" => return Some("Windows reserves F12 for finding errors in programs."),
        "Ctrl+Alt+Delete" | "Ctrl+Shift+Esc" | "Ctrl+Esc" | "Alt+Esc" | "Alt+F4" => {
            return Some("Windows needs these keys for itself. Choose others.");
        }
        _ => {}
    }
    if is_function_key || keys.modifiers.contains(MOD_CONTROL) || keys.modifiers.contains(MOD_ALT) {
        return None;
    }
    Some("Add Ctrl or Alt. Without them you could no longer type this key in any program.")
}

/// What other programs do with these keys, which then no longer works while Party has them.
pub fn warning(text: &str, keys: Keys) -> Option<&'static str> {
    let known = match text {
        "Alt+Space" => "Windows opens the menu of a window with these keys.",
        "Ctrl+C" | "Ctrl+V" | "Ctrl+X" | "Ctrl+Z" | "Ctrl+Y" | "Ctrl+A" | "Ctrl+S" | "Ctrl+P" | "Ctrl+F" | "Ctrl+N"
        | "Ctrl+O" | "Ctrl+W" | "Ctrl+T" => {
            "Nearly every program uses these keys, for example to copy or save. They would stop working there."
        }
        "Ctrl+0" | "Ctrl+1" | "Ctrl+2" | "Ctrl+3" | "Ctrl+4" | "Ctrl+5" | "Ctrl+6" | "Ctrl+7" | "Ctrl+8" | "Ctrl+9" => {
            "Browsers go to one of the open tabs with these keys, and other programs use them too."
        }
        "Ctrl+Enter" => "Many programs send a message with these keys.",
        "Ctrl+Shift+A" => "Chrome searches the open tabs with these keys.",
        "Ctrl+Shift+I" => "Browsers open their developer tools with these keys.",
        "Ctrl+Shift+N" => "Browsers open a private window with these keys, and Explorer makes a new folder.",
        "Ctrl+Shift+R" => "Browsers reload a page completely with these keys.",
        "Ctrl+Shift+S" => "Edge takes a screenshot with these keys, and many programs use them for Save as.",
        "Ctrl+Shift+T" => "Browsers open the last closed tab again with these keys.",
        "Ctrl+Shift+U" => "Edge reads a page aloud with these keys.",
        "Ctrl+Shift+V" => "Many programs paste without formatting with these keys.",
        "Ctrl+Shift+Space" => "Word writes a space that does not break with these keys.",
        "Alt+Left" | "Alt+Right" => "Browsers and Explorer go back and forward with these keys.",
        "Alt+Enter" => "Excel starts a new line in a cell with these keys, and Explorer shows properties.",
        "F1" | "F2" | "F3" | "F5" | "F11" => {
            "Most programs use this key, for help, for renaming, searching, reloading or for the full screen."
        }
        _ => "",
    };
    if !known.is_empty() {
        return Some(known);
    }
    if (0x41..=0x5A).contains(&keys.code) && keys.modifiers == MOD_CONTROL {
        return Some("Many programs have a command on these keys. It would no longer work there.");
    }
    if (0x41..=0x5A).contains(&keys.code) && keys.modifiers == MOD_ALT {
        return Some("Many programs open a menu with these keys. That would no longer work there.");
    }
    // AltGr is Ctrl+Alt.
    (keys.modifiers == MOD_CONTROL | MOD_ALT && !(0x70..=0x87).contains(&keys.code))
        .then_some("On some keyboards these keys type a character, because AltGr counts as Ctrl+Alt.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_combinations_and_refuses_the_rest() {
        assert_eq!(parse("Ctrl+Shift+A").unwrap(), Keys { modifiers: MOD_CONTROL | MOD_SHIFT, code: 0x41 });
        assert_eq!(parse("F1").unwrap().code, 0x70);
        assert_eq!(parse("Alt+F24").unwrap().code, 0x87);
        assert_eq!(parse("Ctrl+Space").unwrap().code, 0x20);
        for wrong in [
            "",
            "Ctrl",
            "Ctrl+",
            "Shift+Ctrl+A",
            "Ctrl+a",
            "Ctrl+Ö",
            "F25",
            "F0",
            "F01",
            "Ctrl+Ctrl+A",
            "Win+A",
            "+Ctrl+A",
            "Ctrl+++",
            "+",
        ] {
            assert!(parse(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn marks_are_found_on_the_keyboard_of_this_computer() {
        // The comma, the full stop and the minus need no Shift on any Latin keyboard, and have the same number on all.
        assert_eq!(parse("Ctrl+,").unwrap(), Keys { modifiers: MOD_CONTROL, code: 0xBC });
        assert_eq!(parse("Alt+.").unwrap().code, 0xBE);
        assert_eq!(parse("Ctrl+-").unwrap().code, 0xBD);
        // A mark names one key, with or without Shift, but never both.
        assert!(parse("Ctrl+Shift+,").is_err());
        assert!(parse("Ctrl++").is_ok() != parse("Ctrl+Shift++").is_ok());
        assert!(refusal(",", parse(",").unwrap()).is_some(), "typing stays free");
    }

    #[test]
    fn typing_and_windows_itself_stay_free() {
        let refused = |text: &str| refusal(text, parse(text).unwrap()).is_some();
        assert!(refused("A") && refused("Shift+A") && refused("Space") && refused("Esc") && refused("F12"));
        assert!(refused("Alt+F4") && refused("Ctrl+Shift+Esc") && refused("Ctrl+Alt+Delete"));
        assert!(!refused("F8") && !refused("Shift+F8") && !refused("Ctrl+Shift+A") && !refused("Alt+Space"));
    }

    #[test]
    fn warns_about_keys_that_others_use() {
        let warned = |text: &str| warning(text, parse(text).unwrap()).is_some();
        assert!(warned("Ctrl+C") && warned("Alt+Space") && warned("Ctrl+Shift+T") && warned("Ctrl+Alt+Q"));
        assert!(warned("Ctrl+J") && warned("Alt+E") && warned("Alt+Left") && warned("F2"));
        assert!(!warned("Ctrl+Shift+Y") && !warned("Ctrl+Alt+F3") && !warned("F8"));
    }
}
