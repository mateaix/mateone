use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::{Datelike, Local, TimeZone, Timelike, Utc};
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::local_scheduler_exec::execute_schedule_run;
use crate::local_store::LocalWorkspaceStore;
use crate::registry::SessionRegistry;
use crate::server::RuntimeAppState;

const MAX_RUNS_PER_SCHEDULE: usize = 50;
const MAX_STORED_RUNS: usize = 500;
const MAX_CONCURRENT_SCHEDULE_RUNS: usize = 4;
const MAX_CONSECUTIVE_FAILURES: u32 = 5;
const CRON_LOOKAHEAD_MINUTES: usize = 366 * 24 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalScheduleRecord {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub cron_expr: String,
    pub agent_kind: String,
    pub execution_mode: String,
    pub workspace_kind: String,
    pub working_dir: Option<String>,
    pub prompt_or_command: String,
    pub webhook_token: Option<String>,
    pub status: String,
    #[serde(default)]
    pub consecutive_failures: u32,
    pub next_run_at: Option<i64>,
    #[serde(default)]
    pub last_run_at: Option<i64>,
    #[serde(default)]
    pub last_run_status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credential_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning_effort: Option<String>,
    #[serde(default)]
    pub persistent_session: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_run_hook: Option<String>,
    #[serde(default)]
    pub silent_when_idle: bool,
    #[serde(default)]
    pub use_worktree: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalScheduleRunRecord {
    pub id: String,
    pub schedule_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_kind: Option<String>,
    pub fire_source: String,
    pub status: String,
    pub phase: String,
    pub output_summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    #[serde(default)]
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CreateScheduleReq {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub cron_expr: Option<String>,
    #[serde(default)]
    pub agent_kind: Option<String>,
    #[serde(default)]
    pub execution_mode: Option<String>,
    #[serde(default)]
    pub workspace_kind: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub prompt_or_command: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub credential_mode: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    #[serde(default)]
    pub persistent_session: Option<bool>,
    #[serde(default)]
    pub target_session_id: Option<String>,
    #[serde(default)]
    pub pre_run_hook: Option<String>,
    #[serde(default)]
    pub silent_when_idle: Option<bool>,
    #[serde(default)]
    pub use_worktree: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateScheduleReq {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub cron_expr: Option<String>,
    #[serde(default)]
    pub agent_kind: Option<String>,
    #[serde(default)]
    pub execution_mode: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub prompt_or_command: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub credential_mode: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    #[serde(default)]
    pub persistent_session: Option<bool>,
    #[serde(default)]
    pub target_session_id: Option<String>,
    #[serde(default)]
    pub pre_run_hook: Option<String>,
    #[serde(default)]
    pub silent_when_idle: Option<bool>,
    #[serde(default)]
    pub use_worktree: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchScheduleStatusReq {
    pub status: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TriggerScheduleReq {
    #[serde(default)]
    pub fire_source: Option<String>,
    #[serde(default)]
    pub precheck_passed: Option<bool>,
    #[serde(default)]
    pub worktree_hibernated: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ValidateCapabilitiesReq {
    #[serde(default)]
    pub capabilities: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityValidationResult {
    pub allowed: bool,
    pub granted: Vec<String>,
    pub denied: Vec<String>,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SchedulerData {
    #[serde(default)]
    schedules: Vec<LocalScheduleRecord>,
    #[serde(default)]
    runs: Vec<LocalScheduleRunRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CronSchedule {
    minutes: Vec<bool>,
    hours: Vec<bool>,
    days_of_month: Vec<bool>,
    months: Vec<bool>,
    days_of_week: Vec<bool>,
    dom_is_wildcard: bool,
    mon_is_wildcard: bool,
    dow_is_wildcard: bool,
}

fn is_wildcard_field(raw: &str) -> bool {
    matches!(raw.trim(), "*" | "*/1")
}

impl CronSchedule {
    pub fn parse(expr: &str) -> Result<Self, String> {
        let trimmed = expr.trim();
        let expanded = match trimmed.to_ascii_lowercase().as_str() {
            "@yearly" | "@annually" => "0 0 1 1 *",
            "@monthly" => "0 0 1 * *",
            "@weekly" => "0 0 * * 0",
            "@daily" | "@midnight" => "0 0 * * *",
            "@hourly" => "0 * * * *",
            _ => trimmed,
        };
        let parts: Vec<&str> = expanded.split_whitespace().collect();
        if parts.len() != 5 {
            return Err(format!(
                "Invalid cron expression '{expr}': expected 5 fields (minute hour dom month dow)"
            ));
        }

        Ok(Self {
            minutes: parse_cron_field(parts[0], 0, 59, false)?,
            hours: parse_cron_field(parts[1], 0, 23, false)?,
            days_of_month: parse_cron_field(parts[2], 1, 31, false)?,
            months: parse_cron_field(parts[3], 1, 12, false)?,
            days_of_week: parse_cron_field(parts[4], 0, 6, true)?,
            dom_is_wildcard: is_wildcard_field(parts[2]),
            mon_is_wildcard: is_wildcard_field(parts[3]),
            dow_is_wildcard: is_wildcard_field(parts[4]),
        })
    }

    pub fn is_one_shot(&self) -> bool {
        !self.dom_is_wildcard && !self.mon_is_wildcard && self.dow_is_wildcard
    }

    pub fn matches_local(&self, dt: &chrono::DateTime<Local>) -> bool {
        let minute = dt.minute() as usize;
        let hour = dt.hour() as usize;
        let dom = dt.day() as usize;
        let month = dt.month() as usize;
        let dow = dt.weekday().num_days_from_sunday() as usize;

        let dom_ok = self.days_of_month.get(dom).copied().unwrap_or(false);
        let dow_ok = self.days_of_week.get(dow).copied().unwrap_or(false);
        let day_ok = if !self.dom_is_wildcard && !self.dow_is_wildcard {
            dom_ok || dow_ok
        } else {
            dom_ok && dow_ok
        };

        self.minutes.get(minute).copied().unwrap_or(false)
            && self.hours.get(hour).copied().unwrap_or(false)
            && self.months.get(month).copied().unwrap_or(false)
            && day_ok
    }

    pub fn next_run_ms(&self, after_ms: i64) -> Option<i64> {
        let start_secs = after_ms.div_euclid(1_000);
        let mut candidate_secs = start_secs - start_secs.rem_euclid(60) + 60;
        for _ in 0..CRON_LOOKAHEAD_MINUTES {
            if let Some(dt) = Local.timestamp_opt(candidate_secs, 0).single() {
                if self.matches_local(&dt) {
                    return Some(dt.timestamp_millis());
                }
            }
            candidate_secs += 60;
        }
        None
    }
}

pub fn is_one_shot_cron(expr: &str) -> bool {
    CronSchedule::parse(expr).is_ok_and(|c| c.is_one_shot())
}

fn parse_cron_value(raw: &str, min: usize, max: usize, wrap_sunday: bool) -> Result<usize, String> {
    let val = raw
        .trim()
        .parse::<usize>()
        .map_err(|_| format!("Invalid cron number '{raw}'"))?;
    let effective_max = if wrap_sunday { 7 } else { max };
    if val < min || val > effective_max {
        return Err(format!("Cron value {val} out of range [{min}, {effective_max}]"));
    }
    Ok(val)
}

fn parse_cron_field(
    field: &str,
    min: usize,
    max: usize,
    wrap_sunday: bool,
) -> Result<Vec<bool>, String> {
    let mut table = vec![false; max + 1];
    let items: Vec<&str> = field.split(',').collect();
    if items.is_empty() {
        return Err("Empty cron field".to_string());
    }

    for item in items {
        let item = item.trim();
        if item.is_empty() {
            return Err(format!("Empty segment in cron field '{field}'"));
        }
        let (range_part, step) = if let Some((left, right)) = item.split_once('/') {
            let s = right
                .trim()
                .parse::<usize>()
                .map_err(|_| format!("Invalid cron step '{right}'"))?;
            if s == 0 {
                return Err("Cron step must be greater than 0".to_string());
            }
            (left.trim(), s)
        } else {
            (item, 1)
        };

        let (start, end) = if range_part == "*" {
            (min, max)
        } else if let Some((a, b)) = range_part.split_once('-') {
            let s = parse_cron_value(a, min, max, wrap_sunday)?;
            let e = parse_cron_value(b, min, max, wrap_sunday)?;
            if s > e {
                return Err(format!("Invalid cron range '{range_part}'"));
            }
            (s, e)
        } else {
            let single = parse_cron_value(range_part, min, max, wrap_sunday)?;
            let normalized = if wrap_sunday && single == 7 { 0 } else { single };
            let end_val = if item.contains('/') { max } else { normalized };
            (normalized, end_val)
        };

        let mut cur = start;
        while cur <= end {
            let slot = if wrap_sunday && cur == 7 { 0 } else { cur };
            if slot < table.len() {
                table[slot] = true;
            }
            cur += step;
        }
    }

    Ok(table)
}

pub fn validate_cron_expr(expr: &str) -> Result<CronSchedule, String> {
    CronSchedule::parse(expr)
}

pub fn compute_next_run_ms(expr: &str, after_ms: i64) -> Result<i64, String> {
    let schedule = CronSchedule::parse(expr)?;
    schedule
        .next_run_ms(after_ms)
        .ok_or_else(|| format!("No upcoming trigger within 1 year for cron '{expr}'"))
}

fn is_high_risk_capability(cap: &str) -> bool {
    let lower = cap.trim().to_ascii_lowercase();
    lower.contains("sudo")
        || lower == "root"
        || lower.contains("shell.root")
        || lower.contains("shell.unsafe")
        || lower.contains("system.admin")
        || lower.contains("system.wipe")
        || lower.contains("network.unrestricted")
        || lower.contains("rm.")
}

fn normalize_opt_string(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn make_id(prefix: &str) -> String {
    format!("{prefix}_{}", &Uuid::new_v4().simple().to_string()[..12])
}

struct InFlightGuard<'a> {
    set: &'a RwLock<HashSet<String>>,
    id: String,
}

impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        self.set.write().remove(&self.id);
    }
}

struct ActiveRunGuard<'a> {
    map: &'a RwLock<HashMap<String, oneshot::Sender<()>>>,
    run_id: String,
}

impl Drop for ActiveRunGuard<'_> {
    fn drop(&mut self) {
        self.map.write().remove(&self.run_id);
    }
}

pub struct LocalSchedulerStore {
    path: PathBuf,
    data: RwLock<SchedulerData>,
    in_flight: RwLock<HashSet<String>>,
    active_runs: RwLock<HashMap<String, oneshot::Sender<()>>>,
}

impl LocalSchedulerStore {
    pub fn open_at(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let mut data = Self::load_from_disk(&path);
        let now = Utc::now().timestamp_millis();
        let mut recovered = false;
        for run in &mut data.runs {
            if run.status == "running" {
                run.status = "interrupted".to_string();
                run.phase = "completed".to_string();
                run.finished_at = Some(now);
                run.duration_ms = (now - run.started_at).max(0) as u64;
                if run.output_summary.is_none() {
                    run.output_summary = Some("Interrupted by runtime restart".to_string());
                }
                recovered = true;
            }
        }
        let store = Self {
            path,
            data: RwLock::new(data),
            in_flight: RwLock::new(HashSet::new()),
            active_runs: RwLock::new(HashMap::new()),
        };
        if recovered {
            let guard = store.data.read();
            store.persist(&guard);
        }
        store
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn load_from_disk(path: &Path) -> SchedulerData {
        let Ok(raw) = std::fs::read_to_string(path) else {
            return SchedulerData::default();
        };
        serde_json::from_str::<SchedulerData>(&raw).unwrap_or_default()
    }

    fn persist(&self, data: &SchedulerData) {
        if let Some(parent) = self.path.parent() {
            if let Err(err) = std::fs::create_dir_all(parent) {
                tracing::warn!(path = %parent.display(), error = %err, "failed to create scheduler store directory");
                return;
            }
        }
        let tmp = self.path.with_extension("json.tmp");
        let encoded = match serde_json::to_string_pretty(data) {
            Ok(encoded) => encoded,
            Err(err) => {
                tracing::warn!(path = %self.path.display(), error = %err, "failed to serialize scheduler data");
                return;
            }
        };
        if let Err(err) = std::fs::write(&tmp, encoded) {
            tracing::warn!(path = %tmp.display(), error = %err, "failed to write temp scheduler file");
            return;
        }
        if let Err(err) = std::fs::rename(&tmp, &self.path) {
            tracing::warn!(path = %self.path.display(), error = %err, "failed to rename scheduler store file");
            let _ = std::fs::remove_file(&tmp);
        }
    }

    fn retain_runs_with_per_schedule_cap(data: &mut SchedulerData) {
        let mut counts = HashMap::<String, usize>::new();
        data.runs.retain(|run| {
            let count = counts.entry(run.schedule_id.clone()).or_insert(0);
            if *count >= MAX_RUNS_PER_SCHEDULE {
                false
            } else {
                *count += 1;
                true
            }
        });
        data.runs.truncate(MAX_STORED_RUNS);
    }

    pub fn list_schedules(&self) -> Vec<LocalScheduleRecord> {
        let guard = self.data.read();
        let mut items = guard.schedules.clone();
        items.sort_by_key(|b| std::cmp::Reverse(b.updated_at));
        items
    }

    pub fn find_schedule_by_webhook_token(&self, token: &str) -> Option<LocalScheduleRecord> {
        let target = token.trim();
        if target.is_empty() {
            return None;
        }
        let guard = self.data.read();
        guard
            .schedules
            .iter()
            .find(|s| s.webhook_token.as_deref() == Some(target))
            .cloned()
    }

    pub fn abort_run(&self, run_id: &str) -> bool {
        let tx = self.active_runs.write().remove(run_id);
        if let Some(sender) = tx {
            let _ = sender.send(());
            return true;
        }
        false
    }

    pub fn create_schedule(&self, req: CreateScheduleReq) -> Result<LocalScheduleRecord, String> {
        let cron_expr = req
            .cron_expr
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("0 9 * * 1-5")
            .to_string();
        let now = Utc::now().timestamp_millis();
        let next_run = compute_next_run_ms(&cron_expr, now)?;
        let record = LocalScheduleRecord {
            id: make_id("lsch"),
            account_id: "local".to_string(),
            name: normalize_opt_string(req.name.as_deref())
                .unwrap_or_else(|| "Untitled Schedule".to_string()),
            cron_expr,
            agent_kind: normalize_opt_string(req.agent_kind.as_deref())
                .unwrap_or_else(|| "codex".to_string()),
            execution_mode: normalize_opt_string(req.execution_mode.as_deref())
                .unwrap_or_else(|| "agent".to_string()),
            workspace_kind: normalize_opt_string(req.workspace_kind.as_deref())
                .unwrap_or_else(|| "local".to_string()),
            working_dir: normalize_opt_string(req.working_dir.as_deref())
                .or_else(|| Some(".".to_string())),
            prompt_or_command: req
                .prompt_or_command
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string(),
            webhook_token: Some(make_id("wh")),
            status: "active".to_string(),
            consecutive_failures: 0,
            next_run_at: Some(next_run),
            last_run_at: None,
            last_run_status: None,
            model: normalize_opt_string(req.model.as_deref()),
            credential_mode: normalize_opt_string(req.credential_mode.as_deref()),
            permission_mode: normalize_opt_string(req.permission_mode.as_deref()),
            reasoning_effort: normalize_opt_string(req.reasoning_effort.as_deref()),
            persistent_session: req.persistent_session.unwrap_or(false),
            target_session_id: normalize_opt_string(req.target_session_id.as_deref()),
            pre_run_hook: normalize_opt_string(req.pre_run_hook.as_deref()),
            silent_when_idle: req.silent_when_idle.unwrap_or(false),
            use_worktree: req.use_worktree.unwrap_or(false),
            created_at: now,
            updated_at: now,
        };

        let mut guard = self.data.write();
        guard.schedules.insert(0, record.clone());
        self.persist(&guard);
        Ok(record)
    }

    pub fn update_schedule(
        &self,
        id: &str,
        req: UpdateScheduleReq,
    ) -> Result<Option<LocalScheduleRecord>, String> {
        let now = Utc::now().timestamp_millis();
        let next_cron = req
            .cron_expr
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|expr| compute_next_run_ms(expr, now).map(|next| (expr.to_string(), next)))
            .transpose()?;

        let mut guard = self.data.write();
        let Some(existing) = guard.schedules.iter_mut().find(|s| s.id == id) else {
            return Ok(None);
        };

        if let Some(name) = normalize_opt_string(req.name.as_deref()) {
            existing.name = name;
        }
        if let Some((expr, next_at)) = next_cron {
            existing.cron_expr = expr;
            if existing.status == "active" {
                existing.next_run_at = Some(next_at);
            }
        }
        if let Some(agent_kind) = normalize_opt_string(req.agent_kind.as_deref()) {
            existing.agent_kind = agent_kind;
        }
        if let Some(mode) = normalize_opt_string(req.execution_mode.as_deref()) {
            existing.execution_mode = mode;
        }
        if let Some(dir) = req.working_dir.as_deref() {
            let trimmed = dir.trim();
            existing.working_dir = Some(if trimmed.is_empty() {
                ".".to_string()
            } else {
                trimmed.to_string()
            });
        }
        if let Some(cmd) = normalize_opt_string(req.prompt_or_command.as_deref()) {
            existing.prompt_or_command = cmd;
        }
        if let Some(model) = req.model.as_deref() {
            existing.model = normalize_opt_string(Some(model));
        }
        if let Some(cred) = req.credential_mode.as_deref() {
            existing.credential_mode = normalize_opt_string(Some(cred));
        }
        if let Some(perm) = req.permission_mode.as_deref() {
            existing.permission_mode = normalize_opt_string(Some(perm));
        }
        if let Some(effort) = req.reasoning_effort.as_deref() {
            existing.reasoning_effort = normalize_opt_string(Some(effort));
        }
        if let Some(ps) = req.persistent_session {
            existing.persistent_session = ps;
        }
        if let Some(tsid) = req.target_session_id.as_deref() {
            existing.target_session_id = normalize_opt_string(Some(tsid));
        }
        if let Some(hook) = req.pre_run_hook.as_deref() {
            existing.pre_run_hook = normalize_opt_string(Some(hook));
        }
        if let Some(silent) = req.silent_when_idle {
            existing.silent_when_idle = silent;
        }
        if let Some(wt) = req.use_worktree {
            existing.use_worktree = wt;
        }
        existing.updated_at = now;
        let updated = existing.clone();
        self.persist(&guard);
        Ok(Some(updated))
    }

    pub fn patch_status(
        &self,
        id: &str,
        status: &str,
    ) -> Result<Option<LocalScheduleRecord>, String> {
        let normalized = status.trim().to_ascii_lowercase();
        if !matches!(
            normalized.as_str(),
            "active" | "paused" | "hibernated" | "completed"
        ) {
            return Err(format!("Unsupported schedule status '{status}'"));
        }
        let now = Utc::now().timestamp_millis();
        let mut guard = self.data.write();
        let Some(existing) = guard.schedules.iter_mut().find(|s| s.id == id) else {
            return Ok(None);
        };
        existing.status = normalized.clone();
        existing.updated_at = now;
        if normalized == "active" {
            existing.consecutive_failures = 0;
            if let Ok(next_at) = compute_next_run_ms(&existing.cron_expr, now) {
                existing.next_run_at = Some(next_at);
            }
        } else if normalized == "completed" {
            existing.next_run_at = None;
        }
        let updated = existing.clone();
        self.persist(&guard);
        Ok(Some(updated))
    }

    pub fn delete_schedule(&self, id: &str, keep_runs: bool) -> bool {
        let active_run_ids: Vec<String> = {
            let guard = self.data.read();
            if !guard.schedules.iter().any(|s| s.id == id) {
                return false;
            }
            guard
                .runs
                .iter()
                .filter(|r| r.schedule_id == id && r.status == "running")
                .map(|r| r.id.clone())
                .collect()
        };
        for run_id in active_run_ids {
            let _ = self.abort_run(&run_id);
        }

        let mut guard = self.data.write();
        let Some(pos) = guard.schedules.iter().position(|s| s.id == id) else {
            return false;
        };
        let removed = guard.schedules.remove(pos);
        if keep_runs {
            for run in guard.runs.iter_mut().filter(|r| r.schedule_id == id) {
                if run.schedule_name.is_none() {
                    run.schedule_name = Some(removed.name.clone());
                }
                if run.execution_mode.is_none() {
                    run.execution_mode = Some(removed.execution_mode.clone());
                }
                if run.agent_kind.is_none() {
                    run.agent_kind = Some(removed.agent_kind.clone());
                }
            }
        } else {
            guard.runs.retain(|r| r.schedule_id != id);
        }
        self.persist(&guard);
        true
    }

    pub fn list_runs(&self, schedule_id: &str) -> Vec<LocalScheduleRunRecord> {
        let guard = self.data.read();
        let live_meta = guard
            .schedules
            .iter()
            .find(|s| s.id == schedule_id)
            .map(|s| (s.name.clone(), s.execution_mode.clone(), s.agent_kind.clone()));
        let mut runs: Vec<LocalScheduleRunRecord> = guard
            .runs
            .iter()
            .filter(|r| r.schedule_id == schedule_id)
            .cloned()
            .map(|mut r| {
                if let Some((ref name, ref mode, ref agent)) = live_meta {
                    if r.schedule_name.is_none() {
                        r.schedule_name = Some(name.clone());
                    }
                    if r.execution_mode.is_none() {
                        r.execution_mode = Some(mode.clone());
                    }
                    if r.agent_kind.is_none() {
                        r.agent_kind = Some(agent.clone());
                    }
                }
                r
            })
            .collect();
        runs.sort_by_key(|b| std::cmp::Reverse(b.started_at));
        runs
    }

    pub fn list_all_runs(&self, limit: usize) -> Vec<LocalScheduleRunRecord> {
        let guard = self.data.read();
        let meta_map: HashMap<&str, (&str, &str, &str)> = guard
            .schedules
            .iter()
            .map(|s| {
                (
                    s.id.as_str(),
                    (s.name.as_str(), s.execution_mode.as_str(), s.agent_kind.as_str()),
                )
            })
            .collect();
        let mut runs: Vec<LocalScheduleRunRecord> = guard
            .runs
            .iter()
            .cloned()
            .map(|mut r| {
                if let Some(&(name, mode, agent)) = meta_map.get(r.schedule_id.as_str()) {
                    if r.schedule_name.is_none() {
                        r.schedule_name = Some(name.to_string());
                    }
                    if r.execution_mode.is_none() {
                        r.execution_mode = Some(mode.to_string());
                    }
                    if r.agent_kind.is_none() {
                        r.agent_kind = Some(agent.to_string());
                    }
                }
                r
            })
            .collect();
        runs.sort_by_key(|b| std::cmp::Reverse(b.started_at));
        runs.truncate(limit.clamp(1, MAX_STORED_RUNS));
        runs
    }

    pub fn delete_run(&self, run_id: &str) -> bool {
        let mut guard = self.data.write();
        let before = guard.runs.len();
        guard.runs.retain(|r| r.id != run_id);
        if guard.runs.len() == before {
            return false;
        }
        self.persist(&guard);
        true
    }

    pub fn validate_capabilities(
        &self,
        req: ValidateCapabilitiesReq,
    ) -> CapabilityValidationResult {
        let mut granted = Vec::new();
        let mut denied = Vec::new();
        for cap in req.capabilities {
            let trimmed = cap.trim();
            if trimmed.is_empty() {
                continue;
            }
            if is_high_risk_capability(trimmed) {
                denied.push(trimmed.to_string());
            } else {
                granted.push(trimmed.to_string());
            }
        }
        let allowed = denied.is_empty();
        let reason = if allowed {
            format!(
                "All {} requested capabilities granted under local Rust sandbox policy.",
                granted.len()
            )
        } else {
            format!(
                "Blocked high-risk capabilities in local Rust sandbox policy: {}",
                denied.join(", ")
            )
        };
        CapabilityValidationResult {
            allowed,
            granted,
            denied,
            reason,
        }
    }

    pub fn due_schedule_ids(&self, now_ms: i64) -> Vec<String> {
        let in_flight = self.in_flight.read();
        let guard = self.data.read();
        guard
            .schedules
            .iter()
            .filter(|s| {
                s.status == "active"
                    && s.next_run_at.is_some_and(|next| next <= now_ms)
                    && !in_flight.contains(&s.id)
            })
            .map(|s| s.id.clone())
            .collect()
    }

    pub async fn trigger_schedule(
        &self,
        registry: &SessionRegistry,
        local_store: &LocalWorkspaceStore,
        id: &str,
        req: TriggerScheduleReq,
    ) -> Result<Option<LocalScheduleRunRecord>, String> {
        {
            let mut in_flight = self.in_flight.write();
            if in_flight.contains(id) {
                return Err("Schedule execution already in progress".to_string());
            }
            in_flight.insert(id.to_string());
        }
        let _flight_guard = InFlightGuard {
            set: &self.in_flight,
            id: id.to_string(),
        };

        let schedule = {
            let guard = self.data.read();
            guard.schedules.iter().find(|s| s.id == id).cloned()
        };
        let Some(schedule) = schedule else {
            return Ok(None);
        };

        let fire_source = normalize_opt_string(req.fire_source.as_deref())
            .unwrap_or_else(|| "manual".to_string());
        let started_at = Utc::now().timestamp_millis();
        let run_id = make_id("lrun");

        let running_record = LocalScheduleRunRecord {
            id: run_id.clone(),
            schedule_id: id.to_string(),
            schedule_name: Some(schedule.name.clone()),
            execution_mode: Some(schedule.execution_mode.clone()),
            agent_kind: Some(schedule.agent_kind.clone()),
            fire_source: fire_source.clone(),
            status: "running".to_string(),
            phase: "running".to_string(),
            output_summary: None,
            session_id: None,
            started_at,
            finished_at: None,
            duration_ms: 0,
        };
        {
            let mut guard = self.data.write();
            guard.runs.insert(0, running_record);
            Self::retain_runs_with_per_schedule_cap(&mut guard);
            self.persist(&guard);
        }

        let (cancel_tx, cancel_rx) = oneshot::channel();
        self.active_runs.write().insert(run_id.clone(), cancel_tx);
        let _active_guard = ActiveRunGuard {
            map: &self.active_runs,
            run_id: run_id.clone(),
        };

        let outcome =
            execute_schedule_run(registry, local_store, &schedule, &req, &run_id, started_at, cancel_rx)
                .await;

        let finished_at = Utc::now().timestamp_millis().max(started_at);
        let final_run = LocalScheduleRunRecord {
            id: run_id.clone(),
            schedule_id: id.to_string(),
            schedule_name: Some(schedule.name.clone()),
            execution_mode: Some(schedule.execution_mode.clone()),
            agent_kind: Some(schedule.agent_kind.clone()),
            fire_source: fire_source.clone(),
            status: outcome.status.clone(),
            phase: "completed".to_string(),
            output_summary: Some(outcome.output_summary),
            session_id: outcome.session_id,
            started_at,
            finished_at: Some(finished_at),
            duration_ms: outcome.duration_ms,
        };

        {
            let mut guard = self.data.write();
            if let Some(target) = guard.schedules.iter_mut().find(|s| s.id == id) {
                target.last_run_at = Some(finished_at);
                target.last_run_status = Some(outcome.status.clone());
                target.updated_at = finished_at;
                if let Some(new_sid) = outcome.persist_target_session_id {
                    if target.persistent_session && target.target_session_id.is_none() {
                        target.target_session_id = Some(new_sid);
                    }
                }
                if outcome.status == "failed" {
                    target.consecutive_failures = target.consecutive_failures.saturating_add(1);
                    if target.consecutive_failures >= MAX_CONSECUTIVE_FAILURES {
                        target.status = "hibernated".to_string();
                    }
                } else if outcome.status == "succeeded" {
                    target.consecutive_failures = 0;
                }

                let should_complete_one_shot = is_one_shot_cron(&target.cron_expr)
                    && !matches!(
                        outcome.status.as_str(),
                        "skipped_precheck" | "hibernated" | "aborted"
                    )
                    && (fire_source == "cron"
                        || target.next_run_at.is_some_and(|next| next <= finished_at));

                if should_complete_one_shot {
                    target.status = "completed".to_string();
                    target.next_run_at = None;
                } else if target.status == "active" {
                    if let Ok(next_at) = compute_next_run_ms(&target.cron_expr, finished_at) {
                        target.next_run_at = Some(next_at);
                    }
                }
            }
            if let Some(existing_run) = guard.runs.iter_mut().find(|r| r.id == run_id) {
                *existing_run = final_run.clone();
            } else {
                guard.runs.insert(0, final_run.clone());
                Self::retain_runs_with_per_schedule_cap(&mut guard);
            }
            self.persist(&guard);
        }

        Ok(Some(final_run))
    }

    pub fn spawn_background_loop(
        state: RuntimeAppState,
        mut shutdown_rx: tokio::sync::watch::Receiver<bool>,
    ) -> tokio::task::JoinHandle<()> {
        tokio::spawn(async move {
            let sem = Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_SCHEDULE_RUNS));
            let mut interval = tokio::time::interval(Duration::from_secs(15));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                tokio::select! {
                    _ = interval.tick() => {
                        let now_ms = Utc::now().timestamp_millis();
                        let due_ids = state.scheduler.due_schedule_ids(now_ms);
                        for id in due_ids {
                            if *shutdown_rx.borrow() {
                                return;
                            }
                            let Ok(permit) = sem.clone().try_acquire_owned() else {
                                break;
                            };
                            let task_state = state.clone();
                            tokio::spawn(async move {
                                let _permit = permit;
                                let req = TriggerScheduleReq {
                                    fire_source: Some("cron".to_string()),
                                    precheck_passed: Some(true),
                                    worktree_hibernated: Some(false),
                                };
                                if let Err(err) = task_state
                                    .scheduler
                                    .trigger_schedule(&task_state.registry, &task_state.local_store, &id, req)
                                    .await
                                {
                                    tracing::warn!(schedule_id = %id, error = %err, "scheduled job trigger skipped/failed");
                                }
                            });
                        }
                    }
                    changed = shutdown_rx.changed() => {
                        if changed.is_err() || *shutdown_rx.borrow() {
                            break;
                        }
                    }
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_env() -> (PathBuf, Arc<LocalSchedulerStore>, SessionRegistry, LocalWorkspaceStore) {
        let dir = std::env::temp_dir().join(format!("mateone_sched_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = Arc::new(LocalSchedulerStore::open_at(dir.join("schedules.json")));
        let local_store = LocalWorkspaceStore::open_at(dir.join("local.db"));
        (dir, store, SessionRegistry::new(), local_store)
    }

    #[test]
    fn cron_parser_validates_and_detects_one_shot() {
        assert!(validate_cron_expr("*/5 * * * *").is_ok());
        assert!(validate_cron_expr("0 9 * * 1-5").is_ok());
        assert!(validate_cron_expr("@daily").is_ok());
        assert!(validate_cron_expr("invalid cron").is_err());
        assert!(is_one_shot_cron("30 10 25 12 *"));
        assert!(!is_one_shot_cron("*/5 * * * *"));
        assert!(!is_one_shot_cron("0 9 * * 1-5"));

        let weekend_plus = validate_cron_expr("0 9 * * 5-7").expect("5-7 range");
        assert!(weekend_plus.days_of_week[0]);
        assert!(weekend_plus.days_of_week[5]);
        assert!(weekend_plus.days_of_week[6]);
        assert!(!weekend_plus.days_of_week[1]);
    }

    #[test]
    fn retains_runs_per_schedule_without_starving_infrequent_jobs() {
        let mut data = SchedulerData::default();
        for idx in 0..60 {
            data.runs.push(LocalScheduleRunRecord {
                id: format!("fast_{idx}"),
                schedule_id: "sched_fast".into(),
                schedule_name: None,
                execution_mode: None,
                agent_kind: None,
                fire_source: "cron".into(),
                status: "succeeded".into(),
                phase: "completed".into(),
                output_summary: None,
                session_id: None,
                started_at: 10_000 - idx,
                finished_at: Some(10_000 - idx),
                duration_ms: 1,
            });
        }
        data.runs.push(LocalScheduleRunRecord {
            id: "weekly_1".into(),
            schedule_id: "sched_weekly".into(),
            schedule_name: None,
            execution_mode: None,
            agent_kind: None,
            fire_source: "cron".into(),
            status: "succeeded".into(),
            phase: "completed".into(),
            output_summary: Some("preserved".into()),
            session_id: None,
            started_at: 1,
            finished_at: Some(2),
            duration_ms: 1,
        });

        LocalSchedulerStore::retain_runs_with_per_schedule_cap(&mut data);
        assert_eq!(
            data.runs.iter().filter(|r| r.schedule_id == "sched_fast").count(),
            MAX_RUNS_PER_SCHEDULE
        );
        assert_eq!(
            data.runs.iter().filter(|r| r.schedule_id == "sched_weekly").count(),
            1
        );
    }

    #[test]
    fn schedule_store_crud_webhook_and_recovery() {
        let (dir, store, _, _) = test_env();
        let created = store
            .create_schedule(CreateScheduleReq {
                name: Some("Repo Health".into()),
                cron_expr: Some("*/10 * * * *".into()),
                agent_kind: Some("codex".into()),
                execution_mode: Some("shell".into()),
                working_dir: Some(".".into()),
                prompt_or_command: Some("echo health-ok".into()),
                ..Default::default()
            })
            .expect("create");
        let token = created.webhook_token.clone().expect("webhook token");
        assert_eq!(
            store.find_schedule_by_webhook_token(&token).map(|s| s.id),
            Some(created.id.clone())
        );
        assert!(store.find_schedule_by_webhook_token("wh_missing").is_none());

        let cap = store.validate_capabilities(ValidateCapabilitiesReq {
            capabilities: vec!["workspace.read".into(), "shell.root".into()],
        });
        assert!(!cap.allowed);

        // Simulate crash recovery of an orphaned running run.
        {
            let mut guard = store.data.write();
            guard.runs.push(LocalScheduleRunRecord {
                id: "lrun_orphan".into(),
                schedule_id: created.id.clone(),
                schedule_name: None,
                execution_mode: None,
                agent_kind: None,
                fire_source: "manual".into(),
                status: "running".into(),
                phase: "running".into(),
                output_summary: None,
                session_id: None,
                started_at: 1000,
                finished_at: None,
                duration_ms: 0,
            });
            store.persist(&guard);
        }
        let reopened = LocalSchedulerStore::open_at(dir.join("schedules.json"));
        let orphan = reopened
            .list_runs(&created.id)
            .into_iter()
            .find(|r| r.id == "lrun_orphan")
            .unwrap();
        assert_eq!(orphan.status, "interrupted");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn trigger_shell_hook_purge_one_shot_and_abort() {
        let (dir, store, registry, local_store) = test_env();

        let ok_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Echo Smoke".into()),
                cron_expr: Some("*/5 * * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("script".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("echo mateone-cron-ok".into()),
                ..Default::default()
            })
            .unwrap();
        let run = store
            .trigger_schedule(&registry, &local_store, &ok_sched.id, TriggerScheduleReq::default())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(run.status, "succeeded");
        assert!(run.output_summary.as_deref().is_some_and(|s| s.contains("mateone-cron-ok")));

        // Pre-run hook returning exit 1 skips without executing main command.
        let hook_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Hook Skip".into()),
                cron_expr: Some("*/5 * * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("script".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("echo should-not-run".into()),
                pre_run_hook: Some("exit 1".into()),
                ..Default::default()
            })
            .unwrap();
        let hook_run = store
            .trigger_schedule(&registry, &local_store, &hook_sched.id, TriggerScheduleReq::default())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(hook_run.status, "skipped_precheck");

        // One-shot schedule transitions to completed on cron fire.
        let once_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("One Shot".into()),
                cron_expr: Some("30 10 25 12 *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("script".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("echo once".into()),
                ..Default::default()
            })
            .unwrap();
        let _ = store
            .trigger_schedule(
                &registry,
                &local_store,
                &once_sched.id,
                TriggerScheduleReq {
                    fire_source: Some("cron".into()),
                    ..Default::default()
                },
            )
            .await
            .unwrap()
            .unwrap();
        let updated_once = store
            .list_schedules()
            .into_iter()
            .find(|s| s.id == once_sched.id)
            .unwrap();
        assert_eq!(updated_once.status, "completed");
        assert!(updated_once.next_run_at.is_none());

        // Abort an in-flight shell run.
        let slow_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Slow Abort".into()),
                cron_expr: Some("*/5 * * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("script".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("sleep 10 && echo late".into()),
                ..Default::default()
            })
            .unwrap();
        let store_bg = Arc::clone(&store);
        let dir_bg = dir.clone();
        let slow_id = slow_sched.id.clone();
        let handle = tokio::spawn(async move {
            let reg = SessionRegistry::new();
            let ls = LocalWorkspaceStore::open_at(dir_bg.join("abort.db"));
            store_bg
                .trigger_schedule(&reg, &ls, &slow_id, TriggerScheduleReq::default())
                .await
        });
        let mut running_id = None;
        for _ in 0..30 {
            if let Some(r) = store.list_runs(&slow_sched.id).into_iter().find(|r| r.status == "running") {
                running_id = Some(r.id);
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let running_id = running_id.expect("running run must be persisted immediately");
        assert!(store.abort_run(&running_id));
        let aborted = handle.await.unwrap().unwrap().unwrap();
        assert_eq!(aborted.status, "aborted");

        // Delete with keep_runs=false purges runs completely.
        assert!(store.delete_schedule(&ok_sched.id, false));
        assert!(store.list_runs(&ok_sched.id).is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn agent_run_persists_and_reuses_persistent_session() {
        let (dir, store, registry, local_store) = test_env();
        let sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Daily Digest".into()),
                cron_expr: Some("0 9 * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("agent".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("Summarize today's notes".into()),
                persistent_session: Some(true),
                ..Default::default()
            })
            .unwrap();
        let r1 = store
            .trigger_schedule(&registry, &local_store, &sched.id, TriggerScheduleReq::default())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(r1.status, "succeeded");
        let sid1 = r1.session_id.clone().expect("session id persisted");
        assert!(local_store.get_session_detail(&sid1).is_some());

        let r2 = store
            .trigger_schedule(&registry, &local_store, &sched.id, TriggerScheduleReq::default())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(r2.session_id.as_deref(), Some(sid1.as_str()));
        let detail = local_store.get_session_detail(&sid1).unwrap();
        assert_eq!(detail.messages.len(), 4);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
