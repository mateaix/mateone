//! macOS Computer Use driver (native CoreGraphics + ApplicationServices FFI + AppKit/screencapture).

use std::ffi::{c_char, c_void, CStr};
use std::process::Command;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    normalize_key_name, prune_old_screenshots, resolve_localized_app_alias, validate_app_arg,
    AxElementBounds, RawAxElement, INLINE_SCREENSHOT_MAX_BYTES, SCREENSHOT_KEEP_COUNT,
};

mod macos_ffi {
    use super::*;

    pub const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
    pub const K_CF_NUMBER_SINT64_TYPE: isize = 4;
    pub const K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY: u32 = 1 << 0;
    pub const K_CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS: u32 = 1 << 4;
    pub const K_CG_EVENT_LEFT_MOUSE_DOWN: u32 = 1;
    pub const K_CG_EVENT_LEFT_MOUSE_UP: u32 = 2;
    pub const K_CG_EVENT_RIGHT_MOUSE_DOWN: u32 = 3;
    pub const K_CG_EVENT_RIGHT_MOUSE_UP: u32 = 4;
    pub const K_CG_EVENT_LEFT_MOUSE_DRAGGED: u32 = 6;
    pub const K_CG_MOUSE_BUTTON_LEFT: u32 = 0;
    pub const K_CG_MOUSE_BUTTON_RIGHT: u32 = 1;
    pub const K_CG_MOUSE_EVENT_CLICK_STATE: u32 = 1;
    pub const K_CG_SCROLL_EVENT_UNIT_PIXEL: u32 = 0;
    pub const K_CG_HID_EVENT_TAP: u32 = 0;
    pub const K_AX_ERROR_SUCCESS: i32 = 0;
    pub const K_AX_VALUE_TYPE_CG_POINT: u32 = 1;
    pub const K_AX_VALUE_TYPE_CG_SIZE: u32 = 2;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct CGPoint {
        pub x: f64,
        pub y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct CGSize {
        pub width: f64,
        pub height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct CGRect {
        pub origin: CGPoint,
        pub size: CGSize,
    }

    pub struct CfGuard(pub *const c_void);

    impl CfGuard {
        pub fn as_ptr(&self) -> *const c_void {
            self.0
        }
        pub fn is_null(&self) -> bool {
            self.0.is_null()
        }
    }

    impl Drop for CfGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CFRelease(self.0);
                }
            }
        }
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        pub fn CFRelease(cf: *const c_void);
        pub fn CFGetTypeID(cf: *const c_void) -> usize;
        pub fn CFArrayGetTypeID() -> usize;
        pub fn CFArrayGetCount(the_array: *const c_void) -> isize;
        pub fn CFArrayGetValueAtIndex(the_array: *const c_void, idx: isize) -> *const c_void;
        pub fn CFDictionaryGetTypeID() -> usize;
        pub fn CFDictionaryGetValue(the_dict: *const c_void, key: *const c_void) -> *const c_void;
        pub fn CFStringGetTypeID() -> usize;
        pub fn CFStringCreateWithBytes(
            alloc: *const c_void,
            bytes: *const u8,
            num_bytes: isize,
            encoding: u32,
            is_external_representation: u8,
        ) -> *const c_void;
        pub fn CFStringGetLength(the_string: *const c_void) -> isize;
        pub fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
        pub fn CFStringGetCString(
            the_string: *const c_void,
            buffer: *mut c_char,
            buffer_size: isize,
            encoding: u32,
        ) -> u8;
        pub fn CFNumberGetTypeID() -> usize;
        pub fn CFNumberGetValue(
            number: *const c_void,
            the_type: isize,
            value_ptr: *mut c_void,
        ) -> u8;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        pub fn CGPreflightScreenCaptureAccess() -> bool;
        pub fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const c_void;
        pub fn CGRectMakeWithDictionaryRepresentation(
            dict: *const c_void,
            rect: *mut CGRect,
        ) -> bool;
        pub fn CGEventCreateMouseEvent(
            source: *const c_void,
            mouse_type: u32,
            mouse_cursor_position: CGPoint,
            mouse_button: u32,
        ) -> *const c_void;
        pub fn CGEventCreateScrollWheelEvent(
            source: *const c_void,
            units: u32,
            wheel_count: u32,
            wheel1: i32,
        ) -> *const c_void;
        pub fn CGEventSetIntegerValueField(event: *const c_void, field: u32, value: i64);
        pub fn CGEventPost(tap: u32, event: *const c_void);
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        pub fn AXIsProcessTrusted() -> bool;
        pub fn AXUIElementCreateSystemWide() -> *const c_void;
        pub fn AXUIElementCreateApplication(pid: i32) -> *const c_void;
        pub fn AXUIElementCopyAttributeValue(
            element: *const c_void,
            attribute: *const c_void,
            value: *mut *const c_void,
        ) -> i32;
        pub fn AXValueGetTypeID() -> usize;
        pub fn AXValueGetValue(value: *const c_void, the_type: u32, value_ptr: *mut c_void)
            -> bool;
    }

    #[link(name = "Carbon", kind = "framework")]
    extern "C" {
        pub fn IsSecureEventInputEnabled() -> u8;
    }

    pub fn cf_str(s: &str) -> CfGuard {
        let ptr = unsafe {
            CFStringCreateWithBytes(
                std::ptr::null(),
                s.as_ptr(),
                s.len() as isize,
                K_CF_STRING_ENCODING_UTF8,
                0,
            )
        };
        CfGuard(ptr)
    }

    pub fn cf_to_string(ptr: *const c_void) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        unsafe {
            if CFGetTypeID(ptr) != CFStringGetTypeID() {
                return None;
            }
            let len = CFStringGetLength(ptr);
            let max_size = CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8) + 1;
            if max_size <= 1 {
                return Some(String::new());
            }
            let mut buf = vec![0u8; max_size as usize];
            let ok = CFStringGetCString(
                ptr,
                buf.as_mut_ptr() as *mut c_char,
                max_size,
                K_CF_STRING_ENCODING_UTF8,
            );
            if ok == 0 {
                return None;
            }
            let cstr = CStr::from_ptr(buf.as_ptr() as *const c_char);
            Some(cstr.to_string_lossy().into_owned())
        }
    }

    pub fn cf_to_i64(ptr: *const c_void) -> Option<i64> {
        if ptr.is_null() {
            return None;
        }
        unsafe {
            if CFGetTypeID(ptr) != CFNumberGetTypeID() {
                return None;
            }
            let mut val: i64 = 0;
            let ok = CFNumberGetValue(ptr, K_CF_NUMBER_SINT64_TYPE, &mut val as *mut i64 as *mut c_void);
            if ok == 0 {
                None
            } else {
                Some(val)
            }
        }
    }

    pub fn dict_get(dict: *const c_void, key: &CfGuard) -> *const c_void {
        if dict.is_null() || key.is_null() {
            return std::ptr::null();
        }
        unsafe { CFDictionaryGetValue(dict, key.as_ptr()) }
    }

    pub fn ax_copy_attr(el: *const c_void, attr: &CfGuard) -> Option<CfGuard> {
        if el.is_null() || attr.is_null() {
            return None;
        }
        let mut out: *const c_void = std::ptr::null();
        let err = unsafe { AXUIElementCopyAttributeValue(el, attr.as_ptr(), &mut out) };
        if err != K_AX_ERROR_SUCCESS || out.is_null() {
            return None;
        }
        Some(CfGuard(out))
    }

    pub fn ax_read_string(el: *const c_void, attr: &CfGuard) -> Option<String> {
        let val = ax_copy_attr(el, attr)?;
        cf_to_string(val.as_ptr())
    }

    pub fn ax_read_point(el: *const c_void, attr: &CfGuard) -> Option<CGPoint> {
        let val = ax_copy_attr(el, attr)?;
        unsafe {
            if CFGetTypeID(val.as_ptr()) != AXValueGetTypeID() {
                return None;
            }
            let mut pt = CGPoint::default();
            if AXValueGetValue(
                val.as_ptr(),
                K_AX_VALUE_TYPE_CG_POINT,
                &mut pt as *mut CGPoint as *mut c_void,
            ) {
                Some(pt)
            } else {
                None
            }
        }
    }

    pub fn ax_read_size(el: *const c_void, attr: &CfGuard) -> Option<CGSize> {
        let val = ax_copy_attr(el, attr)?;
        unsafe {
            if CFGetTypeID(val.as_ptr()) != AXValueGetTypeID() {
                return None;
            }
            let mut sz = CGSize::default();
            if AXValueGetValue(
                val.as_ptr(),
                K_AX_VALUE_TYPE_CG_SIZE,
                &mut sz as *mut CGSize as *mut c_void,
            ) {
                Some(sz)
            } else {
                None
            }
        }
    }

    pub fn post_mouse_event(event_type: u32, point: CGPoint, button: u32, click_state: Option<i64>) {
        let ev = unsafe {
            CfGuard(CGEventCreateMouseEvent(
                std::ptr::null(),
                event_type,
                point,
                button,
            ))
        };
        if ev.is_null() {
            return;
        }
        unsafe {
            if let Some(clicks) = click_state {
                CGEventSetIntegerValueField(ev.as_ptr(), K_CG_MOUSE_EVENT_CLICK_STATE, clicks);
            }
            CGEventPost(K_CG_HID_EVENT_TAP, ev.as_ptr());
        }
    }
}

pub fn check_macos_permissions_fast() -> (bool, bool) {
    unsafe {
        (
            macos_ffi::AXIsProcessTrusted(),
            macos_ffi::CGPreflightScreenCaptureAccess(),
        )
    }
}

fn run_jxa(script: &str, envs: &[(&str, String)]) -> Result<String, String> {
    let mut cmd = Command::new("osascript");
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let out = cmd
        .args(["-l", "JavaScript", "-e", script])
        .output()
        .map_err(|e| format!("osascript failed: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn frontmost_os_pid() -> Option<u32> {
    let s = "ObjC.import('AppKit'); const f = $.NSWorkspace.sharedWorkspace.frontmostApplication; f ? String(Number(f.processIdentifier)) : '';";
    run_jxa(s, &[]).ok()?.trim().parse::<u32>().ok().filter(|&p| p > 0)
}

pub fn list_os_apps() -> Result<Vec<Value>, String> {
    let script = r#"
ObjC.import('AppKit');
const ws = $.NSWorkspace.sharedWorkspace;
const apps = ws.runningApplications;
const n = apps.count;
const out = [];
for (let i = 0; i < n; i++) {
  const a = apps.objectAtIndex(i);
  if (Number(a.activationPolicy) === 0) {
    out.push({
      pid: Number(a.processIdentifier),
      name: ObjC.unwrap(a.localizedName) || '',
      bundleId: ObjC.unwrap(a.bundleIdentifier) || '',
      frontmost: Boolean(a.isActive),
    });
  }
}
JSON.stringify(out);
"#;
    let txt = run_jxa(script, &[])?;
    Ok(serde_json::from_str(&txt).unwrap_or_default())
}

pub fn list_os_windows(pid_filter: Option<u32>, query: Option<&str>) -> Result<Vec<Value>, String> {
    use macos_ffi::*;

    let raw_list = unsafe {
        CfGuard(CGWindowListCopyWindowInfo(
            K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY | K_CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS,
            0,
        ))
    };
    if raw_list.is_null() {
        return Ok(Vec::new());
    }
    let is_array = unsafe { CFGetTypeID(raw_list.as_ptr()) == CFArrayGetTypeID() };
    if !is_array {
        return Ok(Vec::new());
    }

    let k_layer = cf_str("kCGWindowLayer");
    let k_bounds = cf_str("kCGWindowBounds");
    let k_pid = cf_str("kCGWindowOwnerPID");
    let k_wid = cf_str("kCGWindowNumber");
    let k_owner = cf_str("kCGWindowOwnerName");
    let k_name = cf_str("kCGWindowName");

    let count = unsafe { CFArrayGetCount(raw_list.as_ptr()) };
    let mut windows = Vec::new();
    let q_lower = query
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    for idx in 0..count {
        let dict = unsafe { CFArrayGetValueAtIndex(raw_list.as_ptr(), idx) };
        if dict.is_null() || unsafe { CFGetTypeID(dict) != CFDictionaryGetTypeID() } {
            continue;
        }
        let layer = cf_to_i64(dict_get(dict, &k_layer)).unwrap_or(-1);
        if layer != 0 {
            continue;
        }
        let bounds_dict = dict_get(dict, &k_bounds);
        if bounds_dict.is_null() {
            continue;
        }
        let mut rect = CGRect::default();
        let rect_ok = unsafe { CGRectMakeWithDictionaryRepresentation(bounds_dict, &mut rect) };
        if !rect_ok || rect.size.width < 50.0 || rect.size.height < 50.0 {
            continue;
        }
        let pid = cf_to_i64(dict_get(dict, &k_pid)).unwrap_or(0).max(0) as u32;
        if let Some(pf) = pid_filter {
            if pid != pf {
                continue;
            }
        }
        let window_id = cf_to_i64(dict_get(dict, &k_wid)).unwrap_or(0).max(0) as u64;
        let app_name = cf_to_string(dict_get(dict, &k_owner)).unwrap_or_default();
        let title = cf_to_string(dict_get(dict, &k_name)).unwrap_or_default();
        if let Some(q) = q_lower.as_deref() {
            let hay = format!("{app_name} {title}").to_ascii_lowercase();
            if !hay.contains(q) {
                continue;
            }
        }
        windows.push(json!({
            "pid": pid,
            "windowId": window_id,
            "appName": app_name,
            "title": title,
            "bounds": {
                "x": rect.origin.x,
                "y": rect.origin.y,
                "width": rect.size.width,
                "height": rect.size.height,
            },
            "onScreen": true,
        }));
    }
    Ok(windows)
}

pub fn capture_desktop_png() -> Result<Value, String> {
    let capture_id = Uuid::new_v4().to_string();
    let temp_dir = std::env::temp_dir();
    let out_path = temp_dir.join(format!("mateone-desktop-{}.png", capture_id.replace('-', "")));
    let status = Command::new("screencapture")
        .args(["-x", "-t", "png"])
        .arg(&out_path)
        .status()
        .map_err(|e| format!("screencapture failed: {e}"))?;
    if !status.success() || !out_path.is_file() {
        return Err("screencapture failed (check Screen Recording permission).".to_string());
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

pub fn inspect_window_ax(pid: u32, max_elements: usize) -> Result<Vec<RawAxElement>, String> {
    use macos_ffi::*;

    struct AxKeys {
        windows: CfGuard,
        role: CfGuard,
        subrole: CfGuard,
        title: CfGuard,
        desc: CfGuard,
        value: CfGuard,
        position: CfGuard,
        size: CfGuard,
        children: CfGuard,
    }

    fn walk(
        el: *const c_void,
        depth: usize,
        cap: usize,
        keys: &AxKeys,
        out: &mut Vec<RawAxElement>,
    ) {
        if el.is_null() || out.len() >= cap || depth > 5 {
            return;
        }
        let role = ax_read_string(el, &keys.role).unwrap_or_default();
        let subrole = ax_read_string(el, &keys.subrole).unwrap_or_default();
        let is_password = subrole == "AXSecureTextField" || role == "AXSecureTextField";
        let raw_label = ax_read_string(el, &keys.title)
            .filter(|s| !s.is_empty())
            .or_else(|| ax_read_string(el, &keys.desc).filter(|s| !s.is_empty()))
            .or_else(|| {
                if is_password {
                    None
                } else {
                    ax_read_string(el, &keys.value).filter(|s| !s.is_empty())
                }
            })
            .unwrap_or_default();
        let bounds = match (ax_read_point(el, &keys.position), ax_read_size(el, &keys.size)) {
            (Some(p), Some(s)) if s.width > 0.0 && s.height > 0.0 => Some(AxElementBounds {
                x: p.x,
                y: p.y,
                width: s.width,
                height: s.height,
            }),
            _ => None,
        };
        if !role.is_empty() {
            let label: String = raw_label.chars().take(120).collect();
            out.push(RawAxElement {
                role,
                label,
                is_password,
                bounds,
            });
        }
        if out.len() >= cap {
            return;
        }
        if let Some(kids) = ax_copy_attr(el, &keys.children) {
            if unsafe { CFGetTypeID(kids.as_ptr()) == CFArrayGetTypeID() } {
                let count = unsafe { CFArrayGetCount(kids.as_ptr()) };
                for i in 0..count {
                    if out.len() >= cap {
                        break;
                    }
                    let child = unsafe { CFArrayGetValueAtIndex(kids.as_ptr(), i) };
                    walk(child, depth + 1, cap, keys, out);
                }
            }
        }
    }

    let app = unsafe { CfGuard(AXUIElementCreateApplication(pid as i32)) };
    if app.is_null() {
        return Ok(Vec::new());
    }
    let keys = AxKeys {
        windows: cf_str("AXWindows"),
        role: cf_str("AXRole"),
        subrole: cf_str("AXSubrole"),
        title: cf_str("AXTitle"),
        desc: cf_str("AXDescription"),
        value: cf_str("AXValue"),
        position: cf_str("AXPosition"),
        size: cf_str("AXSize"),
        children: cf_str("AXChildren"),
    };
    let mut out = Vec::new();
    if let Some(wins) = ax_copy_attr(app.as_ptr(), &keys.windows) {
        if unsafe { CFGetTypeID(wins.as_ptr()) == CFArrayGetTypeID() }
            && unsafe { CFArrayGetCount(wins.as_ptr()) } > 0
        {
            let win0 = unsafe { CFArrayGetValueAtIndex(wins.as_ptr(), 0) };
            walk(win0, 0, max_elements.max(1), &keys, &mut out);
        }
    }
    Ok(out)
}

pub fn launch_os_app(name: Option<&str>, bundle_id: Option<&str>) -> Result<Value, String> {
    if let Some(bid) = bundle_id {
        let safe = validate_app_arg(bid)?;
        let status = Command::new("open")
            .args(["-b", safe])
            .status()
            .map_err(|e| format!("open -b failed: {e}"))?;
        if !status.success() {
            return Err(format!("Failed to launch bundle '{safe}'."));
        }
        return Ok(json!({ "ok": true, "bundleId": safe }));
    }
    if let Some(n) = name {
        let safe = validate_app_arg(n)?;
        let status = Command::new("open")
            .args(["-a", safe])
            .status()
            .map_err(|e| format!("open -a failed: {e}"))?;
        if status.success() {
            return Ok(json!({ "ok": true, "name": safe }));
        }
        if let Some(alias) = resolve_localized_app_alias(safe) {
            if alias != safe {
                let retry = Command::new("open")
                    .args(["-a", alias])
                    .status()
                    .map_err(|e| format!("open -a failed: {e}"))?;
                if retry.success() {
                    return Ok(json!({ "ok": true, "name": alias }));
                }
            }
        }
        return Err(format!("Failed to launch app '{safe}'."));
    }
    Err("INVALID_REQUEST: provide 'name' or 'bundleId'.".to_string())
}

pub fn perform_os_pointer(action: &str, x: f64, y: f64, to_x: f64, to_y: f64) -> Result<Value, String> {
    use macos_ffi::*;

    let (x, y) = (x.clamp(0.0, 16_384.0), y.clamp(0.0, 16_384.0));
    let (to_x, to_y) = (to_x.clamp(0.0, 16_384.0), to_y.clamp(0.0, 16_384.0));
    let pt = CGPoint { x, y };
    let to_pt = CGPoint { x: to_x, y: to_y };

    match action {
        "right_click" => {
            post_mouse_event(K_CG_EVENT_RIGHT_MOUSE_DOWN, pt, K_CG_MOUSE_BUTTON_RIGHT, Some(1));
            post_mouse_event(K_CG_EVENT_RIGHT_MOUSE_UP, pt, K_CG_MOUSE_BUTTON_RIGHT, Some(1));
        }
        "double_click" => {
            for clicks in 1..=2 {
                post_mouse_event(K_CG_EVENT_LEFT_MOUSE_DOWN, pt, K_CG_MOUSE_BUTTON_LEFT, Some(clicks));
                post_mouse_event(K_CG_EVENT_LEFT_MOUSE_UP, pt, K_CG_MOUSE_BUTTON_LEFT, Some(clicks));
            }
        }
        "drag" => {
            post_mouse_event(K_CG_EVENT_LEFT_MOUSE_DOWN, pt, K_CG_MOUSE_BUTTON_LEFT, None);
            post_mouse_event(K_CG_EVENT_LEFT_MOUSE_DRAGGED, to_pt, K_CG_MOUSE_BUTTON_LEFT, None);
            post_mouse_event(K_CG_EVENT_LEFT_MOUSE_UP, to_pt, K_CG_MOUSE_BUTTON_LEFT, None);
        }
        _ => {
            post_mouse_event(K_CG_EVENT_LEFT_MOUSE_DOWN, pt, K_CG_MOUSE_BUTTON_LEFT, Some(1));
            post_mouse_event(K_CG_EVENT_LEFT_MOUSE_UP, pt, K_CG_MOUSE_BUTTON_LEFT, Some(1));
        }
    }
    Ok(json!({ "ok": true, "action": action, "x": x, "y": y }))
}

pub fn is_secure_keyboard_input_active() -> bool {
    use macos_ffi::*;

    if unsafe { IsSecureEventInputEnabled() } != 0 {
        return true;
    }
    if !unsafe { AXIsProcessTrusted() } {
        return false;
    }
    let sys = CfGuard(unsafe { AXUIElementCreateSystemWide() });
    if sys.is_null() {
        return false;
    }
    let focused_key = cf_str("AXFocusedUIElement");
    let mut focused_ptr: *const c_void = std::ptr::null();
    let status = unsafe {
        AXUIElementCopyAttributeValue(sys.as_ptr(), focused_key.as_ptr(), &mut focused_ptr)
    };
    if status != K_AX_ERROR_SUCCESS || focused_ptr.is_null() {
        return false;
    }
    let focused = CfGuard(focused_ptr);
    let role_key = cf_str("AXRole");
    let subrole_key = cf_str("AXSubrole");
    let role = ax_read_string(focused.as_ptr(), &role_key).unwrap_or_default();
    let subrole = ax_read_string(focused.as_ptr(), &subrole_key).unwrap_or_default();
    role == "AXSecureTextField" || subrole == "AXSecureTextField"
}

pub fn perform_os_type_text(text: &str) -> Result<(), String> {
    let _ = run_jxa(
        "ObjC.import('stdlib'); Application('System Events').keystroke($.getenv('MATEONE_INPUT_TEXT')); 'ok';",
        &[("MATEONE_INPUT_TEXT", text.to_string())],
    )?;
    Ok(())
}

pub fn perform_os_key_press(key: &str) -> Result<(), String> {
    let code: Option<i32> = match normalize_key_name(key).as_str() {
        "enter" => Some(36),
        "tab" => Some(48),
        "space" => Some(49),
        "del" | "backspace" => Some(51),
        "esc" => Some(53),
        "left" => Some(123),
        "right" => Some(124),
        "down" => Some(125),
        "up" => Some(126),
        _ => None,
    };
    if let Some(kc) = code {
        let _ = run_jxa(&format!("Application('System Events').keyCode({kc}); 'ok';"), &[])?;
        return Ok(());
    }
    perform_os_type_text(key)
}

pub fn perform_os_hotkey(keys: &[String]) -> Result<(), String> {
    let (mut mods, mut primary) = (Vec::new(), "");
    for k in keys {
        match normalize_key_name(k).as_str() {
            "cmd" => mods.push("command down"),
            "ctrl" => mods.push("control down"),
            "alt" => mods.push("option down"),
            "shift" => mods.push("shift down"),
            _ => primary = k.as_str(),
        }
    }
    if primary.is_empty() {
        return Err("INVALID_REQUEST: hotkey missing primary key.".to_string());
    }
    let script = "ObjC.import('stdlib'); Application('System Events').keystroke($.getenv('MATEONE_HK_KEY'), { using: $.getenv('MATEONE_HK_MODS').split(',').filter(Boolean) }); 'ok';";
    let _ = run_jxa(
        script,
        &[
            ("MATEONE_HK_KEY", primary.to_string()),
            ("MATEONE_HK_MODS", mods.join(",")),
        ],
    )?;
    Ok(())
}

pub fn perform_os_scroll(delta_y: i32) -> Result<(), String> {
    use macos_ffi::*;

    let clamped = delta_y.clamp(-5000, 5000);
    let ev = unsafe {
        CfGuard(CGEventCreateScrollWheelEvent(
            std::ptr::null(),
            K_CG_SCROLL_EVENT_UNIT_PIXEL,
            1,
            clamped,
        ))
    };
    if !ev.is_null() {
        unsafe {
            CGEventPost(K_CG_HID_EVENT_TAP, ev.as_ptr());
        }
    }
    Ok(())
}

pub fn bring_os_pid_front(pid: u32) -> Result<(), String> {
    let script = "ObjC.import('stdlib'); const m = Application('System Events').processes.whose({ unixId: Number($.getenv('MATEONE_TARGET_PID')) }); if (m.length > 0) m[0].frontmost = true; 'ok';";
    let _ = run_jxa(script, &[("MATEONE_TARGET_PID", pid.to_string())])?;
    Ok(())
}

pub fn set_os_window_frame(pid: u32, x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
    let script = r#"
ObjC.import('stdlib');
const m = Application('System Events').processes.whose({ unixId: Number($.getenv('MATEONE_TARGET_PID')) });
if (m.length > 0 && m[0].windows().length > 0) {
  const win = m[0].windows()[0];
  win.position = [Number($.getenv('MATEONE_WX')), Number($.getenv('MATEONE_WY'))];
  win.size = [Number($.getenv('MATEONE_WW')), Number($.getenv('MATEONE_WH'))];
}
'ok';
"#;
    let _ = run_jxa(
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn fast_macos_permissions_check_is_sub_50ms() {
        let t_cold = Instant::now();
        let (ax, sc) = check_macos_permissions_fast();
        let cold_ms = t_cold.elapsed().as_secs_f64() * 1000.0;
        let t_warm = Instant::now();
        let _ = check_macos_permissions_fast();
        let warm_ms = t_warm.elapsed().as_secs_f64() * 1000.0;
        println!("[PERF] check_macos_permissions_fast: cold={cold_ms:.2}ms warm={warm_ms:.2}ms (ax={ax}, sc={sc})");
        assert!(cold_ms < 250.0, "expected cold <250ms, got {cold_ms:.2}ms");
        assert!(warm_ms < 50.0, "expected warm <50ms, got {warm_ms:.2}ms");
    }

    #[test]
    fn fast_macos_list_windows_is_sub_200ms_with_valid_schema() {
        let t0 = Instant::now();
        let wins = list_os_windows(None, None).expect("list_os_windows should succeed");
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        println!("[PERF] list_os_windows: {elapsed_ms:.2}ms (count={})", wins.len());
        assert!(elapsed_ms < 200.0, "expected <200ms, got {elapsed_ms:.2}ms");
        for w in &wins {
            assert!(w.get("pid").and_then(|v| v.as_u64()).is_some());
            assert!(w.get("appName").and_then(|v| v.as_str()).is_some());
            let b = w.get("bounds").expect("bounds present");
            assert!(b.get("width").and_then(|v| v.as_f64()).unwrap_or(0.0) >= 50.0);
            assert!(b.get("height").and_then(|v| v.as_f64()).unwrap_or(0.0) >= 50.0);
        }
    }
}
