mod companions;
mod im;
pub mod marketplace;
pub mod types;

use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use mateone_collections::RwLock;
use uuid::Uuid;

pub use types::*;

pub struct LocalWorkspaceStore {
    pub(in crate::local_store) path: PathBuf,
    pub(in crate::local_store) data: RwLock<PersistedWorkspaceData>,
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

    pub(in crate::local_store) fn persist_locked(&self, guard: &PersistedWorkspaceData) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create data dir failed: {e}"))?;
        }
        let json =
            serde_json::to_string(guard).map_err(|e| format!("serialize store: {e}"))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json.as_bytes()).map_err(|e| format!("write temp store: {e}"))?;
        if let Err(e) = fs::rename(&tmp, &self.path) {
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

    pub fn search_sessions(&self, query: &str, limit: usize) -> Vec<LocalSessionSearchHit> {
        let needle = query.trim().to_lowercase();
        if needle.is_empty() || limit == 0 {
            return Vec::new();
        }
        let guard = self.data.read();
        let mut hits: Vec<LocalSessionSearchHit> = Vec::new();

        for session in guard.sessions.iter().filter(|s| s.source != "arena") {
            let title_matches = count_case_insensitive_occurrences(&session.title, &needle);
            let matched_in_title = title_matches > 0;
            let mut total_matches = title_matches;
            let mut first_snippet: Option<String> = None;

            if let Some(msgs) = guard.messages.get(&session.id) {
                for msg in msgs {
                    let (count, snippet) = count_and_snippet_in_text(&msg.content_text, &needle);
                    if count > 0 {
                        total_matches += count;
                        if first_snippet.is_none() {
                            first_snippet = snippet;
                        }
                    }
                }
            }

            if total_matches > 0 {
                hits.push(LocalSessionSearchHit {
                    session_id: session.id.clone(),
                    title: session.title.clone(),
                    harness_kind: session.harness_kind.clone(),
                    updated_at: session.updated_at,
                    match_count: total_matches,
                    snippet: first_snippet,
                    matched_in_title,
                });
            }
        }

        hits.sort_by(|a, b| {
            b.matched_in_title
                .cmp(&a.matched_in_title)
                .then_with(|| b.match_count.cmp(&a.match_count))
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        });
        hits.truncate(limit);
        hits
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
        self.get_session_detail_page(id, None, None)
    }

    pub fn get_session_detail_page(
        &self,
        id: &str,
        limit: Option<usize>,
        before_seq: Option<i64>,
    ) -> Option<LocalSessionDetailView> {
        let guard = self.data.read();
        let session = guard.sessions.iter().find(|s| s.id == id)?.clone();
        let all_messages = guard.messages.get(id).map(Vec::as_slice).unwrap_or(&[]);
        let total_len = all_messages.len();
        let now = Utc::now().timestamp_millis();

        if limit.is_none() && before_seq.is_none() {
            return Some(LocalSessionDetailView {
                session: build_session_view(session, total_len, now),
                messages: all_messages.to_vec(),
                has_more: None,
                oldest_seq: None,
                total_messages: None,
            });
        }

        let filtered: Vec<LocalMessage> = match before_seq {
            Some(seq) => all_messages.iter().filter(|m| m.seq < seq).cloned().collect(),
            None => all_messages.to_vec(),
        };
        let filtered_len = filtered.len();
        let (messages, has_more) = match limit {
            Some(lim) => {
                let take = lim.max(1).min(filtered_len);
                let start = filtered_len.saturating_sub(take);
                (filtered[start..].to_vec(), start > 0)
            }
            None => (filtered, false),
        };
        let oldest_seq = messages.first().map(|m| m.seq);

        Some(LocalSessionDetailView {
            session: build_session_view(session, total_len, now),
            messages,
            has_more: Some(has_more),
            oldest_seq,
            total_messages: Some(total_len),
        })
    }

    pub fn patch_session(&self, id: &str, req: PatchLocalSessionReq) -> Result<Option<LocalSessionView>, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let Some(pos) = guard.sessions.iter().position(|s| s.id == id) else {
            return Ok(None);
        };
        let mut should_compact_archived = false;
        {
            let s = &mut guard.sessions[pos];
            if let Some(title) = req.title {
                let clean = title.trim().to_string();
                if !clean.is_empty() {
                    s.title = clean;
                }
            }
            if let Some(status) = req.status {
                if status == "archived" {
                    should_compact_archived = true;
                }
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
        if should_compact_archived {
            if let Some(msgs) = guard.messages.get_mut(id) {
                while compact_session_tool_calls(msgs, 100) > 0 {}
            }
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
        let prev_goals = guard.goals.len();
        guard.goals.retain(|g| g.session_id.as_deref() != Some(id));
        let removed = guard.sessions.len() != prev_len;
        if removed || guard.goals.len() != prev_goals {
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
            tool_calls_json: req.tool_calls_json,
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
                tool_calls_json: None,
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
        if matches!(action, "archive" | "complete") {
            if let Some(msgs) = guard.messages.get_mut(id) {
                while compact_session_tool_calls(msgs, 100) > 0 {}
            }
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
        for bot in &mut bots {
            if bot.system_instructions.is_none() && bot.system_prompt.is_some() {
                bot.system_instructions = bot.system_prompt.clone();
            }
            if bot.system_prompt.is_none() && bot.system_instructions.is_some() {
                bot.system_prompt = bot.system_instructions.clone();
            }
            if bot.avatar_json.trim().is_empty() {
                bot.avatar_json = "{}".to_string();
            }
            if bot.skills_json.trim().is_empty() {
                bot.skills_json = "[]".to_string();
            }
            if bot.tools_json.trim().is_empty() {
                bot.tools_json = "{}".to_string();
            }
        }
        bots.sort_by_key(|b| std::cmp::Reverse(b.updated_at));
        bots
    }

    pub fn create_bot(&self, req: UpsertLocalBotReq) -> Result<LocalBot, String> {
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let norm_opt = |v: Option<String>| v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let merged_instructions = req
            .system_instructions
            .or(req.system_prompt)
            .and_then(norm_opt);
        let bot = LocalBot {
            id: format!("lbot_{}", Uuid::new_v4().simple()),
            name: req.name.trim().to_string(),
            avatar_json: req
                .avatar_json
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "{}".to_string()),
            role_prompt: req.role_prompt.and_then(norm_opt),
            system_prompt: merged_instructions.clone(),
            system_instructions: merged_instructions,
            default_harness: req
                .default_harness
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "claude-code".to_string()),
            default_model: req.default_model.and_then(norm_opt),
            skills_json: req
                .skills_json
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "[]".to_string()),
            tools_json: req
                .tools_json
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "{}".to_string()),
            avatar_emoji: req.avatar_emoji.and_then(norm_opt),
            version: 1,
            is_cloud: req.is_cloud.unwrap_or(false),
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
        let norm_opt = |v: Option<String>| v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let Some(bot) = guard.bots.iter_mut().find(|b| b.id == id) else {
            return Ok(None);
        };
        if !req.name.trim().is_empty() {
            bot.name = req.name.trim().to_string();
        }
        if let Some(av) = req.avatar_json.filter(|v| !v.trim().is_empty()) {
            bot.avatar_json = av;
        }
        if let Some(rp) = req.role_prompt {
            bot.role_prompt = norm_opt(rp);
        }
        if let Some(inst) = req.system_instructions.or(req.system_prompt) {
            let normalized = norm_opt(inst);
            bot.system_prompt = normalized.clone();
            bot.system_instructions = normalized;
        }
        if let Some(h) = req.default_harness.filter(|v| !v.trim().is_empty()) {
            bot.default_harness = h;
        }
        if let Some(dm) = req.default_model {
            bot.default_model = norm_opt(dm);
        }
        if let Some(skills) = req.skills_json.filter(|v| !v.trim().is_empty()) {
            bot.skills_json = skills;
        }
        if let Some(tools) = req.tools_json.filter(|v| !v.trim().is_empty()) {
            bot.tools_json = tools;
        }
        if let Some(ae) = req.avatar_emoji {
            bot.avatar_emoji = norm_opt(ae);
        }
        if let Some(cloud) = req.is_cloud {
            bot.is_cloud = cloud;
        }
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
        list.sort_by_key(|item| std::cmp::Reverse(item.updated_at));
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
        self.list_goals_filtered(None)
    }

    pub fn list_goals_filtered(&self, session_id: Option<&str>) -> Vec<LocalGoal> {
        let filter = session_id.map(str::trim).filter(|s| !s.is_empty());
        let mut list: Vec<LocalGoal> = self
            .data
            .read()
            .goals
            .iter()
            .filter(|g| match filter {
                Some(sid) => g.session_id.as_deref() == Some(sid),
                None => true,
            })
            .cloned()
            .collect();
        list.sort_by_key(|item| std::cmp::Reverse(item.updated_at));
        list
    }

    pub fn create_goal(&self, req: UpsertLocalGoalReq) -> Result<LocalGoal, String> {
        let raw_objective = req
            .objective
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| req.title.as_deref().map(str::trim).filter(|s| !s.is_empty()))
            .ok_or_else(|| "objective or title is required".to_string())?
            .to_string();
        let title = req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| raw_objective.chars().take(60).collect());
        let session_id = req
            .session_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let no_progress_limit = match req.no_progress_limit {
            Some(explicit) => explicit.map(|v| v.max(1)),
            None => Some(3),
        };
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        if let Some(ref sid) = session_id {
            // Keep at most one active/live goal per session when starting a new goal
            guard.goals.retain(|g| g.session_id.as_deref() != Some(sid.as_str()));
        }
        let goal = LocalGoal {
            id: format!("lgoal_{}", Uuid::new_v4().simple()),
            session_id,
            title,
            objective: raw_objective,
            description: req.description,
            acceptance_criteria: req.acceptance_criteria,
            status: req
                .status
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "active".to_string()),
            progress_pct: req.progress_pct.unwrap_or(0).clamp(0, 100),
            max_turns: req.max_turns.map(|v| v.max(1)),
            budget_tokens: req.budget_tokens.map(|v| v.max(1)),
            no_progress_limit,
            turns_used: 0,
            tokens_used: 0,
            no_progress_streak: 0,
            last_reason: None,
            waiting_since: None,
            usage_reset_at: None,
            network_first_failed_at: None,
            network_online_attempts: 0,
            check_interval_ms: req.check_interval_ms,
            started_at: now,
            created_at: now,
            updated_at: now,
        };
        guard.goals.insert(0, goal.clone());
        self.persist_locked(&guard)?;
        Ok(goal)
    }

    pub fn patch_goal(&self, id: &str, req: PatchLocalGoalReq) -> Result<Option<LocalGoal>, String> {
        let mut guard = self.data.write();
        let Some(goal) = guard.goals.iter_mut().find(|g| g.id == id) else {
            return Ok(None);
        };
        if let Some(objective) = req.objective.map(|s| s.trim().to_string()) {
            if objective.is_empty() {
                return Err("objective must not be empty".to_string());
            }
            goal.objective = objective.clone();
            if req.title.is_none() {
                goal.title = objective.chars().take(60).collect();
            }
        }
        if let Some(title) = req.title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            goal.title = title;
        }
        if let Some(desc) = req.description {
            goal.description = desc;
        }
        if let Some(criteria) = req.acceptance_criteria {
            goal.acceptance_criteria = criteria;
        }
        if let Some(status) = req.status.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            goal.status = status;
        }
        if let Some(pct) = req.progress_pct {
            goal.progress_pct = pct.clamp(0, 100);
        }
        if let Some(max_turns) = req.max_turns {
            goal.max_turns = max_turns.map(|v| v.max(1));
        }
        if let Some(budget_tokens) = req.budget_tokens {
            goal.budget_tokens = budget_tokens.map(|v| v.max(1));
        }
        if let Some(no_progress_limit) = req.no_progress_limit {
            goal.no_progress_limit = no_progress_limit.map(|v| v.max(1));
        }
        if let Some(turns_used) = req.turns_used {
            goal.turns_used = turns_used;
        }
        if let Some(tokens_used) = req.tokens_used {
            goal.tokens_used = tokens_used;
        }
        if let Some(no_progress_streak) = req.no_progress_streak {
            goal.no_progress_streak = no_progress_streak;
        }
        if let Some(last_reason) = req.last_reason {
            goal.last_reason = last_reason;
        }
        if let Some(waiting_since) = req.waiting_since {
            goal.waiting_since = waiting_since;
        }
        if let Some(usage_reset_at) = req.usage_reset_at {
            goal.usage_reset_at = usage_reset_at;
        }
        if let Some(network_first_failed_at) = req.network_first_failed_at {
            goal.network_first_failed_at = network_first_failed_at;
        }
        if let Some(network_online_attempts) = req.network_online_attempts {
            goal.network_online_attempts = network_online_attempts;
        }
        if let Some(check_interval_ms) = req.check_interval_ms {
            goal.check_interval_ms = check_interval_ms;
        }
        goal.updated_at = Utc::now().timestamp_millis();
        let updated = goal.clone();
        self.persist_locked(&guard)?;
        Ok(Some(updated))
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

    pub fn get_appearance(&self) -> LocalAppearancePrefs {
        self.data.read().appearance.clone()
    }

    pub fn save_appearance(&self, req: UpdateLocalAppearanceReq) -> Result<LocalAppearancePrefs, String> {
        let mut guard = self.data.write();
        if let Some(locale) = req.locale.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
            guard.appearance.locale = Some(locale);
        }
        if let Some(mode) = req.theme_mode.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
            guard.appearance.theme_mode = Some(mode);
        }
        if let Some(theme_id) = req.theme_id.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
            guard.appearance.theme_id = Some(theme_id);
        }
        guard.appearance.updated_at = Utc::now().timestamp_millis();
        self.persist_locked(&guard)?;
        Ok(guard.appearance.clone())
    }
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

fn count_case_insensitive_occurrences(haystack: &str, needle_lower: &str) -> usize {
    if haystack.is_empty() || needle_lower.is_empty() {
        return 0;
    }
    haystack.to_lowercase().matches(needle_lower).count()
}

fn count_and_snippet_in_text(text: &str, needle_lower: &str) -> (usize, Option<String>) {
    if text.is_empty() || needle_lower.is_empty() {
        return (0, None);
    }
    let lower = text.to_lowercase();
    let count = lower.matches(needle_lower).count();
    if count == 0 {
        return (0, None);
    }

    let needle_chars = needle_lower.chars().count();
    let first_byte = match lower.find(needle_lower) {
        Some(pos) => pos,
        None => return (count, None),
    };
    let approx_char_pos = lower[..first_byte].chars().count();

    let chars: Vec<char> = text.chars().collect();
    let match_char_idx = approx_char_pos.min(chars.len());
    let start_char = match_char_idx.saturating_sub(36);
    let end_char = (match_char_idx + needle_chars + 64).min(chars.len());

    let slice: String = chars[start_char..end_char]
        .iter()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    let mut formatted = String::new();
    if start_char > 0 {
        formatted.push('…');
    }
    formatted.push_str(&slice);
    if end_char < chars.len() {
        formatted.push('…');
    }

    (count, Some(formatted))
}

const TOOL_PREVIEW_COMPACT_THRESHOLD_BYTES: usize = 512;

fn compact_head_tail_utf8(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let marker = "\n...[compacted]...\n";
    let body_budget = max_bytes.saturating_sub(marker.len());
    let head_budget = body_budget / 3;
    let tail_budget = body_budget.saturating_sub(head_budget);
    let mut head_end = head_budget.min(text.len());
    while head_end > 0 && !text.is_char_boundary(head_end) {
        head_end -= 1;
    }
    let mut tail_start = text.len().saturating_sub(tail_budget).max(head_end);
    while tail_start < text.len() && !text.is_char_boundary(tail_start) {
        tail_start += 1;
    }
    format!("{}{}{}", &text[..head_end], marker, &text[tail_start..])
}

pub(crate) fn compact_session_tool_calls(messages: &mut [LocalMessage], max_batch: usize) -> usize {
    let limit = max_batch.max(1);
    let mut compacted_messages = 0usize;

    for msg in messages.iter_mut() {
        if compacted_messages >= limit {
            break;
        }
        let Some(raw) = msg.tool_calls_json.as_deref() else {
            continue;
        };
        if raw.len() <= TOOL_PREVIEW_COMPACT_THRESHOLD_BYTES {
            continue;
        }
        let Ok(mut parsed) = serde_json::from_str::<serde_json::Value>(raw) else {
            continue;
        };
        let Some(items) = parsed.as_array_mut() else {
            continue;
        };
        let mut changed = false;
        for item in items.iter_mut() {
            let Some(obj) = item.as_object_mut() else {
                continue;
            };
            if obj.get("compacted").and_then(|v| v.as_bool()).unwrap_or(false) {
                continue;
            }
            let mut item_changed = false;
            for field in ["outputPreview", "inputPreview"] {
                if let Some(val) = obj.get(field).and_then(|v| v.as_str()) {
                    if val.len() > TOOL_PREVIEW_COMPACT_THRESHOLD_BYTES {
                        let shrunk = compact_head_tail_utf8(val, TOOL_PREVIEW_COMPACT_THRESHOLD_BYTES);
                        obj.insert(field.to_string(), serde_json::Value::String(shrunk));
                        item_changed = true;
                    }
                }
            }
            if item_changed {
                obj.insert("compacted".to_string(), serde_json::Value::Bool(true));
                changed = true;
            }
        }
        if changed {
            if let Ok(next_json) = serde_json::to_string(&parsed) {
                msg.tool_calls_json = Some(next_json);
                compacted_messages += 1;
            }
        }
    }

    compacted_messages
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn temp_store_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "mateone-local-store-test-{name}-{}.json",
            Uuid::new_v4().simple()
        ))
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
                        tool_calls_json: None,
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
                        tool_calls_json: None,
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
                role_prompt: Some(Some("Review Rust code".into())),
                system_instructions: Some(Some("Inspect diffs carefully".into())),
                default_harness: Some("codex".into()),
                default_model: Some(Some("gpt-6.3".into())),
                avatar_json: Some(r#"{"emoji":"🔍","color":"slate","status":"active"}"#.into()),
                skills_json: Some(r#"["code-review"]"#.into()),
                tools_json: Some(r#"{"permissionPolicy":"plan","memoryEnabled":true}"#.into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(bot.version, 1);
        assert_eq!(bot.default_model.as_deref(), Some("gpt-6.3"));
        assert_eq!(
            bot.system_instructions.as_deref(),
            Some("Inspect diffs carefully")
        );

        // Omitting defaultModel preserves existing value
        let omitted_req: UpsertLocalBotReq =
            serde_json::from_str(r#"{"name":"Offline Reviewer"}"#).unwrap();
        let kept = store.update_bot(&bot.id, omitted_req).unwrap().unwrap();
        assert_eq!(kept.default_model.as_deref(), Some("gpt-6.3"));

        // Passing empty string clears defaultModel to None
        let clear_empty_req: UpsertLocalBotReq =
            serde_json::from_str(r#"{"name":"Offline Reviewer","defaultModel":""}"#).unwrap();
        let cleared_empty = store.update_bot(&bot.id, clear_empty_req).unwrap().unwrap();
        assert_eq!(cleared_empty.default_model, None);

        // Re-set then clear via explicit JSON null
        let set_again: UpsertLocalBotReq =
            serde_json::from_str(r#"{"name":"Offline Reviewer","defaultModel":"gpt-5.4"}"#).unwrap();
        assert_eq!(
            store.update_bot(&bot.id, set_again).unwrap().unwrap().default_model.as_deref(),
            Some("gpt-5.4")
        );
        let clear_null_req: UpsertLocalBotReq =
            serde_json::from_str(r#"{"name":"Offline Reviewer","defaultModel":null}"#).unwrap();
        let cleared_null = store.update_bot(&bot.id, clear_null_req).unwrap().unwrap();
        assert_eq!(cleared_null.default_model, None);

        assert_eq!(store.list_bots().len(), 1);
        assert!(store.delete_bot(&bot.id).unwrap());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn appearance_persists_across_reopen() {
        let path = temp_store_path("appearance");
        let _ = fs::remove_file(&path);

        let store = LocalWorkspaceStore::open_at(&path);
        assert_eq!(store.get_appearance().locale, None);

        let saved = store
            .save_appearance(UpdateLocalAppearanceReq {
                locale: Some("ja".into()),
                theme_mode: Some("dark".into()),
                theme_id: Some("mateone-dark".into()),
            })
            .unwrap();
        assert_eq!(saved.locale.as_deref(), Some("ja"));
        assert!(saved.updated_at > 0);

        let reopened = LocalWorkspaceStore::open_at(&path);
        let reloaded = reopened.get_appearance();
        assert_eq!(reloaded.locale.as_deref(), Some("ja"));
        assert_eq!(reloaded.theme_mode.as_deref(), Some("dark"));
        assert_eq!(reloaded.theme_id.as_deref(), Some("mateone-dark"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn searches_sessions_full_text_with_cjk_snippets_and_match_counts() {
        let path = temp_store_path("search");
        let _ = fs::remove_file(&path);

        let store = LocalWorkspaceStore::open_at(&path);
        let s1 = store
            .create_session(CreateLocalSessionReq {
                title: Some("Database migration plan".into()),
                harness_kind: Some("codex".into()),
                ..Default::default()
            })
            .unwrap();
        let s2 = store
            .create_session(CreateLocalSessionReq {
                title: Some("Frontend polish".into()),
                harness_kind: Some("claude-code".into()),
                ..Default::default()
            })
            .unwrap();

        store
            .append_message(
                &s2.session.id,
                AppendLocalMessageReq {
                    role: "assistant".into(),
                    content_text: "请检查 SQLite migration 脚本里的索引迁移与回滚逻辑，确保 zero downtime。"
                        .into(),
                    harness_kind: None,
                    sender_name: None,
                    tool_calls_json: None,
                    usage_json: None,
                },
            )
            .unwrap();

        let hits = store.search_sessions("migration", 10);
        assert_eq!(hits.len(), 2);
        // s1 matched in title so ranks first
        assert_eq!(hits[0].session_id, s1.session.id);
        assert!(hits[0].matched_in_title);
        // s2 matched in body with snippet containing migration
        assert_eq!(hits[1].session_id, s2.session.id);
        assert!(!hits[1].matched_in_title);
        assert_eq!(hits[1].match_count, 1);
        assert!(hits[1].snippet.as_deref().unwrap_or("").contains("migration"));

        let cjk_hits = store.search_sessions("索引迁移", 10);
        assert_eq!(cjk_hits.len(), 1);
        assert!(cjk_hits[0].snippet.as_deref().unwrap_or("").contains("索引迁移"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn manages_session_scoped_goals_patch_nullable_limits_and_filter() {
        let path = temp_store_path("goals");
        let _ = fs::remove_file(&path);

        let store = LocalWorkspaceStore::open_at(&path);
        let g1 = store
            .create_goal(UpsertLocalGoalReq {
                session_id: Some("sess_alpha".into()),
                objective: Some("Fix all failing unit tests and verify build passes".into()),
                max_turns: Some(20),
                budget_tokens: Some(500_000),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(g1.session_id.as_deref(), Some("sess_alpha"));
        assert_eq!(g1.no_progress_limit, Some(3));
        assert_eq!(g1.max_turns, Some(20));

        // Another goal on a different session stays isolated
        let _g2 = store
            .create_goal(UpsertLocalGoalReq {
                session_id: Some("sess_beta".into()),
                objective: Some("Draft release notes".into()),
                no_progress_limit: Some(None),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(store.list_goals_filtered(Some("sess_alpha")).len(), 1);
        assert_eq!(store.list_goals_filtered(Some("sess_beta")).len(), 1);
        assert_eq!(store.list_goals_filtered(Some("sess_beta"))[0].no_progress_limit, None);
        assert_eq!(store.list_goals_filtered(None).len(), 2);

        // Patch supports clearing nullable limit to None and updating counters
        let patched = store
            .patch_goal(
                &g1.id,
                PatchLocalGoalReq {
                    max_turns: Some(None),
                    turns_used: Some(4),
                    tokens_used: Some(12_345),
                    status: Some("blocked".into()),
                    last_reason: Some(Some("waiting for API key".into())),
                    ..Default::default()
                },
            )
            .unwrap()
            .expect("goal exists");
        assert_eq!(patched.max_turns, None);
        assert_eq!(patched.turns_used, 4);
        assert_eq!(patched.tokens_used, 12_345);
        assert_eq!(patched.status, "blocked");
        assert_eq!(patched.last_reason.as_deref(), Some("waiting for API key"));

        // Creating a new goal on sess_alpha replaces the previous one cleanly
        let g3 = store
            .create_goal(UpsertLocalGoalReq {
                session_id: Some("sess_alpha".into()),
                objective: Some("Ship v2".into()),
                ..Default::default()
            })
            .unwrap();
        let alpha_goals = store.list_goals_filtered(Some("sess_alpha"));
        assert_eq!(alpha_goals.len(), 1);
        assert_eq!(alpha_goals[0].id, g3.id);

        assert!(store.delete_goal(&g3.id).unwrap());
        assert!(store.list_goals_filtered(Some("sess_alpha")).is_empty());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn compacts_oversized_archived_tool_calls_in_bounded_batches() {
        let huge_out = format!("HEAD_OK\n{}\nTAIL_ERR", "x".repeat(1200));
        let make_msg = |seq: i64, out: &str| LocalMessage {
            id: format!("m_{seq}"),
            session_id: "s1".to_string(),
            seq,
            role: "assistant".to_string(),
            harness_kind: Some("claude-code".to_string()),
            sender_name: Some("Bot".to_string()),
            content_text: String::new(),
            tool_calls_json: Some(
                serde_json::json!([{ "toolName": "bash", "outputPreview": out }]).to_string(),
            ),
            usage_json: None,
            created_at: seq,
        };
        let mut msgs = vec![
            make_msg(1, &huge_out),
            make_msg(2, &huge_out),
            make_msg(3, "small ok"),
        ];
        assert_eq!(compact_session_tool_calls(&mut msgs, 1), 1);
        let first_val: serde_json::Value =
            serde_json::from_str(msgs[0].tool_calls_json.as_deref().unwrap()).unwrap();
        let preview = first_val[0]["outputPreview"].as_str().unwrap();
        assert_eq!(first_val[0]["compacted"], serde_json::json!(true));
        assert!(preview.contains("HEAD_OK"));
        assert!(preview.contains("...[compacted]..."));
        assert!(preview.contains("TAIL_ERR"));
        // Next batch picks up message 2 only; message 3 stays untouched
        assert_eq!(compact_session_tool_calls(&mut msgs, 10), 1);
        assert_eq!(compact_session_tool_calls(&mut msgs, 10), 0);
    }

    #[test]
    fn paginates_session_detail_backwards_with_min_one_message() {
        let path = std::env::temp_dir().join(format!(
            "mateone-page-test-{}.json",
            Uuid::new_v4().simple()
        ));
        let store = LocalWorkspaceStore::open_at(path.clone());
        let sess = store
            .create_session(CreateLocalSessionReq {
                title: Some("Long".to_string()),
                harness_kind: Some("claude-code".to_string()),
                working_dir: Some(".".to_string()),
                provider_id: None,
                model_id: None,
                source: None,
                im_inbox_bound: None,
            })
            .unwrap();
        let sid = sess.session.id;
        for i in 1..=5 {
            store
                .append_message(
                    &sid,
                    AppendLocalMessageReq {
                        role: "user".to_string(),
                        harness_kind: Some("claude-code".to_string()),
                        sender_name: Some("User".to_string()),
                        content_text: format!("msg-{i}"),
                        tool_calls_json: None,
                        usage_json: None,
                    },
                )
                .unwrap();
        }
        let page1 = store.get_session_detail_page(&sid, Some(2), None).unwrap();
        assert_eq!(page1.messages.len(), 2);
        assert_eq!(page1.messages[0].seq, 4);
        assert_eq!(page1.has_more, Some(true));
        assert_eq!(page1.oldest_seq, Some(4));
        assert_eq!(page1.total_messages, Some(5));

        let page2 = store.get_session_detail_page(&sid, Some(0), page1.oldest_seq).unwrap();
        assert_eq!(page2.messages.len(), 1); // always at least 1 message
        assert_eq!(page2.messages[0].seq, 3);
        assert_eq!(page2.has_more, Some(true));

        let full = store.get_session_detail(&sid).unwrap();
        assert_eq!(full.messages.len(), 5);
        assert_eq!(full.has_more, None);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn delete_session_cascades_session_goals() {
        let path = std::env::temp_dir().join(format!(
            "mateone-cascade-goal-test-{}.json",
            Uuid::new_v4().simple()
        ));
        let store = LocalWorkspaceStore::open_at(path.clone());
        let sess = store
            .create_session(CreateLocalSessionReq {
                title: Some("Goal Session".to_string()),
                harness_kind: Some("claude-code".to_string()),
                working_dir: Some(".".to_string()),
                provider_id: None,
                model_id: None,
                source: None,
                im_inbox_bound: None,
            })
            .unwrap();
        let sid = sess.session.id;
        store
            .create_goal(UpsertLocalGoalReq {
                session_id: Some(sid.clone()),
                objective: Some("Finish refactor".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(store.list_goals_filtered(Some(&sid)).len(), 1);
        assert!(store.delete_session(&sid).unwrap());
        assert!(store.list_goals_filtered(Some(&sid)).is_empty());
        let _ = fs::remove_file(&path);
    }
}
