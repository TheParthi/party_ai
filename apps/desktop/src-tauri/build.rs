/// Every command a window may call. Which window may call which is in `capabilities/`.
const COMMANDS: &[&str] = &[
    "settings_get",
    "settings_change",
    "close_main",
    "session_load",
    "session_auth",
    "session_set_user",
    "session_sign_in",
    "session_renew",
    "session_sign_out",
    "session_forget",
    "session_set_backend",
    "http_request",
    "http_abort",
    "capture_start",
    "capture_cancel",
    "capture_ready",
    "capture_take",
    "capture_picture",
    "clipboard_text",
    "panel_ready",
    "panel_pin",
    "panel_expand",
    "panel_writing",
    "shortcuts_get",
    "shortcuts_turn",
    "shortcuts_check",
    "shortcuts_set",
    "shortcuts_reset",
    "shortcuts_mode",
    "microphones",
    "microphone_test_start",
    "microphone_test_stop",
    "listen_start",
    "listen_order",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("the build configuration is valid");
}
