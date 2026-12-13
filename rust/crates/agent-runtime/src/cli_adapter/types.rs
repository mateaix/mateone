use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use mateone_collections::{FxHashMap, Mutex};
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;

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
