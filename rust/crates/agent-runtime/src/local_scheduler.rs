use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use chrono::{Datelike, Local, TimeZone, Timelike, Utc};
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use tokio::process::Command;
use uuid::Uuid;

use crate::cli_adapter::{
    build_cli_command_spec, build_cli_env_for_request, find_binary_candidates,
    normalize_harness_kind, parse_cli_output_line, CliCredentialMode, CliStreamEvent,
    CliTurnStreamRequest,
};
use crate::exec::run_workspace_command;
use crate::harness::{HarnessKind, TurnEvent, TurnRequest};
use crate::registry::SessionRegistry;
use crate::server::RuntimeAppState;

const MAX_RUNS_PER_SCHEDULE: usize = 50;
const MAX_STORED_RUNS: usize = 500;
const MAX_CONCURRENT_SCHEDULE_RUNS: usize = 4;
const MAX_CONSECUTIVE_FAILURES: u32 = 5;
const CRON_LOOKAHEAD_MINUTES: usize = 366 * 24 * 60;
const CLI_SCHEDULE_TIMEOUT_SECS: u64 = 120;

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
    pub started_at: i64,
    pub finished_at: Option<i64>,
    #[serde(default)]
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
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
            dow_is_wildcard: is_wildcard_field(parts[4]),
        })
    }

    pub fn matches_local(&self, dt: &chrono::DateTime<Local>) -> bool {
        let minute = dt.minute() as usize;
        let hour = dt.hour() as usize;
        let dom = dt.day() as usize;
        let month = dt.month() as usize;
        let dow = dt.weekday().num_days_from_sunday() as usize;

        let dom_ok = self.days_of_month.get(dom).copied().unwrap_or(false);
        let dow_ok = self.days_of_week.get(dow).copied().unwrap_or(false);
        // Standard Vixie Cron semantics: if both DOM and DOW are restricted, either match triggers.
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

fn parse_harness_kind(agent_kind: &str) -> HarnessKind {
    match agent_kind.trim().to_ascii_lowercase().as_str() {
        "claude" | "claude-code" | "claude_code" => HarnessKind::ClaudeCode,
        "codex" => HarnessKind::Codex,
        "pi" => HarnessKind::Pi,
        "acp" => HarnessKind::Acp,
        "agentscope" => HarnessKind::AgentScope,
        _ => HarnessKind::Native,
    }
}

fn resolve_working_dir(raw: Option<&str>) -> String {
    match raw.map(str::trim).filter(|s| !s.is_empty() && *s != ".") {
        Some(dir) => dir.to_string(),
        None => std::env::current_dir()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| ".".to_string()),
    }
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

pub struct LocalSchedulerStore {
    path: PathBuf,
    data: RwLock<SchedulerData>,
    in_flight: RwLock<HashSet<String>>,
}

impl LocalSchedulerStore {
    pub fn open_at(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let data = Self::load_from_disk(&path);
        Self {
            path,
            data: RwLock::new(data),
            in_flight: RwLock::new(HashSet::new()),
        }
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
        let mut counts = std::collections::HashMap::<String, usize>::new();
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
        let name = req
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Untitled Schedule")
            .to_string();
        let agent_kind = req
            .agent_kind
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("codex")
            .to_string();
        let execution_mode = req
            .execution_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("agent")
            .to_string();
        let workspace_kind = req
            .workspace_kind
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("local")
            .to_string();
        let working_dir = req
            .working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .or_else(|| Some(".".to_string()));
        let prompt_or_command = req
            .prompt_or_command
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        let record = LocalScheduleRecord {
            id: make_id("lsch"),
            account_id: "local".to_string(),
            name,
            cron_expr,
            agent_kind,
            execution_mode,
            workspace_kind,
            working_dir,
            prompt_or_command,
            webhook_token: Some(make_id("wh")),
            status: "active".to_string(),
            consecutive_failures: 0,
            next_run_at: Some(next_run),
            last_run_at: None,
            last_run_status: None,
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

        if let Some(name) = req.name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            existing.name = name.to_string();
        }
        if let Some((expr, next_at)) = next_cron {
            existing.cron_expr = expr;
            if existing.status == "active" {
                existing.next_run_at = Some(next_at);
            }
        }
        if let Some(agent_kind) = req
            .agent_kind
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            existing.agent_kind = agent_kind.to_string();
        }
        if let Some(mode) = req
            .execution_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            existing.execution_mode = mode.to_string();
        }
        if let Some(dir) = req.working_dir.as_deref() {
            let trimmed = dir.trim();
            existing.working_dir = Some(if trimmed.is_empty() {
                ".".to_string()
            } else {
                trimmed.to_string()
            });
        }
        if let Some(cmd) = req
            .prompt_or_command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            existing.prompt_or_command = cmd.to_string();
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
        if !matches!(normalized.as_str(), "active" | "paused" | "hibernated") {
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
        }
        let updated = existing.clone();
        self.persist(&guard);
        Ok(Some(updated))
    }

    pub fn delete_schedule(&self, id: &str, keep_runs: bool) -> bool {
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
            .map(|s| {
                (
                    s.name.clone(),
                    s.execution_mode.clone(),
                    s.agent_kind.clone(),
                )
            });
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
        let meta_map: std::collections::HashMap<&str, (&str, &str, &str)> = guard
            .schedules
            .iter()
            .map(|s| {
                (
                    s.id.as_str(),
                    (
                        s.name.as_str(),
                        s.execution_mode.as_str(),
                        s.agent_kind.as_str(),
                    ),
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
        let _guard = InFlightGuard {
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

        let fire_source = req
            .fire_source
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("manual")
            .to_string();
        let started_at = Utc::now().timestamp_millis();

        let (status, output_summary, duration_ms) = if req.precheck_passed == Some(false) {
            (
                "skipped_precheck".to_string(),
                "Precheck skipped (local sandbox policy)".to_string(),
                0,
            )
        } else if req.worktree_hibernated == Some(true) {
            (
                "hibernated".to_string(),
                "Deferred while worktree hibernated".to_string(),
                0,
            )
        } else if matches!(
            schedule.execution_mode.to_ascii_lowercase().as_str(),
            "shell" | "command" | "script"
        ) {
            let cwd = resolve_working_dir(schedule.working_dir.as_deref());
            let exec_res = run_workspace_command(&cwd, &schedule.prompt_or_command, 30).await;
            if exec_res.blocked {
                let reason = exec_res
                    .blocked_reason
                    .unwrap_or_else(|| "Command blocked by sandbox policy".to_string());
                (
                    "failed".to_string(),
                    format!("Blocked by sandbox: {reason}"),
                    exec_res.duration_ms,
                )
            } else if exec_res.exit_code == 0 {
                let stdout = exec_res.stdout.trim();
                let summary = if stdout.is_empty() {
                    format!("Shell command succeeded (exit 0) in {cwd}")
                } else {
                    stdout.chars().take(1200).collect()
                };
                ("succeeded".to_string(), summary, exec_res.duration_ms)
            } else {
                let err_text = if exec_res.stderr.trim().is_empty() {
                    exec_res.stdout.trim()
                } else {
                    exec_res.stderr.trim()
                };
                let summary = if err_text.is_empty() {
                    format!("Shell command exited with code {}", exec_res.exit_code)
                } else {
                    format!(
                        "Exit {}: {}",
                        exec_res.exit_code,
                        err_text.chars().take(1000).collect::<String>()
                    )
                };
                ("failed".to_string(), summary, exec_res.duration_ms)
            }
        } else {
            let cwd = resolve_working_dir(schedule.working_dir.as_deref());
            execute_agent_schedule_turn(registry, &schedule, &cwd, started_at).await
        };

        let finished_at = Utc::now().timestamp_millis().max(started_at);
        let run = LocalScheduleRunRecord {
            id: make_id("lrun"),
            schedule_id: id.to_string(),
            schedule_name: Some(schedule.name.clone()),
            execution_mode: Some(schedule.execution_mode.clone()),
            agent_kind: Some(schedule.agent_kind.clone()),
            fire_source: fire_source.clone(),
            status: status.clone(),
            phase: "completed".to_string(),
            output_summary: Some(output_summary),
            started_at,
            finished_at: Some(finished_at),
            duration_ms,
        };

        {
            let mut guard = self.data.write();
            if let Some(target) = guard.schedules.iter_mut().find(|s| s.id == id) {
                target.last_run_at = Some(finished_at);
                target.last_run_status = Some(status.clone());
                target.updated_at = finished_at;
                if status == "failed" {
                    target.consecutive_failures = target.consecutive_failures.saturating_add(1);
                    if target.consecutive_failures >= MAX_CONSECUTIVE_FAILURES {
                        target.status = "hibernated".to_string();
                    }
                } else if status == "succeeded" {
                    target.consecutive_failures = 0;
                }
                if target.status == "active" {
                    if let Ok(next_at) = compute_next_run_ms(&target.cron_expr, finished_at) {
                        target.next_run_at = Some(next_at);
                    }
                }
            }
            guard.runs.insert(0, run.clone());
            Self::retain_runs_with_per_schedule_cap(&mut guard);
            self.persist(&guard);
        }

        Ok(Some(run))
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
                                    .trigger_schedule(&task_state.registry, &id, req)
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

async fn execute_agent_schedule_turn(
    registry: &SessionRegistry,
    schedule: &LocalScheduleRecord,
    cwd: &str,
    started_at: i64,
) -> (String, String, u64) {
    let prompt = if schedule.prompt_or_command.trim().is_empty() {
        schedule.name.clone()
    } else {
        schedule.prompt_or_command.clone()
    };

    let raw_kind = schedule.agent_kind.trim().to_ascii_lowercase();
    let use_cli_probe = !matches!(raw_kind.as_str(), "" | "native" | "local");

    if use_cli_probe {
        let canonical = normalize_harness_kind(&schedule.agent_kind);
        let cli_req = CliTurnStreamRequest {
            harness_kind: canonical.to_string(),
            cwd: cwd.to_string(),
            prompt: prompt.clone(),
            session_id: None,
            interactive_permissions: Some(false),
            model: None,
            permission_mode: Some("plan".to_string()),
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: None,
            reasoning_effort: None,
            system_prompt: None,
            images: Vec::new(),
        };
        let spec = build_cli_command_spec(&cli_req);
        if let Some(resolved_bin) = find_binary_candidates(&[spec.binary.as_str()]) {
            let env_map = build_cli_env_for_request(
                canonical,
                CliCredentialMode::Native,
                None,
                None,
                None,
                &std::env::vars().collect(),
            );
            let mut cmd = Command::new(&resolved_bin);
            cmd.args(&spec.args)
                .current_dir(cwd)
                .envs(env_map)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            match tokio::time::timeout(Duration::from_secs(CLI_SCHEDULE_TIMEOUT_SECS), cmd.output())
                .await
            {
                Ok(Ok(out)) => {
                    let stdout_raw = String::from_utf8_lossy(&out.stdout);
                    let stderr_raw = String::from_utf8_lossy(&out.stderr);
                    let mut collected = String::new();
                    for line in stdout_raw.lines() {
                        let (events, _meta) = parse_cli_output_line(canonical, line);
                        for ev in events {
                            match ev {
                                CliStreamEvent::Delta { delta } => collected.push_str(&delta),
                                CliStreamEvent::Done { final_text, .. }
                                    if collected.is_empty() && !final_text.is_empty() =>
                                {
                                    collected = final_text;
                                }
                                CliStreamEvent::Error { message, .. } if collected.is_empty() => {
                                    collected = message;
                                }
                                _ => {}
                            }
                        }
                    }
                    let trimmed = collected.trim();
                    let finished = Utc::now().timestamp_millis();
                    let elapsed = (finished - started_at).max(1) as u64;
                    if out.status.success() {
                        let summary = if !trimmed.is_empty() {
                            trimmed.chars().take(1200).collect()
                        } else if !stdout_raw.trim().is_empty() {
                            stdout_raw.trim().chars().take(1200).collect()
                        } else {
                            format!("CLI {canonical} completed in {cwd}")
                        };
                        return ("succeeded".to_string(), summary, elapsed);
                    }
                    let err_detail = if !stderr_raw.trim().is_empty() {
                        stderr_raw.trim()
                    } else if !trimmed.is_empty() {
                        trimmed
                    } else {
                        "CLI exited with non-zero status"
                    };
                    return (
                        "failed".to_string(),
                        format!(
                            "CLI {canonical} exit {}: {}",
                            out.status.code().unwrap_or(1),
                            err_detail.chars().take(1000).collect::<String>()
                        ),
                        elapsed,
                    );
                }
                Ok(Err(err)) => {
                    let finished = Utc::now().timestamp_millis();
                    return (
                        "failed".to_string(),
                        format!("Failed to launch CLI '{}': {err}", spec.binary),
                        (finished - started_at).max(1) as u64,
                    );
                }
                Err(_) => {
                    let finished = Utc::now().timestamp_millis();
                    return (
                        "failed".to_string(),
                        format!(
                            "CLI '{}' timed out after {CLI_SCHEDULE_TIMEOUT_SECS}s",
                            spec.binary
                        ),
                        (finished - started_at).max(1) as u64,
                    );
                }
            }
        }
    }

    let harness = parse_harness_kind(&schedule.agent_kind);
    let temp_id = make_id("sched_sess");
    let _snap = registry.create_session(Some(temp_id.clone()), harness, cwd.to_string(), Some(16));
    let events = registry
        .execute_turn(
            &temp_id,
            &TurnRequest {
                prompt,
                model: None,
                system_prompt: None,
            },
        )
        .unwrap_or_default();
    let _ = registry.stop_session(&temp_id);
    let final_text = events
        .iter()
        .find_map(|ev| match ev {
            TurnEvent::TurnCompleted { final_text, .. } => Some(final_text.clone()),
            _ => None,
        })
        .unwrap_or_else(|| {
            format!(
                "Local background run completed for {}: {}",
                schedule.agent_kind, schedule.name
            )
        });
    let finished = Utc::now().timestamp_millis();
    (
        "succeeded".to_string(),
        final_text.chars().take(1200).collect(),
        (finished - started_at).max(1) as u64,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Local;

    #[test]
    fn cron_parser_validates_and_computes_next_run() {
        assert!(validate_cron_expr("*/5 * * * *").is_ok());
        assert!(validate_cron_expr("0 9 * * 1-5").is_ok());
        assert!(validate_cron_expr("@daily").is_ok());
        assert!(validate_cron_expr("0 0 * * 7").is_ok());
        assert!(validate_cron_expr("invalid cron").is_err());
        assert!(validate_cron_expr("99 * * * *").is_err());

        // Regression: Sunday range 5-7 (Fri/Sat/Sun) must parse and match Sun(0), Fri(5), Sat(6).
        let weekend_plus = validate_cron_expr("0 9 * * 5-7").expect("5-7 range");
        assert!(weekend_plus.days_of_week[0]);
        assert!(weekend_plus.days_of_week[5]);
        assert!(weekend_plus.days_of_week[6]);
        assert!(!weekend_plus.days_of_week[1]);
        assert!(!weekend_plus.days_of_week[4]);

        // Regression: When both DOM and DOW are non-wildcard, Vixie Cron uses OR semantics.
        let dom_or_dow = validate_cron_expr("0 9 15 * 1").expect("dom/dow OR");
        assert!(!dom_or_dow.dom_is_wildcard);
        assert!(!dom_or_dow.dow_is_wildcard);
        let aug_15_thu = Local.with_ymd_and_hms(2024, 8, 15, 9, 0, 0).unwrap();
        let aug_12_mon = Local.with_ymd_and_hms(2024, 8, 12, 9, 0, 0).unwrap();
        let aug_13_tue = Local.with_ymd_and_hms(2024, 8, 13, 9, 0, 0).unwrap();
        assert!(dom_or_dow.matches_local(&aug_15_thu));
        assert!(dom_or_dow.matches_local(&aug_12_mon));
        assert!(!dom_or_dow.matches_local(&aug_13_tue));

        let now = Utc::now().timestamp_millis();
        let next = compute_next_run_ms("*/5 * * * *", now).expect("next run");
        assert!(next > now);
        let dt = Local.timestamp_millis_opt(next).unwrap();
        assert_eq!(dt.minute() % 5, 0);
        assert_eq!(dt.second(), 0);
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
            started_at: 1,
            finished_at: Some(2),
            duration_ms: 1,
        });

        LocalSchedulerStore::retain_runs_with_per_schedule_cap(&mut data);
        let fast_count = data
            .runs
            .iter()
            .filter(|r| r.schedule_id == "sched_fast")
            .count();
        let weekly_count = data
            .runs
            .iter()
            .filter(|r| r.schedule_id == "sched_weekly")
            .count();
        assert_eq!(fast_count, MAX_RUNS_PER_SCHEDULE);
        assert_eq!(weekly_count, 1);
    }

    #[test]
    fn schedule_store_persists_crud_and_blocks_high_risk_caps() {
        let dir = std::env::temp_dir().join(format!("mateone_sched_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("schedules.json");

        let store = LocalSchedulerStore::open_at(&file);
        let created = store
            .create_schedule(CreateScheduleReq {
                name: Some("Repo Health".into()),
                cron_expr: Some("*/10 * * * *".into()),
                agent_kind: Some("codex".into()),
                execution_mode: Some("shell".into()),
                workspace_kind: Some("local".into()),
                working_dir: Some(".".into()),
                prompt_or_command: Some("echo health-ok".into()),
            })
            .expect("create schedule");
        assert_eq!(created.status, "active");
        assert!(created.next_run_at.is_some());

        let cap = store.validate_capabilities(ValidateCapabilitiesReq {
            capabilities: vec!["workspace.read".into(), "shell.root".into()],
        });
        assert!(!cap.allowed);
        assert_eq!(cap.granted, vec!["workspace.read"]);
        assert_eq!(cap.denied, vec!["shell.root"]);

        let paused = store
            .patch_status(&created.id, "paused")
            .expect("patch")
            .expect("exists");
        assert_eq!(paused.status, "paused");

        let reopened = LocalSchedulerStore::open_at(&file);
        let list = reopened.list_schedules();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, created.id);
        assert_eq!(list[0].status, "paused");

        assert!(reopened.delete_schedule(&created.id, false));
        assert!(reopened.list_schedules().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn trigger_schedule_runs_shell_and_blocks_destructive_commands() {
        let dir = std::env::temp_dir().join(format!("mateone_sched_run_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("schedules.json");
        let store = LocalSchedulerStore::open_at(&file);
        let registry = SessionRegistry::new();

        let ok_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Echo Smoke".into()),
                cron_expr: Some("*/5 * * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("script".into()),
                workspace_kind: Some("local".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("echo mateone-cron-ok".into()),
            })
            .unwrap();

        let run = store
            .trigger_schedule(
                &registry,
                &ok_sched.id,
                TriggerScheduleReq {
                    fire_source: Some("manual".into()),
                    precheck_passed: Some(true),
                    worktree_hibernated: Some(false),
                },
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(run.status, "succeeded");
        assert!(run
            .output_summary
            .as_deref()
            .is_some_and(|s| s.contains("mateone-cron-ok")));
        assert_eq!(store.list_runs(&ok_sched.id).len(), 1);

        let bad_sched = store
            .create_schedule(CreateScheduleReq {
                name: Some("Blocked Dangerous".into()),
                cron_expr: Some("*/5 * * * *".into()),
                agent_kind: Some("native".into()),
                execution_mode: Some("shell".into()),
                workspace_kind: Some("local".into()),
                working_dir: Some(dir.display().to_string()),
                prompt_or_command: Some("rm -rf /".into()),
            })
            .unwrap();
        let blocked_run = store
            .trigger_schedule(&registry, &bad_sched.id, TriggerScheduleReq::default())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(blocked_run.status, "failed");
        assert!(blocked_run
            .output_summary
            .as_deref()
            .is_some_and(|s| s.contains("Blocked")));

        // Verify keep_runs=true preserves runs with backfilled metadata and list_all_runs returns them.
        assert!(store.delete_schedule(&ok_sched.id, true));
        assert!(store.list_schedules().iter().all(|s| s.id != ok_sched.id));
        let all_runs = store.list_all_runs(50);
        assert_eq!(all_runs.len(), 2);
        let preserved = all_runs
            .iter()
            .find(|r| r.id == run.id)
            .expect("preserved run after keep_runs=true delete");
        assert_eq!(preserved.schedule_name.as_deref(), Some("Echo Smoke"));
        assert_eq!(preserved.execution_mode.as_deref(), Some("script"));

        // Verify delete_run removes a single run record.
        assert!(store.delete_run(&run.id));
        assert!(!store.delete_run("lrun_missing"));
        assert_eq!(store.list_all_runs(50).len(), 1);

        // Verify keep_runs=false removes associated runs.
        assert!(store.delete_schedule(&bad_sched.id, false));
        assert!(store.list_all_runs(50).is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
