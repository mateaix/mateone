//! Cross-platform OS driver facade (macOS / Windows / Linux) for MateOne Computer Use.
//!
//! All user-supplied values pass through `Command::arg` or environment variables —
//! zero shell/script string interpolation. Per-OS drivers live in:
//! - `computer_platform_macos.rs`
//! - `computer_platform_windows.rs`
//! - `computer_platform_linux.rs`

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

pub const INLINE_SCREENSHOT_MAX_BYTES: usize = 140_000;
pub const SCREENSHOT_KEEP_COUNT: usize = 5;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AxElementBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone)]
pub struct RawAxElement {
    pub role: String,
    pub label: String,
    pub is_password: bool,
    pub bounds: Option<AxElementBounds>,
}

#[cfg(target_os = "macos")]
#[path = "computer_platform_macos.rs"]
mod imp;

#[cfg(target_os = "windows")]
#[path = "computer_platform_windows.rs"]
mod imp;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
#[path = "computer_platform_linux.rs"]
mod imp;

pub use imp::{
    bring_os_pid_front, capture_desktop_png, frontmost_os_pid, inspect_window_ax,
    is_secure_keyboard_input_active, launch_os_app, list_os_apps, list_os_windows,
    perform_os_hotkey, perform_os_key_press, perform_os_pointer, perform_os_scroll,
    perform_os_type_text, set_os_window_frame,
};
#[cfg(target_os = "macos")]
pub use imp::check_macos_permissions_fast;

pub fn normalize_key_name(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "command" | "super" | "meta" | "cmd" | "win" | "windows" => "cmd".to_string(),
        "control" | "ctrl" => "ctrl".to_string(),
        "option" | "alt" => "alt".to_string(),
        "shift" => "shift".to_string(),
        "escape" | "esc" => "esc".to_string(),
        "delete" | "del" => "del".to_string(),
        "backspace" | "bs" => "backspace".to_string(),
        "return" | "enter" => "enter".to_string(),
        other => other.to_string(),
    }
}

pub fn validate_app_arg(value: &str) -> Result<&str, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err("INVALID_APP: Application name/bundleId must be 1..=200 chars.".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("INVALID_APP: Application name/bundleId must not start with '-'.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("INVALID_APP: Control characters are forbidden.".to_string());
    }
    Ok(trimmed)
}

/// Maps common localized app names to canonical OS app/binary names.
pub fn resolve_localized_app_alias(name: &str) -> Option<&'static str> {
    let key = name.trim().to_ascii_lowercase();
    #[cfg(target_os = "macos")]
    {
        match key.as_str() {
            "计算器" | "calc" => Some("Calculator"),
            "备忘录" | "记事本" => Some("Notes"),
            "终端" | "terminal" => Some("Terminal"),
            "访达" | "文件管理器" => Some("Finder"),
            "日历" => Some("Calendar"),
            "提醒事项" => Some("Reminders"),
            "邮件" => Some("Mail"),
            "照片" => Some("Photos"),
            "音乐" => Some("Music"),
            "系统设置" | "设置" | "系统偏好设置" => Some("System Settings"),
            "活动监视器" => Some("Activity Monitor"),
            "谷歌浏览器" | "浏览器" | "chrome" => Some("Google Chrome"),
            "safari" | "safari浏览器" => Some("Safari"),
            "微信" => Some("WeChat"),
            "企业微信" => Some("WeCom"),
            "钉钉" => Some("DingTalk"),
            "飞书" => Some("Lark"),
            _ => None,
        }
    }
    #[cfg(target_os = "windows")]
    {
        match key.as_str() {
            "计算器" | "calculator" => Some("calc"),
            "记事本" | "备忘录" => Some("notepad"),
            "终端" | "命令行" => Some("cmd"),
            "画图" => Some("mspaint"),
            "文件资源管理器" | "资源管理器" => Some("explorer"),
            "谷歌浏览器" | "浏览器" | "chrome" => Some("chrome"),
            "edge" | "微软浏览器" => Some("msedge"),
            _ => None,
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        match key.as_str() {
            "计算器" | "calculator" => Some("gnome-calculator"),
            "终端" => Some("x-terminal-emulator"),
            "谷歌浏览器" | "浏览器" | "chrome" => Some("google-chrome"),
            _ => None,
        }
    }
}

/// Escapes special `System.Windows.Forms.SendKeys` metacharacters so literal text
/// is never misinterpreted as modifiers (`+`, `^`, `%`, `~`) or key groups (`()`, `{}`, `[]`).
pub fn escape_windows_sendkeys(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '+' | '^' | '%' | '~' | '(' | ')' | '{' | '}' | '[' | ']' => {
                out.push('{');
                out.push(ch);
                out.push('}');
            }
            '\r' => {}
            '\n' => out.push_str("{ENTER}"),
            '\t' => out.push_str("{TAB}"),
            other => out.push(other),
        }
    }
    out
}

/// Pure-Rust `PATH` binary discovery (checks `.exe` on Windows) without spawning `which`/`where`.
pub fn find_in_path(bin: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let exe_names: Vec<String> = if cfg!(target_os = "windows") && !bin.to_ascii_lowercase().ends_with(".exe") {
        vec![format!("{bin}.exe"), bin.to_string()]
    } else {
        vec![bin.to_string()]
    };
    for dir in std::env::split_paths(&path_var) {
        for name in &exe_names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// Suppresses console window flashing when spawning CLI helpers on Windows; no-op on Unix.
pub fn apply_hidden_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

/// Detects the active Linux display server session (`wayland` / `x11` / `headless`).
#[allow(dead_code)]
pub fn detect_linux_display_server() -> &'static str {
    let has_wayland = std::env::var("WAYLAND_DISPLAY").is_ok_and(|v| !v.trim().is_empty());
    let session_type = std::env::var("XDG_SESSION_TYPE").unwrap_or_default().to_ascii_lowercase();
    if has_wayland || session_type == "wayland" {
        return "wayland";
    }
    if std::env::var("DISPLAY").is_ok_and(|v| !v.trim().is_empty()) || session_type == "x11" {
        return "x11";
    }
    "headless"
}

pub fn prune_old_screenshots(dir: &Path, keep: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !name.starts_with("mateone-desktop-") || !name.ends_with(".png") {
                return None;
            }
            let modified = e.metadata().ok()?.modified().ok()?;
            Some((modified, e.path()))
        })
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, old_path) in files.into_iter().skip(keep) {
        let _ = std::fs::remove_file(old_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_windows_sendkeys_metacharacters() {
        assert_eq!(escape_windows_sendkeys("abc+1^2%3~4"), "abc{+}1{^}2{%}3{~}4");
        assert_eq!(escape_windows_sendkeys("a(b)[c]{d}"), "a{(}b{)}{[}c{]}{{}d{}}");
        assert_eq!(escape_windows_sendkeys("line1\r\nline2\tend"), "line1{ENTER}line2{TAB}end");
    }

    #[test]
    fn normalizes_keys_validates_apps_and_finds_binaries() {
        assert_eq!(normalize_key_name("Command"), "cmd");
        assert_eq!(normalize_key_name("Windows"), "cmd");
        assert_eq!(normalize_key_name("Control"), "ctrl");
        assert_eq!(normalize_key_name("Option"), "alt");
        assert_eq!(normalize_key_name("Return"), "enter");
        assert_eq!(normalize_key_name("Escape"), "esc");
        assert_eq!(normalize_key_name("Backspace"), "backspace");

        assert!(validate_app_arg("-bad").is_err());
        assert!(validate_app_arg("a\nb").is_err());
        assert!(validate_app_arg("").is_err());
        assert!(validate_app_arg("Notepad").is_ok());

        assert!(find_in_path("definitely-not-a-real-mateone-binary-xyz").is_none());
    }

    #[test]
    fn resolves_localized_app_aliases_for_current_os() {
        #[cfg(target_os = "macos")]
        {
            assert_eq!(resolve_localized_app_alias("计算器"), Some("Calculator"));
            assert_eq!(resolve_localized_app_alias("calc"), Some("Calculator"));
            assert_eq!(resolve_localized_app_alias("谷歌浏览器"), Some("Google Chrome"));
            assert_eq!(resolve_localized_app_alias("CHROME"), Some("Google Chrome"));
            assert_eq!(resolve_localized_app_alias("微信"), Some("WeChat"));
        }
        #[cfg(target_os = "windows")]
        {
            assert_eq!(resolve_localized_app_alias("计算器"), Some("calc"));
            assert_eq!(resolve_localized_app_alias("记事本"), Some("notepad"));
            assert_eq!(resolve_localized_app_alias("谷歌浏览器"), Some("chrome"));
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            assert_eq!(resolve_localized_app_alias("计算器"), Some("gnome-calculator"));
            assert_eq!(resolve_localized_app_alias("谷歌浏览器"), Some("google-chrome"));
        }
        assert_eq!(resolve_localized_app_alias("definitely-not-an-alias"), None);
    }
}
