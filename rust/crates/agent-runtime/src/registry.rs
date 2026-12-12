use std::sync::Arc;

use chrono::Utc;
use mateone_collections::{BoundedRingBuffer, FxHashMap, Mutex, RwLock};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use uuid::Uuid;

use crate::handoff::{build_cross_harness_handoff, HandoffPackage};
use crate::harness::{HarnessKind, HarnessRouter, TurnEvent, TurnRequest};
use crate::rope::RopeBuffer;
use crate::turn_queue::{DrainedTurnBatch, QueuedTurnItem, TurnQueue};

const DEFAULT_TRANSCRIPT_CAPACITY: usize = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    Idle,
    Running,
    WaitingInput,
    Stopped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptEntry {
    pub id: String,
    pub role: String,
    pub harness: HarnessKind,
    pub content: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSnapshot {
    pub session_id: String,
    pub harness: HarnessKind,
    pub cwd: String,
    pub status: SessionStatus,
    pub transcript_len: usize,
    pub total_entries_pushed: u64,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionDetail {
    pub snapshot: SessionSnapshot,
    pub recent_transcript: Vec<TranscriptEntry>,
}

pub struct RuntimeSession {
    pub session_id: String,
    pub harness: HarnessKind,
    pub cwd: String,
    pub status: SessionStatus,
    pub transcript: BoundedRingBuffer<TranscriptEntry>,
    pub turn_queue: TurnQueue,
    pub scratchpad: RopeBuffer,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
    pub event_tx: broadcast::Sender<TurnEvent>,
}

impl RuntimeSession {
    pub fn snapshot(&self) -> SessionSnapshot {
        SessionSnapshot {
            session_id: self.session_id.clone(),
            harness: self.harness,
            cwd: self.cwd.clone(),
            status: self.status,
            transcript_len: self.transcript.len(),
            total_entries_pushed: self.transcript.total_pushed(),
            created_at_ms: self.created_at_ms,
            updated_at_ms: self.updated_at_ms,
        }
    }
}

pub struct SessionRegistry {
    sessions: RwLock<FxHashMap<String, Arc<Mutex<RuntimeSession>>>>,
    router: HarnessRouter,
}

impl Default for SessionRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionRegistry {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(FxHashMap::default()),
            router: HarnessRouter::new(),
        }
    }

    pub fn router(&self) -> &HarnessRouter {
        &self.router
    }

    pub fn create_session(
        &self,
        session_id: Option<String>,
        harness: HarnessKind,
        cwd: String,
        transcript_capacity: Option<usize>,
    ) -> SessionSnapshot {
        let now = Utc::now().timestamp_millis();
        let id = session_id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("rt_{}", &Uuid::new_v4().simple().to_string()[..14]));
        let (tx, _) = broadcast::channel(64);
        let session = RuntimeSession {
            session_id: id.clone(),
            harness,
            cwd,
            status: SessionStatus::Idle,
            transcript: BoundedRingBuffer::with_capacity(
                transcript_capacity.unwrap_or(DEFAULT_TRANSCRIPT_CAPACITY),
            ),
            turn_queue: TurnQueue::new(),
            scratchpad: RopeBuffer::new(),
            created_at_ms: now,
            updated_at_ms: now,
            event_tx: tx,
        };
        let snap = session.snapshot();
        self.sessions.write().insert(id, Arc::new(Mutex::new(session)));
        snap
    }

    pub fn list_sessions(&self) -> Vec<SessionSnapshot> {
        let guard = self.sessions.read();
        guard.values().map(|s| s.lock().snapshot()).collect()
    }

    pub fn get_session(&self, session_id: &str, tail_limit: usize) -> Option<SessionDetail> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let guard = session.lock();
        Some(SessionDetail {
            snapshot: guard.snapshot(),
            recent_transcript: guard.transcript.tail(tail_limit).cloned().collect(),
        })
    }

    pub fn execute_turn(&self, session_id: &str, req: &TurnRequest) -> Option<Vec<TurnEvent>> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let (harness, cwd, tx) = {
            let mut guard = session.lock();
            let now = Utc::now().timestamp_millis();
            guard.status = SessionStatus::Running;
            guard.updated_at_ms = now;
            let h = guard.harness;
            guard.transcript.push(TranscriptEntry {
                id: format!("msg_{}", &Uuid::new_v4().simple().to_string()[..12]),
                role: "user".into(),
                harness: h,
                content: req.prompt.clone(),
                created_at_ms: now,
            });
            (h, guard.cwd.clone(), guard.event_tx.clone())
        };

        let events = self.router.resolve(harness).execute_turn(session_id, &cwd, req);
        for ev in &events {
            let _ = tx.send(ev.clone());
        }

        let final_text = events.iter().find_map(|e| match e {
            TurnEvent::TurnCompleted { final_text, .. } => Some(final_text.clone()),
            _ => None,
        });

        let mut guard = session.lock();
        let now = Utc::now().timestamp_millis();
        if let Some(reply) = final_text {
            guard.transcript.push(TranscriptEntry {
                id: format!("msg_{}", &Uuid::new_v4().simple().to_string()[..12]),
                role: "assistant".into(),
                harness,
                content: reply,
                created_at_ms: now,
            });
        }
        guard.status = SessionStatus::Idle;
        guard.updated_at_ms = now;
        Some(events)
    }

    pub fn switch_harness(&self, session_id: &str, target: HarnessKind) -> Option<SessionSnapshot> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let mut guard = session.lock();
        guard.harness = target;
        guard.updated_at_ms = Utc::now().timestamp_millis();
        Some(guard.snapshot())
    }

    pub fn stop_session(&self, session_id: &str) -> Option<SessionSnapshot> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let mut guard = session.lock();
        guard.status = SessionStatus::Stopped;
        guard.updated_at_ms = Utc::now().timestamp_millis();
        Some(guard.snapshot())
    }

    pub fn handoff_session(
        &self,
        session_id: &str,
        target: HarnessKind,
        reason: &str,
        max_chars: usize,
    ) -> Option<HandoffPackage> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let mut guard = session.lock();
        let from = guard.harness;
        let entries: Vec<TranscriptEntry> = guard.transcript.iter().cloned().collect();
        let pkg = build_cross_harness_handoff(session_id, from, target, reason, &entries, max_chars);
        guard.harness = target;
        guard.updated_at_ms = Utc::now().timestamp_millis();
        Some(pkg)
    }

    pub fn enqueue_turn(&self, session_id: &str, item: QueuedTurnItem) -> Option<usize> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let mut guard = session.lock();
        Some(guard.turn_queue.enqueue(item))
    }

    pub fn drain_queued_batch(&self, session_id: &str) -> Option<Option<DrainedTurnBatch>> {
        let session = self.sessions.read().get(session_id).cloned()?;
        let mut guard = session.lock();
        Some(guard.turn_queue.drain_next_batch())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_executes_turns_and_bounds_transcript() {
        let reg = SessionRegistry::new();
        let snap = reg.create_session(
            Some("sess_bounded".into()),
            HarnessKind::Pi,
            "/tmp/repo".into(),
            Some(3),
        );
        assert_eq!(snap.status, SessionStatus::Idle);

        for idx in 0..3 {
            let events = reg
                .execute_turn(
                    "sess_bounded",
                    &TurnRequest {
                        prompt: format!("Prompt {idx}"),
                        model: None,
                        system_prompt: None,
                    },
                )
                .expect("session exists");
            assert!(!events.is_empty());
        }

        let detail = reg.get_session("sess_bounded", 10).expect("detail");
        assert_eq!(detail.snapshot.transcript_len, 3);
        assert_eq!(detail.snapshot.total_entries_pushed, 6);
        assert_eq!(detail.recent_transcript.len(), 3);
    }
}
