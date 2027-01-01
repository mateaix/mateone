use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use mateone_collections::{FxHashMap, Mutex};
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;

use crate::change_set::FileChangeEntry;
use crate::permission_gate::{PermissionGate, PermissionOption};
use crate::turn_guard::PoolStats;

pub(super) const CLAUDE_SENSITIVE_ENV_KEYS: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
    "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_CUSTOM_HEADERS",
];

pub(super) const CODEX_SENSITIVE_ENV_KEYS: &[&str] = &[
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub install_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub writable: Option<bool>,
    pub default_models: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_model: Option<String>,
    pub capabilities: CliCapabilities,
}

pub(crate) fn classify_install_source(resolved_path: &str) -> String {
    let norm = std::fs::canonicalize(resolved_path)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| resolved_path.to_string());
    let lower = norm.to_ascii_lowercase();
    if lower.contains("/cellar/") || lower.contains("/homebrew/") || lower.starts_with("/opt/homebrew/") {
        "homebrew".to_string()
    } else if lower.contains("/.volta/") || lower.contains("\\volta\\") {
        "volta".to_string()
    } else if lower.contains("/mise/") || lower.contains("\\mise\\") {
        "mise".to_string()
    } else if lower.contains("/node_modules/") || lower.contains("\\node_modules\\") || lower.contains("/npm/") {
        "npm".to_string()
    } else if lower.contains(".app/contents/") {
        "app-bundle".to_string()
    } else {
        "standalone".to_string()
    }
}

pub(crate) fn check_install_writable(resolved_path: &str) -> bool {
    let path = std::path::Path::new(resolved_path);
    let check_target = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let parent = check_target.parent().unwrap_or(&check_target);
    let target_readonly = std::fs::metadata(&check_target)
        .map(|m| m.permissions().readonly())
        .unwrap_or(false);
    let parent_readonly = std::fs::metadata(parent)
        .map(|m| m.permissions().readonly())
        .unwrap_or(true);
    if target_readonly || parent_readonly {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if let Ok(meta) = std::fs::metadata(parent) {
            if meta.permissions().mode() & 0o222 == 0 {
                return false;
            }
            if let Some(home) = std::env::var_os("HOME") {
                if let Ok(home_meta) = std::fs::metadata(home) {
                    // Reject root- or admin-owned shared dirs (e.g. /usr/local/bin mode 0755)
                    if meta.uid() != home_meta.uid() && (meta.permissions().mode() & 0o002) == 0 {
                        return false;
                    }
                }
            }
        }
    }
    let lower = check_target.to_string_lossy().to_ascii_lowercase();
    !(lower.starts_with("/usr/bin/") || lower.starts_with("/system/") || lower.starts_with("/applications/"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CliCredentialMode {
    #[default]
    Native,
    Bridge,
    Custom,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliImageAttachment {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub data_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliTurnStreamRequest {
    pub harness_kind: String,
    pub cwd: String,
    pub prompt: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub interactive_permissions: Option<bool>,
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
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    #[serde(default)]
    pub system_prompt: Option<String>,
    #[serde(default)]
    pub images: Vec<CliImageAttachment>,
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
    Status {
        stage: String,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    Thinking {
        delta: String,
    },
    ToolCall {
        tool_call_id: String,
        tool_name: String,
        input_preview: String,
    },
    ToolOutputDelta {
        tool_call_id: String,
        delta: String,
    },
    ToolResult {
        tool_call_id: String,
        tool_name: String,
        output_preview: String,
        is_error: bool,
    },
    PermissionRequest {
        request_id: String,
        turn_id: String,
        harness: String,
        kind: String,
        title: String,
        detail: String,
        risk_level: String,
        risk_reasons: Vec<String>,
        options: Vec<PermissionOption>,
    },
    PermissionResolved {
        request_id: String,
        decision: String,
        option_id: Option<String>,
    },
    UsageUpdate {
        input_tokens: u64,
        output_tokens: u64,
    },
    TurnChangeSet {
        turn_id: String,
        session_id: String,
        worktree_branch: Option<String>,
        files_count: usize,
        total_added: usize,
        total_removed: usize,
        files: Vec<FileChangeEntry>,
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
        #[serde(skip_serializing_if = "Option::is_none")]
        resolved_model: Option<String>,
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

#[derive(Debug, Clone)]
pub struct ActiveTurnMeta {
    pub turn_id: String,
    pub harness: String,
    pub cwd: String,
    pub pid: u32,
    pub started_at: Instant,
}

const CLOSED_SESSION_RETENTION: Duration = Duration::from_secs(10 * 60);

#[derive(Default)]
pub struct ActiveCliTurns {
    handles: Mutex<FxHashMap<String, oneshot::Sender<()>>>,
    turn_metas: Mutex<FxHashMap<String, ActiveTurnMeta>>,
    turn_sessions: Mutex<FxHashMap<String, String>>,
    closed_sessions: Mutex<FxHashMap<String, Instant>>,
    pub codex_pool: Arc<crate::codex_app_server::CodexAppServerPool>,
    pub acp_pool: Arc<crate::acp_client::AcpProcessPool>,
    pub permission_gate: Arc<PermissionGate>,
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
        self.register_for_session(turn_id, None)
    }

    pub fn register_for_session(
        &self,
        turn_id: &str,
        session_id: Option<&str>,
    ) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        self.handles.lock().insert(turn_id.to_string(), tx);
        if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
            self.turn_sessions
                .lock()
                .insert(turn_id.to_string(), sid.to_string());
        }
        rx
    }

    pub fn is_session_closed(&self, session_id: &str) -> bool {
        let sid = session_id.trim();
        if sid.is_empty() {
            return false;
        }
        let mut closed = self.closed_sessions.lock();
        if let Some(&closed_at) = closed.get(sid) {
            if closed_at.elapsed() < CLOSED_SESSION_RETENTION {
                return true;
            }
            closed.remove(sid);
        }
        false
    }

    pub fn mark_session_closed(&self, session_id: &str) -> usize {
        let sid = session_id.trim();
        if sid.is_empty() {
            return 0;
        }
        let now = Instant::now();
        {
            let mut closed = self.closed_sessions.lock();
            closed.retain(|_, ts| now.saturating_duration_since(*ts) < CLOSED_SESSION_RETENTION);
            closed.insert(sid.to_string(), now);
        }
        let turn_ids: Vec<String> = {
            let map = self.turn_sessions.lock();
            map.iter()
                .filter(|(_, s)| s.as_str() == sid)
                .map(|(tid, _)| tid.clone())
                .collect()
        };
        let mut cancelled = 0usize;
        for tid in turn_ids {
            if self.cancel(&tid) {
                cancelled += 1;
            }
        }
        cancelled
    }

    pub fn update_turn_meta(&self, turn_id: &str, harness: &str, cwd: &str, pid: u32) {
        self.turn_metas.lock().insert(
            turn_id.to_string(),
            ActiveTurnMeta {
                turn_id: turn_id.to_string(),
                harness: harness.to_string(),
                cwd: cwd.to_string(),
                pid,
                started_at: Instant::now(),
            },
        );
    }

    pub fn list_active_turns(&self) -> Vec<ActiveTurnMeta> {
        self.turn_metas.lock().values().cloned().collect()
    }

    pub fn remove(&self, turn_id: &str) {
        self.handles.lock().remove(turn_id);
        self.turn_metas.lock().remove(turn_id);
        self.turn_sessions.lock().remove(turn_id);
        self.permission_gate.cancel_for_turn(turn_id);
    }

    pub fn cancel(&self, turn_id: &str) -> bool {
        self.permission_gate.cancel_for_turn(turn_id);
        self.turn_metas.lock().remove(turn_id);
        self.turn_sessions.lock().remove(turn_id);
        if let Some(tx) = self.handles.lock().remove(turn_id) {
            let _ = tx.send(());
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mark_session_closed_cancels_only_target_session_and_flags_tombstone() {
        let turns = ActiveCliTurns::new();
        let mut rx_a1 = turns.register_for_session("t_a1", Some("sess_a"));
        let mut rx_a2 = turns.register_for_session("t_a2", Some("sess_a"));
        let mut rx_b1 = turns.register_for_session("t_b1", Some("sess_b"));

        assert!(!turns.is_session_closed("sess_a"));
        assert!(!turns.is_session_closed("sess_b"));

        let cancelled = turns.mark_session_closed("sess_a");
        assert_eq!(cancelled, 2);
        assert!(turns.is_session_closed("sess_a"));
        assert!(!turns.is_session_closed("sess_b"));

        assert!(rx_a1.try_recv().is_ok());
        assert!(rx_a2.try_recv().is_ok());
        assert!(rx_b1.try_recv().is_err());
    }
}
