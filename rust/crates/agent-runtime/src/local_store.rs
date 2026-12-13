use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSession {
    pub id: String,
    pub account_id: String,
    pub title: String,
    pub harness_kind: String,
    pub provider_id: Option<String>,
    pub model_id: Option<String>,
    pub working_dir: String,
    pub status: String,
    pub snoozed_until: Option<i64>,
    pub archived_at: Option<i64>,
    pub last_user_message_at: Option<i64>,
    pub last_assistant_message_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub source: String,
    pub im_inbox_bound: bool,
    #[serde(default)]
    pub synced_remote_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionView {
    pub session: LocalSession,
    pub inbox_section: String,
    pub priority_rank: i32,
    pub message_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMessage {
    pub id: String,
    pub session_id: String,
    pub seq: i64,
    pub role: String,
    pub harness_kind: Option<String>,
    pub sender_name: Option<String>,
    pub content_text: String,
    pub usage_json: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionDetailView {
    pub session: LocalSessionView,
    pub messages: Vec<LocalMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInboxGrouped {
    pub inbox: Vec<LocalSessionView>,
    pub working: Vec<LocalSessionView>,
    pub snoozed: Vec<LocalSessionView>,
    pub archived: Vec<LocalSessionView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBot {
    pub id: String,
    pub name: String,
    pub role_prompt: Option<String>,
    pub system_prompt: Option<String>,
    pub default_harness: String,
    pub default_model: Option<String>,
    pub avatar_emoji: Option<String>,
    pub version: i32,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub synced_remote_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalCustomProvider {
    pub id: String,
    pub name: String,
    pub protocol_type: String,
    pub base_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    pub api_key_masked: String,
    pub models_json: String,
    pub share_enabled: bool,
    pub enabled: bool,
    pub owned_by_caller: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalCustomProviderPublic {
    pub id: String,
    pub name: String,
    pub protocol_type: String,
    pub base_url: String,
    pub api_key_masked: String,
    pub models_json: String,
    pub share_enabled: bool,
    pub enabled: bool,
    pub owned_by_caller: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFavorite {
    pub id: String,
    pub provider_id: String,
    pub model_id: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMemory {
    pub id: String,
    pub scope: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalGoal {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub status: String,
    pub progress_pct: i32,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImBinding {
    pub id: String,
    pub account_id: String,
    pub platform: String,
    pub external_channel_id: String,
    pub session_id: String,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default = "default_group_policy")]
    pub group_policy: String,
    #[serde(default)]
    pub credentials_masked: String,
    #[serde(default)]
    credentials_secret: Option<String>,
    #[serde(default)]
    pub sync_cursor: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImBindingPublic {
    pub id: String,
    pub account_id: String,
    pub platform: String,
    pub external_channel_id: String,
    pub session_id: String,
    pub bot_id: Option<String>,
    pub working_dir: Option<String>,
    pub group_policy: String,
    pub credentials_masked: String,
    pub sync_cursor: Option<String>,
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImMessage {
    pub id: String,
    pub binding_id: String,
    pub direction: String,
    pub external_message_id: String,
    pub sender_id: String,
    pub content_text: String,
    pub status: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImDefaults {
    #[serde(default)]
    pub default_bot_id: Option<String>,
    #[serde(default)]
    pub default_working_dir: Option<String>,
    #[serde(default = "default_group_policy")]
    pub group_policy: String,
    #[serde(default = "default_true")]
    pub auto_chunk: bool,
}

impl Default for LocalImDefaults {
    fn default() -> Self {
        Self {
            default_bot_id: None,
            default_working_dir: None,
            group_policy: default_group_policy(),
            auto_chunk: true,
        }
    }
}

fn default_group_policy() -> String {
    "mention_only".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PersistedWorkspaceData {
    #[serde(default = "default_schema_version")]
    schema_version: u32,
    #[serde(default)]
    sessions: Vec<LocalSession>,
    #[serde(default)]
    messages: BTreeMap<String, Vec<LocalMessage>>,
    #[serde(default)]
    bots: Vec<LocalBot>,
    #[serde(default)]
    providers: Vec<LocalCustomProvider>,
    #[serde(default)]
    favorites: Vec<LocalFavorite>,
    #[serde(default)]
    memories: Vec<LocalMemory>,
    #[serde(default)]
    goals: Vec<LocalGoal>,
    #[serde(default)]
    im_bindings: Vec<LocalImBinding>,
    #[serde(default)]
    im_messages: BTreeMap<String, Vec<LocalImMessage>>,
    #[serde(default)]
    im_defaults: LocalImDefaults,
}

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalSessionReq {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub harness_kind: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub im_inbox_bound: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLocalSessionReq {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppendLocalMessageReq {
    pub role: String,
    #[serde(default)]
    pub harness_kind: Option<String>,
    #[serde(default)]
    pub sender_name: Option<String>,
    pub content_text: String,
    #[serde(default)]
    pub usage_json: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffLocalSessionReq {
    pub target_harness: String,
    #[serde(default)]
    pub summary_text: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnoozeLocalSessionReq {
    #[serde(default)]
    pub snooze_until: Option<i64>,
    #[serde(default)]
    pub snoozed_until: Option<i64>,
    #[serde(default)]
    pub minutes: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalBotReq {
    pub name: String,
    #[serde(default)]
    pub role_prompt: Option<String>,
    #[serde(default)]
    pub system_prompt: Option<String>,
    #[serde(default)]
    pub default_harness: Option<String>,
    #[serde(default)]
    pub default_model: Option<String>,
    #[serde(default)]
    pub avatar_emoji: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalProviderReq {
    pub name: String,
    #[serde(default)]
    pub protocol_type: Option<String>,
    pub base_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub models_json: Option<String>,
    #[serde(default)]
    pub share_enabled: Option<bool>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleLocalFavoriteReq {
    pub provider_id: String,
    pub model_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalMemoryReq {
    #[serde(default)]
    pub scope: Option<String>,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalGoalReq {
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub progress_pct: Option<i32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalImBindingReq {
    pub platform: String,
    pub external_channel_id: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub credentials: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLocalImBindingReq {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub credentials: Option<String>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLocalImDefaultsReq {
    #[serde(default)]
    pub default_bot_id: Option<String>,
    #[serde(default)]
    pub default_working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub auto_chunk: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalStoreStats {
    pub db_path: String,
    pub sessions_count: usize,
    pub unsynced_sessions_count: usize,
    pub messages_count: usize,
    pub bots_count: usize,
    pub providers_count: usize,
    pub favorites_count: usize,
    pub memories_count: usize,
    pub goals_count: usize,
}

pub struct LocalWorkspaceStore {
    path: PathBuf,
    data: RwLock<PersistedWorkspaceData>,
}

impl LocalWorkspaceStore {
    pub fn default_store_path() -> PathBuf {
        if let Ok(explicit_dir) = std::env::var("MATEONE_DATA_DIR") {
            let trimmed = explicit_dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("local-workspace.json");
            }
        }
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_else(|_| ".".to_string());
        PathBuf::from(home).join(".mateone").join("local-workspace.json")
    }

    pub fn open_default() -> Self {
        Self::open_at(Self::default_store_path())
    }

    pub fn open_at<P: Into<PathBuf>>(path: P) -> Self {
        let path = path.into();
        let data = load_or_default(&path);
        Self {
            path,
            data: RwLock::new(data),
        }
    }

    pub fn db_path(&self) -> &Path {
        &self.path
    }

    pub fn stats(&self) -> LocalStoreStats {
        let guard = self.data.read();
        let messages_count = guard.messages.values().map(Vec::len).sum();
        let unsynced_sessions_count = guard
            .sessions
            .iter()
            .filter(|s| s.synced_remote_id.is_none() && s.source != "arena")
            .count();
        LocalStoreStats {
            db_path: self.path.display().to_string(),
            sessions_count: guard.sessions.len(),
            unsynced_sessions_count,
            messages_count,
            bots_count: guard.bots.len(),
            providers_count: guard.providers.len(),
            favorites_count: guard.favorites.len(),
            memories_count: guard.memories.len(),
            goals_count: guard.goals.len(),
        }
    }

    fn persist_locked(&self, guard: &PersistedWorkspaceData) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create data dir failed: {e}"))?;
        }
        let json =
            serde_json::to_string_pretty(guard).map_err(|e| format!("serialize store: {e}"))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json.as_bytes()).map_err(|e| format!("write temp store: {e}"))?;
        if let Err(e) = fs::rename(&tmp, &self.path) {
            // Windows rename may fail if destination exists
            let _ = fs::remove_file(&self.path);
            fs::rename(&tmp, &self.path)
                .map_err(|e2| format!("atomic store replace failed ({e}; {e2})"))?;
        }
        Ok(())
    }

    pub fn list_sessions(&self, include_arena: bool) -> Vec<LocalSessionView> {
        let guard = self.data.read();
        let now = Utc::now().timestamp_millis();
        let mut out: Vec<LocalSessionView> = guard
            .sessions
            .iter()
            .filter(|s| include_arena || s.source != "arena")
            .map(|s| {
                let msg_count = guard.messages.get(&s.id).map(Vec::len).unwrap_or(0);
                build_session_view(s.clone(), msg_count, now)
            })
            .collect();
        out.sort_by(|a, b| {
            a.priority_rank
                .cmp(&b.priority_rank)
                .then_with(|| b.session.updated_at.cmp(&a.session.updated_at))
        });
        out
    }

    pub fn inbox_grouped(&self) -> LocalInboxGrouped {
        let all = self.list_sessions(false);
        let mut grouped = LocalInboxGrouped {
            inbox: Vec::new(),
            working: Vec::new(),
            snoozed: Vec::new(),
            archived: Vec::new(),
        };
        for item in all {
            match item.inbox_section.as_str() {
                "working" => grouped.working.push(item),
                "snoozed" => grouped.snoozed.push(item),
                "archived" => grouped.archived.push(item),
                _ => grouped.inbox.push(item),
            }
        }
        grouped
    }

    pub fn create_session(&self, req: CreateLocalSessionReq) -> Result<LocalSessionView, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let id = format!("loc_{}", Uuid::new_v4().simple());
        let session = LocalSession {
            id: id.clone(),
            account_id: "local-offline".to_string(),
            title: req
                .title
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| "New Conversation".to_string()),
            harness_kind: req
                .harness_kind
                .map(|h| h.trim().to_string())
                .filter(|h| !h.is_empty())
                .unwrap_or_else(|| "claude-code".to_string()),
            provider_id: req.provider_id.filter(|v| !v.trim().is_empty()),
            model_id: req.model_id.filter(|v| !v.trim().is_empty()),
            working_dir: req
                .working_dir
                .map(|w| w.trim().to_string())
                .filter(|w| !w.is_empty())
                .unwrap_or_else(|| ".".to_string()),
            status: "active".to_string(),
            snoozed_until: None,
            archived_at: None,
            last_user_message_at: None,
            last_assistant_message_at: None,
            created_at: now,
            updated_at: now,
            source: req
                .source
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "desktop-local".to_string()),
            im_inbox_bound: req.im_inbox_bound.unwrap_or(false),
            synced_remote_id: None,
        };
        guard.sessions.insert(0, session.clone());
        guard.messages.entry(id).or_default();
        self.persist_locked(&guard)?;
        Ok(build_session_view(session, 0, now))
    }

    pub fn get_session_detail(&self, id: &str) -> Option<LocalSessionDetailView> {
        let guard = self.data.read();
        let session = guard.sessions.iter().find(|s| s.id == id)?.clone();
        let messages = guard.messages.get(id).cloned().unwrap_or_default();
        let now = Utc::now().timestamp_millis();
        Some(LocalSessionDetailView {
            session: build_session_view(session, messages.len(), now),
            messages,
        })
    }

    pub fn patch_session(&self, id: &str, req: PatchLocalSessionReq) -> Result<Option<LocalSessionView>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(pos) = guard.sessions.iter().position(|s| s.id == id) else {
            return Ok(None);
        };
        {
            let s = &mut guard.sessions[pos];
            if let Some(title) = req.title {
                let clean = title.trim().to_string();
                if !clean.is_empty() {
                    s.title = clean;
                }
            }
            if let Some(status) = req.status {
                s.status = status;
            }
            if let Some(pid) = req.provider_id {
                s.provider_id = if pid.trim().is_empty() { None } else { Some(pid) };
            }
            if let Some(mid) = req.model_id {
                s.model_id = if mid.trim().is_empty() { None } else { Some(mid) };
            }
            if let Some(wd) = req.working_dir {
                let clean = wd.trim().to_string();
                if !clean.is_empty() {
                    s.working_dir = clean;
                }
            }
            s.updated_at = now;
        }
        let updated = guard.sessions[pos].clone();
        let msg_count = guard.messages.get(id).map(Vec::len).unwrap_or(0);
        self.persist_locked(&guard)?;
        Ok(Some(build_session_view(updated, msg_count, now)))
    }

    pub fn delete_session(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev_len = guard.sessions.len();
        guard.sessions.retain(|s| s.id != id);
        guard.messages.remove(id);
        let removed = guard.sessions.len() != prev_len;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn append_message(
        &self,
        session_id: &str,
        req: AppendLocalMessageReq,
    ) -> Result<Option<LocalMessage>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(s_pos) = guard.sessions.iter().position(|s| s.id == session_id) else {
            return Ok(None);
        };
        let next_seq = guard
            .messages
            .get(session_id)
            .and_then(|msgs| msgs.last().map(|m| m.seq + 1))
            .unwrap_or(1);
        let msg = LocalMessage {
            id: format!("lmsg_{}", Uuid::new_v4().simple()),
            session_id: session_id.to_string(),
            seq: next_seq,
            role: req.role.clone(),
            harness_kind: req.harness_kind,
            sender_name: req.sender_name,
            content_text: req.content_text,
            usage_json: req.usage_json,
            created_at: now,
        };
        guard
            .messages
            .entry(session_id.to_string())
            .or_default()
            .push(msg.clone());
        {
            let s = &mut guard.sessions[s_pos];
            if req.role == "user" {
                s.last_user_message_at = Some(now);
                // Clear snooze when user resumes conversation
                if s.snoozed_until.is_some() {
                    s.snoozed_until = None;
                }
                if s.status == "archived" {
                    s.status = "active".to_string();
                    s.archived_at = None;
                }
            } else if req.role == "assistant" {
                s.last_assistant_message_at = Some(now);
            }
            s.updated_at = now;
        }
        self.persist_locked(&guard)?;
        Ok(Some(msg))
    }

    pub fn truncate_messages_from(&self, session_id: &str, from_seq: i64) -> Result<usize, String> {
        let mut guard = self.data.write();
        let Some(msgs) = guard.messages.get_mut(session_id) else {
            return Ok(0);
        };
        let before = msgs.len();
        msgs.retain(|m| m.seq < from_seq);
        let removed = before.saturating_sub(msgs.len());
        if removed > 0 {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn handoff_session(
        &self,
        id: &str,
        req: HandoffLocalSessionReq,
    ) -> Result<Option<LocalSessionView>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(pos) = guard.sessions.iter().position(|s| s.id == id) else {
            return Ok(None);
        };
        guard.sessions[pos].harness_kind = req.target_harness.clone();
        guard.sessions[pos].updated_at = now;
        if let Some(summary) = req.summary_text.filter(|s| !s.trim().is_empty()) {
            let next_seq = guard
                .messages
                .get(id)
                .and_then(|msgs| msgs.last().map(|m| m.seq + 1))
                .unwrap_or(1);
            guard.messages.entry(id.to_string()).or_default().push(LocalMessage {
                id: format!("lmsg_{}", Uuid::new_v4().simple()),
                session_id: id.to_string(),
                seq: next_seq,
                role: "system".to_string(),
                harness_kind: Some(req.target_harness),
                sender_name: Some("Handoff".to_string()),
                content_text: summary,
                usage_json: None,
                created_at: now,
            });
        }
        let updated = guard.sessions[pos].clone();
        let msg_count = guard.messages.get(id).map(Vec::len).unwrap_or(0);
        self.persist_locked(&guard)?;
        Ok(Some(build_session_view(updated, msg_count, now)))
    }

    pub fn set_inbox_action(
        &self,
        id: &str,
        action: &str,
        snooze_req: Option<SnoozeLocalSessionReq>,
    ) -> Result<Option<LocalSessionView>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(pos) = guard.sessions.iter().position(|s| s.id == id) else {
            return Ok(None);
        };
        {
            let s = &mut guard.sessions[pos];
            match action {
                "snooze" => {
                    let until = snooze_req
                        .as_ref()
                        .and_then(|r| r.snooze_until.or(r.snoozed_until))
                        .unwrap_or_else(|| {
                            let mins = snooze_req
                                .as_ref()
                                .and_then(|r| r.minutes)
                                .unwrap_or(120);
                            now + mins * 60_000
                        });
                    s.snoozed_until = Some(until);
                }
                "archive" | "complete" => {
                    s.status = "archived".to_string();
                    s.archived_at = Some(now);
                    s.snoozed_until = None;
                }
                "unarchive" => {
                    s.status = "active".to_string();
                    s.archived_at = None;
                    s.snoozed_until = None;
                }
                _ => {}
            }
            s.updated_at = now;
        }
        let updated = guard.sessions[pos].clone();
        let msg_count = guard.messages.get(id).map(Vec::len).unwrap_or(0);
        self.persist_locked(&guard)?;
        Ok(Some(build_session_view(updated, msg_count, now)))
    }

    pub fn mark_session_synced(&self, id: &str, remote_id: String) -> Result<bool, String> {
        let mut guard = self.data.write();
        let Some(s) = guard.sessions.iter_mut().find(|s| s.id == id) else {
            return Ok(false);
        };
        s.synced_remote_id = Some(remote_id);
        self.persist_locked(&guard)?;
        Ok(true)
    }

    // ---- Bots / Companions ----
    pub fn list_bots(&self) -> Vec<LocalBot> {
        let mut bots = self.data.read().bots.clone();
        bots.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        bots
    }

    pub fn create_bot(&self, req: UpsertLocalBotReq) -> Result<LocalBot, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let bot = LocalBot {
            id: format!("lbot_{}", Uuid::new_v4().simple()),
            name: req.name.trim().to_string(),
            role_prompt: req.role_prompt,
            system_prompt: req.system_prompt,
            default_harness: req
                .default_harness
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "claude-code".to_string()),
            default_model: req.default_model.filter(|v| !v.trim().is_empty()),
            avatar_emoji: req.avatar_emoji,
            version: 1,
            created_at: now,
            updated_at: now,
            synced_remote_id: None,
        };
        guard.bots.insert(0, bot.clone());
        self.persist_locked(&guard)?;
        Ok(bot)
    }

    pub fn update_bot(&self, id: &str, req: UpsertLocalBotReq) -> Result<Option<LocalBot>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(bot) = guard.bots.iter_mut().find(|b| b.id == id) else {
            return Ok(None);
        };
        if !req.name.trim().is_empty() {
            bot.name = req.name.trim().to_string();
        }
        bot.role_prompt = req.role_prompt;
        bot.system_prompt = req.system_prompt;
        if let Some(h) = req.default_harness.filter(|v| !v.trim().is_empty()) {
            bot.default_harness = h;
        }
        bot.default_model = req.default_model.filter(|v| !v.trim().is_empty());
        bot.avatar_emoji = req.avatar_emoji;
        bot.version += 1;
        bot.updated_at = now;
        let cloned = bot.clone();
        self.persist_locked(&guard)?;
        Ok(Some(cloned))
    }

    pub fn delete_bot(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.bots.len();
        guard.bots.retain(|b| b.id != id);
        let removed = guard.bots.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    // ---- Custom BYOK Providers ----
    pub fn list_providers_public(&self) -> Vec<LocalCustomProviderPublic> {
        self.data
            .read()
            .providers
            .iter()
            .map(LocalCustomProvider::to_public)
            .collect()
    }

    pub fn get_provider_secret(&self, id: &str) -> Option<(String, String, Option<String>)> {
        let guard = self.data.read();
        let p = guard.providers.iter().find(|p| p.id == id)?;
        Some((p.base_url.clone(), p.protocol_type.clone(), p.api_key.clone()))
    }

    pub fn create_provider(
        &self,
        req: UpsertLocalProviderReq,
    ) -> Result<LocalCustomProviderPublic, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let raw_key = req.api_key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
        let masked = mask_api_key(raw_key.as_deref());
        let provider = LocalCustomProvider {
            id: format!("lprov_{}", Uuid::new_v4().simple()),
            name: req.name.trim().to_string(),
            protocol_type: req
                .protocol_type
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "openai-chat".to_string()),
            base_url: req.base_url.trim().trim_end_matches('/').to_string(),
            api_key: raw_key,
            api_key_masked: masked,
            models_json: req
                .models_json
                .filter(|m| !m.trim().is_empty())
                .unwrap_or_else(|| "[]".to_string()),
            share_enabled: req.share_enabled.unwrap_or(false),
            enabled: req.enabled.unwrap_or(true),
            owned_by_caller: true,
            created_at: now,
            updated_at: now,
        };
        let pub_view = provider.to_public();
        guard.providers.push(provider);
        self.persist_locked(&guard)?;
        Ok(pub_view)
    }

    pub fn update_provider(
        &self,
        id: &str,
        req: UpsertLocalProviderReq,
    ) -> Result<Option<LocalCustomProviderPublic>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(p) = guard.providers.iter_mut().find(|p| p.id == id) else {
            return Ok(None);
        };
        if !req.name.trim().is_empty() {
            p.name = req.name.trim().to_string();
        }
        if let Some(proto) = req.protocol_type.filter(|v| !v.trim().is_empty()) {
            p.protocol_type = proto;
        }
        if !req.base_url.trim().is_empty() {
            p.base_url = req.base_url.trim().trim_end_matches('/').to_string();
        }
        if let Some(key) = req.api_key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
            p.api_key_masked = mask_api_key(Some(&key));
            p.api_key = Some(key);
        }
        if let Some(models) = req.models_json.filter(|m| !m.trim().is_empty()) {
            p.models_json = models;
        }
        if let Some(share) = req.share_enabled {
            p.share_enabled = share;
        }
        if let Some(enabled) = req.enabled {
            p.enabled = enabled;
        }
        p.updated_at = now;
        let pub_view = p.to_public();
        self.persist_locked(&guard)?;
        Ok(Some(pub_view))
    }

    pub fn delete_provider(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.providers.len();
        guard.providers.retain(|p| p.id != id);
        let removed = guard.providers.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    // ---- Favorites ----
    pub fn list_favorites(&self) -> Vec<LocalFavorite> {
        self.data.read().favorites.clone()
    }

    pub fn add_favorite(&self, provider_id: &str, model_id: &str) -> Result<LocalFavorite, String> {
        let mut guard = self.data.write();
        if let Some(existing) = guard
            .favorites
            .iter()
            .find(|f| f.provider_id == provider_id && f.model_id == model_id)
        {
            return Ok(existing.clone());
        }
        let fav = LocalFavorite {
            id: format!("lfav_{}", Uuid::new_v4().simple()),
            provider_id: provider_id.to_string(),
            model_id: model_id.to_string(),
            created_at: Utc::now().timestamp_millis(),
        };
        guard.favorites.push(fav.clone());
        self.persist_locked(&guard)?;
        Ok(fav)
    }

    pub fn remove_favorite(&self, provider_id: &str, model_id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.favorites.len();
        guard
            .favorites
            .retain(|f| !(f.provider_id == provider_id && f.model_id == model_id));
        let removed = guard.favorites.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    // ---- Memories ----
    pub fn list_memories(&self) -> Vec<LocalMemory> {
        let mut list = self.data.read().memories.clone();
        list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        list
    }

    pub fn create_memory(&self, req: UpsertLocalMemoryReq) -> Result<LocalMemory, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let mem = LocalMemory {
            id: format!("lmem_{}", Uuid::new_v4().simple()),
            scope: req
                .scope
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "workspace".to_string()),
            title: req.title.trim().to_string(),
            content: req.content,
            tags: req.tags,
            created_at: now,
            updated_at: now,
        };
        guard.memories.insert(0, mem.clone());
        self.persist_locked(&guard)?;
        Ok(mem)
    }

    pub fn delete_memory(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.memories.len();
        guard.memories.retain(|m| m.id != id);
        let removed = guard.memories.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    // ---- Goals ----
    pub fn list_goals(&self) -> Vec<LocalGoal> {
        let mut list = self.data.read().goals.clone();
        list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        list
    }

    pub fn create_goal(&self, req: UpsertLocalGoalReq) -> Result<LocalGoal, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let goal = LocalGoal {
            id: format!("lgoal_{}", Uuid::new_v4().simple()),
            title: req.title.trim().to_string(),
            description: req.description,
            status: req
                .status
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "active".to_string()),
            progress_pct: req.progress_pct.unwrap_or(0).clamp(0, 100),
            created_at: now,
            updated_at: now,
        };
        guard.goals.insert(0, goal.clone());
        self.persist_locked(&guard)?;
        Ok(goal)
    }

    pub fn delete_goal(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.goals.len();
        guard.goals.retain(|g| g.id != id);
        let removed = guard.goals.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn list_im_bindings(&self) -> Vec<LocalImBindingPublic> {
        self.data
            .read()
            .im_bindings
            .iter()
            .map(LocalImBinding::to_public)
            .collect()
    }

    pub fn get_im_binding_with_secret(
        &self,
        id: &str,
    ) -> Option<(LocalImBindingPublic, Option<String>)> {
        self.data
            .read()
            .im_bindings
            .iter()
            .find(|b| b.id == id)
            .map(|b| (b.to_public(), b.credentials_secret.clone()))
    }

    pub fn create_im_binding(
        &self,
        req: CreateLocalImBindingReq,
    ) -> Result<LocalImBindingPublic, String> {
        let platform = req.platform.trim().to_ascii_lowercase();
        let channel = req.external_channel_id.trim().to_string();
        if platform.is_empty() {
            return Err("IM platform must not be empty".to_string());
        }
        if channel.is_empty() {
            return Err("IM externalChannelId must not be empty".to_string());
        }
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let secret = req
            .credentials
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let masked = mask_api_key(secret.as_deref());
        let bot_id = req
            .bot_id
            .filter(|s| !s.trim().is_empty())
            .or_else(|| guard.im_defaults.default_bot_id.clone());
        let working_dir = req
            .working_dir
            .filter(|s| !s.trim().is_empty())
            .or_else(|| guard.im_defaults.default_working_dir.clone());
        let group_policy = req
            .group_policy
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| guard.im_defaults.group_policy.clone());
        let session_id = req
            .session_id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("im_sess_{}", &Uuid::new_v4().simple().to_string()[..10]));

        let binding = LocalImBinding {
            id: format!("imb_{}", &Uuid::new_v4().simple().to_string()[..12]),
            account_id: "local-device".to_string(),
            platform,
            external_channel_id: channel,
            session_id,
            bot_id,
            working_dir,
            group_policy,
            credentials_masked: masked,
            credentials_secret: secret,
            sync_cursor: None,
            enabled: true,
            created_at: now,
            updated_at: now,
        };
        let pub_view = binding.to_public();
        guard.im_bindings.insert(0, binding);
        self.persist_locked(&guard)?;
        Ok(pub_view)
    }

    pub fn patch_im_binding(
        &self,
        id: &str,
        req: PatchLocalImBindingReq,
    ) -> Result<Option<LocalImBindingPublic>, String> {
        let mut guard = self.data.write();
        let Some(pos) = guard.im_bindings.iter().position(|b| b.id == id) else {
            return Ok(None);
        };
        let now = Utc::now().timestamp_millis();
        {
            let b = &mut guard.im_bindings[pos];
            if let Some(sid) = req.session_id.filter(|s| !s.trim().is_empty()) {
                b.session_id = sid.trim().to_string();
            }
            if let Some(bot_id) = req.bot_id {
                let trimmed = bot_id.trim().to_string();
                b.bot_id = if trimmed.is_empty() { None } else { Some(trimmed) };
            }
            if let Some(wd) = req.working_dir {
                let trimmed = wd.trim().to_string();
                b.working_dir = if trimmed.is_empty() { None } else { Some(trimmed) };
            }
            if let Some(gp) = req.group_policy.filter(|s| !s.trim().is_empty()) {
                b.group_policy = gp.trim().to_string();
            }
            if let Some(cred) = req.credentials {
                let trimmed = cred.trim();
                if trimmed.is_empty() {
                    b.credentials_secret = None;
                    b.credentials_masked.clear();
                } else {
                    b.credentials_secret = Some(trimmed.to_string());
                    b.credentials_masked = mask_api_key(Some(trimmed));
                }
            }
            if let Some(enabled) = req.enabled {
                b.enabled = enabled;
            }
            b.updated_at = now;
        }
        let pub_view = guard.im_bindings[pos].to_public();
        self.persist_locked(&guard)?;
        Ok(Some(pub_view))
    }

    pub fn delete_im_binding(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.im_bindings.len();
        guard.im_bindings.retain(|b| b.id != id);
        let removed = guard.im_bindings.len() != prev;
        if removed {
            guard.im_messages.remove(id);
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append_im_message(
        &self,
        binding_id: &str,
        direction: &str,
        external_message_id: String,
        sender_id: String,
        content_text: String,
        status: String,
        sync_cursor: Option<String>,
    ) -> Result<Option<LocalImMessage>, String> {
        let mut guard = self.data.write();
        let Some(pos) = guard.im_bindings.iter().position(|b| b.id == binding_id) else {
            return Ok(None);
        };
        let now = Utc::now().timestamp_millis();
        if let Some(cursor) = sync_cursor.filter(|c| !c.trim().is_empty()) {
            guard.im_bindings[pos].sync_cursor = Some(cursor);
            guard.im_bindings[pos].updated_at = now;
        }
        let msg = LocalImMessage {
            id: format!("imm_{}", &Uuid::new_v4().simple().to_string()[..12]),
            binding_id: binding_id.to_string(),
            direction: direction.to_string(),
            external_message_id,
            sender_id,
            content_text,
            status,
            created_at: now,
        };
        guard
            .im_messages
            .entry(binding_id.to_string())
            .or_default()
            .push(msg.clone());
        self.persist_locked(&guard)?;
        Ok(Some(msg))
    }

    pub fn list_im_messages(&self, binding_id: &str) -> Vec<LocalImMessage> {
        self.data
            .read()
            .im_messages
            .get(binding_id)
            .cloned()
            .unwrap_or_default()
    }

    pub fn get_im_defaults(&self) -> LocalImDefaults {
        self.data.read().im_defaults.clone()
    }

    pub fn update_im_defaults(&self, req: UpdateLocalImDefaultsReq) -> Result<LocalImDefaults, String> {
        let mut guard = self.data.write();
        if let Some(bot_id) = req.default_bot_id {
            let trimmed = bot_id.trim().to_string();
            guard.im_defaults.default_bot_id = if trimmed.is_empty() { None } else { Some(trimmed) };
        }
        if let Some(wd) = req.default_working_dir {
            let trimmed = wd.trim().to_string();
            guard.im_defaults.default_working_dir =
                if trimmed.is_empty() { None } else { Some(trimmed) };
        }
        if let Some(gp) = req.group_policy.filter(|s| !s.trim().is_empty()) {
            guard.im_defaults.group_policy = gp.trim().to_string();
        }
        if let Some(auto_chunk) = req.auto_chunk {
            guard.im_defaults.auto_chunk = auto_chunk;
        }
        let snapshot = guard.im_defaults.clone();
        self.persist_locked(&guard)?;
        Ok(snapshot)
    }
}

impl LocalImBinding {
    pub fn to_public(&self) -> LocalImBindingPublic {
        LocalImBindingPublic {
            id: self.id.clone(),
            account_id: self.account_id.clone(),
            platform: self.platform.clone(),
            external_channel_id: self.external_channel_id.clone(),
            session_id: self.session_id.clone(),
            bot_id: self.bot_id.clone(),
            working_dir: self.working_dir.clone(),
            group_policy: self.group_policy.clone(),
            credentials_masked: self.credentials_masked.clone(),
            sync_cursor: self.sync_cursor.clone(),
            enabled: self.enabled,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

impl LocalCustomProvider {
    pub fn to_public(&self) -> LocalCustomProviderPublic {
        LocalCustomProviderPublic {
            id: self.id.clone(),
            name: self.name.clone(),
            protocol_type: self.protocol_type.clone(),
            base_url: self.base_url.clone(),
            api_key_masked: self.api_key_masked.clone(),
            models_json: self.models_json.clone(),
            share_enabled: self.share_enabled,
            enabled: self.enabled,
            owned_by_caller: self.owned_by_caller,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

fn mask_api_key(key: Option<&str>) -> String {
    let Some(k) = key.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let chars: Vec<char> = k.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    let head: String = chars[..4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}

fn build_session_view(session: LocalSession, message_count: usize, now_ms: i64) -> LocalSessionView {
    let is_archived = session.status == "archived" || session.archived_at.is_some();
    let is_snoozed = !is_archived && session.snoozed_until.is_some_and(|until| until > now_ms);
    let is_working = !is_archived
        && !is_snoozed
        && session
            .last_user_message_at
            .is_some_and(|u| session.last_assistant_message_at.is_none_or(|a| u > a));

    let (section, rank) = if is_archived {
        ("archived", 3)
    } else if is_snoozed {
        ("snoozed", 2)
    } else if is_working {
        ("working", 0)
    } else {
        ("inbox", 1)
    };

    LocalSessionView {
        session,
        inbox_section: section.to_string(),
        priority_rank: rank,
        message_count,
    }
}

fn load_or_default(path: &Path) -> PersistedWorkspaceData {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<PersistedWorkspaceData>(&raw).unwrap_or_default(),
        Err(_) => PersistedWorkspaceData::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("mateone-local-store-test-{name}-{}.json", Uuid::new_v4().simple()))
    }

    #[test]
    fn session_messages_and_inbox_persist_across_reopen() {
        let path = temp_store_path("persist");
        {
            let store = LocalWorkspaceStore::open_at(&path);
            let created = store
                .create_session(CreateLocalSessionReq {
                    title: Some("Offline Ollama Test".into()),
                    harness_kind: Some("native".into()),
                    provider_id: None,
                    model_id: Some("gemma4:latest".into()),
                    working_dir: Some(".".into()),
                    source: None,
                    im_inbox_bound: None,
                })
                .unwrap();

            assert_eq!(created.inbox_section, "inbox");
            let u1 = store
                .append_message(
                    &created.session.id,
                    AppendLocalMessageReq {
                        role: "user".into(),
                        harness_kind: Some("native".into()),
                        sender_name: Some("User".into()),
                        content_text: "Hello offline".into(),
                        usage_json: None,
                    },
                )
                .unwrap()
                .unwrap();
            assert_eq!(u1.seq, 1);

            let grouped_working = store.inbox_grouped();
            assert_eq!(grouped_working.working.len(), 1);

            let a1 = store
                .append_message(
                    &created.session.id,
                    AppendLocalMessageReq {
                        role: "assistant".into(),
                        harness_kind: Some("native".into()),
                        sender_name: Some("gemma4:latest".into()),
                        content_text: "OFFLINE_OK".into(),
                        usage_json: Some(r#"{"live":true}"#.into()),
                    },
                )
                .unwrap()
                .unwrap();
            assert_eq!(a1.seq, 2);

            store.truncate_messages_from(&created.session.id, 2).unwrap();
            let detail = store.get_session_detail(&created.session.id).unwrap();
            assert_eq!(detail.messages.len(), 1);

            store
                .mark_session_synced(&created.session.id, "remote_123".into())
                .unwrap();
        }

        let reopened = LocalWorkspaceStore::open_at(&path);
        let list = reopened.list_sessions(false);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].session.title, "Offline Ollama Test");
        assert_eq!(list[0].session.synced_remote_id.as_deref(), Some("remote_123"));
        assert_eq!(reopened.stats().unsynced_sessions_count, 0);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn providers_mask_secrets_and_bots_favorites_roundtrip() {
        let path = temp_store_path("providers");
        let store = LocalWorkspaceStore::open_at(&path);

        let prov = store
            .create_provider(UpsertLocalProviderReq {
                name: "DeepSeek".into(),
                protocol_type: Some("openai-chat".into()),
                base_url: "https://api.deepseek.com/v1/".into(),
                api_key: Some("sk-secret-1234567890abcd".into()),
                models_json: Some(r#"["deepseek-chat","deepseek-reasoner"]"#.into()),
                share_enabled: Some(false),
                enabled: Some(true),
            })
            .unwrap();
        assert_eq!(prov.base_url, "https://api.deepseek.com/v1");
        assert_eq!(prov.api_key_masked, "sk-s••••abcd");

        let public_list = store.list_providers_public();
        assert_eq!(public_list.len(), 1);
        let (base, proto, secret) = store.get_provider_secret(&prov.id).unwrap();
        assert_eq!(base, "https://api.deepseek.com/v1");
        assert_eq!(proto, "openai-chat");
        assert_eq!(secret.as_deref(), Some("sk-secret-1234567890abcd"));

        let fav = store.add_favorite(&prov.id, "deepseek-chat").unwrap();
        assert_eq!(fav.model_id, "deepseek-chat");
        assert_eq!(store.list_favorites().len(), 1);
        assert!(store.remove_favorite(&prov.id, "deepseek-chat").unwrap());

        let bot = store
            .create_bot(UpsertLocalBotReq {
                name: "Offline Reviewer".into(),
                role_prompt: Some("Review Rust code".into()),
                system_prompt: None,
                default_harness: Some("codex".into()),
                default_model: None,
                avatar_emoji: None,
            })
            .unwrap();
        assert_eq!(bot.version, 1);
        assert_eq!(store.list_bots().len(), 1);
        assert!(store.delete_bot(&bot.id).unwrap());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn im_bindings_messages_and_defaults_persist() {
        let path = temp_store_path("im_bindings");
        {
            let store = LocalWorkspaceStore::open_at(&path);
            let defaults = store
                .update_im_defaults(UpdateLocalImDefaultsReq {
                    default_bot_id: Some("bot_ops".into()),
                    default_working_dir: Some("/tmp/repo".into()),
                    group_policy: Some("always".into()),
                    auto_chunk: Some(false),
                })
                .unwrap();
            assert_eq!(defaults.group_policy, "always");
            assert!(!defaults.auto_chunk);

            let created = store
                .create_im_binding(CreateLocalImBindingReq {
                    platform: "imessage".into(),
                    external_channel_id: "+15550199".into(),
                    session_id: None,
                    bot_id: None,
                    working_dir: None,
                    group_policy: None,
                    credentials: Some("{\"mode\":\"live\"}".into()),
                })
                .unwrap();
            assert_eq!(created.platform, "imessage");
            assert_eq!(created.bot_id.as_deref(), Some("bot_ops"));
            assert_eq!(created.working_dir.as_deref(), Some("/tmp/repo"));
            assert_eq!(created.group_policy, "always");
            assert!(!created.credentials_masked.is_empty());

            let (_, secret) = store.get_im_binding_with_secret(&created.id).unwrap();
            assert_eq!(secret.as_deref(), Some("{\"mode\":\"live\"}"));

            let msg = store
                .append_im_message(
                    &created.id,
                    "outbound",
                    "ext_1".into(),
                    "mateone".into(),
                    "hello imessage".into(),
                    "simulated".into(),
                    Some("cursor_1".into()),
                )
                .unwrap()
                .unwrap();
            assert_eq!(msg.content_text, "hello imessage");
        }

        let reopened = LocalWorkspaceStore::open_at(&path);
        let bindings = reopened.list_im_bindings();
        assert_eq!(bindings.len(), 1);
        assert_eq!(bindings[0].sync_cursor.as_deref(), Some("cursor_1"));
        assert_eq!(reopened.list_im_messages(&bindings[0].id).len(), 1);
        assert_eq!(reopened.get_im_defaults().default_bot_id.as_deref(), Some("bot_ops"));

        let _ = fs::remove_file(&path);
    }
}
