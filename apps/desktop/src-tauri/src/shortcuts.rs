//! Shortcuts that work in every program.
//!
//! Windows calls us for exactly the combinations registered here and tells us about no other key. They are off until the
//! user turns them on.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DispatchMessageW, GetMessageW, HWND_MESSAGE, MSG, PostMessageW, WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP,
    WM_HOTKEY,
};
use windows::core::w;

use crate::keys::{Keys, parse, refusal, warning};
use crate::settings::{Settings, Shortcut, Store, next_revision};
use crate::{capture, panel, selection, windows as own};

/// What a shortcut can do, and its keys at first.
const ACTIONS: &[(&str, Option<&str>)] = &[
    ("answer", Some("Ctrl+Shift+A")),
    ("explain", Some("Ctrl+Shift+E")),
    ("summarize", Some("Ctrl+Shift+S")),
    ("rewrite", Some("Ctrl+Shift+R")),
    ("translate", Some("Ctrl+Shift+T")),
    ("solve", None),
    ("debug", None),
    ("capture", Some("Ctrl+2")),
    ("analyse", None),
    ("open", Some("Ctrl+Shift+Space")),
    ("hide", Some("Ctrl+1")),
    ("restore", None),
    (CANCEL, Some("Esc")),
    ("clear", Some("Ctrl+5")),
    ("listen", Some("Ctrl+3")),
    ("pause", None),
    (SEND, Some("Ctrl+Enter")),
    ("result", Some("Ctrl+4")),
    ("move_left", Some("Ctrl+Alt+Left")),
    ("move_right", Some("Ctrl+Alt+Right")),
    ("move_up", Some("Ctrl+Alt+Up")),
    ("move_down", Some("Ctrl+Alt+Down")),
    ("scroll_up", Some("Ctrl+Shift+Up")),
    ("scroll_down", Some("Ctrl+Shift+Down")),
    ("previous", Some("Ctrl+Shift+Left")),
    ("next", Some("Ctrl+Shift+Right")),
    ("area", Some("Ctrl+Shift+2")),
];
/// Only taken from other programs while a picture waits to be sent, or while it listens, because many send messages with it.
const SEND: &str = "send";
/// Only taken from other programs while an answer is being written, so it may be a single key such as Esc.
const CANCEL: &str = "cancel";
/// Only taken from other programs while an answer is open, because many of them select text with these keys.
const READING: &[&str] = &["scroll_up", "scroll_down", "previous", "next"];
/// Go on for as long as the keys are held.
const HELD: &[&str] = &["move_left", "move_right", "move_up", "move_down", "scroll_up", "scroll_down"];
const TAKEN: &str = "Another program already uses these keys. Choose others.";

fn position(action: &str) -> Result<usize, String> {
    ACTIONS.iter().position(|(id, _)| *id == action).ok_or_else(|| format!("There is no action “{action}”."))
}

fn default_of(action: &str) -> Shortcut {
    let keys = ACTIONS.iter().find(|(id, _)| *id == action).and_then(|(_, keys)| *keys);
    Shortcut { keys: keys.map(Into::into), enabled: true }
}

fn chosen(settings: &Settings, action: &str) -> Shortcut {
    settings.shortcuts.get(action).cloned().unwrap_or_else(|| default_of(action))
}

/// Reads the keys if this action may have them.
fn allowed(settings: &Settings, action: &str, text: &str) -> Result<Keys, String> {
    let keys = parse(text)?;
    if let Some(reason) = refusal(text, keys)
        && !(action == CANCEL && text == "Esc")
    {
        return Err(reason.into());
    }
    let other = ACTIONS.iter().find(|(id, _)| {
        let shortcut = chosen(settings, id);
        *id != action && shortcut.enabled && shortcut.keys.as_deref() == Some(text)
    });
    match other {
        // The page puts the name of the action in.
        Some((id, _)) => Err(format!("duplicate:{id}")),
        None => Ok(keys),
    }
}

fn is_copy(keys: Keys) -> bool {
    keys.modifiers == MOD_CONTROL && keys.code == u32::from(b'C')
}

/// The combinations to register, by the number of their action.
fn wanted(settings: &Settings, state: &Now) -> Vec<(i32, Keys)> {
    if !settings.shortcuts_on || state.recording {
        return Vec::new();
    }
    let has_a_use = |action: &str| match action {
        CANCEL => state.writing || state.trying,
        SEND => state.waiting || state.hearing || state.trying,
        _ if READING.contains(&action) => state.reading || state.trying,
        _ => true,
    };
    ACTIONS
        .iter()
        .enumerate()
        .filter(|(_, (id, _))| has_a_use(id))
        .filter_map(|(number, (id, _))| {
            let Shortcut { keys: Some(keys), enabled: true } = chosen(settings, id) else { return None };
            Some((number as i32, allowed(settings, id, &keys).ok()?))
        })
        .filter(|(_, keys)| !(state.copying && is_copy(*keys)))
        .collect()
}

#[derive(Default)]
struct Now {
    /// The user is choosing new keys, so the present ones must reach the page.
    recording: bool,
    /// Pressing a shortcut only shows that it works.
    trying: bool,
    /// An answer is being written in the quick panel.
    writing: bool,
    /// A picture waits there to be sent.
    waiting: bool,
    /// An answer is open.
    reading: bool,
    /// It listens, and the last thing said can be answered.
    hearing: bool,
    /// Party itself presses Ctrl+C, which must reach the other program.
    copying: bool,
    /// Actions whose keys Windows did not give us.
    taken: HashMap<&'static str, &'static str>,
}

pub struct Shortcuts {
    now: Mutex<Now>,
    orders: Mutex<Sender<Vec<(i32, Keys)>>>,
    refused: Mutex<Receiver<Vec<i32>>>,
    /// The window that Windows tells about the keys, as a number so that it can be shared.
    window: isize,
}

const NEW_ORDER: u32 = WM_APP + 1;

impl Shortcuts {
    pub fn start(app: &AppHandle) -> Self {
        let (orders, next) = channel::<Vec<(i32, Keys)>>();
        let (answer, refused) = channel();
        let (tell, window) = channel();
        let app = app.clone();
        std::thread::spawn(move || {
            // SAFETY: the window belongs to this thread, which alone reads its messages.
            unsafe {
                let made = CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    w!("Party shortcuts"),
                    WINDOW_STYLE(0),
                    0,
                    0,
                    0,
                    0,
                    Some(HWND_MESSAGE),
                    None,
                    None,
                    None,
                );
                let window = made.unwrap_or_default();
                let _ = tell.send(window.0 as isize);
                let mut held: Vec<i32> = Vec::new();
                let mut message = MSG::default();
                while GetMessageW(&mut message, None, 0, 0).as_bool() {
                    match message.message {
                        NEW_ORDER => {
                            for order in next.try_iter() {
                                for number in held.drain(..) {
                                    let _ = UnregisterHotKey(Some(window), number);
                                }
                                let mut failed = Vec::new();
                                for (number, keys) in order {
                                    match RegisterHotKey(Some(window), number, keys.modifiers | repeating(number), keys.code) {
                                        Ok(()) => held.push(number),
                                        Err(_) => failed.push(number),
                                    }
                                }
                                let _ = answer.send(failed);
                            }
                        }
                        WM_HOTKEY => {
                            if leaves_alt_alone(message.lParam) {
                                selection::keep_menu_shut();
                            }
                            if let Some((action, _)) = ACTIONS.get(message.wParam.0) {
                                pressed(&app, action);
                            }
                        }
                        _ => drop(DispatchMessageW(&message)),
                    }
                }
            }
        });
        Self {
            now: Mutex::default(),
            orders: Mutex::new(orders),
            refused: Mutex::new(refused),
            window: window.recv().unwrap_or_default(),
        }
    }

    /// Registers what the settings and the present state ask for, and gives back all the rest.
    pub fn apply(&self, store: &Store) {
        let refused = self.refused.lock().unwrap();
        // Read when it is its turn. With what was set before waiting, keys that have just been replaced would come back.
        let settings = store.get();
        // Not held while waiting: the other thread needs it to report a key.
        let order = wanted(&settings, &self.now.lock().unwrap());
        if self.orders.lock().unwrap().send(order).is_err() {
            return;
        }
        // SAFETY: only the number of a message crosses to the other thread.
        let posted = unsafe { PostMessageW(Some(HWND(self.window as *mut _)), NEW_ORDER, WPARAM(0), LPARAM(0)) };
        let failed = posted.ok().and_then(|()| refused.recv_timeout(Duration::from_secs(2)).ok()).unwrap_or_default();
        // Keys of an action that is not registered now, such as Esc, are judged when they are.
        self.now.lock().unwrap().taken = failed.into_iter().map(|number| (ACTIONS[number as usize].0, TAKEN)).collect();
    }

    fn change(&self, store: &Store, change: impl FnOnce(&mut Now)) {
        change(&mut self.now.lock().unwrap());
        self.apply(store);
    }
}

/// The low half of what Windows says about a pressed shortcut holds Ctrl, Alt and Shift. With Ctrl, Alt opens no menu.
fn leaves_alt_alone(pressed: LPARAM) -> bool {
    let modifiers = HOT_KEY_MODIFIERS(pressed.0 as u32 & 0xFFFF);
    modifiers.contains(MOD_ALT) && !modifiers.contains(MOD_CONTROL)
}

fn repeating(number: i32) -> HOT_KEY_MODIFIERS {
    if HELD.contains(&ACTIONS[number as usize].0) { HOT_KEY_MODIFIERS(0) } else { MOD_NOREPEAT }
}

fn pressed(app: &AppHandle, action: &'static str) {
    if app.state::<Shortcuts>().now.lock().unwrap().trying {
        let _ = app.emit("shortcut-tried", action);
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { run(&app, action).await });
}

async fn run(app: &AppHandle, action: &str) {
    let on_selection = match action {
        "answer" => "ANSWER",
        "explain" => "EXPLAIN",
        "summarize" => "SUMMARIZE",
        "rewrite" => "REWRITE",
        "translate" => "TRANSLATE",
        "solve" => "SOLVE",
        "debug" => "DEBUG",
        _ => "",
    };
    match action {
        "hide" => panel::toggle(app),
        "restore" => panel::show(app, false),
        "open" => {
            panel::show(app, true);
            panel::tell(app, json!({ "kind": "open", "mode": "ask" }));
        }
        "analyse" => {
            panel::show(app, true);
            panel::tell(app, json!({ "kind": "analyse" }));
        }
        "capture" | "area" => {
            if let Err(message) = panel::create(app).map_err(|error| error.to_string()) {
                return own::report(app, &message);
            }
            // Beside a picture that waits, another one is wanted for the same question.
            let at_once = !app.state::<Shortcuts>().now.lock().unwrap().waiting;
            let taken = match action {
                "area" => capture::start(app, panel::PANEL, at_once).await,
                _ => capture::whole(app, panel::PANEL, at_once).await,
            };
            if let Err(message) = taken {
                panel::show(app, true);
                panel::tell(app, json!({ "kind": "problem", "message": message }));
            }
        }
        // The page decides: listening starts only after the user has said that the others know.
        "listen" | "pause" | SEND => {
            panel::show(app, false);
            panel::tell(app, json!({ "kind": action }));
        }
        "result" => {
            // Pressed while the bar is hidden, it can only mean that the answer is wanted.
            let show = !panel::is_shown(app);
            panel::show(app, false);
            panel::tell(app, json!({ "kind": "result", "show": show }));
        }
        "move_left" => panel::nudge(app, (-1, 0)),
        "move_right" => panel::nudge(app, (1, 0)),
        "move_up" => panel::nudge(app, (0, -1)),
        "move_down" => panel::nudge(app, (0, 1)),
        "scroll_up" | "previous" | "scroll_down" | "next" => {
            let kind = if action.starts_with("scroll") { "scroll" } else { "step" };
            let by = if matches!(action, "scroll_up" | "previous") { -1 } else { 1 };
            panel::tell(app, json!({ "kind": kind, "by": by }));
        }
        CANCEL => panel::tell(app, json!({ "kind": "stop" })),
        "clear" => panel::tell(app, json!({ "kind": "clear" })),
        _ => {
            // Read first: showing a window could end the selection.
            let settings = app.state::<Store>().get();
            let ours = wanted(&settings, &app.state::<Shortcuts>().now.lock().unwrap()).iter().any(|(_, keys)| is_copy(*keys));
            let handle = app.clone();
            let found = tauri::async_runtime::spawn_blocking(move || {
                selection::read(settings.copy_selection, |copying| {
                    if ours {
                        handle.state::<Shortcuts>().change(&handle.state::<Store>(), |now| now.copying = copying);
                    }
                })
            })
            .await;
            let intent = match found.map_err(|error| error.to_string()).and_then(|found| found) {
                Ok(selection) => json!({ "kind": "selection", "action": on_selection, "selection": selection }),
                Err(message) => json!({ "kind": "problem", "message": message }),
            };
            // The user goes on in the other program; the answer appears beside it.
            panel::show(app, false);
            panel::tell(app, intent);
        }
    }
}

#[derive(Serialize)]
pub struct Row {
    action: &'static str,
    keys: Option<String>,
    enabled: bool,
    default: Option<&'static str>,
    /// What else uses these keys.
    warning: Option<&'static str>,
    /// Why they do not work now.
    problem: Option<&'static str>,
}

#[derive(Serialize)]
pub struct Overview {
    revision: u64,
    on: bool,
    actions: Vec<Row>,
}

fn overview(store: &Store, shortcuts: &Shortcuts) -> Overview {
    let revision = next_revision();
    let settings = store.get();
    let now = shortcuts.now.lock().unwrap();
    let row = |(action, default): &(&'static str, Option<&'static str>)| {
        let Shortcut { keys, enabled } = chosen(&settings, action);
        let warning = keys.as_deref().filter(|_| enabled).and_then(|text| warning(text, parse(text).ok()?));
        Row { action, enabled, default: *default, warning, problem: now.taken.get(action).copied(), keys }
    };
    Overview { revision, on: settings.shortcuts_on, actions: ACTIONS.iter().map(row).collect() }
}

fn changed(app: &AppHandle) -> Overview {
    let (store, shortcuts) = (app.state::<Store>(), app.state::<Shortcuts>());
    shortcuts.apply(&store);
    own::show_shortcuts_state(app, store.get().shortcuts_on);
    crate::announce_settings(app);
    let now = overview(&store, &shortcuts);
    let _ = app.emit("shortcuts-changed", &now);
    now
}

pub fn turn(app: &AppHandle, on: bool) -> Result<Overview, String> {
    app.state::<Store>().change(json!({ "shortcutsOn": on }))?;
    Ok(changed(app))
}

#[tauri::command]
pub async fn shortcuts_get(store: State<'_, Store>, shortcuts: State<'_, Shortcuts>) -> Result<Overview, String> {
    Ok(overview(&store, &shortcuts))
}

#[tauri::command]
pub async fn shortcuts_turn(app: AppHandle, on: bool) -> Result<Overview, String> {
    turn(&app, on)
}

#[derive(Serialize)]
pub struct Verdict {
    warning: Option<&'static str>,
}

/// Says whether an action could have these keys, without changing anything.
#[tauri::command]
pub async fn shortcuts_check(store: State<'_, Store>, action: String, keys: String) -> Result<Verdict, String> {
    position(&action)?;
    let read = allowed(&store.get(), &action, &keys)?;
    Ok(Verdict { warning: warning(&keys, read) })
}

#[tauri::command]
pub async fn shortcuts_set(
    app: AppHandle,
    store: State<'_, Store>,
    action: String,
    keys: Option<String>,
    enabled: bool,
) -> Result<Overview, String> {
    position(&action)?;
    store.edit(|settings| {
        if enabled && let Some(keys) = &keys {
            allowed(settings, &action, keys)?;
        }
        let shortcut = Shortcut { keys, enabled };
        if shortcut == default_of(&action) {
            settings.shortcuts.remove(&action);
        } else {
            settings.shortcuts.insert(action, shortcut);
        }
        Ok(())
    })?;
    Ok(changed(&app))
}

#[tauri::command]
pub async fn shortcuts_reset(app: AppHandle, store: State<'_, Store>) -> Result<Overview, String> {
    let none: BTreeMap<String, Shortcut> = BTreeMap::new();
    store.change(json!({ "shortcuts": none }))?;
    Ok(changed(&app))
}

/// `recording` gives all keys back while the user presses new ones, `trying` makes shortcuts only report themselves.
#[tauri::command]
pub async fn shortcuts_mode(app: AppHandle, store: State<'_, Store>, recording: bool, trying: bool) -> Result<Overview, String> {
    app.state::<Shortcuts>().change(&store, |now| {
        now.recording = recording;
        now.trying = trying;
    });
    Ok(overview(&store, &app.state::<Shortcuts>()))
}

/// Told by the quick panel, so that some keys are taken from other programs only while they have a use.
#[tauri::command]
pub async fn panel_state(
    app: AppHandle,
    store: State<'_, Store>,
    writing: bool,
    waiting: bool,
    reading: bool,
    hearing: bool,
) -> Result<(), String> {
    app.state::<Shortcuts>().change(&store, |now| {
        now.writing = writing;
        now.waiting = waiting;
        now.reading = reading;
        now.hearing = hearing;
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on() -> Settings {
        Settings { shortcuts_on: true, ..Default::default() }
    }
    fn names(settings: &Settings, now: &Now) -> Vec<&'static str> {
        wanted(settings, now).into_iter().map(|(number, _)| ACTIONS[number as usize].0).collect()
    }

    #[test]
    fn nothing_is_taken_before_the_user_turns_it_on_or_while_they_choose_keys() {
        assert!(names(&Settings::default(), &Now::default()).is_empty());
        assert!(names(&on(), &Now { recording: true, ..Default::default() }).is_empty());
    }

    #[test]
    fn escape_is_taken_only_while_an_answer_is_written() {
        let idle = names(&on(), &Now::default());
        assert!(idle.contains(&"answer") && !idle.contains(&"cancel"));
        assert!(names(&on(), &Now { writing: true, ..Default::default() }).contains(&"cancel"));
    }

    #[test]
    fn sending_is_taken_only_while_a_picture_waits() {
        assert!(!names(&on(), &Now::default()).contains(&"send"));
        assert!(names(&on(), &Now { waiting: true, ..Default::default() }).contains(&"send"));
    }

    #[test]
    fn keys_that_select_text_are_taken_only_while_an_answer_is_open() {
        let idle = names(&on(), &Now::default());
        assert!(idle.contains(&"move_left") && !READING.iter().any(|action| idle.contains(action)));
        let open = names(&on(), &Now { reading: true, ..Default::default() });
        assert!(READING.iter().all(|action| open.contains(action)));
        assert!(names(&on(), &Now { hearing: true, ..Default::default() }).contains(&SEND));
    }

    #[test]
    fn ctrl_c_as_a_shortcut_is_given_back_while_party_copies() {
        let mut settings = on();
        settings.shortcuts.insert("answer".into(), Shortcut { keys: Some("Ctrl+C".into()), enabled: true });
        assert!(names(&settings, &Now::default()).contains(&"answer"));
        let copying = names(&settings, &Now { copying: true, ..Default::default() });
        assert!(!copying.contains(&"answer") && copying.contains(&"explain"));
    }

    #[test]
    fn only_alt_without_ctrl_would_open_a_menu() {
        let pressed = |keys: &str| leaves_alt_alone(LPARAM(parse(keys).unwrap().modifiers.0 as isize | 0x41 << 16));
        assert!(pressed("Alt+A") && pressed("Alt+Shift+A"));
        assert!(!pressed("Ctrl+Alt+A") && !pressed("Ctrl+Shift+A") && !pressed("F8"));
    }

    #[test]
    fn the_defaults_are_valid_and_different() {
        for (action, keys) in ACTIONS {
            if let Some(keys) = keys {
                assert!(allowed(&on(), action, keys).is_ok(), "{action}");
            }
        }
    }

    #[test]
    fn two_actions_never_share_keys_unless_one_is_off() {
        let mut settings = on();
        assert_eq!(allowed(&settings, "solve", "Ctrl+Shift+A").unwrap_err(), "duplicate:answer");
        let off = Shortcut { keys: Some("Ctrl+Shift+A".into()), enabled: false };
        settings.shortcuts.insert("answer".into(), off);
        assert!(allowed(&settings, "solve", "Ctrl+Shift+A").is_ok());
        assert!(!names(&settings, &Now::default()).contains(&"answer"));
    }

    #[test]
    fn only_cancel_may_be_a_single_key() {
        assert!(allowed(&on(), "open", "Esc").is_err());
        let mut settings = on();
        settings.shortcuts.insert("open".into(), Shortcut { keys: Some("A".into()), enabled: true });
        assert!(!names(&settings, &Now::default()).contains(&"open"), "a changed settings file cannot take a letter");
    }
}
