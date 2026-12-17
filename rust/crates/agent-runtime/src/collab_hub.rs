use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::im_gateway::sha256;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionMemoryItem {
    pub id: String,
    pub bot_id: String,
    pub category: String,
    pub content: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadMessage {
    pub id: String,
    pub role: String,
    pub sender_name: Option<String>,
    pub content_text: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionThread {
    pub id: String,
    pub session_id: String,
    pub root_message_id: String,
    pub title: String,
    pub messages: Vec<ThreadMessage>,
    pub promoted_session_id: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionTodo {
    pub id: String,
    pub bot_id: String,
    pub title: String,
    pub due_at: Option<String>,
    pub status: String,
    pub source: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionOutput {
    pub id: String,
    pub bot_id: String,
    pub title: String,
    pub path_or_url: String,
    pub kind: String,
    pub session_id: Option<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionGlanceState {
    pub bot_id: String,
    pub host_device_label: String,
    pub daily_todo_check_enabled: bool,
    pub last_todo_scan_at_ms: Option<i64>,
    pub todos: Vec<CompanionTodo>,
    pub outputs: Vec<CompanionOutput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabSettings {
    pub soft_limit: usize,
    pub hard_limit: usize,
    pub idle_release_minutes: u64,
    pub default_permission_mode: String,
    pub allow_remote_hosts: bool,
}

impl Default for CollabSettings {
    fn default() -> Self {
        Self {
            soft_limit: 5,
            hard_limit: 8,
            idle_release_minutes: 0,
            default_permission_mode: "auto_review".to_string(),
            allow_remote_hosts: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabHostTarget {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub address: String,
    pub workspace_root: String,
    pub online: bool,
    pub worktree_ledger_count: usize,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerChatMessage {
    pub id: String,
    pub worker_id: String,
    pub sender: String,
    pub content: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentTranscriptEntry {
    pub id: String,
    pub session_id: String,
    pub worker_id: String,
    pub worker_name: String,
    pub title: String,
    pub content: String,
    pub tool_summary: Option<String>,
    pub fence_epoch: u64,
    pub fenced: bool,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCollabState {
    pub session_id: String,
    pub team_id: Option<String>,
    pub rewind_fence_epoch: u64,
    pub rewound_before_seq: Option<i64>,
    pub worker_messages: Vec<WorkerChatMessage>,
    pub worker_last_active_ms: HashMap<String, i64>,
    pub subagent_transcripts: Vec<SubagentTranscriptEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BotGroupGovernance {
    pub group_id: String,
    pub unmentioned_policy: String,
    pub max_passes_per_round: u32,
    pub max_messages_per_round: u32,
    pub current_round_passes: u32,
    pub current_round_messages: u32,
    pub paused_for_continue: bool,
    pub project_dir: Option<String>,
    pub auto_worktree_per_step: bool,
    pub step_handoffs: bool,
    pub invite_code: String,
    pub external_member_access: String,
    pub scheduled_delivery_automation_id: Option<String>,
    pub updated_at_ms: i64,
}

impl BotGroupGovernance {
    fn new_default(group_id: &str) -> Self {
        let code_raw = Uuid::new_v4().simple().to_string();
        Self {
            group_id: group_id.to_string(),
            unmentioned_policy: "anyone".to_string(),
            max_passes_per_round: 3,
            max_messages_per_round: 10,
            current_round_passes: 0,
            current_round_messages: 0,
            paused_for_continue: false,
            project_dir: None,
            auto_worktree_per_step: true,
            step_handoffs: false,
            invite_code: format!("inv_{}", &code_raw[..10]),
            external_member_access: "group_chat_only".to_string(),
            scheduled_delivery_automation_id: None,
            updated_at_ms: Utc::now().timestamp_millis(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionImBinding {
    pub id: String,
    pub bot_id: String,
    pub platform: String,
    pub bot_name: String,
    pub owner_id: String,
    pub owner_only_dm: bool,
    pub group_reply_policy: String,
    pub credential_masked: String,
    pub enabled: bool,
    pub context_epoch: u32,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputHandoffRequest {
    pub id: String,
    pub session_id: Option<String>,
    pub bot_id: Option<String>,
    pub kind: String,
    pub target_label: String,
    pub prompt: String,
    pub status: String,
    pub masked_receipt: Option<String>,
    pub taint_hash: Option<String>,
    pub secret_tainted: bool,
    pub created_at_ms: i64,
    pub resolved_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionFolderSyncResult {
    pub folder_path: String,
    pub files: Vec<String>,
    pub synced_at_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CollabHubSnapshot {
    companion_memories: Vec<CompanionMemoryItem>,
    session_threads: Vec<SessionThread>,
    companion_glances: HashMap<String, CompanionGlanceState>,
    collab_settings: CollabSettings,
    hosts: Vec<CollabHostTarget>,
    session_collab: HashMap<String, SessionCollabState>,
    group_governance: HashMap<String, BotGroupGovernance>,
    companion_im_bindings: Vec<CompanionImBinding>,
    input_handoffs: Vec<InputHandoffRequest>,
}

pub struct CollabHubStore {
    path: PathBuf,
    companions_root: PathBuf,
    state: RwLock<CollabHubSnapshot>,
}

impl CollabHubStore {
    pub fn open_at<P: Into<PathBuf>>(path: P) -> Self {
        let path = path.into();
        let companions_root = path
            .parent()
            .map(|p| p.join("companions"))
            .unwrap_or_else(|| PathBuf::from("./companions"));
        let mut snapshot = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<CollabHubSnapshot>(&raw).ok())
            .unwrap_or_default();
        if snapshot.hosts.is_empty() {
            snapshot.hosts.push(CollabHostTarget {
                id: "local".to_string(),
                label: "This Computer (Local)".to_string(),
                kind: "local".to_string(),
                address: "127.0.0.1".to_string(),
                workspace_root: ".".to_string(),
                online: true,
                worktree_ledger_count: 0,
                created_at_ms: Utc::now().timestamp_millis(),
            });
        }
        Self {
            path,
            companions_root,
            state: RwLock::new(snapshot),
        }
    }

    fn persist_locked(&self, snapshot: &CollabHubSnapshot) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(snapshot) {
            let tmp = self.path.with_extension("json.tmp");
            if fs::write(&tmp, json).is_ok() {
                let _ = fs::rename(&tmp, &self.path);
            }
        }
    }

    // ---- P0: Per-companion isolated memory & SOUL.md folder ----
    pub fn list_companion_memories(
        &self,
        bot_id: &str,
        category: Option<&str>,
        query: Option<&str>,
    ) -> Vec<CompanionMemoryItem> {
        let q = query.map(str::trim).unwrap_or("").to_lowercase();
        let cat = category.map(str::trim).unwrap_or("");
        let mut items: Vec<CompanionMemoryItem> = self
            .state
            .read()
            .companion_memories
            .iter()
            .filter(|m| {
                m.bot_id == bot_id
                    && (cat.is_empty() || m.category == cat)
                    && (q.is_empty() || m.content.to_lowercase().contains(&q))
            })
            .cloned()
            .collect();
        items.sort_by_key(|m| std::cmp::Reverse(m.updated_at_ms));
        items
    }

    pub fn upsert_companion_memory(
        &self,
        bot_id: &str,
        id: Option<&str>,
        category: &str,
        content: &str,
    ) -> Result<CompanionMemoryItem, String> {
        let clean = content.trim();
        if clean.is_empty() {
            return Err("Memory content cannot be empty".to_string());
        }
        let cat = normalize_memory_category(category);
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        if let Some(target_id) = id.map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(existing) = guard
                .companion_memories
                .iter_mut()
                .find(|m| m.id == target_id && m.bot_id == bot_id)
            {
                existing.category = cat.to_string();
                existing.content = clean.to_string();
                existing.updated_at_ms = now;
                let out = existing.clone();
                self.persist_locked(&guard);
                return Ok(out);
            }
        }
        let item = CompanionMemoryItem {
            id: format!("cmem_{}", &Uuid::new_v4().simple().to_string()[..12]),
            bot_id: bot_id.to_string(),
            category: cat.to_string(),
            content: clean.to_string(),
            created_at_ms: now,
            updated_at_ms: now,
        };
        guard.companion_memories.insert(0, item.clone());
        self.persist_locked(&guard);
        Ok(item)
    }

    pub fn delete_companion_memory(&self, bot_id: &str, id: &str) -> bool {
        let mut guard = self.state.write();
        let before = guard.companion_memories.len();
        guard
            .companion_memories
            .retain(|m| !(m.bot_id == bot_id && m.id == id));
        let changed = guard.companion_memories.len() != before;
        if changed {
            self.persist_locked(&guard);
        }
        changed
    }

    pub fn sync_companion_folder(
        &self,
        bot_id: &str,
        bot_name: &str,
        role_prompt: Option<&str>,
        system_instructions: Option<&str>,
    ) -> Result<CompanionFolderSyncResult, String> {
        let safe_id: String = bot_id
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
        let folder = self.companions_root.join(if safe_id.is_empty() { "default" } else { &safe_id });
        let mem_dir = folder.join("memories");
        let skills_dir = folder.join("skills");
        fs::create_dir_all(&mem_dir).map_err(|e| e.to_string())?;
        fs::create_dir_all(&skills_dir).map_err(|e| e.to_string())?;

        let guard = self.state.read();
        let memories: Vec<&CompanionMemoryItem> = guard
            .companion_memories
            .iter()
            .filter(|m| m.bot_id == bot_id)
            .collect();
        let soul = format!(
            "# SOUL · {bot_name}\n\n{}\n",
            role_prompt.unwrap_or("Dedicated AI companion in MateOne.")
        );
        let about_user: Vec<String> = memories
            .iter()
            .filter(|m| m.category == "about_user" || m.category == "preferences")
            .map(|m| format!("- [{}] {}", m.category, m.content))
            .collect();
        let user_md = format!(
            "# USER PROFILE · {bot_name}\n\n{}\n",
            if about_user.is_empty() {
                "- No explicit user preferences captured yet.".to_string()
            } else {
                about_user.join("\n")
            }
        );
        let sys_md = format!(
            "# SYSTEM PROMPT · {bot_name}\n\n{}\n",
            system_instructions.unwrap_or("Maintain high signal and cite concrete evidence.")
        );

        fs::write(folder.join("SOUL.md"), soul).map_err(|e| e.to_string())?;
        fs::write(folder.join("USER.md"), user_md).map_err(|e| e.to_string())?;
        fs::write(folder.join("system_prompt.md"), sys_md).map_err(|e| e.to_string())?;
        let mut files = vec![
            "SOUL.md".to_string(),
            "USER.md".to_string(),
            "system_prompt.md".to_string(),
        ];
        for cat in ["about_user", "preferences", "projects", "references"] {
            let lines: Vec<String> = memories
                .iter()
                .filter(|m| m.category == cat)
                .map(|m| format!("- {}", m.content))
                .collect();
            let fname = format!("{cat}.md");
            fs::write(
                mem_dir.join(&fname),
                format!("# {cat}\n\n{}\n", lines.join("\n")),
            )
            .map_err(|e| e.to_string())?;
            files.push(format!("memories/{fname}"));
        }
        let _ = fs::write(skills_dir.join(".keep"), "");
        Ok(CompanionFolderSyncResult {
            folder_path: folder.to_string_lossy().into_owned(),
            files,
            synced_at_ms: Utc::now().timestamp_millis(),
        })
    }

    // ---- P0/P1: Message Threads & Side-Chat Promotion ----
    pub fn list_session_threads(&self, session_id: &str) -> Vec<SessionThread> {
        let mut list: Vec<SessionThread> = self
            .state
            .read()
            .session_threads
            .iter()
            .filter(|t| t.session_id == session_id)
            .cloned()
            .collect();
        list.sort_by_key(|t| std::cmp::Reverse(t.updated_at_ms));
        list
    }

    pub fn create_or_open_thread(
        &self,
        session_id: &str,
        root_message_id: &str,
        title: Option<&str>,
        seed_text: Option<&str>,
    ) -> SessionThread {
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        if let Some(existing) = guard
            .session_threads
            .iter()
            .find(|t| t.session_id == session_id && t.root_message_id == root_message_id)
            .cloned()
        {
            return existing;
        }
        let mut messages = Vec::new();
        if let Some(seed) = seed_text.map(str::trim).filter(|s| !s.is_empty()) {
            messages.push(ThreadMessage {
                id: format!("tmsg_{}", &Uuid::new_v4().simple().to_string()[..10]),
                role: "assistant".to_string(),
                sender_name: Some("Context Anchor".to_string()),
                content_text: seed.chars().take(1200).collect(),
                created_at_ms: now,
            });
        }
        let clean_title = title
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Thread Discussion")
            .to_string();
        let created = SessionThread {
            id: format!("thr_{}", &Uuid::new_v4().simple().to_string()[..12]),
            session_id: session_id.to_string(),
            root_message_id: root_message_id.to_string(),
            title: clean_title,
            messages,
            promoted_session_id: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        guard.session_threads.insert(0, created.clone());
        self.persist_locked(&guard);
        created
    }

    pub fn append_thread_message(
        &self,
        session_id: &str,
        thread_id: &str,
        role: &str,
        sender_name: Option<&str>,
        content_text: &str,
    ) -> Option<SessionThread> {
        let clean = content_text.trim();
        if clean.is_empty() {
            return None;
        }
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        let idx = guard
            .session_threads
            .iter()
            .position(|t| t.session_id == session_id && t.id == thread_id)?;
        guard.session_threads[idx].messages.push(ThreadMessage {
            id: format!("tmsg_{}", &Uuid::new_v4().simple().to_string()[..10]),
            role: role.to_string(),
            sender_name: sender_name.map(str::to_string),
            content_text: clean.to_string(),
            created_at_ms: now,
        });
        guard.session_threads[idx].updated_at_ms = now;
        let updated = guard.session_threads[idx].clone();
        self.persist_locked(&guard);
        Some(updated)
    }

    pub fn get_thread(&self, session_id: &str, thread_id: &str) -> Option<SessionThread> {
        self.state
            .read()
            .session_threads
            .iter()
            .find(|t| t.session_id == session_id && t.id == thread_id)
            .cloned()
    }

    pub fn mark_thread_promoted(
        &self,
        session_id: &str,
        thread_id: &str,
        promoted_session_id: &str,
    ) -> Option<SessionThread> {
        let mut guard = self.state.write();
        let idx = guard
            .session_threads
            .iter()
            .position(|t| t.session_id == session_id && t.id == thread_id)?;
        guard.session_threads[idx].promoted_session_id = Some(promoted_session_id.to_string());
        guard.session_threads[idx].updated_at_ms = Utc::now().timestamp_millis();
        let out = guard.session_threads[idx].clone();
        self.persist_locked(&guard);
        Some(out)
    }

    // ---- P1: Companion At-a-Glance ----
    pub fn get_glance(&self, bot_id: &str) -> CompanionGlanceState {
        if let Some(existing) = self.state.read().companion_glances.get(bot_id).cloned() {
            return existing;
        }
        CompanionGlanceState {
            bot_id: bot_id.to_string(),
            host_device_label: "This Computer (Local)".to_string(),
            daily_todo_check_enabled: false,
            last_todo_scan_at_ms: None,
            todos: Vec::new(),
            outputs: Vec::new(),
        }
    }

    fn ensure_glance_mut<'a>(
        map: &'a mut HashMap<String, CompanionGlanceState>,
        bot_id: &str,
    ) -> &'a mut CompanionGlanceState {
        map.entry(bot_id.to_string()).or_insert_with(|| CompanionGlanceState {
            bot_id: bot_id.to_string(),
            host_device_label: "This Computer (Local)".to_string(),
            daily_todo_check_enabled: false,
            last_todo_scan_at_ms: None,
            todos: Vec::new(),
            outputs: Vec::new(),
        })
    }

    pub fn add_todo(&self, bot_id: &str, title: &str, due_at: Option<&str>, source: &str) -> Option<CompanionTodo> {
        let clean = title.trim();
        if clean.is_empty() {
            return None;
        }
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        let todo = CompanionTodo {
            id: format!("todo_{}", &Uuid::new_v4().simple().to_string()[..10]),
            bot_id: bot_id.to_string(),
            title: clean.to_string(),
            due_at: due_at.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
            status: "open".to_string(),
            source: source.to_string(),
            created_at_ms: now,
            updated_at_ms: now,
        };
        g.todos.insert(0, todo.clone());
        g.todos.sort_by(|a, b| a.status.cmp(&b.status).then_with(|| a.due_at.cmp(&b.due_at)));
        self.persist_locked(&guard);
        Some(todo)
    }

    pub fn toggle_todo(&self, bot_id: &str, todo_id: &str, done: Option<bool>) -> Option<CompanionGlanceState> {
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        let item = g.todos.iter_mut().find(|t| t.id == todo_id)?;
        let next_done = done.unwrap_or_else(|| item.status != "done");
        item.status = if next_done { "done" } else { "open" }.to_string();
        item.updated_at_ms = Utc::now().timestamp_millis();
        g.todos.sort_by(|a, b| a.status.cmp(&b.status).then_with(|| a.due_at.cmp(&b.due_at)));
        let out = g.clone();
        self.persist_locked(&guard);
        Some(out)
    }

    pub fn delete_todo(&self, bot_id: &str, todo_id: &str) -> CompanionGlanceState {
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        g.todos.retain(|t| t.id != todo_id);
        let out = g.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn update_glance_host_and_schedule(
        &self,
        bot_id: &str,
        host_device_label: Option<&str>,
        daily_todo_check_enabled: Option<bool>,
    ) -> CompanionGlanceState {
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        if let Some(h) = host_device_label.map(str::trim).filter(|s| !s.is_empty()) {
            g.host_device_label = h.to_string();
        }
        if let Some(daily) = daily_todo_check_enabled {
            g.daily_todo_check_enabled = daily;
        }
        let out = g.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn scan_todos(&self, bot_id: &str, hints: &[String]) -> CompanionGlanceState {
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        for raw in hints {
            let line = raw.trim();
            if line.is_empty() {
                continue;
            }
            let exists = g.todos.iter().any(|t| t.title.eq_ignore_ascii_case(line));
            if !exists {
                g.todos.insert(
                    0,
                    CompanionTodo {
                        id: format!("todo_{}", &Uuid::new_v4().simple().to_string()[..10]),
                        bot_id: bot_id.to_string(),
                        title: line.chars().take(120).collect(),
                        due_at: Some("Today".to_string()),
                        status: "open".to_string(),
                        source: "scan".to_string(),
                        created_at_ms: now,
                        updated_at_ms: now,
                    },
                );
            }
        }
        g.last_todo_scan_at_ms = Some(now);
        let out = g.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn record_output(
        &self,
        bot_id: &str,
        title: &str,
        path_or_url: &str,
        kind: &str,
        session_id: Option<&str>,
    ) -> CompanionGlanceState {
        let mut guard = self.state.write();
        let g = Self::ensure_glance_mut(&mut guard.companion_glances, bot_id);
        g.outputs.insert(
            0,
            CompanionOutput {
                id: format!("out_{}", &Uuid::new_v4().simple().to_string()[..10]),
                bot_id: bot_id.to_string(),
                title: title.trim().to_string(),
                path_or_url: path_or_url.trim().to_string(),
                kind: kind.trim().to_string(),
                session_id: session_id.map(str::to_string),
                created_at_ms: Utc::now().timestamp_millis(),
            },
        );
        g.outputs.truncate(50);
        let out = g.clone();
        self.persist_locked(&guard);
        out
    }

    // ---- P1/P2: Collaboration Settings, Hosts, Worker Chat & Rewind Fence ----
    pub fn get_collab_settings(&self) -> CollabSettings {
        self.state.read().collab_settings.clone()
    }

    pub fn update_collab_settings(&self, mut next: CollabSettings) -> CollabSettings {
        next.soft_limit = next.soft_limit.clamp(1, 20);
        next.hard_limit = next.hard_limit.clamp(next.soft_limit, 20);
        if next.default_permission_mode.trim().is_empty() {
            next.default_permission_mode = "auto_review".to_string();
        }
        let mut guard = self.state.write();
        guard.collab_settings = next.clone();
        self.persist_locked(&guard);
        next
    }

    pub fn list_hosts(&self) -> Vec<CollabHostTarget> {
        self.state.read().hosts.clone()
    }

    pub fn upsert_host(&self, req_label: &str, kind: &str, address: &str, workspace_root: &str) -> CollabHostTarget {
        let mut guard = self.state.write();
        let host = CollabHostTarget {
            id: format!("host_{}", &Uuid::new_v4().simple().to_string()[..8]),
            label: req_label.trim().to_string(),
            kind: kind.trim().to_string(),
            address: address.trim().to_string(),
            workspace_root: workspace_root.trim().to_string(),
            online: true,
            worktree_ledger_count: 0,
            created_at_ms: Utc::now().timestamp_millis(),
        };
        guard.hosts.push(host.clone());
        self.persist_locked(&guard);
        host
    }

    pub fn delete_host(&self, id: &str) -> bool {
        if id == "local" {
            return false;
        }
        let mut guard = self.state.write();
        let prev = guard.hosts.len();
        guard.hosts.retain(|h| h.id != id);
        let removed = guard.hosts.len() != prev;
        if removed {
            self.persist_locked(&guard);
        }
        removed
    }

    pub fn get_session_collab(&self, session_id: &str) -> SessionCollabState {
        self.state
            .read()
            .session_collab
            .get(session_id)
            .cloned()
            .unwrap_or_else(|| SessionCollabState {
                session_id: session_id.to_string(),
                ..Default::default()
            })
    }

    pub fn set_session_team(&self, session_id: &str, team_id: Option<&str>) -> SessionCollabState {
        let mut guard = self.state.write();
        let entry = guard
            .session_collab
            .entry(session_id.to_string())
            .or_insert_with(|| SessionCollabState {
                session_id: session_id.to_string(),
                ..Default::default()
            });
        entry.team_id = team_id.map(str::to_string);
        let out = entry.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn append_worker_chat(
        &self,
        session_id: &str,
        worker_id: &str,
        sender: &str,
        content: &str,
    ) -> SessionCollabState {
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        let entry = guard
            .session_collab
            .entry(session_id.to_string())
            .or_insert_with(|| SessionCollabState {
                session_id: session_id.to_string(),
                ..Default::default()
            });
        entry.worker_messages.push(WorkerChatMessage {
            id: format!("wmsg_{}", &Uuid::new_v4().simple().to_string()[..10]),
            worker_id: worker_id.to_string(),
            sender: sender.to_string(),
            content: content.trim().to_string(),
            created_at_ms: now,
        });
        entry.worker_last_active_ms.insert(worker_id.to_string(), now);
        let out = entry.clone();
        self.persist_locked(&guard);
        out
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_subagent_transcript(
        &self,
        session_id: &str,
        worker_id: &str,
        worker_name: &str,
        title: &str,
        content: &str,
        tool_summary: Option<&str>,
        observed_epoch: Option<u64>,
    ) -> SessionCollabState {
        let now = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        let entry = guard
            .session_collab
            .entry(session_id.to_string())
            .or_insert_with(|| SessionCollabState {
                session_id: session_id.to_string(),
                ..Default::default()
            });
        let epoch = observed_epoch.unwrap_or(entry.rewind_fence_epoch);
        let fenced = epoch < entry.rewind_fence_epoch;
        entry.subagent_transcripts.insert(
            0,
            SubagentTranscriptEntry {
                id: format!("subt_{}", &Uuid::new_v4().simple().to_string()[..10]),
                session_id: session_id.to_string(),
                worker_id: worker_id.to_string(),
                worker_name: worker_name.to_string(),
                title: title.to_string(),
                content: content.to_string(),
                tool_summary: tool_summary.map(str::to_string),
                fence_epoch: epoch,
                fenced,
                created_at_ms: now,
            },
        );
        entry.subagent_transcripts.truncate(80);
        entry.worker_last_active_ms.insert(worker_id.to_string(), now);
        let out = entry.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn trip_rewind_fence(&self, session_id: &str, before_seq: Option<i64>) -> SessionCollabState {
        let mut guard = self.state.write();
        let entry = guard
            .session_collab
            .entry(session_id.to_string())
            .or_insert_with(|| SessionCollabState {
                session_id: session_id.to_string(),
                ..Default::default()
            });
        entry.rewind_fence_epoch += 1;
        entry.rewound_before_seq = before_seq;
        let current_epoch = entry.rewind_fence_epoch;
        for item in &mut entry.subagent_transcripts {
            if item.fence_epoch < current_epoch {
                item.fenced = true;
            }
        }
        let out = entry.clone();
        self.persist_locked(&guard);
        out
    }

    // ---- P1: Group Chat Governance ----
    pub fn get_group_governance(&self, group_id: &str) -> BotGroupGovernance {
        if let Some(g) = self.state.read().group_governance.get(group_id).cloned() {
            return g;
        }
        BotGroupGovernance::new_default(group_id)
    }

    pub fn update_group_governance(
        &self,
        group_id: &str,
        mut next: BotGroupGovernance,
    ) -> BotGroupGovernance {
        next.group_id = group_id.to_string();
        next.max_passes_per_round = next.max_passes_per_round.clamp(1, 10);
        next.max_messages_per_round = next.max_messages_per_round.clamp(1, 50);
        if next.invite_code.trim().is_empty() {
            next.invite_code = BotGroupGovernance::new_default(group_id).invite_code;
        }
        next.updated_at_ms = Utc::now().timestamp_millis();
        let mut guard = self.state.write();
        guard.group_governance.insert(group_id.to_string(), next.clone());
        self.persist_locked(&guard);
        next
    }

    pub fn record_group_turn(&self, group_id: &str, is_new_pass: bool) -> BotGroupGovernance {
        let mut guard = self.state.write();
        let gov = guard
            .group_governance
            .entry(group_id.to_string())
            .or_insert_with(|| BotGroupGovernance::new_default(group_id));
        if is_new_pass {
            gov.current_round_passes += 1;
        }
        gov.current_round_messages += 1;
        if gov.current_round_passes >= gov.max_passes_per_round
            || gov.current_round_messages >= gov.max_messages_per_round
        {
            gov.paused_for_continue = true;
        }
        gov.updated_at_ms = Utc::now().timestamp_millis();
        let out = gov.clone();
        self.persist_locked(&guard);
        out
    }

    pub fn continue_group_round(&self, group_id: &str) -> BotGroupGovernance {
        let mut guard = self.state.write();
        let gov = guard
            .group_governance
            .entry(group_id.to_string())
            .or_insert_with(|| BotGroupGovernance::new_default(group_id));
        gov.current_round_passes = 0;
        gov.current_round_messages = 0;
        gov.paused_for_continue = false;
        gov.updated_at_ms = Utc::now().timestamp_millis();
        let out = gov.clone();
        self.persist_locked(&guard);
        out
    }

    // ---- P2: Companion Dedicated IM Binding ----
    pub fn list_companion_im(&self, bot_id: &str) -> Vec<CompanionImBinding> {
        self.state
            .read()
            .companion_im_bindings
            .iter()
            .filter(|b| b.bot_id == bot_id)
            .cloned()
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_companion_im(
        &self,
        bot_id: &str,
        platform: &str,
        bot_name: &str,
        owner_id: &str,
        owner_only_dm: bool,
        group_reply_policy: &str,
        credential_hint: &str,
    ) -> CompanionImBinding {
        let now = Utc::now().timestamp_millis();
        let masked = mask_credential(credential_hint);
        let mut guard = self.state.write();
        let b = CompanionImBinding {
            id: format!("cim_{}", &Uuid::new_v4().simple().to_string()[..10]),
            bot_id: bot_id.to_string(),
            platform: platform.trim().to_string(),
            bot_name: bot_name.trim().to_string(),
            owner_id: owner_id.trim().to_string(),
            owner_only_dm,
            group_reply_policy: if group_reply_policy == "always" {
                "always".to_string()
            } else {
                "mentions_only".to_string()
            },
            credential_masked: masked,
            enabled: true,
            context_epoch: 1,
            updated_at_ms: now,
        };
        guard.companion_im_bindings.insert(0, b.clone());
        self.persist_locked(&guard);
        b
    }

    pub fn reset_companion_im_context(&self, bot_id: &str, binding_id: &str) -> Option<CompanionImBinding> {
        let mut guard = self.state.write();
        let b = guard
            .companion_im_bindings
            .iter_mut()
            .find(|x| x.bot_id == bot_id && x.id == binding_id)?;
        b.context_epoch += 1;
        b.updated_at_ms = Utc::now().timestamp_millis();
        let out = b.clone();
        self.persist_locked(&guard);
        Some(out)
    }

    pub fn delete_companion_im(&self, bot_id: &str, binding_id: &str) -> bool {
        let mut guard = self.state.write();
        let before = guard.companion_im_bindings.len();
        guard
            .companion_im_bindings
            .retain(|x| !(x.bot_id == bot_id && x.id == binding_id));
        let changed = guard.companion_im_bindings.len() != before;
        if changed {
            self.persist_locked(&guard);
        }
        changed
    }

    // ---- P2: Zero-Leak Input Handoff ----
    pub fn list_input_handoffs(&self) -> Vec<InputHandoffRequest> {
        self.state.read().input_handoffs.clone()
    }

    pub fn create_input_handoff(
        &self,
        session_id: Option<&str>,
        bot_id: Option<&str>,
        kind: &str,
        target_label: &str,
        prompt: &str,
    ) -> InputHandoffRequest {
        let now = Utc::now().timestamp_millis();
        let req = InputHandoffRequest {
            id: format!("ih_{}", &Uuid::new_v4().simple().to_string()[..10]),
            session_id: session_id.map(str::to_string),
            bot_id: bot_id.map(str::to_string),
            kind: kind.trim().to_string(),
            target_label: target_label.trim().to_string(),
            prompt: prompt.trim().to_string(),
            status: "pending".to_string(),
            masked_receipt: None,
            taint_hash: None,
            secret_tainted: true,
            created_at_ms: now,
            resolved_at_ms: None,
        };
        let mut guard = self.state.write();
        guard.input_handoffs.insert(0, req.clone());
        guard.input_handoffs.truncate(50);
        self.persist_locked(&guard);
        req
    }

    pub fn submit_input_handoff(&self, id: &str, raw_secret: &str) -> Option<InputHandoffRequest> {
        let clean = raw_secret.trim();
        if clean.is_empty() {
            return None;
        }
        let digest = sha256(clean.as_bytes());
        let taint_hex: String = digest[..6].iter().map(|b| format!("{b:02x}")).collect();
        let tail = if clean.chars().count() >= 4 {
            let chars: Vec<char> = clean.chars().collect();
            chars[chars.len() - 2..].iter().collect::<String>()
        } else {
            "".to_string()
        };
        let masked = if tail.is_empty() {
            "••••••••".to_string()
        } else {
            format!("••••••{tail}")
        };
        let mut guard = self.state.write();
        let item = guard.input_handoffs.iter_mut().find(|r| r.id == id)?;
        item.status = "submitted".to_string();
        item.masked_receipt = Some(masked);
        item.taint_hash = Some(format!("sha256:{taint_hex}"));
        item.secret_tainted = true;
        item.resolved_at_ms = Some(Utc::now().timestamp_millis());
        let out = item.clone();
        self.persist_locked(&guard);
        Some(out)
    }

    pub fn cancel_input_handoff(&self, id: &str) -> Option<InputHandoffRequest> {
        let mut guard = self.state.write();
        let item = guard.input_handoffs.iter_mut().find(|r| r.id == id)?;
        item.status = "cancelled".to_string();
        item.resolved_at_ms = Some(Utc::now().timestamp_millis());
        let out = item.clone();
        self.persist_locked(&guard);
        Some(out)
    }
}

fn normalize_memory_category(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "about_user" | "about" | "user" => "about_user",
        "preferences" | "preference" | "pref" => "preferences",
        "references" | "reference" | "ref" => "references",
        _ => "projects",
    }
}

fn mask_credential(raw: &str) -> String {
    let clean = raw.trim();
    if clean.is_empty() {
        return "••••••••".to_string();
    }
    let chars: Vec<char> = clean.chars().collect();
    if chars.len() <= 6 {
        "••••••••".to_string()
    } else {
        let prefix: String = chars[..3].iter().collect();
        let suffix: String = chars[chars.len() - 3..].iter().collect();
        format!("{prefix}••••{suffix}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn temp_store() -> (PathBuf, CollabHubStore) {
        let dir = std::env::temp_dir().join(format!("mateone-collab-{}", Uuid::new_v4().simple()));
        let path = dir.join("collab-hub.json");
        let store = CollabHubStore::open_at(&path);
        (dir, store)
    }

    #[test]
    fn isolated_memory_and_soul_folder_sync_work() {
        let (dir, store) = temp_store();
        let m1 = store
            .upsert_companion_memory("bot_a", None, "about_user", "Prefers Rust + TypeScript")
            .unwrap();
        let _m2 = store
            .upsert_companion_memory("bot_b", None, "projects", "Bot B secret project")
            .unwrap();

        let bot_a_list = store.list_companion_memories("bot_a", None, None);
        assert_eq!(bot_a_list.len(), 1);
        assert_eq!(bot_a_list[0].id, m1.id);

        let sync = store
            .sync_companion_folder("bot_a", "Architect", Some("System architect"), None)
            .unwrap();
        assert!(Path::new(&sync.folder_path).join("SOUL.md").is_file());
        assert!(Path::new(&sync.folder_path).join("USER.md").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn threads_rewind_fence_group_breaker_and_input_handoff_work() {
        let (dir, store) = temp_store();

        let thr = store.create_or_open_thread("sess_1", "msg_1", Some("Deep Dive"), Some("Root text"));
        let thr2 = store
            .append_thread_message("sess_1", &thr.id, "user", Some("Mate"), "Let's extract helper")
            .unwrap();
        assert_eq!(thr2.messages.len(), 2);

        // Subagent transcript & Rewind Fence
        store.record_subagent_transcript("sess_1", "w_1", "Auditor", "Check diff", "Found issue", None, Some(0));
        let fenced = store.trip_rewind_fence("sess_1", Some(2));
        assert_eq!(fenced.rewind_fence_epoch, 1);
        assert!(fenced.subagent_transcripts[0].fenced);
        let stale = store.record_subagent_transcript("sess_1", "w_1", "Auditor", "Late", "Stale", None, Some(0));
        assert!(stale.subagent_transcripts[0].fenced);

        // Group chat 3-pass / 10-message breaker
        let g1 = store.record_group_turn("grp_1", true);
        assert!(!g1.paused_for_continue);
        store.record_group_turn("grp_1", true);
        let g3 = store.record_group_turn("grp_1", true);
        assert!(g3.paused_for_continue);
        let resumed = store.continue_group_round("grp_1");
        assert!(!resumed.paused_for_continue);

        // Zero-leak Input Handoff
        let ih = store.create_input_handoff(Some("sess_1"), Some("bot_a"), "otp_2fa", "GitHub SSH", "Enter 6-digit OTP");
        let done = store.submit_input_handoff(&ih.id, "SECRET_991234").unwrap();
        assert_eq!(done.status, "submitted");
        assert!(done.taint_hash.as_deref().unwrap().starts_with("sha256:"));
        let raw_disk = fs::read_to_string(dir.join("collab-hub.json")).unwrap();
        assert!(!raw_disk.contains("SECRET_991234"));
        let _ = fs::remove_dir_all(&dir);
    }
}
