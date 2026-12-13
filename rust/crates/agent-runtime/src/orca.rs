use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WorkerStatus {
    Waiting,
    Running,
    Blocked,
    Done,
    Error,
}

impl Default for WorkerStatus {
    fn default() -> Self {
        Self::Waiting
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrcaMessageKind {
    Plan,
    Dispatch,
    Report,
    Question,
    Gate,
    Synthesis,
    System,
}

impl Default for OrcaMessageKind {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaMessage {
    pub id: String,
    pub team_id: String,
    #[serde(default)]
    pub worker_id: Option<String>,
    pub sender_name: String,
    #[serde(default)]
    pub kind: OrcaMessageKind,
    pub content: String,
    #[serde(default)]
    pub gate_status: Option<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerReport {
    pub report_id: String,
    pub worker_id: String,
    pub summary: String,
    pub status: WorkerStatus,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaWorker {
    pub id: String,
    pub team_id: String,
    pub name: String,
    pub role: String,
    pub harness: String,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub worktree_path: String,
    #[serde(default)]
    pub worktree_branch: Option<String>,
    #[serde(default)]
    pub host_device_id: Option<String>,
    #[serde(default = "default_permission_mode")]
    pub permission_mode: String,
    #[serde(default)]
    pub companion_id: Option<String>,
    #[serde(default)]
    pub status: WorkerStatus,
    #[serde(default)]
    pub assigned_task: Option<String>,
    #[serde(default)]
    pub last_report_text: Option<String>,
    #[serde(default)]
    pub last_report_at_ms: Option<i64>,
    #[serde(default)]
    pub attention_ack_at_ms: Option<i64>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

fn default_permission_mode() -> String {
    "default".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaTeam {
    pub id: String,
    pub session_id: String,
    pub title: String,
    pub lead_harness: String,
    #[serde(default = "default_active_status")]
    pub status: String,
    #[serde(default)]
    pub workers: Vec<OrcaWorker>,
    #[serde(default)]
    pub messages: Vec<OrcaMessage>,
    #[serde(default)]
    pub last_synthesis: Option<String>,
    #[serde(default)]
    pub last_synthesis_at_ms: Option<i64>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

fn default_active_status() -> String {
    "active".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaSavedTeam {
    pub id: String,
    pub name: String,
    pub topology_json: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaDiskDoc {
    #[serde(default)]
    pub teams: Vec<OrcaTeam>,
    #[serde(default)]
    pub saved_teams: Vec<OrcaSavedTeam>,
}

struct OrcaInner {
    path: Option<PathBuf>,
    last_mtime: Option<SystemTime>,
    doc: OrcaDiskDoc,
}

pub struct OrcaOrchestrator {
    inner: RwLock<OrcaInner>,
}

impl Default for OrcaOrchestrator {
    fn default() -> Self {
        Self::new()
    }
}

pub fn default_orca_teams_path() -> PathBuf {
    let base = std::env::var("MATEONE_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".mateone")
        });
    base.join("orca-teams.json")
}

impl OrcaOrchestrator {
    pub fn new() -> Self {
        Self {
            inner: RwLock::new(OrcaInner {
                path: None,
                last_mtime: None,
                doc: OrcaDiskDoc::default(),
            }),
        }
    }

    pub fn open_default() -> Self {
        Self::open_at(default_orca_teams_path())
    }

    pub fn open_at(path: PathBuf) -> Self {
        let (doc, mtime) = load_doc(&path).unwrap_or_else(|| (OrcaDiskDoc::default(), None));
        Self {
            inner: RwLock::new(OrcaInner {
                path: Some(path),
                last_mtime: mtime,
                doc,
            }),
        }
    }

    fn refresh_if_external_changed(inner: &mut OrcaInner) {
        let Some(ref path) = inner.path else {
            return;
        };
        let Ok(meta) = fs::metadata(path) else {
            return;
        };
        let Ok(mtime) = meta.modified() else {
            return;
        };
        let stale = inner.last_mtime.map_or(true, |prev| mtime > prev);
        if stale {
            if let Some((doc, new_mtime)) = load_doc(path) {
                inner.doc = doc;
                inner.last_mtime = new_mtime;
            }
        }
    }

    fn persist(inner: &mut OrcaInner) {
        let Some(ref path) = inner.path else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let tmp = path.with_extension("json.tmp");
        if let Ok(json) = serde_json::to_string_pretty(&inner.doc) {
            if fs::write(&tmp, json).is_ok() && fs::rename(&tmp, path).is_ok() {
                inner.last_mtime = fs::metadata(path).ok().and_then(|m| m.modified().ok());
            }
        }
    }

    pub fn create_team(&self, session_id: &str, title: &str, lead_harness: &str) -> OrcaTeam {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let now = Utc::now().timestamp_millis();
        let team = OrcaTeam {
            id: format!("orca_{}", &Uuid::new_v4().simple().to_string()[..12]),
            session_id: if session_id.trim().is_empty() {
                format!("sess_orca_{}", &Uuid::new_v4().simple().to_string()[..8])
            } else {
                session_id.trim().to_string()
            },
            title: title.trim().to_string(),
            lead_harness: lead_harness.trim().to_string(),
            status: "active".into(),
            workers: Vec::new(),
            messages: Vec::new(),
            last_synthesis: None,
            last_synthesis_at_ms: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        inner.doc.teams.insert(0, team.clone());
        Self::persist(&mut inner);
        team
    }

    pub fn delete_team(&self, team_id: &str) -> bool {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let before = inner.doc.teams.len();
        inner.doc.teams.retain(|t| t.id != team_id);
        let removed = inner.doc.teams.len() < before;
        if removed {
            Self::persist(&mut inner);
        }
        removed
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn_worker(
        &self,
        team_id: &str,
        name: &str,
        role: &str,
        harness: &str,
        model_id: Option<String>,
        worktree_path: Option<String>,
        host_device_id: Option<String>,
        permission_mode: Option<String>,
        companion_id: Option<String>,
    ) -> Option<OrcaWorker> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let id = format!("wrk_{}", &Uuid::new_v4().simple().to_string()[..12]);
        let wt = worktree_path.unwrap_or_default();
        let perm = permission_mode
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| {
                let lower = role.to_lowercase();
                if lower.contains("review") || lower.contains("arch") {
                    "plan".to_string()
                } else {
                    "default".to_string()
                }
            });
        let worker = OrcaWorker {
            id,
            team_id: team_id.to_string(),
            name: name.trim().to_string(),
            role: role.trim().to_string(),
            harness: harness.trim().to_string(),
            model_id: model_id.filter(|v| !v.trim().is_empty()),
            worktree_path: wt,
            worktree_branch: None,
            host_device_id: host_device_id.filter(|v| !v.trim().is_empty()),
            permission_mode: perm,
            companion_id: companion_id.filter(|v| !v.trim().is_empty()),
            status: WorkerStatus::Waiting,
            assigned_task: None,
            last_report_text: None,
            last_report_at_ms: None,
            attention_ack_at_ms: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        team.workers.push(worker.clone());
        team.messages.push(OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id: Some(worker.id.clone()),
            sender_name: worker.name.clone(),
            kind: OrcaMessageKind::System,
            content: format!(
                "Worker {} joined as {} ({} · {}).",
                worker.name, worker.role, worker.harness, worker.permission_mode
            ),
            gate_status: None,
            created_at_ms: now,
        });
        team.updated_at_ms = now;
        Self::persist(&mut inner);
        Some(worker)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_worker(
        &self,
        team_id: &str,
        worker_id: &str,
        worktree_path: Option<String>,
        worktree_branch: Option<String>,
        host_device_id: Option<String>,
        permission_mode: Option<String>,
        status: Option<WorkerStatus>,
    ) -> Option<OrcaWorker> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let worker = team.workers.iter_mut().find(|w| w.id == worker_id)?;
        if let Some(wt) = worktree_path {
            worker.worktree_path = wt;
        }
        if let Some(br) = worktree_branch {
            worker.worktree_branch = if br.trim().is_empty() { None } else { Some(br) };
        }
        if let Some(dev) = host_device_id {
            worker.host_device_id = if dev.trim().is_empty() { None } else { Some(dev) };
        }
        if let Some(pm) = permission_mode.filter(|v| !v.trim().is_empty()) {
            worker.permission_mode = pm;
        }
        if let Some(st) = status {
            worker.status = st;
        }
        worker.updated_at_ms = now;
        team.updated_at_ms = now;
        let cloned = worker.clone();
        Self::persist(&mut inner);
        Some(cloned)
    }

    pub fn remove_worker(&self, team_id: &str, worker_id: &str) -> bool {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let Some(team) = inner.doc.teams.iter_mut().find(|t| t.id == team_id) else {
            return false;
        };
        let before = team.workers.len();
        team.workers.retain(|w| w.id != worker_id);
        let removed = team.workers.len() < before;
        if removed {
            team.updated_at_ms = Utc::now().timestamp_millis();
            Self::persist(&mut inner);
        }
        removed
    }

    pub fn dispatch_task(&self, team_id: &str, worker_id: &str, task: &str) -> Option<OrcaWorker> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let idx = team.workers.iter().position(|w| w.id == worker_id)?;
        let worker_name = team.workers[idx].name.clone();
        {
            let worker = &mut team.workers[idx];
            worker.assigned_task = Some(task.to_string());
            worker.status = WorkerStatus::Running;
            worker.updated_at_ms = now;
        }
        team.messages.push(OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id: Some(worker_id.to_string()),
            sender_name: format!("Lead -> {}", worker_name),
            kind: OrcaMessageKind::Dispatch,
            content: task.to_string(),
            gate_status: None,
            created_at_ms: now,
        });
        team.updated_at_ms = now;
        let cloned = team.workers[idx].clone();
        Self::persist(&mut inner);
        Some(cloned)
    }

    pub fn submit_report(
        &self,
        team_id: &str,
        worker_id: &str,
        summary: &str,
        status: WorkerStatus,
    ) -> Option<(OrcaWorker, WorkerReport)> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let idx = team.workers.iter().position(|w| w.id == worker_id)?;
        let worker_name = team.workers[idx].name.clone();
        {
            let worker = &mut team.workers[idx];
            worker.status = status;
            worker.last_report_text = Some(summary.to_string());
            worker.last_report_at_ms = Some(now);
            worker.updated_at_ms = now;
        }
        team.messages.push(OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id: Some(worker_id.to_string()),
            sender_name: worker_name,
            kind: OrcaMessageKind::Report,
            content: summary.to_string(),
            gate_status: None,
            created_at_ms: now,
        });
        team.updated_at_ms = now;
        let cloned = team.workers[idx].clone();
        Self::persist(&mut inner);
        let report = WorkerReport {
            report_id: format!("rep_{}", &Uuid::new_v4().simple().to_string()[..12]),
            worker_id: worker_id.to_string(),
            summary: summary.to_string(),
            status,
            created_at_ms: now,
        };
        Some((cloned, report))
    }

    pub fn post_message(
        &self,
        team_id: &str,
        worker_id: Option<String>,
        sender_name: &str,
        kind: OrcaMessageKind,
        content: &str,
    ) -> Option<OrcaMessage> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let gate_status = if kind == OrcaMessageKind::Gate {
            Some("pending".to_string())
        } else {
            None
        };
        if kind == OrcaMessageKind::Gate || kind == OrcaMessageKind::Question {
            if let Some(ref wid) = worker_id {
                if let Some(worker) = team.workers.iter_mut().find(|w| &w.id == wid) {
                    worker.status = WorkerStatus::Blocked;
                    worker.last_report_at_ms = Some(now);
                    worker.updated_at_ms = now;
                }
            }
        }
        let msg = OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id,
            sender_name: sender_name.trim().to_string(),
            kind,
            content: content.trim().to_string(),
            gate_status,
            created_at_ms: now,
        };
        team.messages.push(msg.clone());
        team.updated_at_ms = now;
        Self::persist(&mut inner);
        Some(msg)
    }

    pub fn resolve_gate(
        &self,
        team_id: &str,
        message_id: &str,
        approved: bool,
        note: Option<&str>,
    ) -> Option<OrcaMessage> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        let idx = team.messages.iter().position(|m| m.id == message_id)?;
        let linked_worker_id = team.messages[idx].worker_id.clone();
        team.messages[idx].gate_status = Some(if approved {
            "approved".to_string()
        } else {
            "rejected".to_string()
        });
        let updated_msg = team.messages[idx].clone();
        if let Some(wid) = linked_worker_id {
            if let Some(worker) = team.workers.iter_mut().find(|w| w.id == wid) {
                worker.status = if approved {
                    WorkerStatus::Waiting
                } else {
                    WorkerStatus::Error
                };
                worker.attention_ack_at_ms = Some(now);
                worker.updated_at_ms = now;
            }
        }
        let summary_note = note
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|n| format!(" ({n})"))
            .unwrap_or_default();
        team.messages.push(OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id: updated_msg.worker_id.clone(),
            sender_name: "Human Gate".to_string(),
            kind: OrcaMessageKind::System,
            content: format!(
                "Gate {} {}{}",
                updated_msg.id,
                if approved { "approved" } else { "rejected" },
                summary_note
            ),
            gate_status: None,
            created_at_ms: now,
        });
        team.updated_at_ms = now;
        Self::persist(&mut inner);
        Some(updated_msg)
    }

    pub fn record_synthesis(&self, team_id: &str, summary: &str) -> Option<OrcaTeam> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = Utc::now().timestamp_millis();
        team.last_synthesis = Some(summary.to_string());
        team.last_synthesis_at_ms = Some(now);
        team.messages.push(OrcaMessage {
            id: format!("omsg_{}", &Uuid::new_v4().simple().to_string()[..12]),
            team_id: team_id.to_string(),
            worker_id: None,
            sender_name: format!("Lead ({})", team.lead_harness),
            kind: OrcaMessageKind::Synthesis,
            content: summary.to_string(),
            gate_status: None,
            created_at_ms: now,
        });
        team.updated_at_ms = now;
        let cloned = team.clone();
        Self::persist(&mut inner);
        Some(cloned)
    }

    /// Single source of truth for worker attention state.
    pub fn needs_attention(worker: &OrcaWorker) -> bool {
        if matches!(worker.status, WorkerStatus::Blocked | WorkerStatus::Error) {
            return worker
                .last_report_at_ms
                .map_or(true, |rep| rep > worker.attention_ack_at_ms.unwrap_or(0));
        }
        match worker.last_report_at_ms {
            Some(rep) => rep > worker.attention_ack_at_ms.unwrap_or(0),
            None => false,
        }
    }

    pub fn acknowledge_attention(
        &self,
        team_id: &str,
        worker_id: &str,
        ack_at_ms: Option<i64>,
    ) -> Option<OrcaWorker> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let team = inner.doc.teams.iter_mut().find(|t| t.id == team_id)?;
        let now = ack_at_ms.unwrap_or_else(|| Utc::now().timestamp_millis());
        let worker = team.workers.iter_mut().find(|w| w.id == worker_id)?;
        worker.attention_ack_at_ms = Some(now);
        worker.updated_at_ms = now;
        let cloned = worker.clone();
        Self::persist(&mut inner);
        Some(cloned)
    }

    pub fn list_teams(&self) -> Vec<OrcaTeam> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        inner.doc.teams.clone()
    }

    pub fn get_team(&self, team_id: &str) -> Option<OrcaTeam> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        inner.doc.teams.iter().find(|t| t.id == team_id).cloned()
    }

    pub fn list_saved_teams(&self) -> Vec<OrcaSavedTeam> {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        inner.doc.saved_teams.clone()
    }

    pub fn save_team_preset(&self, name: &str, topology_json: &str) -> OrcaSavedTeam {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let now = Utc::now().timestamp_millis();
        let preset = OrcaSavedTeam {
            id: format!("preset_{}", &Uuid::new_v4().simple().to_string()[..10]),
            name: name.trim().to_string(),
            topology_json: topology_json.to_string(),
            created_at_ms: now,
        };
        inner.doc.saved_teams.insert(0, preset.clone());
        Self::persist(&mut inner);
        preset
    }

    pub fn delete_saved_team(&self, id: &str) -> bool {
        let mut inner = self.inner.write();
        Self::refresh_if_external_changed(&mut inner);
        let before = inner.doc.saved_teams.len();
        inner.doc.saved_teams.retain(|p| p.id != id);
        let removed = inner.doc.saved_teams.len() < before;
        if removed {
            Self::persist(&mut inner);
        }
        removed
    }
}

fn load_doc(path: &Path) -> Option<(OrcaDiskDoc, Option<SystemTime>)> {
    let raw = fs::read_to_string(path).ok()?;
    let doc = serde_json::from_str::<OrcaDiskDoc>(&raw).ok()?;
    let mtime = fs::metadata(path).ok().and_then(|m| m.modified().ok());
    Some((doc, mtime))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orca_creates_team_spawns_mixed_workers_and_dispatches_reports() {
        let orch = OrcaOrchestrator::new();
        let team = orch.create_team("sess_1", "Parallel Parity Squad", "claude-code");
        let w1 = orch
            .spawn_worker(
                &team.id,
                "rust-worker",
                "implementer",
                "codex",
                Some("gpt-5-codex".into()),
                None,
                None,
                Some("acceptEdits".into()),
                None,
            )
            .unwrap();
        let w2 = orch
            .spawn_worker(
                &team.id,
                "java-reviewer",
                "reviewer",
                "kimi-code",
                None,
                None,
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(w1.permission_mode, "acceptEdits");
        assert_eq!(w2.permission_mode, "plan");

        let running = orch.dispatch_task(&team.id, &w1.id, "Implement Orca").unwrap();
        assert_eq!(running.status, WorkerStatus::Running);

        let (done_w, report) = orch
            .submit_report(&team.id, &w1.id, "All tests passed", WorkerStatus::Done)
            .unwrap();
        assert_eq!(done_w.status, WorkerStatus::Done);
        assert_eq!(report.summary, "All tests passed");
        assert!(OrcaOrchestrator::needs_attention(&done_w));

        let acked = orch
            .acknowledge_attention(&team.id, &w1.id, Some(done_w.last_report_at_ms.unwrap() + 10))
            .unwrap();
        assert!(!OrcaOrchestrator::needs_attention(&acked));
        assert_eq!(orch.get_team(&team.id).unwrap().workers.len(), 2);
    }

    #[test]
    fn orca_persists_gates_synthesis_and_syncs_external_mtime() {
        let dir = std::env::temp_dir().join(format!("mateone-orca-{}", Uuid::new_v4().simple()));
        let path = dir.join("orca-teams.json");
        let orch = OrcaOrchestrator::open_at(path.clone());

        let team = orch.create_team("sess_gate", "Security Squad", "claude-code");
        let w = orch
            .spawn_worker(
                &team.id,
                "auditor",
                "reviewer",
                "deepseek-harness",
                None,
                None,
                None,
                None,
                None,
            )
            .unwrap();

        let gate = orch
            .post_message(
                &team.id,
                Some(w.id.clone()),
                "auditor",
                OrcaMessageKind::Gate,
                "Approve database migration?",
            )
            .unwrap();
        assert_eq!(gate.gate_status.as_deref(), Some("pending"));
        let blocked_team = orch.get_team(&team.id).unwrap();
        assert_eq!(blocked_team.workers[0].status, WorkerStatus::Blocked);

        let resolved = orch
            .resolve_gate(&team.id, &gate.id, true, Some("LGTM"))
            .unwrap();
        assert_eq!(resolved.gate_status.as_deref(), Some("approved"));

        let syn = orch
            .record_synthesis(&team.id, "Final consensus summary")
            .unwrap();
        assert_eq!(syn.last_synthesis.as_deref(), Some("Final consensus summary"));

        let preset = orch.save_team_preset("Audit Preset", r#"{"leadHarness":"claude-code","workers":[]}"#);
        assert_eq!(orch.list_saved_teams().len(), 1);

        // Reload in another instance simulating external MCP write + mtime sync
        let orch2 = OrcaOrchestrator::open_at(path);
        assert_eq!(orch2.list_teams().len(), 1);
        assert_eq!(orch2.get_team(&team.id).unwrap().last_synthesis.as_deref(), Some("Final consensus summary"));
        assert!(orch2.delete_saved_team(&preset.id));
        let _ = fs::remove_dir_all(&dir);
    }
}
