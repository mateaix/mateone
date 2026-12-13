use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use axum::response::sse::Event;
use futures::stream::Stream;
use mateone_collections::{FxHashMap, Mutex};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use crate::turn_guard::{
    format_tool_loop_error, format_turn_stall_error, PoolStats, ToolLoopDetector, TurnGuardConfig,
};

const CLAUDE_SENSITIVE_ENV_KEYS: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
    "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_CUSTOM_HEADERS",
];

const CODEX_SENSITIVE_ENV_KEYS: &[&str] = &[
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "CODEX_API_KEY",
    "CODEX_ACCESS_TOKEN",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliCapabilities {
    pub streaming: bool,
    pub tools: bool,
    pub resume: bool,
    pub worktrees: bool,
    pub plan_mode: bool,
    pub effort: bool,
    pub custom_base_url: bool,
    pub cancel: bool,
    pub permission_modes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliPeerDescriptor {
    pub kind: String,
    pub binary: String,
    pub display_name: String,
    pub region: String,
    pub vendor: String,
    pub brand_key: String,
    pub available: bool,
    pub version: Option<String>,
    pub resolved_path: Option<String>,
    pub logged_in: bool,
    pub auth_summary: Option<String>,
    pub login_command: Option<String>,
    pub protocol: String,
    pub install_hint: Option<String>,
    pub default_models: Vec<String>,
    pub capabilities: CliCapabilities,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CliCredentialMode {
    Native,
    Bridge,
    Custom,
}

impl Default for CliCredentialMode {
    fn default() -> Self {
        Self::Native
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliTurnStreamRequest {
    pub harness_kind: String,
    pub cwd: String,
    pub prompt: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub resume_session_id: Option<String>,
    #[serde(default)]
    pub credential_mode: CliCredentialMode,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub binary_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CliStreamEvent {
    Start {
        turn_id: String,
        harness: String,
        binary: String,
        cwd: String,
        pid: u32,
    },
    Thinking {
        delta: String,
    },
    ToolCall {
        tool_call_id: String,
        tool_name: String,
        input_preview: String,
    },
    ToolResult {
        tool_call_id: String,
        tool_name: String,
        output_preview: String,
        is_error: bool,
    },
    Delta {
        delta: String,
    },
    Done {
        turn_id: String,
        harness: String,
        final_text: String,
        external_session_id: Option<String>,
        input_tokens: u64,
        output_tokens: u64,
        duration_ms: u64,
        exit_code: i32,
    },
    Error {
        message: String,
        exit_code: i32,
        stderr: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliCommandSpec {
    pub binary: String,
    pub args: Vec<String>,
}

#[derive(Default)]
pub struct ActiveCliTurns {
    handles: Mutex<FxHashMap<String, oneshot::Sender<()>>>,
    pub codex_pool: Arc<crate::codex_app_server::CodexAppServerPool>,
    pub acp_pool: Arc<crate::acp_client::AcpProcessPool>,
    reaper_started: AtomicBool,
}

impl ActiveCliTurns {
    pub fn new() -> Self {
        Self::default()
    }

    /// Spawn a background 30s reaper task to evict expired or crashed warm CLI processes.
    pub fn spawn_pool_reaper(self: &Arc<Self>) {
        if self.reaper_started.swap(true, Ordering::AcqRel) {
            return;
        }
        let turns = Arc::clone(self);
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(30));
            ticker.tick().await;
            loop {
                ticker.tick().await;
                let _ = turns.acp_pool.evict_expired().await;
                let _ = turns.codex_pool.evict_expired().await;
            }
        });
    }

    pub fn pool_telemetry(&self) -> (PoolStats, PoolStats, usize) {
        let in_flight = self.handles.lock().len();
        (
            self.acp_pool.stats(),
            self.codex_pool.stats(),
            in_flight,
        )
    }

    /// Cancel all active turns and terminate all warm pooled subprocesses cleanly on shutdown.
    pub async fn shutdown_all(&self) -> usize {
        let senders: Vec<oneshot::Sender<()>> = {
            let mut map = self.handles.lock();
            map.drain().map(|(_, tx)| tx).collect()
        };
        for tx in senders {
            let _ = tx.send(());
        }
        let acp_killed = self.acp_pool.shutdown_all().await;
        let codex_killed = self.codex_pool.shutdown_all().await;
        acp_killed + codex_killed
    }

    pub fn register(&self, turn_id: &str) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        self.handles.lock().insert(turn_id.to_string(), tx);
        rx
    }

    pub fn remove(&self, turn_id: &str) {
        self.handles.lock().remove(turn_id);
    }

    pub fn cancel(&self, turn_id: &str) -> bool {
        if let Some(tx) = self.handles.lock().remove(turn_id) {
            let _ = tx.send(());
            return true;
        }
        false
    }
}

fn home_dir() -> Option<PathBuf> {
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
            ".local/bin",
            ".opencode/bin",
            ".qoder/bin",
            ".qoder-cn/bin",
            ".qwen/bin",
            ".codebuddy/bin",
            ".iflow/bin",
            ".trae/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    for sys_dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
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

fn probe_gemini_login_in_dir<F>(gemini_dir: Option<&Path>, env_lookup: F) -> (bool, Option<String>)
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
                "vertex-ai" | "cloud-shell" | "compute-default-credentials" => {
                    if non_empty_env("GOOGLE_CLOUD_PROJECT").is_some()
                        || non_empty_env("GOOGLE_APPLICATION_CREDENTIALS").is_some()
                    {
                        return (true, Some("~/.gemini/settings.json (vertex)".to_string()));
                    }
                }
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

fn probe_cursor_login_in_dir<F>(cursor_dir: Option<&Path>, env_lookup: F) -> (bool, Option<String>)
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

fn probe_kimi_login_in_dir<F>(kimi_home: Option<&Path>, env_lookup: F) -> (bool, Option<String>)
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

fn read_kimi_configured_models_in_dir(kimi_home: Option<&Path>) -> Vec<String> {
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

fn read_kimi_configured_models() -> Vec<String> {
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
        return val
            .as_object()
            .is_some_and(|obj| !obj.is_empty());
    }
    keys.iter().any(|k| {
        val.get(*k)
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty())
    })
}

fn probe_opencode_login_in_dir<F>(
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
                    Value::Object(inner) => inner.values().any(|fv| {
                        fv.as_str().is_some_and(|s| !s.trim().is_empty())
                    }),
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
        if json_file_has_nonempty_keys(&dir.join("oauth_creds.json"), &["access_token", "refresh_token"]) {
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
            "qoder" => probe_qoder_login(),
            "qwen-code" => probe_qwen_login(),
            "codebuddy" => probe_json_token_or_env_login(
                &[".codebuddy"],
                &["auth.json", "credentials.json"],
                &["CODEBUDDY_API_KEY"],
            ),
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

    let default_models = if spec.kind == "kimi-code" {
        read_kimi_configured_models()
    } else {
        spec.default_models.iter().map(|s| (*s).to_string()).collect()
    };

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
        default_models,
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

const CLI_HARNESS_CACHE_TTL: Duration = Duration::from_secs(30);
static CLI_HARNESS_CACHE: OnceLock<Mutex<Option<(Instant, Vec<CliPeerDescriptor>)>>> =
    OnceLock::new();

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
    let codebuddy_caps = default_stream_caps(true, false, false);
    let cursor_caps = default_stream_caps(true, true, false);
    let gemini_caps = default_stream_caps(true, true, false);
    let opencode_caps = default_stream_caps(true, true, false);
    let iflow_caps = default_stream_caps(true, false, false);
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
        qoder,
        qwen,
        codebuddy,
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
            kind: "qoder",
            binaries: &["qodercli", "qoder"],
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
            binaries: &["codebuddy"],
            display_name: "CodeBuddy CLI",
            region: "domestic",
            vendor: "Tencent",
            brand_key: "tencentcloud",
            login_command: Some("codebuddy"),
            protocol: "stream-json",
            install_hint: Some("npm i -g @tencent-ai/codebuddy-code"),
            default_models: &["hunyuan-code", "deepseek-v3.2", "glm-5"],
            capabilities: codebuddy_caps,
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
            default_models: &["claude-sonnet-4-6", "claude-opus-4-6"],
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
            default_models: &["gpt-5.4", "gpt-5.3-codex", "gpt-5.4-mini"],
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
        kimi, qoder, qwen, codebuddy, iflow, trae, claude, codex, gemini, cursor, opencode, pi,
    ];
    {
        let mut guard = cache.lock();
        *guard = Some((Instant::now(), descriptors.clone()));
    }
    descriptors
}

pub fn normalize_harness_kind(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "claude-code" | "claude" | "cc" => "claude-code",
        "codex" => "codex",
        "pi" => "pi",
        "gemini-cli" | "gemini" => "gemini-cli",
        "opencode" | "acp" => "opencode",
        "kimi-code" | "kimi" | "kimi-cli" => "kimi-code",
        "qoder" | "qodercli" | "qoder-cli" => "qoder",
        "qwen-code" | "qwen" | "qwen-cli" => "qwen-code",
        "codebuddy" | "codebuddy-cli" => "codebuddy",
        "iflow" | "iflow-cli" => "iflow",
        "trae" | "trae-cli" => "trae",
        "cursor-agent" | "cursor" => "cursor-agent",
        _ => "claude-code",
    }
}

pub fn build_cli_env(
    harness_kind: &str,
    credential_mode: CliCredentialMode,
    base_url: Option<&str>,
    api_key: Option<&str>,
    existing_env: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    build_cli_env_for_request(
        harness_kind,
        credential_mode,
        base_url,
        api_key,
        None,
        existing_env,
    )
}

pub fn build_cli_env_for_request(
    harness_kind: &str,
    credential_mode: CliCredentialMode,
    base_url: Option<&str>,
    api_key: Option<&str>,
    model: Option<&str>,
    existing_env: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    let mut env = existing_env.clone();
    let canonical = normalize_harness_kind(harness_kind);

    if credential_mode != CliCredentialMode::Native {
        match canonical {
            "claude-code" => {
                for key in CLAUDE_SENSITIVE_ENV_KEYS {
                    env.remove(*key);
                }
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert("ANTHROPIC_BASE_URL".to_string(), url.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("ANTHROPIC_API_KEY".to_string(), effective_key.to_string());
            }
            "codex" => {
                for key in CODEX_SENSITIVE_ENV_KEYS {
                    env.remove(*key);
                }
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert("OPENAI_BASE_URL".to_string(), url.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
            }
            "gemini-cli" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert("GOOGLE_GEMINI_BASE_URL".to_string(), url.trim_end_matches('/').to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("GEMINI_API_KEY".to_string(), effective_key.to_string());
            }
            "opencode" => {
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1.clone());
                    let model_id = model
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && *s != "auto")
                        .unwrap_or("bridge-auto");
                    let cfg = serde_json::json!({
                        "$schema": "https://opencode.ai/config.json",
                        "provider": {
                            "mateone": {
                                "npm": "@ai-sdk/openai-compatible",
                                "name": "MateOne Bridge",
                                "options": {
                                    "baseURL": api_v1,
                                    "apiKey": effective_key
                                },
                                "models": {
                                    model_id: { "name": model_id }
                                }
                            }
                        },
                        "model": format!("mateone/{model_id}")
                    });
                    env.insert("OPENCODE_CONFIG_CONTENT".to_string(), cfg.to_string());
                }
            }
            "kimi-code" => {
                // kimi v2+ uses the KIMI_MODEL_* env overlay for __kimi_env_model__ instead of KIMI_API_KEY
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("KIMI_MODEL_BASE_URL".to_string(), api_v1);
                    env.insert("KIMI_BASE_URL".to_string(), trimmed.to_string());
                    env.insert("OPENAI_BASE_URL".to_string(), trimmed.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("KIMI_MODEL_PROVIDER_TYPE".to_string(), "kimi".to_string());
                env.insert("KIMI_MODEL_API_KEY".to_string(), effective_key.to_string());
                env.insert("KIMI_API_KEY".to_string(), effective_key.to_string());
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                let model_name = model
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("kimi-for-coding");
                env.insert("KIMI_MODEL_NAME".to_string(), model_name.to_string());
                // Isolate bridge home so broken native mcp.json (e.g. unreachable MCP servers) does not stall startup for 30s
                if !env
                    .get("KIMI_CODE_HOME")
                    .is_some_and(|v| !v.trim().is_empty())
                {
                    let bridge_home = home_dir()
                        .map(|h| h.join(".mateone").join("kimi-bridge-home"))
                        .unwrap_or_else(|| {
                            std::env::temp_dir().join("mateone-kimi-bridge-home")
                        });
                    let _ = std::fs::create_dir_all(&bridge_home);
                    env.insert(
                        "KIMI_CODE_HOME".to_string(),
                        bridge_home.to_string_lossy().into_owned(),
                    );
                }
            }
            "qoder" | "qwen-code" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                    env.insert("DASHSCOPE_BASE_URL".to_string(), trimmed.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("DASHSCOPE_API_KEY".to_string(), effective_key.to_string());
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
                    env.insert("OPENAI_MODEL".to_string(), m.to_string());
                }
            }
            _ => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                match canonical {
                    "codebuddy" => {
                        env.insert("CODEBUDDY_API_KEY".to_string(), effective_key.to_string());
                    }
                    "iflow" => {
                        env.insert("IFLOW_API_KEY".to_string(), effective_key.to_string());
                    }
                    "trae" => {
                        env.insert("TRAE_API_KEY".to_string(), effective_key.to_string());
                        env.insert("ARK_API_KEY".to_string(), effective_key.to_string());
                    }
                    _ => {}
                }
            }
        }
    }

    // Plain-text terminal & loopback NO_PROXY guards
    env.entry("PYTHONUTF8".to_string()).or_insert_with(|| "1".to_string());
    env.entry("PYTHONIOENCODING".to_string()).or_insert_with(|| "utf-8".to_string());
    env.insert("TERM".to_string(), "dumb".to_string());
    env.insert("NO_COLOR".to_string(), "1".to_string());

    let mut no_proxy: Vec<String> = env
        .get("NO_PROXY")
        .or_else(|| env.get("no_proxy"))
        .map(|s| s.split(',').map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).collect())
        .unwrap_or_default();
    for host in ["127.0.0.1", "localhost", "::1"] {
        if !no_proxy.iter().any(|h| h == host) {
            no_proxy.push(host.to_string());
        }
    }
    env.insert("NO_PROXY".to_string(), no_proxy.join(","));
    env.remove("no_proxy");
    env
}

pub fn build_cli_command_spec(req: &CliTurnStreamRequest) -> CliCommandSpec {
    let canonical = normalize_harness_kind(&req.harness_kind);
    let model = req.model.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let resume = req
        .resume_session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let perm = req
        .permission_mode
        .as_deref()
        .map(str::trim)
        .unwrap_or("default");

    match canonical {
        "claude-code" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--include-partial-messages".to_string(),
                "--verbose".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("plan".to_string());
                }
                "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("acceptEdits".to_string());
                }
                "bypassPermissions" => {
                    args.push("--dangerously-skip-permissions".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "claude".to_string(),
                args,
            }
        }
        "codex" => {
            if let Some(sid) = resume {
                let mut args = vec![
                    "exec".to_string(),
                    "resume".to_string(),
                    sid.to_string(),
                    "--json".to_string(),
                ];
                if let Some(m) = model {
                    args.push("--model".to_string());
                    args.push(m.to_string());
                }
                args.push(req.prompt.clone());
                CliCommandSpec {
                    binary: "codex".to_string(),
                    args,
                }
            } else {
                let mut args = vec![
                    "exec".to_string(),
                    "--json".to_string(),
                    "-C".to_string(),
                    req.cwd.clone(),
                ];
                if let Some(m) = model {
                    args.push("--model".to_string());
                    args.push(m.to_string());
                }
                match perm {
                    "plan" => {
                        args.push("--sandbox".to_string());
                        args.push("read-only".to_string());
                    }
                    "acceptEdits" => {
                        args.push("--sandbox".to_string());
                        args.push("workspace-write".to_string());
                    }
                    "bypassPermissions" => {
                        args.push("--dangerously-bypass-approvals-and-sandbox".to_string());
                    }
                    _ => {
                        args.push("--sandbox".to_string());
                        args.push("workspace-write".to_string());
                    }
                }
                args.push(req.prompt.clone());
                CliCommandSpec {
                    binary: "codex".to_string(),
                    args,
                }
            }
        }
        "pi" => {
            let mut args = vec![
                "--mode".to_string(),
                "json".to_string(),
                "-p".to_string(),
                req.prompt.clone(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--session".to_string());
                args.push(sid.to_string());
            }
            CliCommandSpec {
                binary: "pi".to_string(),
                args,
            }
        }
        "gemini-cli" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--skip-trust".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("-r".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--approval-mode".to_string());
                    args.push("plan".to_string());
                }
                "acceptEdits" => {
                    args.push("--approval-mode".to_string());
                    args.push("auto_edit".to_string());
                }
                "bypassPermissions" => {
                    args.push("--approval-mode".to_string());
                    args.push("yolo".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "gemini".to_string(),
                args,
            }
        }
        "kimi-code" => {
            // Note: `kimi` rejects combining --prompt with --plan, so use -p + --output-format stream-json cleanly.
            // In Bridge/Custom mode, `kimi` automatically runs `__kimi_env_model__` from KIMI_MODEL_* env vars and
            // rejects passing an unconfigured `-m` alias. In Native mode, only pass `-m` if declared in config.toml.
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if req.credential_mode == CliCredentialMode::Native {
                if let Some(m) = model {
                    let configured = read_kimi_configured_models();
                    if configured.iter().any(|c| c == m) {
                        args.push("-m".to_string());
                        args.push(m.to_string());
                    }
                }
            }
            if let Some(sid) = resume {
                args.push("-S".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "acceptEdits" | "bypassPermissions" => args.push("-y".to_string()),
                _ => {}
            }
            CliCommandSpec {
                binary: "kimi".to_string(),
                args,
            }
        }
        "qoder" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "-f".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("-r".to_string());
                args.push(sid.to_string());
            }
            if perm == "bypassPermissions" {
                args.push("--yolo".to_string());
            }
            CliCommandSpec {
                binary: "qodercli".to_string(),
                args,
            }
        }
        "qwen-code" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("-m".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            if perm == "bypassPermissions" {
                args.push("--yolo".to_string());
            }
            CliCommandSpec {
                binary: "qwen".to_string(),
                args,
            }
        }
        "codebuddy" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            if perm == "bypassPermissions" {
                args.push("-y".to_string());
            }
            CliCommandSpec {
                binary: "codebuddy".to_string(),
                args,
            }
        }
        "cursor-agent" => {
            let mut args = vec![
                "-p".to_string(),
                req.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--stream-partial-output".to_string(),
                "--approve-mcps".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => args.push("--plan".to_string()),
                "bypassPermissions" => args.push("-f".to_string()),
                _ => {}
            }
            CliCommandSpec {
                binary: "cursor-agent".to_string(),
                args,
            }
        }
        "iflow" | "trae" => {
            let mut args = vec!["-p".to_string(), req.prompt.clone()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            CliCommandSpec {
                binary: canonical.to_string(),
                args,
            }
        }
        _ => {
            let mut args = vec!["run".to_string()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(req.prompt.clone());
            CliCommandSpec {
                binary: "opencode".to_string(),
                args,
            }
        }
    }
}

#[derive(Debug, Default)]
pub struct ParsedLineMeta {
    pub external_session_id: Option<String>,
    pub result_text: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub is_partial_stream_delta: bool,
}

pub(crate) fn preview_json(val: &Value, max_len: usize) -> String {
    let raw = match val {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    if raw.chars().count() <= max_len {
        raw
    } else {
        let truncated: String = raw.chars().take(max_len).collect();
        format!("{truncated}...")
    }
}

pub fn parse_cli_output_line(
    harness_kind: &str,
    line: &str,
) -> (Vec<CliStreamEvent>, ParsedLineMeta) {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return (Vec::new(), ParsedLineMeta::default());
    }

    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
        return (
            vec![CliStreamEvent::Delta {
                delta: format!("{line}\n"),
            }],
            ParsedLineMeta::default(),
        );
    };

    let mut events = Vec::new();
    let mut meta = ParsedLineMeta::default();
    let canonical = normalize_harness_kind(harness_kind);
    let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    let top_role = val.get("role").and_then(Value::as_str).unwrap_or("");

    // Skip Kimi CLI metadata banner lines Banner/hints while extracting session_id from session.resume_hint
    if top_role == "meta" || ev_type == "system.version" {
        if ev_type == "session.resume_hint" {
            if let Some(sid) = val.get("session_id").and_then(Value::as_str) {
                if !sid.is_empty() {
                    meta.external_session_id = Some(sid.to_string());
                }
            }
        }
        return (events, meta);
    }

    if let Some(sid) = val
        .get("session_id")
        .or_else(|| val.get("thread_id"))
        .and_then(Value::as_str)
    {
        if !sid.is_empty() {
            meta.external_session_id = Some(sid.to_string());
        }
    }

    match ev_type {
        // Claude Code --include-partial-messages streaming token events
        "stream_event" => {
            if let Some(inner) = val.get("event") {
                let inner_type = inner.get("type").and_then(Value::as_str).unwrap_or("");
                if inner_type == "content_block_start" {
                    if let Some(cb) = inner.get("content_block") {
                        if cb.get("type").and_then(Value::as_str) == Some("tool_use") {
                            let id = cb
                                .get("id")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let name = cb
                                .get("name")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: id,
                                tool_name: name,
                                input_preview: String::new(),
                            });
                        }
                    }
                } else if inner_type == "content_block_delta" {
                    if let Some(delta_obj) = inner.get("delta") {
                        let d_type = delta_obj.get("type").and_then(Value::as_str).unwrap_or("");
                        match d_type {
                            "text_delta" => {
                                if let Some(text) = delta_obj.get("text").and_then(Value::as_str) {
                                    if !text.is_empty() {
                                        meta.is_partial_stream_delta = true;
                                        events.push(CliStreamEvent::Delta {
                                            delta: text.to_string(),
                                        });
                                    }
                                }
                            }
                            "thinking_delta" => {
                                if let Some(t) = delta_obj.get("thinking").and_then(Value::as_str) {
                                    if !t.is_empty() {
                                        meta.is_partial_stream_delta = true;
                                        events.push(CliStreamEvent::Thinking {
                                            delta: t.to_string(),
                                        });
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
        }
        // Claude Code / Gemini stream-json assistant blocks
        "assistant" => {
            if let Some(blocks) = val
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
            {
                for b in blocks {
                    let b_type = b.get("type").and_then(Value::as_str).unwrap_or("");
                    match b_type {
                        "text" => {
                            if let Some(t) = b.get("text").and_then(Value::as_str) {
                                if !t.is_empty() {
                                    events.push(CliStreamEvent::Delta {
                                        delta: t.to_string(),
                                    });
                                }
                            }
                        }
                        "thinking" => {
                            if let Some(t) = b.get("thinking").and_then(Value::as_str) {
                                if !t.is_empty() {
                                    events.push(CliStreamEvent::Thinking {
                                        delta: t.to_string(),
                                    });
                                }
                            }
                        }
                        "tool_use" => {
                            let id = b
                                .get("id")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let name = b
                                .get("name")
                                .and_then(Value::as_str)
                                .unwrap_or("tool")
                                .to_string();
                            let input_preview = b
                                .get("input")
                                .map(|v| preview_json(v, 180))
                                .unwrap_or_default();
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: id,
                                tool_name: name,
                                input_preview,
                            });
                        }
                        _ => {}
                    }
                }
            }
        }
        "user" => {
            if let Some(blocks) = val
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
            {
                for b in blocks {
                    if b.get("type").and_then(Value::as_str) == Some("tool_result") {
                        let id = b
                            .get("tool_use_id")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string();
                        let output_preview = b
                            .get("content")
                            .map(|v| preview_json(v, 180))
                            .unwrap_or_default();
                        let is_error = b.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                        events.push(CliStreamEvent::ToolResult {
                            tool_call_id: id,
                            tool_name: "tool".to_string(),
                            output_preview,
                            is_error,
                        });
                    }
                }
            }
        }
        "result" => {
            if let Some(r) = val.get("result").and_then(Value::as_str) {
                if !r.is_empty() {
                    meta.result_text = Some(r.to_string());
                }
            }
            if let Some(u) = val.get("usage") {
                meta.input_tokens = u.get("input_tokens").and_then(Value::as_u64);
                meta.output_tokens = u.get("output_tokens").and_then(Value::as_u64);
            }
        }
        // Codex JSONL events
        "thread.started" => {
            if let Some(tid) = val.get("thread_id").and_then(Value::as_str) {
                meta.external_session_id = Some(tid.to_string());
            }
        }
        "item.started" | "item.completed" => {
            if let Some(item) = val.get("item") {
                let itype = item.get("type").and_then(Value::as_str).unwrap_or("");
                let iid = item
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("codex_item")
                    .to_string();
                match itype {
                    "agent_message" => {
                        if ev_type == "item.completed" {
                            if let Some(text) = item.get("text").and_then(Value::as_str) {
                                if !text.is_empty() {
                                    events.push(CliStreamEvent::Delta {
                                        delta: text.to_string(),
                                    });
                                }
                            }
                        }
                    }
                    "reasoning" => {
                        if ev_type == "item.completed" {
                            if let Some(text) = item.get("text").and_then(Value::as_str) {
                                if !text.is_empty() {
                                    events.push(CliStreamEvent::Thinking {
                                        delta: text.to_string(),
                                    });
                                }
                            }
                        }
                    }
                    "command_execution" | "mcp_tool_call" | "file_change" => {
                        let name = item
                            .get("command")
                            .or_else(|| item.get("tool"))
                            .and_then(Value::as_str)
                            .unwrap_or(itype)
                            .to_string();
                        if ev_type == "item.started" {
                            events.push(CliStreamEvent::ToolCall {
                                tool_call_id: iid,
                                tool_name: name,
                                input_preview: preview_json(item, 140),
                            });
                        } else {
                            let is_error = item
                                .get("exit_code")
                                .and_then(Value::as_i64)
                                .is_some_and(|c| c != 0);
                            let out = item
                                .get("aggregated_output")
                                .map(|v| preview_json(v, 180))
                                .unwrap_or_default();
                            events.push(CliStreamEvent::ToolResult {
                                tool_call_id: iid,
                                tool_name: name,
                                output_preview: out,
                                is_error,
                            });
                        }
                    }
                    _ => {}
                }
            }
        }
        "turn.completed" => {
            if let Some(u) = val.get("usage") {
                meta.input_tokens = u.get("input_tokens").and_then(Value::as_u64);
                meta.output_tokens = u.get("output_tokens").and_then(Value::as_u64);
            }
        }
        // Pi JSON mode events
        "message_update" => {
            if let Some(ae) = val.get("assistantMessageEvent") {
                let ae_type = ae.get("type").and_then(Value::as_str).unwrap_or("");
                if let Some(delta) = ae.get("delta").and_then(Value::as_str) {
                    if !delta.is_empty() {
                        match ae_type {
                            "text_delta" => events.push(CliStreamEvent::Delta {
                                delta: delta.to_string(),
                            }),
                            "thinking_delta" => events.push(CliStreamEvent::Thinking {
                                delta: delta.to_string(),
                            }),
                            _ => {}
                        }
                    }
                }
            }
        }
        // Cursor Agent stream-json events
        "thinking" => {
            let subtype = val.get("subtype").and_then(Value::as_str).unwrap_or("");
            if subtype != "completed" {
                if let Some(delta) = val.get("text").and_then(Value::as_str) {
                    if !delta.is_empty() {
                        events.push(CliStreamEvent::Thinking {
                            delta: delta.to_string(),
                        });
                    }
                }
            }
        }
        "tool_call" => {
            let subtype = val.get("subtype").and_then(Value::as_str).unwrap_or("started");
            let id = val
                .get("call_id")
                .or_else(|| val.get("id"))
                .and_then(Value::as_str)
                .unwrap_or("cursor_tool")
                .to_string();
            let tc_obj = val.get("tool_call").and_then(Value::as_object);
            let (name, args_val) = tc_obj
                .and_then(|map| {
                    map.iter().next().map(|(k, v)| {
                        (
                            k.trim_end_matches("ToolCall").to_string(),
                            v.get("args").or_else(|| v.get("result")).unwrap_or(v),
                        )
                    })
                })
                .unwrap_or_else(|| ("tool".to_string(), &Value::Null));
            if subtype == "completed" {
                events.push(CliStreamEvent::ToolResult {
                    tool_call_id: id,
                    tool_name: name,
                    output_preview: preview_json(args_val, 180),
                    is_error: false,
                });
            } else {
                events.push(CliStreamEvent::ToolCall {
                    tool_call_id: id,
                    tool_name: name,
                    input_preview: preview_json(args_val, 180),
                });
            }
        }
        "tool_execution_start" => {
            let id = val
                .get("toolCallId")
                .and_then(Value::as_str)
                .unwrap_or("pi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let input_preview = val
                .get("args")
                .map(|v| preview_json(v, 180))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolCall {
                tool_call_id: id,
                tool_name: name,
                input_preview,
            });
        }
        "tool_execution_end" => {
            let id = val
                .get("toolCallId")
                .and_then(Value::as_str)
                .unwrap_or("pi_tool")
                .to_string();
            let name = val
                .get("toolName")
                .and_then(Value::as_str)
                .unwrap_or("tool")
                .to_string();
            let is_error = val.get("isError").and_then(Value::as_bool).unwrap_or(false);
            let out = val
                .get("result")
                .map(|v| preview_json(v, 180))
                .unwrap_or_default();
            events.push(CliStreamEvent::ToolResult {
                tool_call_id: id,
                tool_name: name,
                output_preview: out,
                is_error,
            });
        }
        // Generic streaming text fallback (e.g. Gemini stream-json message/delta)
        "message" | "content_block_delta" => {
            let delta = val
                .get("content")
                .or_else(|| val.get("delta").and_then(|d| d.get("text")))
                .or_else(|| val.get("text"))
                .and_then(Value::as_str)
                .unwrap_or("");
            let role = val.get("role").and_then(Value::as_str).unwrap_or("assistant");
            if !delta.is_empty() && role != "user" {
                events.push(CliStreamEvent::Delta {
                    delta: delta.to_string(),
                });
            }
        }
        _ => {
            if top_role == "assistant" {
                if let Some(text) = val.get("content").and_then(Value::as_str) {
                    if !text.is_empty() {
                        events.push(CliStreamEvent::Delta {
                            delta: text.to_string(),
                        });
                    }
                } else if let Some(arr) = val.get("content").and_then(Value::as_array) {
                    for part in arr {
                        if let Some(t) = part.get("text").and_then(Value::as_str) {
                            if !t.is_empty() {
                                events.push(CliStreamEvent::Delta {
                                    delta: t.to_string(),
                                });
                            }
                        }
                    }
                }
            }
            if (canonical == "gemini-cli" || canonical == "kimi-code" || canonical == "qoder")
                && ev_type == "error"
            {
                let msg = val
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("CLI error");
                events.push(CliStreamEvent::Error {
                    message: classify_cli_error(canonical, msg, 1),
                    exit_code: 1,
                    stderr: String::new(),
                });
            }
        }
    }

    (events, meta)
}

pub(crate) fn classify_cli_error(canonical: &str, stderr_text: &str, exit_code: i32) -> String {
    let trimmed = stderr_text.trim();
    let lower = trimmed.to_ascii_lowercase();
    let is_auth_err = [
        "has no credential configured",
        "not logged in",
        "login required",
        "authentication required",
        "please set an auth method",
        "auth method",
        "gemini api key is missing",
        "missing or not configured",
        "opencode auth login",
        "qodercli login",
        "no credentials",
        "run 'agent login'",
        "agent login",
        "cursor_api_key",
        "gemini_api_key",
        "unauthorized",
        "invalid api key",
        "no api key",
        "401",
    ]
    .iter()
    .any(|needle| lower.contains(needle));

    if is_auth_err {
        let login_hint = match canonical {
            "kimi-code" => "kimi login（中国区可使用 kimi login --region mainland-cn）",
            "claude-code" => "claude login",
            "codex" => "codex login",
            "qoder" => "qodercli login",
            "gemini-cli" => "gemini",
            "qwen-code" => "qwen",
            "cursor-agent" => "cursor-agent login",
            "opencode" => "opencode auth login",
            "codebuddy" => "codebuddy",
            "iflow" => "iflow",
            "trae" => "trae",
            _ => "对应的 CLI 登录命令",
        };
        return format!(
            "[CLI_LOGIN_REQUIRED] {canonical} 当前缺少可用登录凭证。请在终端执行 `{login_hint}` 完成登录，或在设置 -> CLI 引擎 中将凭证模式切换为「Bridge 代理转发」。\n原始信息: {trimmed}"
        );
    }

    if !trimmed.is_empty() {
        trimmed.to_string()
    } else {
        format!("CLI exited with status code {exit_code}")
    }
}

pub(crate) fn format_empty_cli_output_error(
    canonical: &str,
    stderr_text: &str,
    exit_code: i32,
) -> String {
    if !stderr_text.trim().is_empty() {
        classify_cli_error(canonical, stderr_text, exit_code)
    } else {
        format!(
            "{canonical} exited with status code {exit_code} without producing any output. Check CLI login, model config, or switch to Bridge mode."
        )
    }
}

pub(crate) fn to_sse_event(ev: &CliStreamEvent) -> Result<Event, Infallible> {
    let name = match ev {
        CliStreamEvent::Start { .. } => "start",
        CliStreamEvent::Thinking { .. } => "thinking",
        CliStreamEvent::ToolCall { .. } => "tool_call",
        CliStreamEvent::ToolResult { .. } => "tool_result",
        CliStreamEvent::Delta { .. } => "delta",
        CliStreamEvent::Done { .. } => "done",
        CliStreamEvent::Error { .. } => "error",
    };
    let data = serde_json::to_string(ev).unwrap_or_else(|_| "{}".to_string());
    Ok(Event::default().event(name).data(data))
}

pub fn spawn_cli_turn_stream(
    req: CliTurnStreamRequest,
    active_turns: Arc<ActiveCliTurns>,
) -> impl Stream<Item = Result<Event, Infallible>> + Send {
    let (tx, rx) = mpsc::channel::<Result<Event, Infallible>>(64);

    tokio::spawn(async move {
        let canonical = normalize_harness_kind(&req.harness_kind).to_string();
        let turn_id = format!("clit_{}", &Uuid::new_v4().simple().to_string()[..12]);
        let started = Instant::now();

        let cwd_path = Path::new(req.cwd.trim());
        let canonical_cwd = match tokio::fs::canonicalize(cwd_path).await {
            Ok(p) if p.is_dir() => p,
            _ => {
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: format!("Invalid workspace directory: {}", req.cwd.trim()),
                        exit_code: 1,
                        stderr: String::new(),
                    }))
                    .await;
                return;
            }
        };

        let mut cancel_rx = active_turns.register(&turn_id);

        if canonical == "codex" {
            let outcome = crate::codex_app_server::run_codex_app_server_turn(
                &req,
                &canonical_cwd,
                &turn_id,
                &active_turns,
                &mut cancel_rx,
                &tx,
                started,
            )
            .await;
            if matches!(outcome, crate::codex_app_server::CodexRunOutcome::Finished) {
                return;
            }
        }

        if let Some(acp_profile) = crate::acp_client::acp_profile_for_harness(&canonical) {
            let outcome = crate::acp_client::run_acp_turn(
                acp_profile,
                &req,
                &canonical_cwd,
                &turn_id,
                &active_turns,
                &mut cancel_rx,
                &tx,
                started,
            )
            .await;
            if matches!(outcome, crate::acp_client::AcpRunOutcome::Finished) {
                return;
            }
        }

        let spec = build_cli_command_spec(&req);
        let resolved_bin = req
            .binary_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| {
                if canonical == "qoder" {
                    find_binary_candidates(&["qodercli", "qoder"])
                        .unwrap_or_else(|| spec.binary.clone())
                } else {
                    find_binary_candidates(&[&spec.binary]).unwrap_or_else(|| spec.binary.clone())
                }
            });
        let base_env: BTreeMap<String, String> = std::env::vars().collect();
        let child_env = build_cli_env_for_request(
            &canonical,
            req.credential_mode,
            req.base_url.as_deref(),
            req.api_key.as_deref(),
            req.model.as_deref(),
            &base_env,
        );

        let mut cmd = Command::new(&resolved_bin);
        cmd.args(&spec.args)
            .current_dir(&canonical_cwd)
            .env_clear()
            .envs(child_env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(err) => {
                active_turns.remove(&turn_id);
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: format!(
                            "Failed to launch CLI '{}' ({}). Ensure it is installed and on PATH.",
                            resolved_bin, err
                        ),
                        exit_code: 127,
                        stderr: err.to_string(),
                    }))
                    .await;
                return;
            }
        };

        let pid = child.id().unwrap_or(0);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Start {
                turn_id: turn_id.clone(),
                harness: canonical.clone(),
                binary: spec.binary.clone(),
                cwd: canonical_cwd.to_string_lossy().into_owned(),
                pid,
            }))
            .await;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let stderr_handle = tokio::spawn(async move {
            let mut collected = String::new();
            if let Some(se) = stderr {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    if collected.len() < 16 * 1024 {
                        collected.push_str(&line);
                        collected.push('\n');
                    }
                }
            }
            collected
        });

        let mut accumulated_text = String::new();
        let mut saw_partial_delta = false;
        let mut external_session_id: Option<String> = None;
        let mut result_text: Option<String> = None;
        let mut input_tokens = 0u64;
        let mut output_tokens = 0u64;
        let mut cancelled = false;
        let mut guard_error: Option<String> = None;

        let guard_cfg = TurnGuardConfig::from_env();
        let mut stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
        let mut loop_detector = ToolLoopDetector::new(guard_cfg.max_identical_tool_calls);

        if let Some(so) = stdout {
            let mut lines = BufReader::new(so).lines();
            loop {
                tokio::select! {
                    _ = &mut cancel_rx => {
                        cancelled = true;
                        let _ = child.start_kill();
                        break;
                    }
                    _ = tokio::time::sleep_until(stall_deadline) => {
                        guard_error = Some(format_turn_stall_error(
                            &canonical,
                            guard_cfg.stall_timeout.as_secs(),
                        ));
                        let _ = child.start_kill();
                        break;
                    }
                    line_res = lines.next_line() => {
                        match line_res {
                            Ok(Some(line)) => {
                                if !line.trim().is_empty() {
                                    stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
                                }
                                let (events, meta) = parse_cli_output_line(&canonical, &line);
                                if meta.is_partial_stream_delta {
                                    saw_partial_delta = true;
                                }
                                if let Some(sid) = meta.external_session_id {
                                    external_session_id = Some(sid);
                                }
                                if let Some(rt) = meta.result_text {
                                    result_text = Some(rt);
                                }
                                if let Some(it) = meta.input_tokens {
                                    input_tokens = it;
                                }
                                if let Some(ot) = meta.output_tokens {
                                    output_tokens = ot;
                                }
                                for ev in events {
                                    if !meta.is_partial_stream_delta && saw_partial_delta {
                                        if matches!(ev, CliStreamEvent::Delta { .. } | CliStreamEvent::Thinking { .. }) {
                                            continue;
                                        }
                                    }
                                    if let Some(tripped) = loop_detector.observe(&ev) {
                                        guard_error = Some(format_tool_loop_error(&canonical, &tripped));
                                        let _ = child.start_kill();
                                        break;
                                    }
                                    if let CliStreamEvent::Delta { ref delta } = ev {
                                        accumulated_text.push_str(delta);
                                    }
                                    if tx.send(to_sse_event(&ev)).await.is_err() {
                                        let _ = child.start_kill();
                                        cancelled = true;
                                        break;
                                    }
                                }
                                if cancelled || guard_error.is_some() {
                                    break;
                                }
                            }
                            Ok(None) => break,
                            Err(_) => break,
                        }
                    }
                }
            }
        }

        let status = child.wait().await;
        active_turns.remove(&turn_id);
        let stderr_text = stderr_handle.await.unwrap_or_default();
        let duration_ms = started.elapsed().as_millis() as u64;
        let exit_code = status.as_ref().ok().and_then(|s| s.code()).unwrap_or(-1);

        if let Some(err_msg) = guard_error {
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: err_msg,
                    exit_code,
                    stderr: stderr_text,
                }))
                .await;
            return;
        }

        let final_text = if !accumulated_text.trim().is_empty() {
            accumulated_text
        } else {
            result_text.unwrap_or_default()
        };
        if input_tokens == 0 {
            input_tokens = (req.prompt.len() / 4).max(1) as u64;
        }
        if output_tokens == 0 && !final_text.is_empty() {
            output_tokens = (final_text.len() / 4).max(1) as u64;
        }

        if cancelled {
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Done {
                    turn_id,
                    harness: canonical,
                    final_text: if final_text.is_empty() {
                        "[CLI turn cancelled]".to_string()
                    } else {
                        final_text
                    },
                    external_session_id,
                    input_tokens,
                    output_tokens,
                    duration_ms,
                    exit_code,
                }))
                .await;
            return;
        }

        if !cancelled && final_text.trim().is_empty() {
            let msg = format_empty_cli_output_error(&canonical, &stderr_text, exit_code);
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: msg,
                    exit_code,
                    stderr: stderr_text,
                }))
                .await;
            return;
        }

        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Done {
                turn_id,
                harness: canonical,
                final_text,
                external_session_id,
                input_tokens,
                output_tokens,
                duration_ms,
                exit_code,
            }))
            .await;
    });

    ReceiverStream::new(rx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_bridge_env_strips_oauth_conflicts_and_sets_bridge_target() {
        let mut base = BTreeMap::new();
        base.insert("CLAUDE_CODE_OAUTH_TOKEN".into(), "oauth_secret".into());
        base.insert("ANTHROPIC_AUTH_TOKEN".into(), "legacy_auth".into());
        base.insert("PATH".into(), "/usr/bin".into());

        let out = build_cli_env(
            "claude-code",
            CliCredentialMode::Bridge,
            Some("http://127.0.0.1:8081"),
            None,
            &base,
        );
        assert!(!out.contains_key("CLAUDE_CODE_OAUTH_TOKEN"));
        assert!(!out.contains_key("ANTHROPIC_AUTH_TOKEN"));
        assert_eq!(out.get("ANTHROPIC_BASE_URL").map(String::as_str), Some("http://127.0.0.1:8081"));
        assert_eq!(out.get("ANTHROPIC_API_KEY").map(String::as_str), Some("mateone-local-bridge"));
        assert!(out.get("NO_PROXY").unwrap().contains("127.0.0.1"));
        assert_eq!(out.get("TERM").map(String::as_str), Some("dumb"));
    }

    #[test]
    fn builds_command_specs_for_all_cli_peers() {
        let cc = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "claude-code".into(),
            cwd: "/tmp".into(),
            prompt: "Explain main.rs".into(),
            model: Some("claude-sonnet-4-6".into()),
            permission_mode: Some("plan".into()),
            resume_session_id: Some("sess_abc".into()),
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert_eq!(cc.binary, "claude");
        assert!(cc.args.contains(&"--output-format".into()));
        assert!(cc.args.contains(&"stream-json".into()));
        assert!(cc.args.contains(&"--include-partial-messages".into()));
        assert!(cc.args.contains(&"--resume".into()));
        assert!(cc.args.contains(&"plan".into()));

        let codex = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "codex".into(),
            cwd: "/tmp/repo".into(),
            prompt: "Run tests".into(),
            model: Some("gpt-5.4".into()),
            permission_mode: Some("acceptEdits".into()),
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert_eq!(codex.binary, "codex");
        assert_eq!(codex.args[0], "exec");
        assert!(codex.args.contains(&"--json".into()));
        assert!(codex.args.contains(&"workspace-write".into()));

        let kimi = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "kimi".into(),
            cwd: "/tmp".into(),
            prompt: "你好".into(),
            model: Some("kimi-k2.5".into()),
            permission_mode: Some("plan".into()),
            resume_session_id: Some("ks_1".into()),
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert_eq!(kimi.binary, "kimi");
        assert!(!kimi.args.contains(&"--plan".into()));
        assert!(!kimi.args.contains(&"--auto".into()));
        assert!(kimi.args.contains(&"stream-json".into()));
        assert!(kimi.args.contains(&"-S".into()));

        let kimi_bypass = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "kimi".into(),
            cwd: "/tmp".into(),
            prompt: "Run".into(),
            model: None,
            permission_mode: Some("bypassPermissions".into()),
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert!(!kimi_bypass.args.contains(&"--auto".into()));
        assert!(kimi_bypass.args.contains(&"-y".into()));

        let qoder = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "qoder".into(),
            cwd: "/tmp".into(),
            prompt: "Analyze".into(),
            model: Some("qwen3-coder-plus".into()),
            permission_mode: Some("bypassPermissions".into()),
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert_eq!(qoder.binary, "qodercli");
        assert!(qoder.args.contains(&"-f".into()));
        assert!(qoder.args.contains(&"--yolo".into()));

        let cursor = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "cursor".into(),
            cwd: "/tmp".into(),
            prompt: "Fix bug".into(),
            model: None,
            permission_mode: Some("plan".into()),
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
        });
        assert_eq!(cursor.binary, "cursor-agent");
        assert!(cursor.args.contains(&"--stream-partial-output".into()));
        assert!(cursor.args.contains(&"--plan".into()));
    }

    #[test]
    fn parses_claude_codex_and_pi_ndjson_lines() {
        let cc_partial = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Token"}}}"#;
        let (pevs_cc, pmeta_cc) = parse_cli_output_line("claude-code", cc_partial);
        assert!(pmeta_cc.is_partial_stream_delta);
        assert_eq!(pevs_cc, vec![CliStreamEvent::Delta { delta: "Token".into() }]);

        let cc_think_partial = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Plan step"}}}"#;
        let (tevs_cc, tmeta_cc) = parse_cli_output_line("claude-code", cc_think_partial);
        assert!(tmeta_cc.is_partial_stream_delta);
        assert_eq!(tevs_cc, vec![CliStreamEvent::Thinking { delta: "Plan step".into() }]);

        let cc_line = r#"{"type":"assistant","session_id":"cc_123","message":{"content":[{"type":"thinking","thinking":"Inspecting tree"},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}},{"type":"text","text":"Hello world"}]}}"#;
        let (evs, meta) = parse_cli_output_line("claude-code", cc_line);
        assert_eq!(meta.external_session_id.as_deref(), Some("cc_123"));
        assert_eq!(evs.len(), 3);
        assert!(matches!(evs[0], CliStreamEvent::Thinking { .. }));
        assert!(matches!(evs[1], CliStreamEvent::ToolCall { .. }));
        assert!(matches!(evs[2], CliStreamEvent::Delta { .. }));

        let codex_line = r#"{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"Codex reply"}}"#;
        let (cevs, _) = parse_cli_output_line("codex", codex_line);
        assert_eq!(cevs.len(), 1);
        assert!(matches!(cevs[0], CliStreamEvent::Delta { ref delta } if delta == "Codex reply"));

        let pi_line = r#"{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Pi chunk"}}"#;
        let (pevs, _) = parse_cli_output_line("pi", pi_line);
        assert_eq!(pevs.len(), 1);
        assert!(matches!(pevs[0], CliStreamEvent::Delta { ref delta } if delta == "Pi chunk"));

        let kimi_meta = r#"{"role":"meta","type":"system.version","version":"2.4.1"}"#;
        let (mevs, _) = parse_cli_output_line("kimi-code", kimi_meta);
        assert!(mevs.is_empty());

        let kimi_msg = r#"{"role":"assistant","content":"Kimi reply"}"#;
        let (kevs, _) = parse_cli_output_line("kimi-code", kimi_msg);
        assert_eq!(kevs, vec![CliStreamEvent::Delta { delta: "Kimi reply".into() }]);
    }

    #[tokio::test]
    async fn active_cli_turns_cancels_registered_turn() {
        let reg = ActiveCliTurns::new();
        let rx = reg.register("turn_test_1");
        assert!(reg.cancel("turn_test_1"));
        assert!(!reg.cancel("turn_test_1"));
        assert!(rx.await.is_ok());
    }

    #[test]
    fn kimi_login_probe_distinguishes_empty_from_valid_credentials() {
        let dir = std::env::temp_dir().join(format!("mateone_kimi_probe_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("credentials")).unwrap();
        std::fs::create_dir_all(dir.join("oauth")).unwrap();

        // Empty OAuth json + 0-byte oauth marker + empty api_key in config.toml -> not logged in
        std::fs::write(
            dir.join("credentials/kimi-code.json"),
            r#"{"access_token":"","refresh_token":"","expires_at":0,"scope":"kimi-code","token_type":"Bearer","expires_in":0}"#,
        )
        .unwrap();
        std::fs::write(dir.join("oauth/kimi-code"), b"").unwrap();
        std::fs::write(
            dir.join("config.toml"),
            "default_model = \"kimi-code/k3\"\n[providers.\"managed:kimi-code\"]\ntype = \"kimi\"\napi_key = \"\"\n[models.\"kimi-code/k3\"]\nprovider = \"managed:kimi-code\"\n[models.\"kimi-code/kimi-for-coding\"]\nprovider = \"managed:kimi-code\"\n",
        )
        .unwrap();

        let (logged, summary) = probe_kimi_login_in_dir(Some(&dir), |_| None);
        assert!(!logged);
        assert!(summary.unwrap_or_default().contains("kimi login"));

        let models = read_kimi_configured_models_in_dir(Some(&dir));
        assert_eq!(models, vec!["kimi-code/k3", "kimi-code/kimi-for-coding"]);

        // Non-empty access_token -> logged in
        std::fs::write(
            dir.join("credentials/kimi-code.json"),
            r#"{"access_token":"tok_abc123","refresh_token":"ref_xyz","expires_at":0}"#,
        )
        .unwrap();
        let (logged2, _) = probe_kimi_login_in_dir(Some(&dir), |_| None);
        assert!(logged2);

        // Fallback to config.toml api_key when credentials json is cleared
        std::fs::write(dir.join("credentials/kimi-code.json"), r#"{"access_token":""}"#).unwrap();
        std::fs::write(
            dir.join("config.toml"),
            "default_model = \"kimi-code/k3\"\n[providers.\"managed:kimi-code\"]\napi_key = \"sk-kimi-123\"\n",
        )
        .unwrap();
        let (logged3, src3) = probe_kimi_login_in_dir(Some(&dir), |_| None);
        assert!(logged3);
        assert_eq!(src3.as_deref(), Some("~/.kimi-code/config.toml"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn kimi_bridge_env_and_command_spec_and_error_classification() {
        let mut base = BTreeMap::new();
        base.insert("PATH".into(), "/usr/bin".into());

        let env = build_cli_env_for_request(
            "kimi-code",
            CliCredentialMode::Bridge,
            Some("http://127.0.0.1:8081"),
            None,
            Some("kimi-code/k3"),
            &base,
        );
        assert_eq!(env.get("KIMI_MODEL_PROVIDER_TYPE").map(String::as_str), Some("kimi"));
        assert_eq!(env.get("KIMI_MODEL_BASE_URL").map(String::as_str), Some("http://127.0.0.1:8081/v1"));
        assert_eq!(env.get("KIMI_MODEL_API_KEY").map(String::as_str), Some("mateone-local-bridge"));
        assert_eq!(env.get("KIMI_MODEL_NAME").map(String::as_str), Some("kimi-code/k3"));
        assert!(env.get("KIMI_CODE_HOME").is_some_and(|v| v.contains("kimi-bridge-home")));

        let (hint_evs, hint_meta) = parse_cli_output_line(
            "kimi-code",
            r#"{"role":"meta","type":"session.resume_hint","session_id":"session_123"}"#,
        );
        assert!(hint_evs.is_empty());
        assert_eq!(hint_meta.external_session_id.as_deref(), Some("session_123"));

        let bridge_spec = build_cli_command_spec(&CliTurnStreamRequest {
            harness_kind: "kimi-code".into(),
            cwd: "/tmp".into(),
            prompt: "hi".into(),
            model: Some("kimi-code/k3".into()),
            permission_mode: None,
            resume_session_id: None,
            credential_mode: CliCredentialMode::Bridge,
            base_url: Some("http://127.0.0.1:8081".into()),
            api_key: None,
            binary_path: None,
        });
        assert!(!bridge_spec.args.contains(&"-m".into()));

        let err_msg = classify_cli_error(
            "kimi-code",
            "error: failed to run prompt: provider managed:kimi-code has no credential configured",
            1,
        );
        assert!(err_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
        assert!(err_msg.contains("kimi login"));
    }

    #[test]
    fn gemini_and_cursor_login_probes_reject_empty_settings_and_accept_real_tokens() {
        let gdir = std::env::temp_dir().join(format!("mateone_gemini_probe_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&gdir).unwrap();
        std::fs::write(gdir.join("settings.json"), r#"{"security":{"auth":{}}}"#).unwrap();
        let (g_logged, _) = probe_gemini_login_in_dir(Some(&gdir), |_| None);
        assert!(!g_logged);

        std::fs::write(gdir.join("oauth_creds.json"), r#"{"access_token":"ya29.real"}"#).unwrap();
        let (g_logged2, g_src2) = probe_gemini_login_in_dir(Some(&gdir), |_| None);
        assert!(g_logged2);
        assert_eq!(g_src2.as_deref(), Some("~/.gemini/oauth_creds.json"));
        let _ = std::fs::remove_dir_all(&gdir);

        let cdir = std::env::temp_dir().join(format!("mateone_cursor_probe_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&cdir).unwrap();
        std::fs::write(cdir.join("cli-config.json"), r#"{"version":1}"#).unwrap();
        std::fs::write(cdir.join("agent-cli-state.json"), r#"{"version":1}"#).unwrap();
        let (c_logged, _) = probe_cursor_login_in_dir(Some(&cdir), |_| None);
        assert!(!c_logged);

        std::fs::write(cdir.join("auth.json"), r#"{"accessToken":"cur_tok_123"}"#).unwrap();
        let (c_logged2, c_src2) = probe_cursor_login_in_dir(Some(&cdir), |_| None);
        assert!(c_logged2);
        assert_eq!(c_src2.as_deref(), Some("~/.cursor/auth.json"));
        let _ = std::fs::remove_dir_all(&cdir);
    }

    #[test]
    fn classify_cli_error_detects_gemini_cursor_and_empty_output() {
        let gem_msg = classify_cli_error(
            "gemini-cli",
            "Please set an Auth method in your /Users/mate/.gemini/settings.json",
            1,
        );
        assert!(gem_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
        assert!(gem_msg.contains("gemini"));

        let cur_msg = classify_cli_error(
            "cursor-agent",
            "Error: Authentication required. Please run 'agent login' first, or set CURSOR_API_KEY.",
            1,
        );
        assert!(cur_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
        assert!(cur_msg.contains("cursor-agent login"));

        let empty_msg = format_empty_cli_output_error("opencode", "", 0);
        assert!(empty_msg.contains("without producing any output"));
    }

    #[test]
    fn opencode_and_gemini_bridge_env_and_deep_probes_work() {
        let mut base = BTreeMap::new();
        base.insert("PATH".into(), "/usr/bin".into());

        let oc_env = build_cli_env_for_request(
            "opencode",
            CliCredentialMode::Bridge,
            Some("http://127.0.0.1:8081"),
            None,
            Some("gemma4:latest"),
            &base,
        );
        let cfg_raw = oc_env.get("OPENCODE_CONFIG_CONTENT").expect("opencode config");
        let cfg_val: Value = serde_json::from_str(cfg_raw).unwrap();
        assert_eq!(cfg_val["model"], "mateone/gemma4:latest");
        assert_eq!(
            cfg_val["provider"]["mateone"]["options"]["baseURL"],
            "http://127.0.0.1:8081/v1"
        );

        let gem_env = build_cli_env_for_request(
            "gemini-cli",
            CliCredentialMode::Bridge,
            Some("http://127.0.0.1:8081"),
            None,
            None,
            &base,
        );
        assert_eq!(
            gem_env.get("GOOGLE_GEMINI_BASE_URL").map(String::as_str),
            Some("http://127.0.0.1:8081")
        );
        assert_eq!(
            gem_env.get("GEMINI_API_KEY").map(String::as_str),
            Some("mateone-local-bridge")
        );

        let dir = std::env::temp_dir().join(format!("mateone_oc_probe_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("auth.json"), "{}").unwrap();
        let (oc_ok1, _) = probe_opencode_login_in_dir(Some(&dir), None, |_| None);
        assert!(!oc_ok1);

        std::fs::write(dir.join("auth.json"), r#"{"openai":{"key":"sk-123"}}"#).unwrap();
        let (oc_ok2, _) = probe_opencode_login_in_dir(Some(&dir), None, |_| None);
        assert!(oc_ok2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_claude_live_tool_start_cursor_tool_and_pi_thinking_events() {
        let (c_evs, _) = parse_cli_output_line(
            "claude-code",
            r#"{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use","id":"tu_1","name":"Bash"}}}"#,
        );
        assert_eq!(
            c_evs,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "tu_1".into(),
                tool_name: "Bash".into(),
                input_preview: String::new(),
            }]
        );

        let (cur_t, _) = parse_cli_output_line(
            "cursor-agent",
            r#"{"type":"thinking","subtype":"delta","text":"Checking repo"}"#,
        );
        assert_eq!(
            cur_t,
            vec![CliStreamEvent::Thinking {
                delta: "Checking repo".into()
            }]
        );

        let (cur_tc, _) = parse_cli_output_line(
            "cursor-agent",
            r#"{"type":"tool_call","subtype":"started","call_id":"cur_1","tool_call":{"readToolCall":{"args":{"path":"README.md"}}}}"#,
        );
        assert!(matches!(
            cur_tc.first(),
            Some(CliStreamEvent::ToolCall { tool_call_id, tool_name, .. }) if tool_call_id == "cur_1" && tool_name == "read"
        ));

        let (pi_th, _) = parse_cli_output_line(
            "pi",
            r#"{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","delta":"Step by step"}}"#,
        );
        assert_eq!(
            pi_th,
            vec![CliStreamEvent::Thinking {
                delta: "Step by step".into()
            }]
        );
    }
}
