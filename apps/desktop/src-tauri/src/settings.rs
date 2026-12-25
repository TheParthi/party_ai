//! Settings of this computer. What belongs to the account, such as the length of answers, is kept by the server.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const DEFAULT_BACKEND: &str = match option_env!("QA_BACKEND_URL") {
    Some(url) => url,
    None => "http://localhost:8200",
};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub backend_url: String,
    /// Open in the notification area, without a window.
    pub start_minimized: bool,
    /// What the close button does. `None` until the user has been asked.
    pub close_to_tray: Option<bool>,
    pub welcomed: bool,
    /// The id of a microphone. `None` follows the choice made in Windows.
    pub microphone: Option<String>,
    /// Off until the user has seen which keys they are, because other programs use some of them too.
    pub shortcuts_on: bool,
    /// Only what differs from the defaults in `shortcuts.rs`.
    pub shortcuts: BTreeMap<String, Shortcut>,
    /// Copy the selection in programs that do not give it out in another way.
    pub copy_selection: bool,
    /// A picture captured from the bar is answered as soon as it is taken. Otherwise it waits there.
    pub answer_captures: bool,
    /// Middle of the upper edge of the bar, in pixels of the whole desktop. `None` is the top of the screen.
    pub bar_place: Option<(i32, i32)>,
    /// How solid the bar and its cards are, in percent.
    pub opacity: u8,
    /// Dark at first, whatever Windows uses: the bar lies over other programs, not among them.
    pub bar_theme: BarTheme,
}

/// The names are those of the account's theme.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum BarTheme {
    #[default]
    Dark,
    Light,
    System,
}

/// Below this the glass would be all but gone. How much of the work shows through is the user's choice; the text stays opaque.
pub const LEAST_OPACITY: u8 = 20;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Shortcut {
    /// For example `Ctrl+Shift+A`. `None` has no keys.
    pub keys: Option<String>,
    pub enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            backend_url: DEFAULT_BACKEND.into(),
            start_minimized: false,
            close_to_tray: None,
            welcomed: false,
            microphone: None,
            shortcuts_on: false,
            shortcuts: BTreeMap::new(),
            copy_selection: true,
            answer_captures: true,
            bar_place: None,
            opacity: 95,
            bar_theme: BarTheme::Dark,
        }
    }
}

/// The number of the next answer about settings or keys. Take it first, and then read what the answer says.
///
/// The answer to a window and the announcement to all of them go different ways, so an older one can arrive last.
/// A window keeps the one with the highest number.
pub fn next_revision() -> u64 {
    static LAST: AtomicU64 = AtomicU64::new(0);
    LAST.fetch_add(1, Ordering::SeqCst) + 1
}

pub struct Store {
    file: PathBuf,
    current: Mutex<Settings>,
}

impl Store {
    /// A file that is missing or damaged gives the defaults; the program always starts.
    pub fn open(file: PathBuf) -> Self {
        let current = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Self { file, current: Mutex::new(current) }
    }

    pub fn get(&self) -> Settings {
        self.current.lock().unwrap().clone()
    }

    /// Changes the named settings and leaves the rest. Returns why it was refused.
    pub fn change(&self, change: Value) -> Result<Settings, String> {
        let Value::Object(change) = change else { return Err("Settings must be an object.".into()) };
        self.edit(|settings| {
            let mut all = serde_json::to_value(&*settings).map_err(|error| error.to_string())?;
            for (name, value) in change {
                match all.get_mut(&name) {
                    Some(place) => *place = value,
                    None => return Err(format!("There is no setting “{name}”.")),
                }
            }
            *settings = serde_json::from_value(all).map_err(|error| error.to_string())?;
            Ok(())
        })
    }

    /// For a change that depends on what is set now. Nothing else can change in between.
    pub fn edit(&self, edit: impl FnOnce(&mut Settings) -> Result<(), String>) -> Result<Settings, String> {
        let mut current = self.current.lock().unwrap();
        let mut next = current.clone();
        edit(&mut next)?;
        next.opacity = next.opacity.clamp(LEAST_OPACITY, 100);
        self.save(&next).map_err(|_| "The settings could not be written to disk.".to_string())?;
        *current = next.clone();
        Ok(next)
    }

    /// Writes a new file and then renames it, so a power cut never leaves half a file.
    fn save(&self, settings: &Settings) -> std::io::Result<()> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        let fresh = self.file.with_extension("new");
        fs::write(&fresh, serde_json::to_vec_pretty(settings)?)?;
        fs::rename(&fresh, &self.file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn file(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("quickassist-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        folder.join("settings.json")
    }

    #[test]
    fn a_change_survives_a_restart_and_leaves_the_rest() {
        let path = file("change");
        let store = Store::open(path.clone());
        assert_eq!(store.get(), Settings::default());
        store.change(json!({ "startMinimized": true, "closeToTray": false })).unwrap();
        let again = Store::open(path).get();
        assert!(again.start_minimized);
        assert_eq!(again.close_to_tray, Some(false));
        assert_eq!(again.backend_url, DEFAULT_BACKEND);
        assert_eq!(store.change(json!({ "opacity": 10 })).unwrap().opacity, LEAST_OPACITY);
    }

    #[test]
    fn changes_at_the_same_moment_are_all_kept() {
        let store = &Store::open(file("together"));
        std::thread::scope(|all| {
            for action in ["answer", "explain", "hide", "listen", "pause", "send"] {
                all.spawn(move || {
                    let off = |settings: &mut Settings| {
                        settings.shortcuts.insert(action.into(), Shortcut { keys: None, enabled: false });
                        Ok(())
                    };
                    store.edit(off).unwrap()
                });
            }
        });
        assert_eq!(store.get().shortcuts.len(), 6);
        assert!(store.edit(|_| Err("no".into())).is_err());
        assert_eq!(store.get().shortcuts.len(), 6, "a refused change changes nothing");
    }

    #[test]
    fn refuses_unknown_names_and_wrong_types() {
        let store = Store::open(file("refuse"));
        assert!(store.change(json!({ "apiKey": "x" })).is_err());
        assert!(store.change(json!({ "startMinimized": "yes" })).is_err());
        assert!(store.change(json!({ "barTheme": "PINK" })).is_err());
        assert!(store.change(json!([])).is_err());
        assert_eq!(store.get(), Settings::default());
    }

    #[test]
    fn starts_with_a_damaged_file_or_one_from_another_version() {
        let path = file("damaged");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{ not json").unwrap();
        assert_eq!(Store::open(path.clone()).get(), Settings::default());
        fs::write(&path, r#"{ "welcomed": true, "fromTheFuture": 1 }"#).unwrap();
        assert!(Store::open(path).get().welcomed);
    }
}
