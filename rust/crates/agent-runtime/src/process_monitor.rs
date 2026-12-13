use std::process::Command;

use chrono::Utc;
use mateone_collections::FxHashMap;
use serde::Serialize;

use crate::cli_adapter::ActiveCliTurns;
use crate::turn_guard::PoolStats;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSample {
    pub pid: u32,
    pub role: String,
    pub harness: String,
    pub status: String,
    pub cpu_pct: f32,
    pub memory_mb: f64,
    pub uptime_secs: u64,
    pub cwd: Option<String>,
    pub cancellable_turn_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeResourceSnapshot {
    pub daemon_pid: u32,
    pub daemon_cpu_pct: f32,
    pub daemon_memory_mb: f64,
    pub total_child_memory_mb: f64,
    pub total_child_cpu_pct: f32,
    pub in_flight_turns: usize,
    pub acp_pool: PoolStats,
    pub codex_pool: PoolStats,
    pub pending_permissions: usize,
    pub processes: Vec<ProcessSample>,
    pub sampled_at_ms: i64,
}

#[cfg(unix)]
pub fn sample_os_processes(pids: &[u32]) -> FxHashMap<u32, (f32, f64)> {
    let mut map = FxHashMap::default();
    let unique: Vec<u32> = pids
        .iter()
        .copied()
        .filter(|&p| p > 0)
        .collect::<std::collections::BTreeSet<u32>>()
        .into_iter()
        .collect();
    if unique.is_empty() {
        return map;
    }
    let pid_arg = unique
        .iter()
        .map(|p| p.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let Ok(out) = Command::new("ps")
        .args(["-o", "pid=,pcpu=,rss=", "-p", &pid_arg])
        .output()
    else {
        return map;
    };
    if !out.status.success() {
        return map;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let Some(pid_s) = parts.next() else {
            continue;
        };
        let Some(cpu_s) = parts.next() else {
            continue;
        };
        let Some(rss_s) = parts.next() else {
            continue;
        };
        if let (Ok(pid), Ok(cpu), Ok(rss_kb)) = (
            pid_s.parse::<u32>(),
            cpu_s.parse::<f32>(),
            rss_s.parse::<f64>(),
        ) {
            let mem_mb = (rss_kb / 1024.0 * 10.0).round() / 10.0;
            map.insert(pid, (cpu, mem_mb));
        }
    }
    map
}

#[cfg(not(unix))]
pub fn sample_os_processes(_pids: &[u32]) -> FxHashMap<u32, (f32, f64)> {
    FxHashMap::default()
}

pub fn collect_runtime_resources(active_turns: &ActiveCliTurns) -> RuntimeResourceSnapshot {
    let daemon_pid = std::process::id();
    let active = active_turns.list_active_turns();
    let acp_warm = active_turns.acp_pool.list_warm_processes();
    let codex_warm = active_turns.codex_pool.list_warm_processes();
    let (acp_pool, codex_pool, in_flight_turns) = active_turns.pool_telemetry();

    let mut pids = vec![daemon_pid];
    for t in &active {
        if t.pid > 0 {
            pids.push(t.pid);
        }
    }
    for w in &acp_warm {
        if w.pid > 0 {
            pids.push(w.pid);
        }
    }
    for w in &codex_warm {
        if w.pid > 0 {
            pids.push(w.pid);
        }
    }

    let metrics = sample_os_processes(&pids);
    let (daemon_cpu_pct, daemon_memory_mb) = metrics.get(&daemon_pid).copied().unwrap_or((0.0, 0.0));

    let mut processes = Vec::new();
    processes.push(ProcessSample {
        pid: daemon_pid,
        role: "daemon".to_string(),
        harness: "mateone-agent-runtime".to_string(),
        status: "running".to_string(),
        cpu_pct: daemon_cpu_pct,
        memory_mb: daemon_memory_mb,
        uptime_secs: 0,
        cwd: None,
        cancellable_turn_id: None,
    });

    let mut total_child_memory_mb = 0.0f64;
    let mut total_child_cpu_pct = 0.0f32;

    for t in active {
        let (cpu_pct, memory_mb) = metrics.get(&t.pid).copied().unwrap_or((0.0, 0.0));
        total_child_memory_mb += memory_mb;
        total_child_cpu_pct += cpu_pct;
        processes.push(ProcessSample {
            pid: t.pid,
            role: "active_turn".to_string(),
            harness: t.harness,
            status: "running".to_string(),
            cpu_pct,
            memory_mb,
            uptime_secs: t.started_at.elapsed().as_secs(),
            cwd: Some(t.cwd),
            cancellable_turn_id: Some(t.turn_id),
        });
    }

    for w in acp_warm.into_iter().chain(codex_warm.into_iter()) {
        let (cpu_pct, memory_mb) = metrics.get(&w.pid).copied().unwrap_or((0.0, 0.0));
        total_child_memory_mb += memory_mb;
        total_child_cpu_pct += cpu_pct;
        processes.push(ProcessSample {
            pid: w.pid,
            role: "warm_pool".to_string(),
            harness: w.harness,
            status: "warm".to_string(),
            cpu_pct,
            memory_mb,
            uptime_secs: w.idle_secs,
            cwd: Some(w.cwd),
            cancellable_turn_id: None,
        });
    }

    RuntimeResourceSnapshot {
        daemon_pid,
        daemon_cpu_pct,
        daemon_memory_mb,
        total_child_memory_mb: (total_child_memory_mb * 10.0).round() / 10.0,
        total_child_cpu_pct: (total_child_cpu_pct * 10.0).round() / 10.0,
        in_flight_turns,
        acp_pool,
        codex_pool,
        pending_permissions: active_turns.permission_gate.pending_count(),
        processes,
        sampled_at_ms: Utc::now().timestamp_millis(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_daemon_resource_snapshot() {
        let turns = ActiveCliTurns::new();
        let snap = collect_runtime_resources(&turns);
        assert_eq!(snap.daemon_pid, std::process::id());
        assert!(snap.sampled_at_ms > 0);
        assert!(!snap.processes.is_empty());
        assert_eq!(snap.processes[0].role, "daemon");
        assert!(snap.daemon_memory_mb >= 0.0);
    }
}
