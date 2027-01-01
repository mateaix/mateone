//! Linux Computer Use driver (X11: xdotool/wmctrl/scrot, Wayland: ydotool/wtype/grim).

use std::process::Command;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    detect_linux_display_server, find_in_path, normalize_key_name, prune_old_screenshots,
    validate_app_arg, RawAxElement, INLINE_SCREENSHOT_MAX_BYTES, SCREENSHOT_KEEP_COUNT,
};

pub fn frontmost_os_pid() -> Option<u32> {
    if detect_linux_display_server() == "wayland" {
        return None;
    }
    let out = Command::new("xdotool")
        .args(["getactivewindow", "getwindowpid"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout).trim().parse::<u32>().ok().filter(|&p| p > 0)
}

pub fn list_os_apps() -> Result<Vec<Value>, String> {
    let windows = list_os_windows(None, None)?;
    let mut seen = std::collections::HashSet::new();
    let mut apps = Vec::new();
    for w in windows {
        if let Some(pid) = w.get("pid").and_then(|v| v.as_u64()) {
            if seen.insert(pid) {
                apps.push(json!({
                    "pid": pid,
                    "name": w.get("appName").cloned().unwrap_or(json!("")),
                    "bundleId": "",
                    "frontmost": false
                }));
            }
        }
    }
    Ok(apps)
}

pub fn list_os_windows(pid_filter: Option<u32>, query: Option<&str>) -> Result<Vec<Value>, String> {
    if find_in_path("wmctrl").is_none() {
        return Err("UNAVAILABLE: wmctrl is required on Linux for list_windows (e.g. sudo apt install wmctrl).".to_string());
    }
    let out = Command::new("wmctrl")
        .args(["-lpG"])
        .output()
        .map_err(|e| format!("UNAVAILABLE: wmctrl failed ({e})"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let mut rows = Vec::new();
    for (idx, line) in String::from_utf8_lossy(&out.stdout).lines().enumerate() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 8 {
            let pid = parts[2].parse::<u32>().unwrap_or(0);
            let x = parts[3].parse::<i32>().unwrap_or(0);
            let y = parts[4].parse::<i32>().unwrap_or(0);
            let w = parts[5].parse::<i32>().unwrap_or(0);
            let h = parts[6].parse::<i32>().unwrap_or(0);
            let title = parts[8..].join(" ");
            rows.push(json!({
                "pid": pid,
                "windowId": idx,
                "appName": parts[7],
                "title": title,
                "bounds": { "x": x, "y": y, "width": w, "height": h },
                "onScreen": true
            }));
        }
    }
    Ok(rows
        .into_iter()
        .filter(|w| {
            if let Some(pf) = pid_filter {
                if w.get("pid").and_then(|v| v.as_u64()) != Some(pf as u64) {
                    return false;
                }
            }
            if let Some(q) = query.filter(|s| !s.is_empty()) {
                let hay = format!(
                    "{} {}",
                    w.get("appName").and_then(|v| v.as_str()).unwrap_or(""),
                    w.get("title").and_then(|v| v.as_str()).unwrap_or("")
                )
                .to_ascii_lowercase();
                if !hay.contains(q) {
                    return false;
                }
            }
            true
        })
        .collect())
}

pub fn capture_desktop_png() -> Result<Value, String> {
    let capture_id = Uuid::new_v4().to_string();
    let temp_dir = std::env::temp_dir();
    let out_path = temp_dir.join(format!("mateone-desktop-{}.png", capture_id.replace('-', "")));
    let session = detect_linux_display_server();
    let ok = if session == "wayland" && find_in_path("grim").is_some() {
        Command::new("grim").arg(&out_path).status().is_ok_and(|s| s.success())
    } else if find_in_path("scrot").is_some() {
        Command::new("scrot").arg(&out_path).status().is_ok_and(|s| s.success())
    } else if find_in_path("gnome-screenshot").is_some() {
        Command::new("gnome-screenshot").args(["-f"]).arg(&out_path).status().is_ok_and(|s| s.success())
    } else if find_in_path("spectacle").is_some() {
        Command::new("spectacle").args(["-b", "-n", "-o"]).arg(&out_path).status().is_ok_and(|s| s.success())
    } else {
        false
    };
    if !ok || !out_path.is_file() {
        return Err(format!(
            "UNAVAILABLE: No screenshot tool available for '{session}' (install grim on Wayland, scrot on X11, or gnome-screenshot/spectacle)."
        ));
    }
    prune_old_screenshots(&temp_dir, SCREENSHOT_KEEP_COUNT);
    let bytes = std::fs::read(&out_path).map_err(|e| format!("Failed reading desktop screenshot: {e}"))?;
    let data_base64 = if bytes.len() <= INLINE_SCREENSHOT_MAX_BYTES {
        Some(B64.encode(&bytes))
    } else {
        None
    };
    Ok(json!({
        "ok": true,
        "captureId": capture_id,
        "screenshotPath": out_path.to_string_lossy(),
        "mimeType": "image/png",
        "bytes": bytes.len(),
        "dataBase64": data_base64,
    }))
}

pub fn inspect_window_ax(pid: u32, _max_elements: usize) -> Result<Vec<RawAxElement>, String> {
    // Fallback to window bounding box from wmctrl when AT-SPI2 bindings are not present.
    let windows = list_os_windows(Some(pid), None).unwrap_or_default();
    Ok(windows
        .into_iter()
        .map(|w| RawAxElement {
            role: "window".to_string(),
            label: w.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            is_password: false,
            bounds: w
                .get("bounds")
                .and_then(|b| serde_json::from_value(b.clone()).ok()),
        })
        .collect())
}

pub fn launch_os_app(name: Option<&str>, bundle_id: Option<&str>) -> Result<Value, String> {
    let target = bundle_id
        .or(name)
        .ok_or_else(|| "INVALID_REQUEST: provide 'name' or 'bundleId'.".to_string())?;
    let safe = validate_app_arg(target)?;
    let try_launch = |app: &str| -> bool {
        (find_in_path("gtk-launch").is_some() && Command::new("gtk-launch").arg(app).spawn().is_ok())
            || (find_in_path("xdg-open").is_some() && Command::new("xdg-open").arg(app).spawn().is_ok())
            || (find_in_path(app).is_some() && Command::new(app).spawn().is_ok())
    };
    if let Some(alias) = super::resolve_localized_app_alias(safe) {
        if try_launch(alias) {
            return Ok(json!({ "ok": true, "name": alias }));
        }
    }
    if try_launch(safe) {
        return Ok(json!({ "ok": true, "name": safe }));
    }
    Err(format!("UNAVAILABLE: Could not launch '{safe}' via gtk-launch or xdg-open."))
}

pub fn perform_os_pointer(action: &str, x: f64, y: f64, to_x: f64, to_y: f64) -> Result<Value, String> {
    let (ix, iy) = ((x.clamp(0.0, 16_384.0) as i32).to_string(), (y.clamp(0.0, 16_384.0) as i32).to_string());
    if detect_linux_display_server() == "wayland" && find_in_path("ydotool").is_some() {
        let _ = Command::new("ydotool").args(["mousemove", "--absolute", "-x", &ix, "-y", &iy]).status();
        let btn = match action {
            "right_click" => "0xC1",
            _ => "0xC0",
        };
        let count = if action == "double_click" { "2" } else { "1" };
        let status = Command::new("ydotool")
            .args(["click", "-r", count, btn])
            .status()
            .map_err(|e| format!("UNAVAILABLE: ydotool failed ({e})"))?;
        if !status.success() {
            return Err("ydotool pointer action failed.".to_string());
        }
        return Ok(json!({ "ok": true, "action": action, "x": x, "y": y }));
    }
    if find_in_path("xdotool").is_none() {
        return Err("UNAVAILABLE: Install xdotool (X11) or ydotool (Wayland) for pointer control.".to_string());
    }
    let ok = match action {
        "right_click" => Command::new("xdotool").args(["mousemove", &ix, &iy, "click", "3"]).status(),
        "double_click" => Command::new("xdotool").args(["mousemove", &ix, &iy, "click", "--repeat", "2", "1"]).status(),
        "drag" => {
            let (itx, ity) = ((to_x.clamp(0.0, 16_384.0) as i32).to_string(), (to_y.clamp(0.0, 16_384.0) as i32).to_string());
            Command::new("xdotool").args(["mousemove", &ix, &iy, "mousedown", "1", "mousemove", &itx, &ity, "mouseup", "1"]).status()
        }
        _ => Command::new("xdotool").args(["mousemove", &ix, &iy, "click", "1"]).status(),
    }
    .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?
    .success();
    if !ok {
        return Err("xdotool pointer action failed.".to_string());
    }
    Ok(json!({ "ok": true, "action": action, "x": x, "y": y }))
}

pub fn perform_os_type_text(text: &str) -> Result<(), String> {
    if detect_linux_display_server() == "wayland" {
        if find_in_path("wtype").is_some() {
            let st = Command::new("wtype").args(["--", text]).status().map_err(|e| format!("wtype failed: {e}"))?;
            return if st.success() { Ok(()) } else { Err("wtype failed.".to_string()) };
        }
        if find_in_path("ydotool").is_some() {
            let st = Command::new("ydotool").args(["type", "--", text]).status().map_err(|e| format!("ydotool failed: {e}"))?;
            return if st.success() { Ok(()) } else { Err("ydotool type failed.".to_string()) };
        }
    }
    let st = Command::new("xdotool")
        .args(["type", "--clearmodifiers", "--", text])
        .status()
        .map_err(|e| format!("UNAVAILABLE: Install xdotool (X11) or wtype/ydotool (Wayland) ({e})"))?;
    if !st.success() {
        return Err("xdotool type failed.".to_string());
    }
    Ok(())
}

pub fn perform_os_key_press(key: &str) -> Result<(), String> {
    let mapped = match normalize_key_name(key).as_str() {
        "enter" => "Return",
        "tab" => "Tab",
        "space" => "space",
        "del" => "Delete",
        "backspace" => "BackSpace",
        "esc" => "Escape",
        "left" => "Left",
        "right" => "Right",
        "down" => "Down",
        "up" => "Up",
        _ => key,
    };
    let st = Command::new("xdotool")
        .args(["key", "--", mapped])
        .status()
        .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?;
    if !st.success() {
        return Err("xdotool key failed.".to_string());
    }
    Ok(())
}

pub fn perform_os_hotkey(keys: &[String]) -> Result<(), String> {
    let combo = keys
        .iter()
        .map(|k| match normalize_key_name(k).as_str() {
            "cmd" => "super",
            "ctrl" => "ctrl",
            "alt" => "alt",
            "shift" => "shift",
            "enter" => "Return",
            "esc" => "Escape",
            "del" => "Delete",
            "backspace" => "BackSpace",
            _ => k.as_str(),
        })
        .collect::<Vec<_>>()
        .join("+");
    let st = Command::new("xdotool")
        .args(["key", "--", &combo])
        .status()
        .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?;
    if !st.success() {
        return Err("xdotool hotkey failed.".to_string());
    }
    Ok(())
}

pub fn perform_os_scroll(delta_y: i32) -> Result<(), String> {
    let clamped = delta_y.clamp(-5000, 5000);
    let btn = if clamped >= 0 { "4" } else { "5" };
    let clicks = (clamped.abs() / 100).clamp(1, 20).to_string();
    let st = Command::new("xdotool")
        .args(["click", "--repeat", &clicks, btn])
        .status()
        .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?;
    if !st.success() {
        return Err("xdotool scroll failed.".to_string());
    }
    Ok(())
}

pub fn bring_os_pid_front(pid: u32) -> Result<(), String> {
    let st = Command::new("xdotool")
        .args(["search", "--pid", &pid.to_string(), "windowactivate"])
        .status()
        .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?;
    if !st.success() {
        return Err("xdotool windowactivate failed.".to_string());
    }
    Ok(())
}

pub fn set_os_window_frame(pid: u32, x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
    let out = Command::new("xdotool")
        .args(["search", "--pid", &pid.to_string()])
        .output()
        .map_err(|e| format!("UNAVAILABLE: xdotool failed ({e})"))?;
    let win_id = String::from_utf8_lossy(&out.stdout).lines().next().unwrap_or("").trim().to_string();
    if win_id.is_empty() {
        return Err(format!("No window found for pid {pid}."));
    }
    let _ = Command::new("xdotool").args(["windowmove", &win_id, &x.to_string(), &y.to_string()]).status();
    let _ = Command::new("xdotool").args(["windowsize", &win_id, &w.to_string(), &h.to_string()]).status();
    Ok(())
}

pub fn is_secure_keyboard_input_active() -> bool {
    false
}
