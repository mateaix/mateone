use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

pub const QUEUE_BATCH_MAX_ITEMS: usize = 8;
pub const QUEUE_BATCH_MAX_CHARS: usize = 32_000;
pub const QUEUE_BATCH_SEPARATOR: &str = "\n\n---\n\n";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum QueueOriginKind {
    Session,
    Orca,
    External,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct QueueDispatchOptions {
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub tools_disabled: bool,
    #[serde(default)]
    pub ui_language: Option<String>,
    #[serde(default)]
    pub silent: bool,
    #[serde(default)]
    pub from_mobile_client: bool,
    #[serde(default)]
    pub from_device_link_client: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueuedTurnItem {
    pub client_id: String,
    pub origin_kind: QueueOriginKind,
    #[serde(default)]
    pub sender_session_id: Option<String>,
    #[serde(default)]
    pub sender_bot_id: Option<String>,
    #[serde(default)]
    pub auto_bridge: bool,
    #[serde(default)]
    pub orca_worker_report: bool,
    #[serde(default)]
    pub source_plugin: Option<String>,
    #[serde(default)]
    pub auto_resume: bool,
    #[serde(default)]
    pub orca_report_delivery_fence: bool,
    pub text: String,
    #[serde(default)]
    pub dispatch: QueueDispatchOptions,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrainedTurnBatch {
    pub batch_source: Option<String>,
    pub client_ids: Vec<String>,
    pub combined_text: String,
    pub item_count: usize,
}

/// Computes the Cindy-compatible batch source key for a queued turn item.
/// Returns `None` when the item must never be coalesced with neighbors.
pub fn queued_turn_batch_source(item: &QueuedTurnItem) -> Option<String> {
    if item.origin_kind != QueueOriginKind::Orca && item.origin_kind != QueueOriginKind::Session {
        return None;
    }
    if item.source_plugin.is_some()
        || item.auto_resume
        || item.dispatch.tools_disabled
        || item.orca_report_delivery_fence
    {
        return None;
    }
    let forbidden_prefixes = [
        "plugin-",
        "bot-",
        "question-reply:",
        "goal-",
        "scheduler-",
        "hook-",
    ];
    if forbidden_prefixes
        .iter()
        .any(|p| item.client_id.starts_with(p))
    {
        return None;
    }
    if item.text.trim_start().starts_with('/') {
        return None;
    }

    match item.origin_kind {
        QueueOriginKind::Orca => {
            if item.auto_bridge {
                return Some("orca-auto-bridge".into());
            }
            if item.orca_worker_report {
                return Some("orca-worker-report".into());
            }
            let sender = item.sender_session_id.as_deref()?;
            Some(format!("orca:{sender}"))
        }
        QueueOriginKind::Session => {
            let sender = item.sender_session_id.as_deref()?;
            let bot = item.sender_bot_id.as_deref().unwrap_or("");
            Some(format!("session:[\"{sender}\",\"{bot}\"]"))
        }
        QueueOriginKind::External => None,
    }
}

pub fn same_queue_batch_dispatch_options(a: &QueuedTurnItem, b: &QueuedTurnItem) -> bool {
    a.dispatch == b.dispatch
}

fn batch_header(count: usize, source: Option<&str>) -> String {
    match source {
        Some("orca-auto-bridge") => format!("[Auto-bridged batch: {count} worker reports]\n\n"),
        Some("orca-worker-report") => {
            format!("[{count} worker reports, in the order they were sent]\n\n")
        }
        Some(s) if s.starts_with("session:") => {
            format!("[{count} queued messages, in the order they were sent]\n\n")
        }
        _ => String::new(),
    }
}

fn batch_message_prefix(index: usize, count: usize, source: Option<&str>) -> String {
    if source.is_some_and(|s| s.starts_with("session:")) {
        format!("[Message {} of {}]\n", index + 1, count)
    } else {
        String::new()
    }
}

pub fn combine_queued_items(items: &[QueuedTurnItem], source: Option<&str>) -> String {
    if items.len() == 1 {
        return items[0].text.clone();
    }
    let header = batch_header(items.len(), source);
    let mut parts = Vec::with_capacity(items.len());
    for (idx, item) in items.iter().enumerate() {
        let prefix = batch_message_prefix(idx, items.len(), source);
        parts.push(format!("{prefix}{}", item.text));
    }
    format!("{header}{}", parts.join(QUEUE_BATCH_SEPARATOR))
}

#[derive(Debug, Default)]
pub struct TurnQueue {
    items: VecDeque<QueuedTurnItem>,
}

impl TurnQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn enqueue(&mut self, item: QueuedTurnItem) -> usize {
        self.items.push_back(item);
        self.items.len()
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Drains the next eligible batch preserving Cindy's strict invariants:
    /// - Non-batchable items drain solo
    /// - Batchable items coalesce only consecutive items with identical `source` and `dispatch`
    /// - Bounded by `QUEUE_BATCH_MAX_ITEMS` (8) and `QUEUE_BATCH_MAX_CHARS` (32,000)
    pub fn drain_next_batch(&mut self) -> Option<DrainedTurnBatch> {
        let head = self.items.pop_front()?;
        let source = queued_turn_batch_source(&head);
        let mut batch = vec![head];

        if let Some(ref src) = source {
            while batch.len() < QUEUE_BATCH_MAX_ITEMS {
                let Some(next) = self.items.front() else {
                    break;
                };
                if queued_turn_batch_source(next).as_deref() != Some(src.as_str()) {
                    break;
                }
                if !same_queue_batch_dispatch_options(&batch[0], next) {
                    break;
                }
                let mut candidate = batch.clone();
                candidate.push(next.clone());
                let combined_len = combine_queued_items(&candidate, Some(src)).len();
                if combined_len > QUEUE_BATCH_MAX_CHARS {
                    break;
                }
                batch.push(self.items.pop_front().unwrap());
            }
        }

        let combined_text = combine_queued_items(&batch, source.as_deref());
        let client_ids = batch.iter().map(|i| i.client_id.clone()).collect();
        let item_count = batch.len();
        Some(DrainedTurnBatch {
            batch_source: source,
            client_ids,
            combined_text,
            item_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session_item(id: &str, text: &str, model: Option<&str>) -> QueuedTurnItem {
        QueuedTurnItem {
            client_id: id.into(),
            origin_kind: QueueOriginKind::Session,
            sender_session_id: Some("sess_a".into()),
            sender_bot_id: None,
            auto_bridge: false,
            orca_worker_report: false,
            source_plugin: None,
            auto_resume: false,
            orca_report_delivery_fence: false,
            text: text.into(),
            dispatch: QueueDispatchOptions {
                model: model.map(ToString::to_string),
                ..Default::default()
            },
        }
    }

    #[test]
    fn coalesces_matching_session_messages_and_splits_on_dispatch_or_slash() {
        let mut q = TurnQueue::new();
        q.enqueue(session_item("c1", "First task", Some("claude-sonnet-4-6")));
        q.enqueue(session_item("c2", "Second task", Some("claude-sonnet-4-6")));
        q.enqueue(session_item("c3", "/compact", Some("claude-sonnet-4-6")));
        q.enqueue(session_item("c4", "Different model", Some("gpt-5.4")));

        let b1 = q.drain_next_batch().unwrap();
        assert_eq!(b1.item_count, 2);
        assert_eq!(b1.client_ids, vec!["c1", "c2"]);
        assert!(b1.combined_text.contains("[2 queued messages"));
        assert!(b1.combined_text.contains("[Message 1 of 2]"));
        assert!(b1.combined_text.contains("[Message 2 of 2]"));

        // Slash command drains solo
        let b2 = q.drain_next_batch().unwrap();
        assert_eq!(b2.item_count, 1);
        assert_eq!(b2.client_ids, vec!["c3"]);
        assert_eq!(b2.batch_source, None);

        // Next item drains with its own dispatch
        let b3 = q.drain_next_batch().unwrap();
        assert_eq!(b3.item_count, 1);
        assert_eq!(b3.client_ids, vec!["c4"]);
    }

    #[test]
    fn enforces_max_items_limit_of_eight() {
        let mut q = TurnQueue::new();
        for i in 0..10 {
            q.enqueue(session_item(&format!("c{i}"), "ping", None));
        }
        let b1 = q.drain_next_batch().unwrap();
        assert_eq!(b1.item_count, QUEUE_BATCH_MAX_ITEMS);
        let b2 = q.drain_next_batch().unwrap();
        assert_eq!(b2.item_count, 2);
    }
}
