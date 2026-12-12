use std::collections::HashMap;

use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const GENESIS_HASH: &str = "0000000000000000";

fn fnv1a_hex(data: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for byte in data.as_bytes() {
        h ^= u64::from(*byte);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ToolAuditEvent {
    pub id: String,
    pub seq: u64,
    pub session_id: String,
    pub tool_name: String,
    pub args_hash: String,
    pub decision: String,
    pub duration_ms: u64,
    pub output_preview: String,
    pub prev_hash: String,
    pub entry_hash: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionReplayBundle {
    pub session_id: String,
    pub event_count: usize,
    pub chain_valid: bool,
    pub exported_at_ms: i64,
    pub events: Vec<ToolAuditEvent>,
}

#[derive(Default)]
pub struct AuditTraceStore {
    chains: RwLock<HashMap<String, Vec<ToolAuditEvent>>>,
}

impl AuditTraceStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record_event(
        &self,
        session_id: &str,
        tool_name: &str,
        args_json: &str,
        decision: &str,
        duration_ms: u64,
        output_preview: &str,
    ) -> ToolAuditEvent {
        let mut guard = self.chains.write();
        let list = guard.entry(session_id.to_string()).or_default();
        let seq = (list.len() as u64) + 1;
        let prev_hash = list
            .last()
            .map(|e| e.entry_hash.clone())
            .unwrap_or_else(|| GENESIS_HASH.to_string());
        let args_hash = fnv1a_hex(args_json);
        let now_ms = Utc::now().timestamp_millis();
        let truncated_preview: String = output_preview.chars().take(240).collect();

        let canonical = format!(
            "{seq}|{session_id}|{tool_name}|{args_hash}|{decision}|{duration_ms}|{truncated_preview}|{prev_hash}|{now_ms}"
        );
        let entry_hash = fnv1a_hex(&canonical);

        let event = ToolAuditEvent {
            id: format!("aud_{}", &Uuid::new_v4().simple().to_string()[..12]),
            seq,
            session_id: session_id.to_string(),
            tool_name: tool_name.to_string(),
            args_hash,
            decision: decision.to_string(),
            duration_ms,
            output_preview: truncated_preview,
            prev_hash,
            entry_hash,
            created_at_ms: now_ms,
        };
        list.push(event.clone());
        event
    }

    pub fn verify_chain(&self, session_id: &str) -> bool {
        let guard = self.chains.read();
        let Some(list) = guard.get(session_id) else {
            return true;
        };
        Self::verify_events(list)
    }

    pub fn verify_events(events: &[ToolAuditEvent]) -> bool {
        let mut expected_prev = GENESIS_HASH.to_string();
        for (idx, ev) in events.iter().enumerate() {
            if ev.seq != (idx as u64) + 1 || ev.prev_hash != expected_prev {
                return false;
            }
            let canonical = format!(
                "{}|{}|{}|{}|{}|{}|{}|{}|{}",
                ev.seq,
                ev.session_id,
                ev.tool_name,
                ev.args_hash,
                ev.decision,
                ev.duration_ms,
                ev.output_preview,
                ev.prev_hash,
                ev.created_at_ms
            );
            if fnv1a_hex(&canonical) != ev.entry_hash {
                return false;
            }
            expected_prev = ev.entry_hash.clone();
        }
        true
    }

    pub fn export_session_trace(&self, session_id: &str) -> SessionReplayBundle {
        let events = self
            .chains
            .read()
            .get(session_id)
            .cloned()
            .unwrap_or_default();
        let chain_valid = Self::verify_events(&events);
        SessionReplayBundle {
            session_id: session_id.to_string(),
            event_count: events.len(),
            chain_valid,
            exported_at_ms: Utc::now().timestamp_millis(),
            events,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maintains_hash_chain_and_detects_tampering() {
        let store = AuditTraceStore::new();
        store.record_event("sess-82", "files_read", "{\"path\":\"src/lib.rs\"}", "allowed", 4, "pub mod rope;");
        store.record_event("sess-82", "shell_exec", "{\"cmd\":\"cargo test\"}", "allowed_with_approval", 250, "ok");

        assert!(store.verify_chain("sess-82"));
        let mut bundle = store.export_session_trace("sess-82");
        assert!(bundle.chain_valid);
        assert_eq!(bundle.event_count, 2);

        bundle.events[0].output_preview = "tampered".to_string();
        assert!(!AuditTraceStore::verify_events(&bundle.events));
    }
}
