use mateone_collections::FxHashMap;
use mateone_core::i18n::{I18nCatalog, Locale};
use mateone_core::platform::SystemAppearance;
use mateone_core::protocol::device_link::Envelope;
use mateone_core::protocol::inbox::{task_inbox_section, TaskInboxSignals, TaskInboxState};
use mateone_core::protocol::plugin::{validate_ghost_manifest, GhostManifest};
use mateone_core::theme::{resolve_theme, to_css_variables, ThemeMode};

pub fn wasm_resolve_theme(theme_id: Option<&str>, mode: &str, system_appearance: &str) -> String {
    let parsed_mode = match mode {
        "light" => ThemeMode::Light,
        "system" => ThemeMode::System,
        _ => ThemeMode::Dark,
    };
    let parsed_sys = match system_appearance {
        "light" => SystemAppearance::Light,
        "high-contrast-dark" => SystemAppearance::HighContrastDark,
        "high-contrast-light" => SystemAppearance::HighContrastLight,
        _ => SystemAppearance::Dark,
    };
    let resolved = resolve_theme(theme_id, parsed_mode, parsed_sys);
    serde_json::to_string(&resolved).unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}"))
}

pub fn wasm_theme_css(theme_id: Option<&str>, mode: &str, system_appearance: &str) -> String {
    let parsed_mode = match mode {
        "light" => ThemeMode::Light,
        "system" => ThemeMode::System,
        _ => ThemeMode::Dark,
    };
    let parsed_sys = match system_appearance {
        "light" => SystemAppearance::Light,
        _ => SystemAppearance::Dark,
    };
    let resolved = resolve_theme(theme_id, parsed_mode, parsed_sys);
    to_css_variables(&resolved)
}

pub fn wasm_translate(locale: &str, key: &str, params_json: Option<&str>) -> String {
    let loc = Locale::from_code(locale);
    let catalog = I18nCatalog::new();
    let params_map: FxHashMap<String, String> = params_json
        .filter(|s| !s.trim().is_empty())
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();
    let pairs: Vec<(&str, &str)> = params_map
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    catalog.translate(loc, key, &pairs)
}

pub fn wasm_eval_inbox_section(task_json: &str, signals_json: &str, now_ms: i64) -> String {
    let Ok(task) = serde_json::from_str::<TaskInboxState>(task_json) else {
        return "{\"ok\":false,\"error\":\"invalid task json\"}".to_string();
    };
    let Ok(signals) = serde_json::from_str::<TaskInboxSignals>(signals_json) else {
        return "{\"ok\":false,\"error\":\"invalid signals json\"}".to_string();
    };
    let section = task_inbox_section(&task, signals, now_ms);
    serde_json::json!({ "ok": true, "section": section }).to_string()
}

pub fn wasm_validate_ghost_manifest(manifest_json: &str) -> String {
    let Ok(manifest) = serde_json::from_str::<GhostManifest>(manifest_json) else {
        return "{\"ok\":false,\"errors\":[\"invalid manifest json\"]}".to_string();
    };
    match validate_ghost_manifest(&manifest) {
        Ok(()) => "{\"ok\":true,\"errors\":[]}".to_string(),
        Err(errors) => serde_json::json!({ "ok": false, "errors": errors }).to_string(),
    }
}

pub fn wasm_parse_device_link_envelope(json: &str) -> String {
    match serde_json::from_str::<Envelope>(json) {
        Ok(env) => match env.validate_version() {
            Ok(()) => serde_json::json!({ "ok": true, "envelope": env }).to_string(),
            Err(code) => serde_json::json!({ "ok": false, "code": code }).to_string(),
        },
        Err(e) => serde_json::json!({ "ok": false, "error": e.to_string() }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasm_facade_works_for_themes_i18n_and_envelopes() {
        let css = wasm_theme_css(Some("mateone-dark"), "dark", "dark");
        assert!(css.contains("--mo-bg-canvas"));
        assert_eq!(wasm_translate("en", "theme.dark_mode", None), "Dark Mode");
        assert_eq!(wasm_translate("zh-CN", "theme.dark_mode", None), "暗黑模式");
        let parsed = wasm_parse_device_link_envelope("{\"v\":1,\"kind\":\"ping\"}");
        assert!(parsed.contains("\"ok\":true"));
    }
}
