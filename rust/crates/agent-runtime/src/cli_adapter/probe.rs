use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use mateone_collections::Mutex;
use serde_json::Value;
use tokio::process::Command;

use super::types::{
    check_install_writable, classify_install_source, CliCapabilities, CliPeerDescriptor,
};

pub(super) fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn candidate_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_var) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path_var));
    }
    if let Some(home) = home_dir() {
        for rel in [
            ".kimi-code/bin",
            ".dsh/bin",
            ".deepseek/bin",
            ".local/bin",
            ".opencode/bin",
            ".qoder/bin",
            ".qoder-cn/bin",
            ".qwen/bin",
            ".codebuddy/bin",
            ".workbuddy/bin",
            ".taiyi/bin",
            ".iflow/bin",
            ".trae/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    for sys_dir in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/Applications/太一工作.app/Contents/Resources/cli",
        "/Applications/WorkBuddy.app/Contents/Resources/app/bin",
        "/Applications/WorkBuddy.app/Contents/MacOS",
        "/Applications/CodeBuddy.app/Contents/Resources/app/bin",
        "/Applications/QwenWorkCN.app/Contents/Resources/bin",
    ] {
        dirs.push(PathBuf::from(sys_dir));
    }
    dirs
}

pub(crate) fn find_binary_candidates(binaries: &[&str]) -> Option<String> {
    let dirs = candidate_search_dirs();
    for bin in binaries {
        for dir in &dirs {
            let candidate = dir.join(bin);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().into_owned());
            }
            #[cfg(target_os = "windows")]
            {
                let exe = dir.join(format!("{bin}.exe"));
                if exe.is_file() {
                    return Some(exe.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}

async fn probe_claude_login() -> (bool, Option<String>) {
    let mut cmd = Command::new("claude");
    cmd.args(["auth", "status", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_millis(1200), cmd.output()).await {
        if out.status.success() {
            let raw = String::from_utf8_lossy(&out.stdout);
            if let Ok(val) = serde_json::from_str::<Value>(raw.trim()) {
                let logged_in = val.get("loggedIn").and_then(Value::as_bool).unwrap_or(false);
                if logged_in {
                    let plan = val
                        .get("subscriptionType")
                        .or_else(|| val.get("authMethod"))
                        .and_then(Value::as_str)
                        .unwrap_or("oauth");
                    let email = val.get("email").and_then(Value::as_str);
                    let summary = match email {
                        Some(em) if !em.is_empty() => format!("{em} ({plan})"),
                        _ => plan.to_string(),
                    };
                    return (true, Some(summary));
                }
                return (false, Some("not_logged_in".to_string()));
            }
        }
    }

    if let Some(home) = home_dir() {
        let claude_dir = home.join(".claude");
        if claude_dir.join(".credentials.json").is_file() || claude_dir.join("settings.json").is_file() {
            return (true, Some("local ~/.claude profile".to_string()));
        }
    }
    if std::env::var("ANTHROPIC_API_KEY").is_ok_and(|v| !v.trim().is_empty()) {
        return (true, Some("ANTHROPIC_API_KEY env".to_string()));
    }
    (false, None)
}

fn probe_codex_login() -> (bool, Option<String>) {
    if let Some(home) = home_dir() {
        let auth_file = home.join(".codex").join("auth.json");
        if auth_file.is_file() {
            return (true, Some("~/.codex/auth.json".to_string()));
        }
    }
    if std::env::var("OPENAI_API_KEY").is_ok_and(|v| !v.trim().is_empty()) {
        return (true, Some("OPENAI_API_KEY env".to_string()));
    }
    (false, None)
}

fn has_nonempty_env<'a>(keys: &[&'a str]) -> Option<&'a str> {
    for k in keys {
        if std::env::var(k).is_ok_and(|v| !v.trim().is_empty()) {
            return Some(*k);
        }
    }
    None
}

pub(super) fn probe_gemini_login_in_dir<F>(
    gemini_dir: Option<&Path>,
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    let non_empty_env = |key: &str| env_lookup(key).filter(|v| !v.trim().is_empty());
    for k in ["GEMINI_API_KEY", "GOOGLE_API_KEY"] {
        if non_empty_env(k).is_some() {
            return (true, Some(format!("{k} env")));
        }
    }

    let Some(dir) = gemini_dir else {
        return (false, None);
    };

    let has_oauth_token = || -> bool {
        let creds_path = dir.join("oauth_creds.json");
        let Ok(raw) = std::fs::read_to_string(&creds_path) else {
            return false;
        };
        serde_json::from_str::<Value>(&raw).ok().is_some_and(|v| {
            ["access_token", "refresh_token"]
                .iter()
                .any(|k| v.get(*k).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()))
        })
    };

    if has_oauth_token() {
        return (true, Some("~/.gemini/oauth_creds.json".to_string()));
    }

    let settings_path = dir.join("settings.json");
    if let Ok(raw) = std::fs::read_to_string(&settings_path) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            let auth_obj = val.get("security").and_then(|s| s.get("auth"));
            let selected = val
                .get("selectedAuthType")
                .or_else(|| auth_obj.and_then(|a| a.get("selectedType")))
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or("");
            let settings_api_key = val
                .get("apiKey")
                .or_else(|| auth_obj.and_then(|a| a.get("apiKey")))
                .and_then(Value::as_str)
                .is_some_and(|s| !s.trim().is_empty());

            match selected {
                "gemini-api-key" | "api-key" => {
                    if settings_api_key || non_empty_env("GEMINI_API_KEY").is_some() {
                        return (true, Some("~/.gemini/settings.json".to_string()));
                    }
                }
                "oauth-personal" | "login-with-google" => {
                    if has_oauth_token() {
                        return (true, Some("~/.gemini/oauth_creds.json".to_string()));
                    }
                }
                "vertex-ai" | "cloud-shell" | "compute-default-credentials"
                    if non_empty_env("GOOGLE_CLOUD_PROJECT").is_some()
                        || non_empty_env("GOOGLE_APPLICATION_CREDENTIALS").is_some() =>
                {
                    return (true, Some("~/.gemini/settings.json (vertex)".to_string()));
                }
                "vertex-ai" | "cloud-shell" | "compute-default-credentials" => {}
                _ => {}
            }
        }
    }

    (false, None)
}

fn probe_gemini_login() -> (bool, Option<String>) {
    let dir = home_dir().map(|h| h.join(".gemini"));
    probe_gemini_login_in_dir(dir.as_deref(), |k| std::env::var(k).ok())
}

pub(super) fn probe_cursor_login_in_dir<F>(
    cursor_dir: Option<&Path>,
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    for k in ["CURSOR_API_KEY", "CURSOR_AUTH_TOKEN"] {
        if env_lookup(k).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{k} env")));
        }
    }

    let Some(dir) = cursor_dir else {
        return (false, None);
    };

    for fname in ["auth.json", "cli-auth.json"] {
        let p = dir.join(fname);
        if let Ok(raw) = std::fs::read_to_string(&p) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let has_token = ["accessToken", "access_token", "token", "apiKey", "api_key"]
                    .iter()
                    .any(|k| {
                        val.get(*k)
                            .and_then(Value::as_str)
                            .is_some_and(|s| !s.trim().is_empty())
                    });
                if has_token {
                    return (true, Some(format!("~/.cursor/{fname}")));
                }
            }
        }
    }

    (false, None)
}

fn probe_cursor_login() -> (bool, Option<String>) {
    let dir = home_dir().map(|h| h.join(".cursor"));
    probe_cursor_login_in_dir(dir.as_deref(), |k| std::env::var(k).ok())
}

fn resolve_kimi_code_home() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("KIMI_CODE_HOME") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    home_dir().map(|h| h.join(".kimi-code"))
}

fn unquote_toml_value(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        trimmed[1..trimmed.len() - 1].to_string()
    } else {
        trimmed.to_string()
    }
}

/// Parses a kimi-code `config.toml` to extract `(default_model, ordered_model_keys, has_provider_api_key)`.
fn parse_kimi_config_toml(content: &str) -> (Option<String>, Vec<String>, bool) {
    let mut default_model: Option<String> = None;
    let mut models: Vec<String> = Vec::new();
    let mut has_provider_api_key = false;
    let mut in_top_level = true;
    let mut in_provider_section = false;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            in_top_level = false;
            let section = line[1..line.len() - 1].trim();
            in_provider_section = section.starts_with("providers.");
            if let Some(rest) = section.strip_prefix("models.") {
                let model_key = unquote_toml_value(rest);
                if !model_key.is_empty() && !models.contains(&model_key) {
                    models.push(model_key);
                }
            }
            continue;
        }
        let Some((lhs, rhs)) = line.split_once('=') else {
            continue;
        };
        let key = lhs.trim();
        let val = unquote_toml_value(rhs);
        if in_top_level && key == "default_model" && !val.is_empty() {
            default_model = Some(val);
        } else if in_provider_section && key == "api_key" && !val.trim().is_empty() {
            has_provider_api_key = true;
        }
    }

    let mut ordered = Vec::new();
    if let Some(ref dm) = default_model {
        ordered.push(dm.clone());
    }
    for m in models {
        if !ordered.contains(&m) {
            ordered.push(m);
        }
    }

    (default_model, ordered, has_provider_api_key)
}

/// Parses `~/.codex/config.toml` to extract the configured model, honoring top-level `profile` override.
pub(super) fn parse_codex_config_model(content: &str) -> Option<String> {
    let mut top_level_model: Option<String> = None;
    let mut active_profile: Option<String> = None;
    let mut profile_models: Vec<(String, String)> = Vec::new();
    let mut current_section: Option<String> = None;

    for raw_line in content.lines() {
        let stripped = raw_line.split('#').next().unwrap_or("").trim();
        if stripped.is_empty() {
            continue;
        }
        if stripped.starts_with('[') && stripped.ends_with(']') {
            let section = stripped[1..stripped.len() - 1].trim();
            current_section = Some(section.to_string());
            continue;
        }
        let Some((lhs, rhs)) = stripped.split_once('=') else {
            continue;
        };
        let key = lhs.trim();
        let val = unquote_toml_value(rhs);
        if val.is_empty() {
            continue;
        }
        match current_section.as_deref() {
            None => {
                if key == "model" {
                    top_level_model = Some(val);
                } else if key == "profile" {
                    active_profile = Some(val);
                }
            }
            Some(sec) => {
                if key == "model" {
                    if let Some(pname) = sec.strip_prefix("profiles.") {
                        let clean_name = unquote_toml_value(pname);
                        if !clean_name.is_empty() {
                            profile_models.push((clean_name, val));
                        }
                    }
                }
            }
        }
    }

    if let Some(ref prof) = active_profile {
        if let Some((_, m)) = profile_models.iter().find(|(p, _)| p == prof) {
            return Some(m.clone());
        }
    }
    top_level_model
}

fn read_json_model_field(path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    let val = serde_json::from_str::<Value>(&raw).ok()?;
    for pointer in [
        "/model/name",
        "/model",
        "/default_model",
        "/defaultModel",
    ] {
        if let Some(s) = val.pointer(pointer).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn env_nonempty(keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Ok(v) = std::env::var(key) {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

/// Fast local configuration inspection to detect the active model configured for a CLI peer.
pub(crate) fn probe_cli_configured_model(kind: &str) -> Option<String> {
    let canonical = super::command::normalize_harness_kind(kind);
    let home = home_dir();
    match canonical {
        "codex" => {
            let codex_dir = std::env::var("CODEX_HOME")
                .ok()
                .map(|s| PathBuf::from(s.trim()))
                .filter(|p| !p.as_os_str().is_empty())
                .or_else(|| home.as_ref().map(|h| h.join(".codex")));
            let cfg_path = codex_dir?.join("config.toml");
            let raw = std::fs::read_to_string(cfg_path).ok()?;
            parse_codex_config_model(&raw)
        }
        "kimi-code" => read_kimi_configured_models().into_iter().next(),
        "claude-code" => {
            if let Some(m) = env_nonempty(&["ANTHROPIC_MODEL"]) {
                return Some(m);
            }
            let dir = home?.join(".claude");
            read_json_model_field(&dir.join("settings.local.json"))
                .or_else(|| read_json_model_field(&dir.join("settings.json")))
        }
        "gemini-cli" => {
            if let Some(m) = env_nonempty(&["GEMINI_MODEL"]) {
                return Some(m);
            }
            let dir = home?.join(".gemini");
            read_json_model_field(&dir.join("settings.json"))
        }
        "deepseek-harness" => {
            if let Some(m) = env_nonempty(&["DEEPSEEK_MODEL"]) {
                return Some(m);
            }
            let dir = home?.join(".deepseek");
            read_json_model_field(&dir.join("config.json"))
                .or_else(|| read_json_model_field(&dir.join("settings.json")))
        }
        "opencode" => {
            let h = home?;
            read_json_model_field(&h.join(".config").join("opencode").join("opencode.json"))
                .or_else(|| read_json_model_field(&h.join(".opencode").join("config.json")))
        }
        "qwen-code" | "qoder" | "codebuddy" | "workbuddy" | "iflow" | "trae" | "cursor-agent" => {
            if canonical == "workbuddy" {
                if let Some(m) = env_nonempty(&["WORKBUDDY_MODEL", "CODEBUDDY_MODEL"]) {
                    return Some(m);
                }
            } else if canonical == "codebuddy" {
                if let Some(m) = env_nonempty(&["CODEBUDDY_MODEL"]) {
                    return Some(m);
                }
            }
            let dirs: Vec<&str> = match canonical {
                "qwen-code" => vec![".qwen"],
                "qoder" => vec![".qoder", ".qoder-cn"],
                "codebuddy" => vec![".codebuddy", ".workbuddy"],
                "workbuddy" => vec![".workbuddy"],
                "iflow" => vec![".iflow"],
                "trae" => vec![".trae"],
                "cursor-agent" => vec![".cursor"],
                _ => return None,
            };
            let h = home?;
            for sub in dirs {
                let dir = h.join(sub);
                if let Some(m) = read_json_model_field(&dir.join("settings.json"))
                    .or_else(|| read_json_model_field(&dir.join("config.json")))
                {
                    return Some(m);
                }
            }
            None
        }
        _ => None,
    }
}

fn kimi_credential_json_has_token(content: &str) -> bool {
    let Ok(val) = serde_json::from_str::<Value>(content.trim()) else {
        return false;
    };
    let refresh_non_empty = val
        .get("refresh_token")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty());
    if refresh_non_empty {
        return true;
    }
    let access_non_empty = val
        .get("access_token")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty());
    if !access_non_empty {
        return false;
    }
    if let Some(exp_raw) = val.get("expires_at").and_then(Value::as_f64) {
        if exp_raw > 0.0 {
            let exp_secs = if exp_raw > 1e11 { exp_raw / 1000.0 } else { exp_raw };
            if let Ok(now) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
                if exp_secs <= now.as_secs_f64() {
                    return false;
                }
            }
        }
    }
    true
}

pub(super) fn probe_kimi_login_in_dir<F>(
    kimi_home: Option<&Path>,
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    if env_lookup("KIMI_MODEL_API_KEY").is_some_and(|v| !v.trim().is_empty()) {
        return (true, Some("KIMI_MODEL_API_KEY env".to_string()));
    }

    if let Some(kc) = kimi_home {
        let creds_dir = kc.join("credentials");
        if let Ok(entries) = std::fs::read_dir(&creds_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Ok(raw) = std::fs::read_to_string(&p) {
                        if kimi_credential_json_has_token(&raw) {
                            return (true, Some("~/.kimi-code/credentials".to_string()));
                        }
                    }
                }
            }
        }

        let oauth_dir = kc.join("oauth");
        if let Ok(entries) = std::fs::read_dir(&oauth_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() && meta.len() > 0 {
                        if let Ok(raw) = std::fs::read_to_string(&p) {
                            let trimmed = raw.trim();
                            let valid = if trimmed.starts_with('{') {
                                kimi_credential_json_has_token(trimmed)
                            } else {
                                !trimmed.is_empty()
                            };
                            if valid {
                                return (true, Some("~/.kimi-code/oauth".to_string()));
                            }
                        }
                    }
                }
            }
        }

        let cfg_path = kc.join("config.toml");
        if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
            let (_, _, has_api_key) = parse_kimi_config_toml(&raw);
            if has_api_key {
                return (true, Some("~/.kimi-code/config.toml".to_string()));
            }
        }
    }

    for key in ["KIMI_API_KEY", "MOONSHOT_API_KEY"] {
        if env_lookup(key).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{key} env")));
        }
    }

    (false, Some("not_logged_in: run `kimi login`".to_string()))
}

fn probe_kimi_login() -> (bool, Option<String>) {
    let home = resolve_kimi_code_home();
    probe_kimi_login_in_dir(home.as_deref(), |k| std::env::var(k).ok())
}

pub(super) fn read_kimi_configured_models_in_dir(kimi_home: Option<&Path>) -> Vec<String> {
    if let Some(kc) = kimi_home {
        let cfg_path = kc.join("config.toml");
        if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
            let (_, models, _) = parse_kimi_config_toml(&raw);
            if !models.is_empty() {
                return models;
            }
        }
    }
    vec![
        "kimi-code/k3".to_string(),
        "kimi-code/k3.1-pro".to_string(),
        "kimi-code/kimi-for-coding".to_string(),
    ]
}

pub(super) fn read_kimi_configured_models() -> Vec<String> {
    read_kimi_configured_models_in_dir(resolve_kimi_code_home().as_deref())
}

fn json_file_has_nonempty_keys(path: &Path, keys: &[&str]) -> bool {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    if keys.is_empty() {
        return val.as_object().is_some_and(|obj| !obj.is_empty());
    }
    keys.iter().any(|k| {
        val.get(*k)
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty())
    })
}

pub(super) fn probe_opencode_login_in_dir<F>(
    opencode_data_dir: Option<&Path>,
    opencode_config_dir: Option<&Path>,
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    for k in [
        "OPENCODE_API_KEY",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "GEMINI_API_KEY",
        "DEEPSEEK_API_KEY",
    ] {
        if env_lookup(k).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{k} env")));
        }
    }

    if let Some(dir) = opencode_data_dir {
        let auth_path = dir.join("auth.json");
        if let Ok(raw) = std::fs::read_to_string(&auth_path) {
            if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&raw) {
                let has_entry = map.values().any(|v| match v {
                    Value::Object(inner) => inner
                        .values()
                        .any(|fv| fv.as_str().is_some_and(|s| !s.trim().is_empty())),
                    Value::String(s) => !s.trim().is_empty(),
                    _ => false,
                });
                if has_entry {
                    return (true, Some("~/.local/share/opencode/auth.json".to_string()));
                }
            }
        }
    }

    if let Some(cfg_dir) = opencode_config_dir {
        for fname in ["opencode.json", "opencode.jsonc"] {
            let cfg = cfg_dir.join(fname);
            if let Ok(raw) = std::fs::read_to_string(&cfg) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if let Some(provs) = val.get("provider").and_then(Value::as_object) {
                        let has_key = provs.values().any(|p| {
                            p.pointer("/options/apiKey")
                                .and_then(Value::as_str)
                                .is_some_and(|s| !s.trim().is_empty())
                        });
                        if has_key {
                            return (true, Some(format!("~/.config/opencode/{fname}")));
                        }
                    }
                }
            }
        }
    }

    (
        false,
        Some("not_logged_in: run `opencode auth login`".to_string()),
    )
}

fn probe_opencode_login() -> (bool, Option<String>) {
    let data_dir = home_dir().map(|h| h.join(".local").join("share").join("opencode"));
    let cfg_dir = home_dir().map(|h| h.join(".config").join("opencode"));
    probe_opencode_login_in_dir(data_dir.as_deref(), cfg_dir.as_deref(), |k| {
        std::env::var(k).ok()
    })
}

fn probe_qoder_login_in_dir<F>(dirs: &[PathBuf], env_lookup: F) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    for k in ["QODER_PERSONAL_ACCESS_TOKEN", "QODER_API_KEY", "DASHSCOPE_API_KEY"] {
        if env_lookup(k).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{k} env")));
        }
    }
    for dir in dirs {
        for fname in ["auth.json", "credentials.json", "config.json", "session.json"] {
            let p = dir.join(fname);
            if json_file_has_nonempty_keys(
                &p,
                &[
                    "token",
                    "accessToken",
                    "access_token",
                    "personalAccessToken",
                    "apiKey",
                    "api_key",
                ],
            ) {
                return (true, Some(format!("{}", p.display())));
            }
        }
    }
    (false, None)
}

fn probe_qoder_login() -> (bool, Option<String>) {
    let dirs: Vec<PathBuf> = home_dir()
        .map(|h| vec![h.join(".qoder"), h.join(".qoder-cn")])
        .unwrap_or_default();
    probe_qoder_login_in_dir(&dirs, |k| std::env::var(k).ok())
}

fn probe_qwen_login_in_dir<F>(dirs: &[PathBuf], env_lookup: F) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    for k in ["DASHSCOPE_API_KEY", "QWEN_API_KEY", "OPENAI_API_KEY"] {
        if env_lookup(k).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{k} env")));
        }
    }
    for dir in dirs {
        if json_file_has_nonempty_keys(
            &dir.join("oauth_creds.json"),
            &["access_token", "refresh_token"],
        ) {
            return (true, Some("~/.qwen/oauth_creds.json".to_string()));
        }
        if json_file_has_nonempty_keys(&dir.join("settings.json"), &["apiKey", "api_key", "token"]) {
            return (true, Some("~/.qwen/settings.json".to_string()));
        }
    }
    (false, None)
}

fn probe_qwen_login() -> (bool, Option<String>) {
    let dirs: Vec<PathBuf> = home_dir()
        .map(|h| vec![h.join(".qwen"), h.join(".qwenworkcn")])
        .unwrap_or_default();
    probe_qwen_login_in_dir(&dirs, |k| std::env::var(k).ok())
}

fn probe_json_token_or_env_login(
    dotdirs: &[&str],
    token_files: &[&str],
    env_keys: &[&str],
) -> (bool, Option<String>) {
    if let Some(k) = has_nonempty_env(env_keys) {
        return (true, Some(format!("{k} env")));
    }
    if let Some(home) = home_dir() {
        for d in dotdirs {
            let base = home.join(d);
            if !base.is_dir() {
                continue;
            }
            for fname in token_files {
                let p = base.join(fname);
                if json_file_has_nonempty_keys(
                    &p,
                    &[
                        "access_token",
                        "accessToken",
                        "token",
                        "apiKey",
                        "api_key",
                        "refresh_token",
                    ],
                ) {
                    return (true, Some(format!("~/{d}/{fname}")));
                }
            }
        }
    }
    (false, None)
}

pub(super) fn probe_taiyi_login_in_dir<F>(
    taiyi_dir: Option<&Path>,
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    if env_lookup("TAIYI_TOKEN").is_some_and(|v| !v.trim().is_empty()) {
        return (true, Some("TAIYI_TOKEN env".to_string()));
    }
    if let Some(dir) = taiyi_dir {
        let desktop_json = dir.join("desktop.json");
        if let Ok(raw) = std::fs::read_to_string(&desktop_json) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let port = val.get("port").and_then(Value::as_u64);
                let version = val.get("version").and_then(Value::as_str).unwrap_or("");
                if let Some(p) = port {
                    let label = if !version.is_empty() {
                        format!("~/.taiyi/desktop.json (v{version} :{p})")
                    } else {
                        format!("~/.taiyi/desktop.json (:{p})")
                    };
                    return (true, Some(label));
                }
            }
        }
    }
    (false, None)
}

async fn probe_taiyi_login(resolved_bin: Option<&str>) -> (bool, Option<String>) {
    if let Some(bin) = resolved_bin {
        let mut cmd = Command::new(bin);
        cmd.args(["status", "--json"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_millis(1200), cmd.output()).await {
            if out.status.success() {
                let raw = String::from_utf8_lossy(&out.stdout);
                if let Ok(val) = serde_json::from_str::<Value>(raw.trim()) {
                    if val.get("reachable").and_then(Value::as_bool) == Some(true) {
                        let ver = val
                            .pointer("/server/version")
                            .or_else(|| val.pointer("/desktop/version"))
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        let tools_count = val
                            .get("tools")
                            .and_then(Value::as_array)
                            .map_or(0, Vec::len);
                        let summary = match (ver.is_empty(), tools_count > 0) {
                            (false, true) => format!("taiyi-desktop {ver} · {tools_count} MCP tools"),
                            (false, false) => format!("taiyi-desktop {ver}"),
                            (true, true) => format!("taiyi-desktop online · {tools_count} MCP tools"),
                            (true, false) => "taiyi-desktop online".to_string(),
                        };
                        return (true, Some(summary));
                    }
                }
            }
        }
    }
    let dir = home_dir().map(|h| h.join(".taiyi"));
    probe_taiyi_login_in_dir(dir.as_deref(), |k| std::env::var(k).ok())
}

pub(super) fn probe_workbuddy_login_in_dir<F>(
    dirs: &[PathBuf],
    env_lookup: F,
) -> (bool, Option<String>)
where
    F: Fn(&str) -> Option<String>,
{
    for k in ["WORKBUDDY_API_KEY", "CODEBUDDY_API_KEY", "TENCENT_API_KEY"] {
        if env_lookup(k).is_some_and(|v| !v.trim().is_empty()) {
            return (true, Some(format!("{k} env")));
        }
    }
    for dir in dirs {
        for fname in ["auth.json", "credentials.json", "settings.json"] {
            let p = dir.join(fname);
            if json_file_has_nonempty_keys(
                &p,
                &[
                    "access_token",
                    "accessToken",
                    "token",
                    "apiKey",
                    "api_key",
                    "refresh_token",
                ],
            ) {
                return (true, Some(format!("{}", p.display())));
            }
        }
        let settings_path = dir.join("settings.json");
        if let Ok(raw) = std::fs::read_to_string(&settings_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let has_profile = val
                    .get("enabledPlugins")
                    .and_then(Value::as_object)
                    .is_some_and(|m| !m.is_empty())
                    || val
                        .get("model")
                        .and_then(Value::as_str)
                        .is_some_and(|s| !s.trim().is_empty());
                if has_profile {
                    return (true, Some("~/.workbuddy/settings.json".to_string()));
                }
            }
        }
    }
    (false, None)
}

fn probe_workbuddy_login() -> (bool, Option<String>) {
    let dirs: Vec<PathBuf> = home_dir()
        .map(|h| {
            vec![
                h.join(".workbuddy"),
                h.join("Library")
                    .join("Application Support")
                    .join("WorkBuddy")
                    .join("User"),
            ]
        })
        .unwrap_or_default();
    probe_workbuddy_login_in_dir(&dirs, |k| std::env::var(k).ok())
}

async fn probe_cli_version(binary: &str) -> (bool, Option<String>) {
    let mut cmd = Command::new(binary);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    match tokio::time::timeout(Duration::from_millis(2500), cmd.output()).await {
        Ok(Ok(out)) if out.status.success() => {
            let stdout_str = String::from_utf8_lossy(&out.stdout);
            let stderr_str = String::from_utf8_lossy(&out.stderr);
            let combined = if !stdout_str.trim().is_empty() {
                stdout_str
            } else {
                stderr_str
            };
            let version = combined
                .lines()
                .next()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            (true, version)
        }
        _ => (false, None),
    }
}

struct PeerProbeSpec<'a> {
    kind: &'a str,
    binaries: &'a [&'a str],
    display_name: &'a str,
    region: &'a str,
    vendor: &'a str,
    brand_key: &'a str,
    login_command: Option<&'a str>,
    protocol: &'a str,
    install_hint: Option<&'a str>,
    default_models: &'a [&'a str],
    capabilities: CliCapabilities,
}

async fn probe_single_peer(spec: PeerProbeSpec<'_>) -> CliPeerDescriptor {
    let resolved_path = find_binary_candidates(spec.binaries);
    let primary_binary = spec.binaries.first().copied().unwrap_or(spec.kind);
    let (available, version) = if let Some(ref full_path) = resolved_path {
        let (ok, ver) = probe_cli_version(full_path).await;
        if ok {
            (true, ver)
        } else {
            (true, Some("installed".to_string()))
        }
    } else {
        (false, None)
    };

    let (logged_in, auth_summary) = if available {
        match spec.kind {
            "claude-code" => probe_claude_login().await,
            "codex" => probe_codex_login(),
            "gemini-cli" => probe_gemini_login(),
            "kimi-code" => probe_kimi_login(),
            "deepseek-harness" => probe_json_token_or_env_login(
                &[".dsh", ".deepseek", ".config/dsh"],
                &["config.json", "auth.json", "credentials.json"],
                &["DEEPSEEK_API_KEY"],
            ),
            "qoder" => probe_qoder_login(),
            "qwen-code" => probe_qwen_login(),
            "codebuddy" => probe_json_token_or_env_login(
                &[".codebuddy", ".workbuddy"],
                &["auth.json", "credentials.json", "settings.json"],
                &["CODEBUDDY_API_KEY", "TENCENT_API_KEY"],
            ),
            "workbuddy" => probe_workbuddy_login(),
            "taiyi" => probe_taiyi_login(resolved_path.as_deref()).await,
            "iflow" => probe_json_token_or_env_login(
                &[".iflow"],
                &["auth.json", "settings.json"],
                &["IFLOW_API_KEY", "DASHSCOPE_API_KEY"],
            ),
            "trae" => probe_json_token_or_env_login(
                &[".trae"],
                &["auth.json", "credentials.json"],
                &["TRAE_API_KEY", "ARK_API_KEY"],
            ),
            "cursor-agent" => probe_cursor_login(),
            "opencode" => probe_opencode_login(),
            "pi" => probe_json_token_or_env_login(
                &[".pi"],
                &["agent/auth.json", "auth.json"],
                &["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"],
            ),
            _ => (false, None),
        }
    } else {
        (false, None)
    };

    let detected_model = if available {
        probe_cli_configured_model(spec.kind)
    } else {
        None
    };

    let mut default_models = if spec.kind == "kimi-code" {
        read_kimi_configured_models()
    } else {
        spec.default_models.iter().map(|s| (*s).to_string()).collect()
    };
    if let Some(ref dm) = detected_model {
        if !default_models.iter().any(|m| m.eq_ignore_ascii_case(dm)) {
            default_models.insert(0, dm.clone());
        }
    }

    let install_source = resolved_path.as_deref().map(classify_install_source);
    let writable = resolved_path.as_deref().map(check_install_writable);

    CliPeerDescriptor {
        kind: spec.kind.to_string(),
        binary: primary_binary.to_string(),
        display_name: spec.display_name.to_string(),
        region: spec.region.to_string(),
        vendor: spec.vendor.to_string(),
        brand_key: spec.brand_key.to_string(),
        available,
        version,
        resolved_path,
        logged_in,
        auth_summary,
        login_command: spec.login_command.map(ToString::to_string),
        protocol: spec.protocol.to_string(),
        install_hint: spec.install_hint.map(ToString::to_string),
        install_source,
        writable,
        default_models,
        detected_model,
        capabilities: spec.capabilities,
    }
}

fn default_stream_caps(resume: bool, plan_mode: bool, effort: bool) -> CliCapabilities {
    let mut permission_modes = vec!["default".to_string()];
    if plan_mode {
        permission_modes.push("plan".to_string());
    }
    permission_modes.push("acceptEdits".to_string());
    permission_modes.push("bypassPermissions".to_string());
    CliCapabilities {
        streaming: true,
        tools: true,
        resume,
        worktrees: true,
        plan_mode,
        effort,
        custom_base_url: true,
        cancel: true,
        permission_modes,
    }
}

type HarnessCacheSlot = Option<(Instant, Vec<CliPeerDescriptor>)>;
const CLI_HARNESS_CACHE_TTL: Duration = Duration::from_secs(30);
static CLI_HARNESS_CACHE: OnceLock<Mutex<HarnessCacheSlot>> = OnceLock::new();

pub async fn inspect_local_cli_harnesses() -> Vec<CliPeerDescriptor> {
    let cache = CLI_HARNESS_CACHE.get_or_init(|| Mutex::new(None));
    {
        let guard = cache.lock();
        if let Some((captured_at, ref cached)) = *guard {
            if captured_at.elapsed() < CLI_HARNESS_CACHE_TTL {
                return cached.clone();
            }
        }
    }

    let claude_caps = default_stream_caps(true, true, true);
    let codex_caps = default_stream_caps(true, true, true);
    let kimi_caps = default_stream_caps(true, true, true);
    let qoder_caps = default_stream_caps(true, true, false);
    let qwen_caps = default_stream_caps(true, true, false);
    let codebuddy_caps = default_stream_caps(true, true, false);
    let workbuddy_caps = default_stream_caps(true, true, false);
    let taiyi_caps = default_stream_caps(true, true, false);
    let cursor_caps = default_stream_caps(true, true, false);
    let gemini_caps = default_stream_caps(true, true, false);
    let opencode_caps = default_stream_caps(true, true, false);
    let iflow_caps = default_stream_caps(true, false, false);
    let deepseek_caps = CliCapabilities {
        streaming: true,
        tools: true,
        resume: true,
        worktrees: true,
        plan_mode: true,
        effort: true,
        custom_base_url: true,
        cancel: true,
        permission_modes: vec![
            "default".into(),
            "plan".into(),
            "acceptEdits".into(),
            "bypassPermissions".into(),
        ],
    };
    let simple_caps = CliCapabilities {
        streaming: true,
        tools: true,
        resume: false,
        worktrees: true,
        plan_mode: false,
        effort: false,
        custom_base_url: true,
        cancel: true,
        permission_modes: vec!["default".into()],
    };
    let pi_caps = CliCapabilities {
        resume: true,
        ..simple_caps.clone()
    };

    let (
        kimi,
        deepseek,
        qoder,
        qwen,
        codebuddy,
        workbuddy,
        taiyi,
        iflow,
        trae,
        claude,
        codex,
        gemini,
        cursor,
        opencode,
        pi,
    ) = tokio::join!(
        probe_single_peer(PeerProbeSpec {
            kind: "kimi-code",
            binaries: &["kimi"],
            display_name: "Kimi Code CLI",
            region: "domestic",
            vendor: "Moonshot AI",
            brand_key: "moonshot",
            login_command: Some("kimi login"),
            protocol: "acp-stdio",
            install_hint: Some("curl -fsSL https://code.kimi.com/install.sh | bash"),
            default_models: &["kimi-code/k3", "kimi-code/k3.1-pro", "kimi-code/kimi-for-coding"],
            capabilities: kimi_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "deepseek-harness",
            binaries: &["dsh", "deepseek-harness"],
            display_name: "DeepSeek Harness (dsh)",
            region: "domestic",
            vendor: "DeepSeek",
            brand_key: "deepseek",
            login_command: Some("export DEEPSEEK_API_KEY=<key> && dsh web"),
            protocol: "acp-stdio / headless",
            install_hint: Some("npm i -g @deepseek-ai/dsh"),
            default_models: &[
                "deepseek-chat",
                "deepseek-reasoner",
                "deepseek-v4-flash",
                "deepseek-v4-pro",
            ],
            capabilities: deepseek_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "qoder",
            binaries: &["qodercli", "qoderclicn", "qoder"],
            display_name: "Qoder CLI",
            region: "domestic",
            vendor: "Alibaba / Qoder",
            brand_key: "alibaba",
            login_command: Some("qodercli login"),
            protocol: "acp-stdio / stream-json",
            install_hint: Some("npm i -g @qoder-ai/qodercli"),
            default_models: &["auto", "qwen3-coder-plus", "qwen3.5-plus"],
            capabilities: qoder_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "qwen-code",
            binaries: &["qwen"],
            display_name: "Qwen Code CLI",
            region: "domestic",
            vendor: "Alibaba / Qwen",
            brand_key: "alibaba",
            login_command: Some("qwen"),
            protocol: "acp-stdio / stream-json",
            install_hint: Some("npm i -g @qwen-code/qwen-code"),
            default_models: &["qwen3-coder-plus", "qwen3-coder-flash", "qwen3.5-plus"],
            capabilities: qwen_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "codebuddy",
            binaries: &["codebuddy", "codebuddy-code", "cbc"],
            display_name: "CodeBuddy CLI",
            region: "domestic",
            vendor: "Tencent",
            brand_key: "tencentcloud",
            login_command: Some("codebuddy"),
            protocol: "acp-stdio / stream-json",
            install_hint: Some("npm i -g @tencent-ai/codebuddy-code"),
            default_models: &["hunyuan-turbos", "deepseek-v4-flash", "claude-sonnet-5-5", "glm-5"],
            capabilities: codebuddy_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "workbuddy",
            binaries: &["workbuddy", "workbuddy-cli", "workbuddy-acp"],
            display_name: "WorkBuddy (腾讯)",
            region: "domestic",
            vendor: "Tencent",
            brand_key: "tencentcloud",
            login_command: Some("workbuddy"),
            protocol: "acp-stdio / stream-json",
            install_hint: Some("curl -fsSL https://www.codebuddy.cn/cli/install.sh | bash"),
            default_models: &["hunyuan-turbos", "deepseek-v4-flash", "claude-sonnet-5-5", "glm-5"],
            capabilities: workbuddy_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "taiyi",
            binaries: &["taiyi"],
            display_name: "太一工作 CLI",
            region: "domestic",
            vendor: "Taiyi Work",
            brand_key: "taiyi",
            login_command: Some("taiyi doctor"),
            protocol: "exec-jsonl / mcp",
            install_hint: Some("打开「太一工作」桌面端自动安装 ~/.taiyi/bin/taiyi"),
            default_models: &["taiyi-agent", "auto"],
            capabilities: taiyi_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "iflow",
            binaries: &["iflow"],
            display_name: "iFlow CLI",
            region: "domestic",
            vendor: "Alibaba / iFlow",
            brand_key: "alibaba",
            login_command: Some("iflow"),
            protocol: "acp-stdio",
            install_hint: Some("npm i -g @iflow-ai/iflow-cli"),
            default_models: &["qwen3-coder-plus", "deepseek-r1"],
            capabilities: iflow_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "trae",
            binaries: &["trae"],
            display_name: "Trae CLI",
            region: "domestic",
            vendor: "ByteDance",
            brand_key: "volcengine",
            login_command: Some("trae"),
            protocol: "stdio",
            install_hint: Some("npm i -g @trae-ai/cli"),
            default_models: &["doubao-seed-code", "doubao-1.5-pro"],
            capabilities: simple_caps.clone(),
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "claude-code",
            binaries: &["claude"],
            display_name: "Claude Code",
            region: "global",
            vendor: "Anthropic",
            brand_key: "anthropic",
            login_command: Some("claude login"),
            protocol: "stream-json",
            install_hint: Some("npm i -g @anthropic-ai/claude-code"),
            default_models: &["claude-opus-5-5", "claude-sonnet-5-5"],
            capabilities: claude_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "codex",
            binaries: &["codex"],
            display_name: "Codex CLI",
            region: "global",
            vendor: "OpenAI",
            brand_key: "openai",
            login_command: Some("codex login"),
            protocol: "app-server-jsonrpc",
            install_hint: Some("npm i -g @openai/codex"),
            default_models: &["gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.4"],
            capabilities: codex_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "gemini-cli",
            binaries: &["gemini"],
            display_name: "Gemini CLI",
            region: "global",
            vendor: "Google",
            brand_key: "google",
            login_command: Some("gemini"),
            protocol: "acp-stdio",
            install_hint: Some("npm i -g @google/gemini-cli"),
            default_models: &["gemini-2.5-pro", "gemini-2.5-flash"],
            capabilities: gemini_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "cursor-agent",
            binaries: &["cursor-agent"],
            display_name: "Cursor Agent CLI",
            region: "global",
            vendor: "Cursor",
            brand_key: "cursor",
            login_command: Some("cursor-agent login"),
            protocol: "stream-json",
            install_hint: Some("curl https://cursor.com/install -fsS | bash"),
            default_models: &["auto", "sonnet-4", "gpt-5"],
            capabilities: cursor_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "opencode",
            binaries: &["opencode"],
            display_name: "OpenCode / ACP",
            region: "global",
            vendor: "OpenCode",
            brand_key: "opencode",
            login_command: Some("opencode auth login"),
            protocol: "acp-stdio",
            install_hint: Some("curl -fsSL https://opencode.ai/install | bash"),
            default_models: &["auto"],
            capabilities: opencode_caps,
        }),
        probe_single_peer(PeerProbeSpec {
            kind: "pi",
            binaries: &["pi"],
            display_name: "Pi Coding Agent",
            region: "global",
            vendor: "Pi Agent",
            brand_key: "pi",
            login_command: None,
            protocol: "pi-json",
            install_hint: None,
            default_models: &["auto"],
            capabilities: pi_caps,
        }),
    );

    let descriptors = vec![
        kimi, deepseek, qoder, qwen, codebuddy, workbuddy, taiyi, iflow, trae, claude, codex,
        gemini, cursor, opencode, pi,
    ];
    {
        let mut guard = cache.lock();
        *guard = Some((Instant::now(), descriptors.clone()));
    }
    descriptors
}
