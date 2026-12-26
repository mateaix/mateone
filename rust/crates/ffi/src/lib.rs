use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::panic::catch_unwind;

use mateone_agent_runtime::file_browser::fuzzy_score_path;
use mateone_agent_runtime::handoff::compact_tool_result;
use mateone_collections::FxHashMap;
use mateone_core::i18n::{I18nCatalog, Locale};
use mateone_core::platform::{PlatformAdapter, SystemAppearance};
use mateone_core::protocol::inbox::{task_inbox_section, TaskInboxSignals, TaskInboxState};
use mateone_core::protocol::plugin::{validate_ghost_manifest, GhostManifest};
use mateone_core::theme::{resolve_theme, to_css_variables, ThemeMode};
use mateone_core::ENGINE_VERSION;

fn into_c_string(s: String) -> *mut c_char {
    match CString::new(s) {
        Ok(cstr) => cstr.into_raw(),
        Err(_) => CString::new("{\"ok\":false,\"error\":\"interior nul byte\"}")
            .expect("static JSON has no nul")
            .into_raw(),
    }
}

unsafe fn opt_cstr(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    // SAFETY: Caller must pass either null or a valid NUL-terminated UTF-8 C string.
    let cstr = unsafe { CStr::from_ptr(ptr) };
    Some(cstr.to_string_lossy().into_owned())
}

fn active_adapter() -> Box<dyn PlatformAdapter> {
    #[cfg(target_os = "macos")]
    {
        Box::new(mateone_macos::MacOsPlatformAdapter::new())
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(mateone_windows::WindowsPlatformAdapter::new())
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(mateone_linux::LinuxPlatformAdapter::new())
    }
    #[cfg(target_os = "ios")]
    {
        Box::new(mateone_mobile::MobilePlatformAdapter::new(
            mateone_mobile::MobileOs::Ios,
            "/tmp/mateone-ios",
        ))
    }
    #[cfg(target_os = "android")]
    {
        Box::new(mateone_mobile::MobilePlatformAdapter::new(
            mateone_mobile::MobileOs::Android,
            "/tmp/mateone-android",
        ))
    }
    #[cfg(not(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "linux",
        target_os = "ios",
        target_os = "android"
    )))]
    {
        Box::new(mateone_core::platform::StubPlatformAdapter::default())
    }
}

fn err_json(msg: &str) -> String {
    serde_json::json!({ "ok": false, "error": msg }).to_string()
}

#[no_mangle]
pub extern "C" fn mateone_version() -> *mut c_char {
    into_c_string(ENGINE_VERSION.to_string())
}

#[no_mangle]
pub extern "C" fn mateone_platform_info_json() -> *mut c_char {
    let out = catch_unwind(|| {
        let adapter = active_adapter();
        serde_json::to_string(&adapter.runtime_info()).unwrap_or_else(|e| err_json(&e.to_string()))
    })
    .unwrap_or_else(|_| err_json("panic in mateone_platform_info_json"));
    into_c_string(out)
}

/// # Safety
/// All non-null string pointers must be valid NUL-terminated UTF-8 strings.
#[no_mangle]
pub unsafe extern "C" fn mateone_resolve_theme_json(
    theme_id: *const c_char,
    mode: *const c_char,
    system_appearance: *const c_char,
) -> *mut c_char {
    let theme_id = unsafe { opt_cstr(theme_id) };
    let mode = unsafe { opt_cstr(mode) };
    let sys = unsafe { opt_cstr(system_appearance) };

    let out = catch_unwind(move || {
        let parsed_mode = match mode.as_deref() {
            Some("light") => ThemeMode::Light,
            Some("system") => ThemeMode::System,
            _ => ThemeMode::Dark,
        };
        let parsed_sys = match sys.as_deref() {
            Some("light") => SystemAppearance::Light,
            Some("high-contrast-dark") => SystemAppearance::HighContrastDark,
            Some("high-contrast-light") => SystemAppearance::HighContrastLight,
            _ => SystemAppearance::Dark,
        };
        let resolved = resolve_theme(theme_id.as_deref(), parsed_mode, parsed_sys);
        let css = to_css_variables(&resolved);
        serde_json::json!({
            "ok": true,
            "theme": resolved,
            "css": css,
        })
        .to_string()
    })
    .unwrap_or_else(|_| err_json("panic in mateone_resolve_theme_json"));
    into_c_string(out)
}

/// # Safety
/// All non-null string pointers must be valid NUL-terminated UTF-8 strings.
#[no_mangle]
pub unsafe extern "C" fn mateone_translate_json(
    locale: *const c_char,
    key: *const c_char,
    params_json: *const c_char,
) -> *mut c_char {
    let locale = unsafe { opt_cstr(locale) }.unwrap_or_else(|| "en".to_string());
    let key = unsafe { opt_cstr(key) }.unwrap_or_default();
    let params_raw = unsafe { opt_cstr(params_json) };

    let out = catch_unwind(move || {
        let loc = Locale::from_code(&locale);
        let catalog = I18nCatalog::new();
        let params_map: FxHashMap<String, String> = params_raw
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();
        let pairs: Vec<(&str, &str)> = params_map
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        let text = catalog.translate(loc, &key, &pairs);
        serde_json::json!({
            "ok": true,
            "locale": loc.code(),
            "text": text,
        })
        .to_string()
    })
    .unwrap_or_else(|_| err_json("panic in mateone_translate_json"));
    into_c_string(out)
}

/// # Safety
/// `task_json` and `signals_json` must be valid NUL-terminated UTF-8 JSON strings.
#[no_mangle]
pub unsafe extern "C" fn mateone_eval_inbox_section_json(
    task_json: *const c_char,
    signals_json: *const c_char,
    now_ms: i64,
) -> *mut c_char {
    let task_raw = unsafe { opt_cstr(task_json) }.unwrap_or_else(|| "{}".to_string());
    let sig_raw = unsafe { opt_cstr(signals_json) }.unwrap_or_else(|| "{}".to_string());

    let out = catch_unwind(move || {
        let task: TaskInboxState = match serde_json::from_str(&task_raw) {
            Ok(t) => t,
            Err(e) => return err_json(&format!("invalid task json: {e}")),
        };
        let signals: TaskInboxSignals = match serde_json::from_str(&sig_raw) {
            Ok(s) => s,
            Err(e) => return err_json(&format!("invalid signals json: {e}")),
        };
        let section = task_inbox_section(&task, signals, now_ms);
        serde_json::json!({ "ok": true, "section": section }).to_string()
    })
    .unwrap_or_else(|_| err_json("panic in mateone_eval_inbox_section_json"));
    into_c_string(out)
}

/// # Safety
/// `manifest_json` must be a valid NUL-terminated UTF-8 JSON string.
#[no_mangle]
pub unsafe extern "C" fn mateone_validate_ghost_manifest_json(
    manifest_json: *const c_char,
) -> *mut c_char {
    let raw = unsafe { opt_cstr(manifest_json) }.unwrap_or_default();
    let out = catch_unwind(move || {
        let manifest: GhostManifest = match serde_json::from_str(&raw) {
            Ok(m) => m,
            Err(e) => return err_json(&format!("invalid manifest json: {e}")),
        };
        match validate_ghost_manifest(&manifest) {
            Ok(()) => serde_json::json!({ "ok": true, "errors": [] }).to_string(),
            Err(errors) => serde_json::json!({ "ok": false, "errors": errors }).to_string(),
        }
    })
    .unwrap_or_else(|_| err_json("panic in mateone_validate_ghost_manifest_json"));
    into_c_string(out)
}

/// # Safety
/// `query` and `candidate` must be valid NUL-terminated UTF-8 strings.
#[no_mangle]
pub unsafe extern "C" fn mateone_fuzzy_score_path(
    query: *const c_char,
    candidate: *const c_char,
) -> i32 {
    let q = unsafe { opt_cstr(query) }.unwrap_or_default();
    let c = unsafe { opt_cstr(candidate) }.unwrap_or_default();
    catch_unwind(move || fuzzy_score_path(&q, &c).unwrap_or(-1)).unwrap_or(-1)
}

/// # Safety
/// `raw` must be a valid NUL-terminated UTF-8 string.
#[no_mangle]
pub unsafe extern "C" fn mateone_compact_tool_result_json(
    raw: *const c_char,
    max_bytes: usize,
) -> *mut c_char {
    let text = unsafe { opt_cstr(raw) }.unwrap_or_default();
    let out = catch_unwind(move || {
        let cap = if max_bytes == 0 { 8192 } else { max_bytes };
        let res = compact_tool_result(&text, cap);
        serde_json::json!({
            "ok": true,
            "content": res.content,
            "marker": res.marker,
        })
        .to_string()
    })
    .unwrap_or_else(|_| err_json("panic in mateone_compact_tool_result_json"));
    into_c_string(out)
}

/// # Safety
/// `ptr` must have been allocated by a `mateone_*` FFI function or be null.
#[no_mangle]
pub unsafe extern "C" fn mateone_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        // SAFETY: `ptr` came from `CString::into_raw` and has not been freed yet.
        drop(unsafe { CString::from_raw(ptr) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    unsafe fn take_and_free(ptr: *mut c_char) -> String {
        assert!(!ptr.is_null());
        let s = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
        unsafe { mateone_free_string(ptr) };
        s
    }

    #[test]
    fn ffi_roundtrip_platform_theme_translate_and_inbox() {
        let ver = unsafe { take_and_free(mateone_version()) };
        assert_eq!(ver, "0.3.1-SNAPSHOT");

        let plat = unsafe { take_and_free(mateone_platform_info_json()) };
        assert!(plat.contains("\"kind\""));

        let mode = CString::new("dark").unwrap();
        let theme = unsafe {
            take_and_free(mateone_resolve_theme_json(
                std::ptr::null(),
                mode.as_ptr(),
                std::ptr::null(),
            ))
        };
        assert!(theme.contains("\"appearance\":\"dark\""));

        let loc = CString::new("en").unwrap();
        let key = CString::new("auth.welcome").unwrap();
        let params = CString::new("{\"name\":\"Mate\"}").unwrap();
        let translated =
            unsafe { take_and_free(mateone_translate_json(loc.as_ptr(), key.as_ptr(), params.as_ptr())) };
        assert!(translated.contains("Welcome back, Mate"));

        let task = CString::new("{\"status\":\"archived\"}").unwrap();
        let sig = CString::new("{}").unwrap();
        let sec = unsafe {
            take_and_free(mateone_eval_inbox_section_json(
                task.as_ptr(),
                sig.as_ptr(),
                0,
            ))
        };
        assert!(sec.contains("\"section\":\"archived\""));

        let q = CString::new("mnrs").unwrap();
        let cand = CString::new("src/main.rs").unwrap();
        let score = unsafe { mateone_fuzzy_score_path(q.as_ptr(), cand.as_ptr()) };
        assert!(score > 0);

        let big_payload = CString::new(format!("{{\"ok\":false,\"errorCode\":\"TIMEOUT\",\"data\":\"{}\"}}", "x".repeat(400))).unwrap();
        let compacted = unsafe { take_and_free(mateone_compact_tool_result_json(big_payload.as_ptr(), 128)) };
        assert!(compacted.contains("tool_result_compacted"));

        unsafe { mateone_free_string(std::ptr::null_mut()) };
    }
}
