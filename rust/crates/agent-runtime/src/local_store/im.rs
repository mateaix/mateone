use chrono::Utc;
use uuid::Uuid;

use super::types::*;
use super::LocalWorkspaceStore;

impl LocalWorkspaceStore {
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

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    fn temp_store_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "mateone-local-store-im-test-{name}-{}.json",
            Uuid::new_v4().simple()
        ))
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
