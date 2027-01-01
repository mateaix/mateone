//! Cross-platform Computer Use automation engine for MateOne.
//!
//! Safety-first defaults (`enabled: false`, `allow_desktop_pointer: false`):
//! - `HOST_WINDOW_REFUSED`: never dispatches input to MateOne's own PID (or `MATEONE_HOST_PID`),
//!   and verifies the active frontmost window before sending any keyboard event.
//! - `HOTKEY_BLOCKED`: blocks session-disruptive shortcuts (lock/logout/sleep/force-quit/shutdown).
//! - `STALE_SNAPSHOT`: desktop clicks/drags require a fresh `capture_id` (<= 120s); window element
//!   actions validate `<snapshot_id>:<idx>` tokens against the latest window observation.
//! - `ELEMENT_BOUNDS_UNAVAILABLE`: refuses clicking an `elementToken` whose screen bounds are
//!   missing rather than silently clicking `(0, 0)`.
//! - Password-field refusal: refuses `type_text` into secure password elements.
//! - OS-specific drivers live in `crate::computer_platform`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::process::Command;
use std::time::{Duration, Instant};

use mateone_ops_platform::shell::enforce_private_file_permissions;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::RwLock;
use uuid::Uuid;

pub use crate::computer_platform::AxElementBounds;
use crate::computer_platform::{
    bring_os_pid_front, capture_desktop_png, frontmost_os_pid, inspect_window_ax,
    is_secure_keyboard_input_active, launch_os_app, list_os_apps, list_os_windows,
    normalize_key_name, perform_os_hotkey, perform_os_key_press, perform_os_pointer,
    perform_os_scroll, perform_os_type_text, set_os_window_frame,
};
#[cfg(target_os = "macos")]
use crate::computer_platform::check_macos_permissions_fast;
#[cfg(target_os = "windows")]
use crate::computer_platform::apply_hidden_window;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use crate::computer_platform::{detect_linux_display_server, find_in_path};

const CAPTURE_TTL: Duration = Duration::from_secs(120);
const MAX_RUN_STEPS: usize = 16;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUseConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub allow_desktop_pointer: bool,
    #[serde(default)]
    pub paused: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUseConfigPatch {
    pub enabled: Option<bool>,
    pub allow_desktop_pointer: Option<bool>,
    pub paused: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerPermissionsView {
    pub platform: &'static str,
    pub accessibility: &'static str,
    pub screen_recording: &'static str,
    pub driver_ready: bool,
    pub notes: String,
    pub accessibility_settings_url: Option<&'static str>,
    pub screen_recording_settings_url: Option<&'static str>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_server: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerUseStatusResponse {
    pub enabled: bool,
    pub allow_desktop_pointer: bool,
    pub paused: bool,
    pub permissions: ComputerPermissionsView,
    pub has_fresh_desktop_capture: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AxElementRef {
    pub index: usize,
    pub token: String,
    pub role: String,
    pub label: String,
    #[serde(default)]
    pub is_password: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounds: Option<AxElementBounds>,
}

struct WindowSnapshotRecord {
    snapshot_id: String,
    captured_at: Instant,
    elements: Vec<AxElementRef>,
}

#[derive(Default)]
pub struct SnapshotTracker {
    desktop_capture: Option<(String, Instant)>,
    window_snapshots: HashMap<(u32, u64), WindowSnapshotRecord>,
}

impl SnapshotTracker {
    pub fn record_desktop_capture(&mut self, capture_id: String) {
        self.desktop_capture = Some((capture_id, Instant::now()));
    }

    pub fn validate_desktop_capture(&self, capture_id: &str) -> Result<(), String> {
        let Some((latest, at)) = self.desktop_capture.as_ref() else {
            return Err("STALE_SNAPSHOT: Call computer_get_desktop_state before desktop pointer actions.".to_string());
        };
        if at.elapsed() > CAPTURE_TTL || latest != capture_id.trim() {
            return Err("STALE_SNAPSHOT: Desktop capture_id is expired or does not match the latest screenshot.".to_string());
        }
        Ok(())
    }

    pub fn has_fresh_desktop_capture(&self) -> bool {
        self.desktop_capture.as_ref().is_some_and(|(_, at)| at.elapsed() <= CAPTURE_TTL)
    }

    pub fn record_window_snapshot(&mut self, pid: u32, window_id: u64, snapshot_id: String, elements: Vec<AxElementRef>) {
        self.window_snapshots.insert(
            (pid, window_id),
            WindowSnapshotRecord { snapshot_id, captured_at: Instant::now(), elements },
        );
    }

    pub fn validate_window_token(&self, pid: u32, window_id: u64, token: &str) -> Result<Option<AxElementRef>, String> {
        let Some(rec) = self.window_snapshots.get(&(pid, window_id)) else {
            return Err("STALE_SNAPSHOT: No window snapshot recorded. Call computer_get_window_state first.".to_string());
        };
        if rec.captured_at.elapsed() > CAPTURE_TTL {
            return Err("STALE_SNAPSHOT: Window snapshot expired. Call computer_get_window_state again.".to_string());
        }
        let Some((snap_part, idx_part)) = token.split_once(':') else {
            return Err("STALE_SNAPSHOT: Malformed element_token.".to_string());
        };
        if snap_part != rec.snapshot_id {
            return Err("STALE_SNAPSHOT: element_token does not match latest window snapshot.".to_string());
        }
        let Ok(idx) = idx_part.parse::<usize>() else {
            return Err("STALE_SNAPSHOT: Invalid element index in element_token.".to_string());
        };
        Ok(rec.elements.iter().find(|e| e.index == idx).cloned())
    }
}

pub fn resolve_pointer_coords(payload: &Value, element: Option<&AxElementRef>) -> Result<(f64, f64), String> {
    if let (Some(x), Some(y)) = (payload.get("x").and_then(|v| v.as_f64()), payload.get("y").and_then(|v| v.as_f64())) {
        return Ok((x, y));
    }
    if let Some(el) = element {
        if let Some(ref b) = el.bounds {
            if b.width > 0.0 && b.height > 0.0 {
                return Ok((b.x + b.width / 2.0, b.y + b.height / 2.0));
            }
        }
        return Err(format!(
            "ELEMENT_BOUNDS_UNAVAILABLE: Element '{}' has no screen bounds; pass explicit x/y coordinates.",
            el.token
        ));
    }
    Err("INVALID_COORDS: Provide explicit x/y coordinates or a valid elementToken with bounds.".to_string())
}

pub fn is_blocked_hotkey(keys: &[String]) -> Option<&'static str> {
    let set: HashSet<String> = keys.iter().map(|k| normalize_key_name(k)).collect();
    if set.contains("cmd") && set.contains("ctrl") && set.contains("q") {
        return Some("Lock screen shortcut (Cmd+Ctrl+Q) is blocked.");
    }
    if set.contains("cmd") && set.contains("shift") && set.contains("q") {
        return Some("Log out shortcut (Cmd+Shift+Q) is blocked.");
    }
    if set.contains("cmd") && set.contains("alt") && set.contains("esc") {
        return Some("Force quit dialog shortcut (Cmd+Option+Esc) is blocked.");
    }
    if set.contains("cmd") && set.contains("alt") && set.contains("eject") {
        return Some("Sleep shortcut (Cmd+Option+Eject) is blocked.");
    }
    if set.contains("ctrl") && set.contains("alt") && set.contains("del") {
        return Some("Secure attention sequence (Ctrl+Alt+Del) is blocked.");
    }
    if set.contains("ctrl") && set.contains("alt") && set.contains("backspace") {
        return Some("X11 server kill shortcut (Ctrl+Alt+Backspace) is blocked.");
    }
    if set.contains("ctrl")
        && set.contains("alt")
        && set.iter().any(|k| {
            k.strip_prefix('f')
                .and_then(|n| n.parse::<u8>().ok())
                .is_some_and(|n| (1..=12).contains(&n))
        })
    {
        return Some("Linux virtual console switch shortcut (Ctrl+Alt+F1..F12) is blocked.");
    }
    if set.contains("cmd") && set.contains("l") && set.len() == 2 {
        return Some("Session lock shortcut (Win/Meta+L) is blocked.");
    }
    if set.contains("alt") && set.contains("f4") && set.len() == 2 {
        return Some("Close window chord (Alt+F4) is blocked by safety policy.");
    }
    None
}

fn is_host_pid(pid: u32) -> bool {
    if pid == std::process::id() {
        return true;
    }
    if let Ok(raw) = std::env::var("MATEONE_HOST_PID") {
        if let Ok(host_pid) = raw.trim().parse::<u32>() {
            if host_pid > 0 && pid == host_pid {
                return true;
            }
        }
    }
    false
}

pub fn check_not_host_pid(pid: u32) -> Result<(), String> {
    if pid == 0 {
        return Err("INVALID_PID: pid must be positive.".to_string());
    }
    if is_host_pid(pid) {
        return Err("HOST_WINDOW_REFUSED: Refusing to dispatch automated input to MateOne's own window/process.".to_string());
    }
    Ok(())
}

pub fn extract_hotkey_keys_value(payload: &Value) -> Value {
    if let Some(v) = payload.get("keys").filter(|v| !v.is_null()) {
        return v.clone();
    }
    if let Some(v) = payload.get("shortcut").filter(|v| !v.is_null()) {
        return v.clone();
    }
    let mut parts: Vec<Value> = Vec::new();
    match payload.get("modifiers") {
        Some(Value::Array(arr)) => {
            for item in arr {
                if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                    parts.push(Value::String(s.to_string()));
                }
            }
        }
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                parts.push(Value::String(trimmed.to_string()));
            }
        }
        _ => {}
    }
    if let Some(k) = payload
        .get("key")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        parts.push(Value::String(k.to_string()));
    }
    if parts.is_empty() {
        Value::Null
    } else {
        Value::Array(parts)
    }
}

pub fn extract_run_step(step: &Value, idx: usize) -> Result<(String, Value), String> {
    let raw = step
        .get("tool")
        .or_else(|| step.get("action"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("INVALID_REQUEST: step {idx} missing 'tool'."))?;
    let normalized = raw.strip_prefix("computer_").unwrap_or(raw);
    if normalized == "run_steps" {
        return Err("INVALID_REQUEST: nested run_steps is forbidden.".to_string());
    }
    let mut args_map = step
        .get("args")
        .or_else(|| step.get("arguments"))
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    if let Some(step_obj) = step.as_object() {
        for (k, v) in step_obj {
            if !matches!(k.as_str(), "tool" | "action" | "args" | "arguments")
                && !args_map.contains_key(k)
            {
                args_map.insert(k.clone(), v.clone());
            }
        }
    }
    Ok((normalized.to_string(), Value::Object(args_map)))
}

pub fn parse_and_validate_hotkey_keys(raw: &Value) -> Result<Vec<String>, String> {
    let raw_parts: Vec<String> = match raw {
        Value::String(s) => vec![s.clone()],
        Value::Array(arr) => arr
            .iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    };
    let mut parts: Vec<String> = Vec::new();
    for item in raw_parts {
        if item.len() > 1 && item.contains('+') {
            for seg in item.split('+') {
                let clean = seg.trim();
                if !clean.is_empty() {
                    parts.push(clean.to_string());
                }
            }
        } else {
            let clean = item.trim();
            if !clean.is_empty() {
                parts.push(clean.to_string());
            }
        }
    }

    let mut modifiers: Vec<String> = Vec::new();
    let mut primaries: Vec<String> = Vec::new();
    for part in parts {
        let norm = normalize_key_name(&part);
        if matches!(norm.as_str(), "cmd" | "ctrl" | "alt" | "shift" | "fn") {
            if !modifiers.contains(&norm) {
                modifiers.push(norm);
            }
        } else {
            primaries.push(part);
        }
    }

    if modifiers.is_empty() {
        return Err(
            "INVALID_REQUEST: hotkey requires at least one modifier key. No input was sent."
                .to_string(),
        );
    }
    if primaries.is_empty() {
        return Err(
            "INVALID_REQUEST: A shortcut needs one key besides its modifiers. No input was sent."
                .to_string(),
        );
    }
    if primaries.len() > 1 {
        return Err(format!(
            "INVALID_REQUEST: A shortcut presses one key, but this one names {}. Send them as separate shortcuts. No input was sent.",
            primaries.len()
        ));
    }
    modifiers.push(primaries.remove(0));
    Ok(modifiers)
}

fn ensure_safe_keyboard_target(target_pid: Option<u32>) -> Result<(), String> {
    if let Some(pid) = target_pid.filter(|&p| p > 0) {
        check_not_host_pid(pid)?;
        bring_os_pid_front(pid)?;
        std::thread::sleep(Duration::from_millis(80));
    }
    if let Some(fg) = frontmost_os_pid() {
        if is_host_pid(fg) {
            return Err("HOST_WINDOW_REFUSED: MateOne's own window is currently focused; refusing to dispatch keystrokes.".to_string());
        }
    }
    if is_secure_keyboard_input_active() {
        return Err(
            "PASSWORD_FIELD_REFUSED: Secure password input is currently active; refusing automated keystrokes."
                .to_string(),
        );
    }
    Ok(())
}

fn write_private_json(path: &Path, data: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp)?;
    file.write_all(data)?;
    file.sync_all()?;
    std::fs::rename(&tmp, path)?;
    let _ = enforce_private_file_permissions(path);
    Ok(())
}

pub fn check_os_permissions() -> ComputerPermissionsView {
    #[cfg(target_os = "macos")]
    {
        let (ax_trusted, sc_granted) = check_macos_permissions_fast();
        let accessibility = if ax_trusted { "granted" } else { "missing" };
        let screen_recording = if sc_granted { "granted" } else { "missing" };
        ComputerPermissionsView {
            platform: "macos",
            accessibility,
            screen_recording,
            driver_ready: ax_trusted && sc_granted,
            notes: "macOS requires Accessibility and Screen Recording permissions for Computer Use.".to_string(),
            accessibility_settings_url: Some("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"),
            screen_recording_settings_url: Some("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"),
            display_server: Some("quartz".to_string()),
            install_hint: None,
        }
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("powershell");
        apply_hidden_window(&mut cmd);
        let ps_ok = cmd
            .args(["-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.Major"])
            .output()
            .is_ok_and(|o| o.status.success());
        return ComputerPermissionsView {
            platform: "windows",
            accessibility: if ps_ok { "granted" } else { "missing" },
            screen_recording: if ps_ok { "granted" } else { "missing" },
            driver_ready: ps_ok,
            notes: "Windows uses DPI-aware Win32/UIAutomation input and capture APIs via hidden PowerShell.".to_string(),
            accessibility_settings_url: None,
            screen_recording_settings_url: None,
            display_server: Some("win32".to_string()),
            install_hint: if ps_ok { None } else { Some("Ensure PowerShell is available in PATH.".to_string()) },
        };
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let server = detect_linux_display_server();
        let has_display = server != "headless";
        let has_input = if server == "wayland" {
            find_in_path("ydotool").is_some() || find_in_path("wtype").is_some() || find_in_path("xdotool").is_some()
        } else {
            find_in_path("xdotool").is_some()
        };
        let has_capture = if server == "wayland" {
            find_in_path("grim").is_some() || find_in_path("gnome-screenshot").is_some() || find_in_path("spectacle").is_some()
        } else {
            find_in_path("scrot").is_some() || find_in_path("gnome-screenshot").is_some() || find_in_path("spectacle").is_some()
        };
        let install_hint = if has_input && has_capture {
            None
        } else if server == "wayland" {
            Some("sudo apt install grim ydotool wtype".to_string())
        } else {
            Some("sudo apt install xdotool wmctrl scrot".to_string())
        };
        ComputerPermissionsView {
            platform: "linux",
            accessibility: if has_display && has_input { "granted" } else { "missing" },
            screen_recording: if has_display && has_capture { "granted" } else { "missing" },
            driver_ready: has_display && has_input && has_capture,
            notes: format!("Linux ({server}) uses xdotool/wmctrl/scrot on X11 or ydotool/wtype/grim on Wayland."),
            accessibility_settings_url: None,
            screen_recording_settings_url: None,
            display_server: Some(server.to_string()),
            install_hint,
        }
    }
}

pub fn open_permission_settings(kind: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let url = match kind.trim() {
            "accessibility" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
            "screen_recording" => "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
            other => return Err(format!("Unknown permission kind: {other}")),
        };
        Command::new("open").arg(url).spawn().map_err(|e| format!("Failed to open System Settings: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = kind;
        Err("Opening OS permission panes is supported on macOS only.".to_string())
    }
}

pub struct ComputerUseManager {
    state_path: PathBuf,
    config: RwLock<ComputerUseConfig>,
    snapshots: RwLock<SnapshotTracker>,
}

impl ComputerUseManager {
    pub fn open_beside(db_path: &Path) -> Self {
        Self::open_at(db_path.with_file_name("computer-use-state.json"))
    }

    pub fn open_at(state_path: PathBuf) -> Self {
        let config = std::fs::read_to_string(&state_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<ComputerUseConfig>(&raw).ok())
            .unwrap_or_default();
        Self { state_path, config: RwLock::new(config), snapshots: RwLock::new(SnapshotTracker::default()) }
    }

    fn save_config(&self, cfg: &ComputerUseConfig) {
        if let Ok(bytes) = serde_json::to_vec_pretty(cfg) {
            if let Err(err) = write_private_json(&self.state_path, &bytes) {
                tracing::warn!("failed to persist computer-use config: {err}");
            }
        }
    }

    pub async fn status(&self) -> ComputerUseStatusResponse {
        let cfg = self.config.read().await.clone();
        let has_fresh_desktop_capture = self.snapshots.read().await.has_fresh_desktop_capture();
        let permissions = tokio::task::spawn_blocking(check_os_permissions).await.unwrap_or(ComputerPermissionsView {
            platform: std::env::consts::OS,
            accessibility: "unknown",
            screen_recording: "unknown",
            driver_ready: false,
            notes: "Permission probe failed.".to_string(),
            accessibility_settings_url: None,
            screen_recording_settings_url: None,
            display_server: None,
            install_hint: None,
        });
        ComputerUseStatusResponse {
            enabled: cfg.enabled,
            allow_desktop_pointer: cfg.allow_desktop_pointer,
            paused: cfg.paused,
            permissions,
            has_fresh_desktop_capture,
        }
    }

    pub async fn update_config(&self, patch: ComputerUseConfigPatch) -> ComputerUseConfig {
        let next = {
            let mut guard = self.config.write().await;
            if let Some(v) = patch.enabled { guard.enabled = v; }
            if let Some(v) = patch.allow_desktop_pointer { guard.allow_desktop_pointer = v; }
            if let Some(v) = patch.paused { guard.paused = v; }
            guard.clone()
        };
        self.save_config(&next);
        next
    }

    async fn require_enabled_and_active(&self) -> Result<ComputerUseConfig, String> {
        let cfg = self.config.read().await.clone();
        if !cfg.enabled {
            return Err("COMPUTER_USE_DISABLED: Enable '自动操作电脑' in MateOne Settings → 自动操作 first.".to_string());
        }
        if cfg.paused {
            return Err("AGENT_PAUSED: Computer Use is paused.".to_string());
        }
        Ok(cfg)
    }

    pub async fn dispatch_action(&self, action: &str, payload: Value) -> Result<Value, String> {
        match action {
            "status" => Ok(serde_json::to_value(self.status().await).unwrap_or(Value::Null)),
            "check_permissions" => {
                let perms = tokio::task::spawn_blocking(check_os_permissions).await.map_err(|e| e.to_string())?;
                Ok(json!({ "ok": true, "permissions": perms }))
            }
            "list_apps" => {
                let apps = tokio::task::spawn_blocking(list_os_apps).await.map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "apps": apps }))
            }
            "list_windows" => {
                let pid_filter = payload.get("pid").and_then(|v| v.as_u64()).map(|p| p as u32);
                let query = payload.get("query").or_else(|| payload.get("processName")).and_then(|v| v.as_str()).map(|s| s.trim().to_ascii_lowercase());
                let windows = tokio::task::spawn_blocking(move || list_os_windows(pid_filter, query.as_deref())).await.map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "windows": windows }))
            }
            "get_desktop_state" => {
                let capture = tokio::task::spawn_blocking(capture_desktop_png).await.map_err(|e| e.to_string())??;
                let capture_id = capture["captureId"].as_str().unwrap_or("").to_string();
                if !capture_id.is_empty() {
                    self.snapshots.write().await.record_desktop_capture(capture_id);
                }
                Ok(capture)
            }
            "get_window_state" => {
                let pid = payload.get("pid").and_then(|v| v.as_u64()).ok_or_else(|| "INVALID_REQUEST: pid is required".to_string())? as u32;
                let window_id = payload.get("windowId").or_else(|| payload.get("window_id")).and_then(|v| v.as_u64()).unwrap_or(0);
                let max_elements = payload.get("maxElements").and_then(|v| v.as_u64()).unwrap_or(80).clamp(1, 200) as usize;
                let include_screenshot = payload.get("includeScreenshot").and_then(|v| v.as_bool()).unwrap_or(false);
                let snap_id = Uuid::new_v4().to_string();
                let elements = tokio::task::spawn_blocking(move || inspect_window_ax(pid, max_elements))
                    .await
                    .map_err(|e| e.to_string())??
                    .into_iter()
                    .enumerate()
                    .map(|(idx, raw)| AxElementRef {
                        index: idx,
                        token: format!("{snap_id}:{idx}"),
                        role: raw.role,
                        label: raw.label,
                        is_password: raw.is_password,
                        bounds: raw.bounds,
                    })
                    .collect::<Vec<_>>();
                self.snapshots.write().await.record_window_snapshot(pid, window_id, snap_id.clone(), elements.clone());
                let screenshot = if include_screenshot {
                    tokio::task::spawn_blocking(capture_desktop_png).await.ok().and_then(Result::ok)
                } else {
                    None
                };
                Ok(json!({ "ok": true, "pid": pid, "windowId": window_id, "snapshotId": snap_id, "elements": elements, "screenshot": screenshot }))
            }
            "launch_app" => {
                self.require_enabled_and_active().await?;
                let bundle_id = payload.get("bundleId").or_else(|| payload.get("bundle_id")).and_then(|v| v.as_str()).map(str::to_string);
                let name = payload.get("name").and_then(|v| v.as_str()).map(str::to_string);
                tokio::task::spawn_blocking(move || launch_os_app(name.as_deref(), bundle_id.as_deref())).await.map_err(|e| e.to_string())?
            }
            "click" | "double_click" | "right_click" | "drag" => {
                let cfg = self.require_enabled_and_active().await?;
                let is_desktop = payload.get("target").and_then(|t| t.get("kind")).and_then(|v| v.as_str()) == Some("desktop");
                let mut resolved_el: Option<AxElementRef> = None;
                if is_desktop {
                    if !cfg.allow_desktop_pointer {
                        return Err("DESKTOP_POINTER_DISABLED: Enable '允许全屏/菜单栏指针操作' in Settings first.".to_string());
                    }
                    let cid = payload.get("captureId").or_else(|| payload.get("capture_id")).and_then(|v| v.as_str()).unwrap_or("");
                    self.snapshots.read().await.validate_desktop_capture(cid)?;
                } else if let Some(pid) = payload.get("pid").and_then(|v| v.as_u64()) {
                    check_not_host_pid(pid as u32)?;
                    if let Some(tok) = payload.get("elementToken").or_else(|| payload.get("element_token")).and_then(|v| v.as_str()) {
                        let wid = payload.get("windowId").or_else(|| payload.get("window_id")).and_then(|v| v.as_u64()).unwrap_or(0);
                        resolved_el = self.snapshots.read().await.validate_window_token(pid as u32, wid, tok)?;
                    }
                } else {
                    return Err("INVALID_REQUEST: Window actions require 'pid', or use target:{kind:\"desktop\"}.".to_string());
                }
                let (x, y) = resolve_pointer_coords(&payload, resolved_el.as_ref())?;
                let to_x = payload.get("toX").or_else(|| payload.get("to_x")).and_then(|v| v.as_f64()).unwrap_or(x);
                let to_y = payload.get("toY").or_else(|| payload.get("to_y")).and_then(|v| v.as_f64()).unwrap_or(y);
                let act = action.to_string();
                tokio::task::spawn_blocking(move || perform_os_pointer(&act, x, y, to_x, to_y)).await.map_err(|e| e.to_string())?
            }
            "type_text" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).ok_or_else(|| "INVALID_REQUEST: type_text requires pid.".to_string())? as u32;
                check_not_host_pid(pid)?;
                if let Some(tok) = payload.get("elementToken").or_else(|| payload.get("element_token")).and_then(|v| v.as_str()) {
                    let wid = payload.get("windowId").or_else(|| payload.get("window_id")).and_then(|v| v.as_u64()).unwrap_or(0);
                    if let Some(el) = self.snapshots.read().await.validate_window_token(pid, wid, tok)? {
                        if el.is_password {
                            return Err("PASSWORD_FIELD_REFUSED: Refusing to type automated text into a secure password field.".to_string());
                        }
                    }
                }
                let text = payload.get("text").and_then(|v| v.as_str()).ok_or_else(|| "INVALID_REQUEST: text is required.".to_string())?.to_string();
                let len = text.len();
                tokio::task::spawn_blocking(move || {
                    ensure_safe_keyboard_target(Some(pid))?;
                    perform_os_type_text(&text)
                })
                .await
                .map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "typedLength": len }))
            }
            "press_key" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).map(|p| p as u32);
                if let Some(p) = pid { check_not_host_pid(p)?; }
                let key = payload.get("key").and_then(|v| v.as_str()).ok_or_else(|| "INVALID_REQUEST: key is required.".to_string())?.to_string();
                tokio::task::spawn_blocking(move || {
                    ensure_safe_keyboard_target(pid)?;
                    perform_os_key_press(&key)
                })
                .await
                .map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true }))
            }
            "hotkey" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).map(|p| p as u32);
                if let Some(p) = pid { check_not_host_pid(p)?; }
                let raw_keys = extract_hotkey_keys_value(&payload);
                let keys = parse_and_validate_hotkey_keys(&raw_keys)?;
                if let Some(reason) = is_blocked_hotkey(&keys) { return Err(format!("HOTKEY_BLOCKED: {reason}")); }
                tokio::task::spawn_blocking(move || {
                    ensure_safe_keyboard_target(pid)?;
                    perform_os_hotkey(&keys)
                })
                .await
                .map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true }))
            }
            "scroll" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                check_not_host_pid(pid)?;
                let dy = payload.get("deltaY").and_then(|v| v.as_i64()).unwrap_or(-300) as i32;
                tokio::task::spawn_blocking(move || perform_os_scroll(dy)).await.map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "deltaY": dy }))
            }
            "bring_to_front" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).ok_or_else(|| "INVALID_REQUEST: pid is required.".to_string())? as u32;
                check_not_host_pid(pid)?;
                tokio::task::spawn_blocking(move || bring_os_pid_front(pid)).await.map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "pid": pid }))
            }
            "set_window_frame" => {
                self.require_enabled_and_active().await?;
                let pid = payload.get("pid").and_then(|v| v.as_u64()).ok_or_else(|| "INVALID_REQUEST: pid is required.".to_string())? as u32;
                check_not_host_pid(pid)?;
                let x = payload.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                let y = payload.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                let w = payload.get("width").and_then(|v| v.as_i64()).unwrap_or(1024).clamp(200, 7680) as i32;
                let h = payload.get("height").and_then(|v| v.as_i64()).unwrap_or(768).clamp(200, 4320) as i32;
                tokio::task::spawn_blocking(move || set_os_window_frame(pid, x, y, w, h)).await.map_err(|e| e.to_string())??;
                Ok(json!({ "ok": true, "pid": pid, "x": x, "y": y, "width": w, "height": h }))
            }
            "run_steps" => {
                self.require_enabled_and_active().await?;
                let Some(steps) = payload.get("steps").and_then(|v| v.as_array()) else {
                    return Err("INVALID_REQUEST: run_steps requires 'steps' array.".to_string());
                };
                if steps.is_empty() || steps.len() > MAX_RUN_STEPS {
                    return Err(format!("INVALID_REQUEST: run_steps accepts 1..={MAX_RUN_STEPS} steps."));
                }
                let delay_ms = payload.get("delayMs").and_then(|v| v.as_u64()).unwrap_or(0).min(2000);
                let mut results = Vec::with_capacity(steps.len());
                for (idx, step) in steps.iter().enumerate() {
                    let (tool, mut args) = extract_run_step(step, idx)?;
                    if let Some(obj) = args.as_object_mut() {
                        if !obj.contains_key("pid") { if let Some(p) = payload.get("pid") { obj.insert("pid".to_string(), p.clone()); } }
                        if !obj.contains_key("windowId") { if let Some(w) = payload.get("windowId") { obj.insert("windowId".to_string(), w.clone()); } }
                    }
                    match Box::pin(self.dispatch_action(&tool, args)).await {
                        Ok(res) => results.push(json!({ "step": idx, "tool": tool, "ok": true, "result": res })),
                        Err(err) => {
                            results.push(json!({ "step": idx, "tool": tool, "ok": false, "error": err }));
                            return Ok(json!({ "ok": false, "stoppedAt": idx, "results": results }));
                        }
                    }
                    if delay_ms > 0 && idx + 1 < steps.len() { tokio::time::sleep(Duration::from_millis(delay_ms)).await; }
                }
                Ok(json!({ "ok": true, "results": results }))
            }
            other => Err(format!("UNSUPPORTED_ACTION: Unknown computer-use action '{other}'.")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::computer_platform::{prune_old_screenshots, validate_app_arg};

    #[test]
    fn blocks_dangerous_hotkeys_and_host_pid() {
        assert!(is_blocked_hotkey(&["cmd".into(), "ctrl".into(), "q".into()]).is_some());
        assert!(is_blocked_hotkey(&["cmd".into(), "shift".into(), "q".into()]).is_some());
        assert!(is_blocked_hotkey(&["win".into(), "l".into()]).is_some());
        assert!(is_blocked_hotkey(&["ctrl".into(), "alt".into(), "del".into()]).is_some());
        assert!(is_blocked_hotkey(&["ctrl".into(), "alt".into(), "backspace".into()]).is_some());
        assert!(is_blocked_hotkey(&["ctrl".into(), "alt".into(), "f2".into()]).is_some());
        assert!(is_blocked_hotkey(&["alt".into(), "f4".into()]).is_some());
        assert!(is_blocked_hotkey(&["cmd".into(), "c".into()]).is_none());

        assert!(check_not_host_pid(std::process::id()).is_err());
        assert!(check_not_host_pid(0).is_err());
        assert!(validate_app_arg("-rf").is_err());
        assert!(validate_app_arg("Safari").is_ok());
    }

    #[test]
    fn resolves_element_bounds_and_refuses_missing_bounds_instead_of_zero() {
        let with_bounds = AxElementRef {
            index: 0,
            token: "s1:0".to_string(),
            role: "AXButton".to_string(),
            label: "OK".to_string(),
            is_password: false,
            bounds: Some(AxElementBounds { x: 100.0, y: 200.0, width: 80.0, height: 40.0 }),
        };
        assert_eq!(resolve_pointer_coords(&json!({}), Some(&with_bounds)).unwrap(), (140.0, 220.0));
        assert_eq!(resolve_pointer_coords(&json!({ "x": 12.0, "y": 34.0 }), Some(&with_bounds)).unwrap(), (12.0, 34.0));

        let no_bounds = AxElementRef {
            index: 1,
            token: "s1:1".to_string(),
            role: "AXButton".to_string(),
            label: "Mystery".to_string(),
            is_password: false,
            bounds: None,
        };
        let err = resolve_pointer_coords(&json!({}), Some(&no_bounds)).unwrap_err();
        assert!(err.starts_with("ELEMENT_BOUNDS_UNAVAILABLE"), "got {err}");
    }

    #[test]
    fn snapshot_tracker_rejects_stale_and_accepts_fresh_tokens() {
        let mut tracker = SnapshotTracker::default();
        assert!(tracker.validate_desktop_capture("abc").is_err());
        tracker.record_desktop_capture("cap-1".to_string());
        assert!(tracker.validate_desktop_capture("cap-1").is_ok());
        assert!(tracker.validate_desktop_capture("cap-old").is_err());

        tracker.record_window_snapshot(123, 0, "snap-1".to_string(), vec![AxElementRef {
            index: 0, token: "snap-1:0".to_string(), role: "AXSecureTextField".to_string(),
            label: "Password".to_string(), is_password: true, bounds: None,
        }]);
        assert!(tracker.validate_window_token(123, 0, "snap-1:0").unwrap().unwrap().is_password);
        assert!(tracker.validate_window_token(123, 0, "snap-old:0").is_err());
    }

    #[test]
    fn prune_old_screenshots_keeps_only_newest_files() {
        let dir = std::env::temp_dir().join(format!("mateone-prune-test-{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        for i in 0..8 {
            std::fs::write(dir.join(format!("mateone-desktop-{i}.png")), b"png").unwrap();
            std::thread::sleep(Duration::from_millis(12));
        }
        prune_old_screenshots(&dir, 5);
        let remaining = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(remaining, 5);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn disabled_and_paused_states_fail_closed() {
        let dir = std::env::temp_dir().join(format!("mateone-cu-test-{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let mgr = ComputerUseManager::open_at(dir.join("computer-use-state.json"));
        let err = mgr.dispatch_action("launch_app", json!({ "name": "Calculator" })).await.unwrap_err();
        assert!(err.starts_with("COMPUTER_USE_DISABLED"));

        mgr.update_config(ComputerUseConfigPatch { enabled: Some(true), paused: Some(true), allow_desktop_pointer: None }).await;
        let err2 = mgr.dispatch_action("launch_app", json!({ "name": "Calculator" })).await.unwrap_err();
        assert!(err2.starts_with("AGENT_PAUSED"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_and_validates_unified_hotkey_formats() {
        assert_eq!(
            parse_and_validate_hotkey_keys(&json!("cmd+c")).unwrap(),
            vec!["cmd", "c"]
        );
        assert_eq!(
            parse_and_validate_hotkey_keys(&json!(["cmd+shift", "s"])).unwrap(),
            vec!["cmd", "shift", "s"]
        );
        let blocked = parse_and_validate_hotkey_keys(&json!("cmd+ctrl+q")).unwrap();
        assert!(is_blocked_hotkey(&blocked).is_some());

        assert!(parse_and_validate_hotkey_keys(&json!(["cmd", "shift"])).is_err());
        assert!(parse_and_validate_hotkey_keys(&json!(["cmd", "a", "b"])).is_err());
        assert!(parse_and_validate_hotkey_keys(&json!(["a"])).is_err());
    }

    #[test]
    fn extracts_hotkey_from_keys_shortcut_and_modifiers_forms() {
        let from_keys = extract_hotkey_keys_value(&json!({ "keys": ["command", "k"] }));
        assert_eq!(parse_and_validate_hotkey_keys(&from_keys).unwrap(), vec!["cmd", "k"]);

        let from_shortcut = extract_hotkey_keys_value(&json!({ "shortcut": "cmd+k" }));
        assert_eq!(parse_and_validate_hotkey_keys(&from_shortcut).unwrap(), vec!["cmd", "k"]);

        let from_mods = extract_hotkey_keys_value(&json!({ "modifiers": ["command", "shift"], "key": "p" }));
        assert_eq!(parse_and_validate_hotkey_keys(&from_mods).unwrap(), vec!["cmd", "shift", "p"]);

        let blocked_raw = extract_hotkey_keys_value(&json!({ "modifiers": ["cmd", "ctrl"], "key": "q" }));
        let blocked = parse_and_validate_hotkey_keys(&blocked_raw).unwrap();
        assert!(is_blocked_hotkey(&blocked).is_some());
    }

    #[test]
    fn extracts_run_steps_from_args_arguments_inline_and_prefixed_names() {
        let (t1, a1) = extract_run_step(&json!({ "tool": "hotkey", "args": { "keys": ["cmd", "k"] } }), 0).unwrap();
        assert_eq!(t1, "hotkey");
        assert_eq!(a1, json!({ "keys": ["cmd", "k"] }));

        let (t2, a2) = extract_run_step(&json!({ "tool": "computer_hotkey", "arguments": { "modifiers": ["command"], "key": "k" } }), 1).unwrap();
        assert_eq!(t2, "hotkey");
        assert_eq!(a2, json!({ "modifiers": ["command"], "key": "k" }));

        let (t3, a3) = extract_run_step(&json!({ "action": "press_key", "key": "escape" }), 2).unwrap();
        assert_eq!(t3, "press_key");
        assert_eq!(a3, json!({ "key": "escape" }));

        assert!(extract_run_step(&json!({ "tool": "run_steps" }), 0).is_err());
        assert!(extract_run_step(&json!({ "tool": "computer_run_steps" }), 0).is_err());
    }
}
