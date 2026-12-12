use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::harness::HarnessKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WorkerStatus {
    Waiting,
    Running,
    Blocked,
    Done,
    Error,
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
    pub harness: HarnessKind,
    pub model_id: Option<String>,
    pub worktree_path: String,
    pub host_device_id: Option<String>,
    pub status: WorkerStatus,
    pub assigned_task: Option<String>,
    pub last_report_text: Option<String>,
    pub last_report_at_ms: Option<i64>,
    pub attention_ack_at_ms: Option<i64>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrcaTeam {
    pub id: String,
    pub session_id: String,
    pub title: String,
    pub lead_harness: HarnessKind,
    pub status: String,
    pub workers: Vec<OrcaWorker>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

pub struct OrcaOrchestrator {
    teams: RwLock<FxHashMap<String, OrcaTeam>>,
}

impl Default for OrcaOrchestrator {
    fn default() -> Self {
        Self::new()
    }
}

impl OrcaOrchestrator {
    pub fn new() -> Self {
        Self {
            teams: RwLock::new(FxHashMap::default()),
        }
    }

    pub fn create_team(&self, session_id: &str, title: &str, lead_harness: HarnessKind) -> OrcaTeam {
        let now = Utc::now().timestamp_millis();
        let team = OrcaTeam {
            id: format!("orca_{}", &Uuid::new_v4().simple().to_string()[..12]),
            session_id: session_id.to_string(),
            title: title.to_string(),
            lead_harness,
            status: "active".into(),
            workers: Vec::new(),
            created_at_ms: now,
            updated_at_ms: now,
        };
        self.teams.write().insert(team.id.clone(), team.clone());
        team
    }

    pub fn spawn_worker(
        &self,
        team_id: &str,
        name: &str,
        role: &str,
        harness: HarnessKind,
        model_id: Option<String>,
        worktree_path: Option<String>,
        host_device_id: Option<String>,
    ) -> Option<OrcaWorker> {
        let mut guard = self.teams.write();
        let team = guard.get_mut(team_id)?;
        let now = Utc::now().timestamp_millis();
        let id = format!("wrk_{}", &Uuid::new_v4().simple().to_string()[..12]);
        let wt = worktree_path.unwrap_or_else(|| format!(".mateone/worktrees/{team_id}/{name}"));
        let worker = OrcaWorker {
            id,
            team_id: team_id.to_string(),
            name: name.to_string(),
            role: role.to_string(),
            harness,
            model_id,
            worktree_path: wt,
            host_device_id,
            status: WorkerStatus::Waiting,
            assigned_task: None,
            last_report_text: None,
            last_report_at_ms: None,
            attention_ack_at_ms: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        team.workers.push(worker.clone());
        team.updated_at_ms = now;
        Some(worker)
    }

    pub fn dispatch_task(&self, team_id: &str, worker_id: &str, task: &str) -> Option<OrcaWorker> {
        let mut guard = self.teams.write();
        let team = guard.get_mut(team_id)?;
        let now = Utc::now().timestamp_millis();
        let worker = team.workers.iter_mut().find(|w| w.id == worker_id)?;
        worker.assigned_task = Some(task.to_string());
        worker.status = WorkerStatus::Running;
        worker.updated_at_ms = now;
        team.updated_at_ms = now;
        Some(worker.clone())
    }

    pub fn submit_report(
        &self,
        team_id: &str,
        worker_id: &str,
        summary: &str,
        status: WorkerStatus,
    ) -> Option<(OrcaWorker, WorkerReport)> {
        let mut guard = self.teams.write();
        let team = guard.get_mut(team_id)?;
        let now = Utc::now().timestamp_millis();
        let worker = team.workers.iter_mut().find(|w| w.id == worker_id)?;
        worker.status = status;
        worker.last_report_text = Some(summary.to_string());
        worker.last_report_at_ms = Some(now);
        worker.updated_at_ms = now;
        team.updated_at_ms = now;
        let report = WorkerReport {
            report_id: format!("rep_{}", &Uuid::new_v4().simple().to_string()[..12]),
            worker_id: worker_id.to_string(),
            summary: summary.to_string(),
            status,
            created_at_ms: now,
        };
        Some((worker.clone(), report))
    }

    /// Cindy-parity single source of truth for worker attention:
    /// Never OR `status == Done` after `attention_ack_at_ms` has acknowledged the report.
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
        let mut guard = self.teams.write();
        let team = guard.get_mut(team_id)?;
        let now = ack_at_ms.unwrap_or_else(|| Utc::now().timestamp_millis());
        let worker = team.workers.iter_mut().find(|w| w.id == worker_id)?;
        worker.attention_ack_at_ms = Some(now);
        worker.updated_at_ms = now;
        Some(worker.clone())
    }

    pub fn list_teams(&self) -> Vec<OrcaTeam> {
        self.teams.read().values().cloned().collect()
    }

    pub fn get_team(&self, team_id: &str) -> Option<OrcaTeam> {
        self.teams.read().get(team_id).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orca_creates_team_spawns_mixed_workers_and_dispatches_reports() {
        let orch = OrcaOrchestrator::new();
        let team = orch.create_team("sess_1", "Parallel Parity Squad", HarnessKind::ClaudeCode);
        let w1 = orch
            .spawn_worker(&team.id, "rust-worker", "implementer", HarnessKind::Codex, Some("gpt-5-codex".into()), None, None)
            .unwrap();
        let w2 = orch
            .spawn_worker(&team.id, "java-reviewer", "reviewer", HarnessKind::AgentScope, None, None, None)
            .unwrap();
        assert_ne!(w1.worktree_path, w2.worktree_path);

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
        // Done after ack MUST NOT stay needing attention
        assert!(!OrcaOrchestrator::needs_attention(&acked));
        assert_eq!(orch.get_team(&team.id).unwrap().workers.len(), 2);
    }
}
