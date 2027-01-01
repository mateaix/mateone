//! Windows Computer Use driver (hidden PowerShell + DPI-aware Win32 + UIAutomation).

use std::process::Command;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    apply_hidden_window, escape_windows_sendkeys, normalize_key_name, prune_old_screenshots,
    validate_app_arg, AxElementBounds, RawAxElement, INLINE_SCREENSHOT_MAX_BYTES,
    SCREENSHOT_KEEP_COUNT,
};

fn run_ps(script: &str, envs: &[(&str, String)]) -> Result<String, String> {
    let mut cmd = Command::new("powershell");
    apply_hidden_window(&mut cmd);
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let out = cmd
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .map_err(|e| format!("powershell failed: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn frontmost_os_pid() -> Option<u32> {
    let s = r#"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MoFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$h = [MoFg]::GetForegroundWindow()
$p = 0
[MoFg]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null
Write-Output $p
"#;
    run_ps(s, &[]).ok()?.trim().parse::<u32>().ok().filter(|&p| p > 0)
}

pub fn list_os_apps() -> Result<Vec<Value>, String> {
    let script = r#"
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
  [PSCustomObject]@{ pid = $_.Id; name = $_.ProcessName; bundleId = $_.Path; frontmost = $false }
} | ConvertTo-Json -Compress
"#;
    let txt = run_ps(script, &[])?;
    let trimmed = txt.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let v: Value = serde_json::from_str(trimmed).unwrap_or(Value::Null);
    Ok(if let Some(a) = v.as_array() {
        a.clone()
    } else if v.is_object() {
        vec![v]
    } else {
        Vec::new()
    })
}

pub fn list_os_windows(pid_filter: Option<u32>, query: Option<&str>) -> Result<Vec<Value>, String> {
    let script = r#"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct MoRect { public int Left, Top, Right, Bottom; }
public class MoWin {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out MoRect r);
}
"@
[MoWin]::SetProcessDPIAware() | Out-Null
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
  $r = New-Object MoRect
  [MoWin]::GetWindowRect($_.MainWindowHandle, [ref]$r) | Out-Null
  [PSCustomObject]@{
    pid = $_.Id; windowId = 0; appName = $_.ProcessName; title = $_.MainWindowTitle;
    bounds = @{ x = $r.Left; y = $r.Top; width = [Math]::Max(0, $r.Right - $r.Left); height = [Math]::Max(0, $r.Bottom - $r.Top) };
    onScreen = $true
  }
} | ConvertTo-Json -Compress -Depth 4
"#;
    let txt = run_ps(script, &[])?;
    let trimmed = txt.trim();
    let all: Vec<Value> = if trimmed.is_empty() {
        Vec::new()
    } else {
        let v: Value = serde_json::from_str(trimmed).unwrap_or(Value::Null);
        if let Some(a) = v.as_array() {
            a.clone()
        } else if v.is_object() {
            vec![v]
        } else {
            Vec::new()
        }
    };
    Ok(all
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
    let script = r#"
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class MoDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[MoDpi]::SetProcessDPIAware() | Out-Null
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save($env:MATEONE_SHOT_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
"#;
    let _ = run_ps(script, &[("MATEONE_SHOT_PATH", out_path.to_string_lossy().to_string())])?;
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

pub fn inspect_window_ax(pid: u32, max_elements: usize) -> Result<Vec<RawAxElement>, String> {
    let script = r#"
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$targetPid = [int]$env:MATEONE_TARGET_PID
$cap = [int]$env:MATEONE_MAX_ELS
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $targetPid)
$win = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if (-not $win) { '[]'; exit 0 }
$els = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$out = @()
for ($i = 0; $i -lt [Math]::Min($els.Count, $cap); $i++) {
  $c = $els[$i].Current
  $r = $c.BoundingRectangle
  $b = $null
  if ($r.Width -gt 0 -and $r.Height -gt 0 -and -not [double]::IsInfinity($r.X)) {
    $b = @{ x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height }
  }
  $name = $c.Name + ''
  $out += [PSCustomObject]@{ role = $c.ControlType.ProgrammaticName; label = $name.Substring(0, [Math]::Min(120, $name.Length)); isPassword = [bool]$c.IsPassword; bounds = $b }
}
$out | ConvertTo-Json -Compress -Depth 4
"#;
    let txt = run_ps(
        script,
        &[
            ("MATEONE_TARGET_PID", pid.to_string()),
            ("MATEONE_MAX_ELS", max_elements.to_string()),
        ],
    )?;
    let trimmed = txt.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let v: Value = serde_json::from_str(trimmed).unwrap_or(Value::Null);
    let arr = if let Some(a) = v.as_array() {
        a.clone()
    } else if v.is_object() {
        vec![v]
    } else {
        Vec::new()
    };
    Ok(arr
        .into_iter()
        .map(|item| RawAxElement {
            role: item.get("role").and_then(|s| s.as_str()).unwrap_or("").to_string(),
            label: item.get("label").and_then(|s| s.as_str()).unwrap_or("").to_string(),
            is_password: item.get("isPassword").and_then(|b| b.as_bool()).unwrap_or(false),
            bounds: item
                .get("bounds")
                .and_then(|b| serde_json::from_value::<AxElementBounds>(b.clone()).ok()),
        })
        .collect())
}

pub fn launch_os_app(name: Option<&str>, bundle_id: Option<&str>) -> Result<Value, String> {
    let target = bundle_id
        .or(name)
        .ok_or_else(|| "INVALID_REQUEST: provide 'name' or 'bundleId'.".to_string())?;
    let safe = validate_app_arg(target)?;
    if run_ps(
        "Start-Process -FilePath $env:MATEONE_APP_NAME",
        &[("MATEONE_APP_NAME", safe.to_string())],
    )
    .is_ok()
    {
        return Ok(json!({ "ok": true, "name": safe }));
    }
    if let Some(alias) = super::resolve_localized_app_alias(safe) {
        if alias != safe {
            let _ = run_ps(
                "Start-Process -FilePath $env:MATEONE_APP_NAME",
                &[("MATEONE_APP_NAME", alias.to_string())],
            )?;
            return Ok(json!({ "ok": true, "name": alias }));
        }
    }
    Err(format!("Failed to launch app '{safe}'."))
}

pub fn perform_os_pointer(action: &str, x: f64, y: f64, to_x: f64, to_y: f64) -> Result<Value, String> {
    let (x, y) = (x.clamp(0.0, 16_384.0), y.clamp(0.0, 16_384.0));
    let (to_x, to_y) = (to_x.clamp(0.0, 16_384.0), to_y.clamp(0.0, 16_384.0));
    let script = r#"
Add-Type @"
using System.Runtime.InteropServices;
public class MoMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, System.UIntPtr extra);
}
"@
[MoMouse]::SetProcessDPIAware() | Out-Null
$x = [int][double]$env:MATEONE_PTR_X; $y = [int][double]$env:MATEONE_PTR_Y
$tx = [int][double]$env:MATEONE_PTR_TX; $ty = [int][double]$env:MATEONE_PTR_TY
[MoMouse]::SetCursorPos($x, $y) | Out-Null
switch ($env:MATEONE_PTR_ACT) {
  'right_click' { [MoMouse]::mouse_event(0x0008,0,0,0,[UIntPtr]::Zero); [MoMouse]::mouse_event(0x0010,0,0,0,[UIntPtr]::Zero) }
  'double_click' { 1..2 | ForEach-Object { [MoMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [MoMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero) } }
  'drag' { [MoMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [MoMouse]::SetCursorPos($tx,$ty) | Out-Null; [MoMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero) }
  default { [MoMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [MoMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero) }
}
"#;
    let _ = run_ps(
        script,
        &[
            ("MATEONE_PTR_ACT", action.to_string()),
            ("MATEONE_PTR_X", format!("{x:.2}")),
            ("MATEONE_PTR_Y", format!("{y:.2}")),
            ("MATEONE_PTR_TX", format!("{to_x:.2}")),
            ("MATEONE_PTR_TY", format!("{to_y:.2}")),
        ],
    )?;
    Ok(json!({ "ok": true, "action": action, "x": x, "y": y }))
}

fn send_raw_sendkeys(keys: &str) -> Result<(), String> {
    let _ = run_ps(
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:MATEONE_INPUT_TEXT)",
        &[("MATEONE_INPUT_TEXT", keys.to_string())],
    )?;
    Ok(())
}

pub fn perform_os_type_text(text: &str) -> Result<(), String> {
    send_raw_sendkeys(&escape_windows_sendkeys(text))
}

fn map_sendkeys_token(key: &str) -> String {
    match normalize_key_name(key).as_str() {
        "enter" => "{ENTER}".to_string(),
        "tab" => "{TAB}".to_string(),
        "space" => " ".to_string(),
        "del" => "{DEL}".to_string(),
        "backspace" => "{BS}".to_string(),
        "esc" => "{ESC}".to_string(),
        "left" => "{LEFT}".to_string(),
        "right" => "{RIGHT}".to_string(),
        "down" => "{DOWN}".to_string(),
        "up" => "{UP}".to_string(),
        "home" => "{HOME}".to_string(),
        "end" => "{END}".to_string(),
        "pageup" => "{PGUP}".to_string(),
        "pagedown" => "{PGDN}".to_string(),
        other if other.starts_with('f') && other[1..].parse::<u8>().is_ok_and(|n| (1..=12).contains(&n)) => {
            format!("{{{}}}", other.to_ascii_uppercase())
        }
        _ => escape_windows_sendkeys(key),
    }
}

pub fn perform_os_key_press(key: &str) -> Result<(), String> {
    send_raw_sendkeys(&map_sendkeys_token(key))
}

pub fn perform_os_hotkey(keys: &[String]) -> Result<(), String> {
    let mut prefix = String::new();
    let mut primary = String::new();
    for k in keys {
        match normalize_key_name(k).as_str() {
            "ctrl" | "cmd" => prefix.push('^'),
            "alt" => prefix.push('%'),
            "shift" => prefix.push('+'),
            _ => primary = map_sendkeys_token(k),
        }
    }
    if primary.is_empty() {
        return Err("INVALID_REQUEST: hotkey missing primary key.".to_string());
    }
    send_raw_sendkeys(&format!("{prefix}{primary}"))
}

pub fn perform_os_scroll(delta_y: i32) -> Result<(), String> {
    let clamped = delta_y.clamp(-5000, 5000);
    let script = "Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class MoScr { [DllImport(\"user32.dll\")] public static extern void mouse_event(uint f,int dx,int dy,int d,System.UIntPtr e); }'; [MoScr]::mouse_event(0x0800,0,0,[int]$env:MATEONE_SCROLL_DY,[UIntPtr]::Zero)";
    let _ = run_ps(script, &[("MATEONE_SCROLL_DY", clamped.to_string())])?;
    Ok(())
}

pub fn bring_os_pid_front(pid: u32) -> Result<(), String> {
    let script = r#"
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class MoAct { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }'
$p = Get-Process -Id ([int]$env:MATEONE_TARGET_PID) -ErrorAction Stop
[MoAct]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
"#;
    let _ = run_ps(script, &[("MATEONE_TARGET_PID", pid.to_string())])?;
    Ok(())
}

pub fn set_os_window_frame(pid: u32, x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
    let script = r#"
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class MoMv { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int ht,bool r); }'
[MoMv]::SetProcessDPIAware() | Out-Null
$p = Get-Process -Id ([int]$env:MATEONE_TARGET_PID) -ErrorAction Stop
[MoMv]::MoveWindow($p.MainWindowHandle,[int]$env:MATEONE_WX,[int]$env:MATEONE_WY,[int]$env:MATEONE_WW,[int]$env:MATEONE_WH,$true) | Out-Null
"#;
    let _ = run_ps(
        script,
        &[
            ("MATEONE_TARGET_PID", pid.to_string()),
            ("MATEONE_WX", x.to_string()),
            ("MATEONE_WY", y.to_string()),
            ("MATEONE_WW", w.to_string()),
            ("MATEONE_WH", h.to_string()),
        ],
    )?;
    Ok(())
}

pub fn is_secure_keyboard_input_active() -> bool {
    false
}
