use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::device_link::{NotifyPayload, RelayErrorCode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DispatchedNotification {
    pub request_id: String,
    pub collapse_id: String,
    pub payload: NotifyPayload,
    pub status: String,
    pub selected_option: Option<String>,
    pub reply_text: Option<String>,
    pub created_at_ms: i64,
    pub resolved_at_ms: Option<i64>,
}

pub struct NotificationDispatcher {
    by_request_id: RwLock<FxHashMap<String, DispatchedNotification>>,
    collapse_index: RwLock<FxHashMap<String, String>>,
}

impl Default for NotificationDispatcher {
    fn default() -> Self {
        Self::new()
    }
}

impl NotificationDispatcher {
    pub fn new() -> Self {
        Self {
            by_request_id: RwLock::new(FxHashMap::default()),
            collapse_index: RwLock::new(FxHashMap::default()),
        }
    }

    pub fn dispatch(&self, payload: NotifyPayload) -> Result<DispatchedNotification, RelayErrorCode> {
        payload.validate().map_err(|_| RelayErrorCode::BadRequest)?;
        let req_id = payload
            .action
            .as_ref()
            .and_then(|a| a.request_id.clone())
            .filter(|s| !s.is_empty())
            .or_else(|| payload.notification_id.clone())
            .unwrap_or_else(|| format!("ntf_{}", &Uuid::new_v4().simple().to_string()[..14]));

        let now = Utc::now().timestamp_millis();

        // Deduplicate/replace previous pending entry sharing the same collapse_id
        if let Some(prev_id) = self.collapse_index.read().get(&payload.collapse_id).cloned() {
            if prev_id != req_id {
                self.by_request_id.write().remove(&prev_id);
            }
        }
        self.collapse_index
            .write()
            .insert(payload.collapse_id.clone(), req_id.clone());

        let record = DispatchedNotification {
            request_id: req_id.clone(),
            collapse_id: payload.collapse_id.clone(),
            payload,
            status: "pending".into(),
            selected_option: None,
            reply_text: None,
            created_at_ms: now,
            resolved_at_ms: None,
        };
        self.by_request_id.write().insert(req_id, record.clone());
        Ok(record)
    }

    pub fn respond_action(
        &self,
        request_id: &str,
        selected_option: Option<String>,
        reply_text: Option<String>,
    ) -> Result<DispatchedNotification, RelayErrorCode> {
        let mut guard = self.by_request_id.write();
        let entry = guard.get_mut(request_id).ok_or(RelayErrorCode::BadRequest)?;
        entry.status = "resolved".into();
        entry.selected_option = selected_option;
        entry.reply_text = reply_text;
        entry.resolved_at_ms = Some(Utc::now().timestamp_millis());
        Ok(entry.clone())
    }

    pub fn list_pending(&self) -> Vec<DispatchedNotification> {
        self.by_request_id
            .read()
            .values()
            .filter(|n| n.status == "pending")
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mateone_core::protocol::device_link::{NotifyAction, NotifyActionKind, NotifyCategory};

    #[test]
    fn deduplicates_by_collapse_id_and_resolves_actionable_request() {
        let disp = NotificationDispatcher::new();
        let n1 = NotifyPayload {
            notification_id: None,
            recipient_id: Some("u1".into()),
            category: NotifyCategory::SessionNeedsReply,
            title: "Permission Required".into(),
            body: Some("Allow bash tool?".into()),
            deep_link: "mateone://sessions/s1".into(),
            collapse_id: "sess_s1_perm".into(),
            target_device_id: Some("dev_ios".into()),
            action: Some(NotifyAction {
                kind: NotifyActionKind::Permission,
                request_id: Some("perm_1".into()),
                options: Some(vec!["Allow".into(), "Deny".into()]),
                details: None,
                question: None,
            }),
        };
        disp.dispatch(n1).unwrap();
        assert_eq!(disp.list_pending().len(), 1);

        // Replacing same collapse_id keeps pending count = 1
        let n2 = NotifyPayload {
            notification_id: None,
            recipient_id: Some("u1".into()),
            category: NotifyCategory::SessionNeedsReply,
            title: "Permission Required (Updated)".into(),
            body: Some("Allow cargo test?".into()),
            deep_link: "mateone://sessions/s1".into(),
            collapse_id: "sess_s1_perm".into(),
            target_device_id: Some("dev_ios".into()),
            action: Some(NotifyAction {
                kind: NotifyActionKind::Permission,
                request_id: Some("perm_2".into()),
                options: Some(vec!["Allow".into(), "Deny".into()]),
                details: None,
                question: None,
            }),
        };
        disp.dispatch(n2).unwrap();
        assert_eq!(disp.list_pending().len(), 1);

        let resolved = disp
            .respond_action("perm_2", Some("Allow".into()), None)
            .unwrap();
        assert_eq!(resolved.status, "resolved");
        assert_eq!(resolved.selected_option.as_deref(), Some("Allow"));
        assert!(disp.list_pending().is_empty());
    }
}
