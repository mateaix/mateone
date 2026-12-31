use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use chrono::Utc;
use tokio::process::Command;
use tokio::sync::oneshot;

use crate::cli_adapter::{
    build_cli_command_spec, build_cli_env_for_request, find_binary_candidates, mcp_inject,
    normalize_harness_kind, parse_cli_output_line, resolve_bridge_active_model,
    resolve_cli_binary_candidates, CliCredentialMode, CliStreamEvent, CliTurnStreamRequest,
};
use crate::exec::check_destructive_command;
use crate::harness::{HarnessKind, TurnEvent, TurnRequest};
use crate::local_scheduler::{LocalScheduleRecord, TriggerScheduleReq};
use crate::local_store::{AppendLocalMessageReq, CreateLocalSessionReq, LocalWorkspaceStore};
use crate::registry::SessionRegistry;
use crate::worktree::{cleanup_worktree_safe, create_worktree, inspect_git_context};

const CLI_SCHEDULE_TIMEOUT_SECS: u64 = 120;
const SHELL_SCHEDULE_TIMEOUT_SECS: u64 = 60;
const PRE_HOOK_TIMEOUT_SECS: u64 = 20;
const SUMMARY_MAX_CHARS: usize = 2000;
const DEFAULT_LOCAL_BRIDGE_URL: &str = "http://127.0.0.1:8081";

#[derive(Debug, Clone)]
pub struct ScheduleExecOutcome {
    pub status: String,
    pub output_summary: String,
    pub duration_ms: u64,
    pub session_id: Option<String>,
    pub persist_target_session_id: Option<String>,
}

struct PreparedWorktree {
    repo_root: PathBuf,
    worktree_path: PathBuf,
    branch_name: String,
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

pub fn resolve_working_dir(raw: Option<&str>) -> String {
    match raw.map(str::trim).filter(|s| !s.is_empty() && *s != ".") {
        Some(dir) => dir.to_string(),
        None => std::env::current_dir()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| ".".to_string()),
    }
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(max_chars).collect();
    out.push_str("\n...[truncated]");
    out
}

fn is_idle_marker(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return true;
    }
    let upper = trimmed.to_ascii_uppercase();
    upper == "NO_ACTION"
        || upper == "[SILENT]"
        || upper.starts_with("NO_ACTION\n")
        || upper.starts_with("NO_ACTION ")
        || upper.starts_with("NO_ACTION.")
}

fn shell_command_for_os(cmd_str: &str) -> Command {
    if cfg!(target_os = "windows") {
        let mut c = Command::new("cmd");
        c.args(["/C", cmd_str]);
        c
    } else {
        let mut c = Command::new("/bin/sh");
        c.args(["-lc", cmd_str]);
        c
    }
}

async fn run_cancellable_shell(
    cwd: &str,
    command: &str,
    timeout_secs: u64,
    cancel_rx: &mut oneshot::Receiver<()>,
) -> Result<(i32, String, String, u64), (String, String, u64)> {
    let started = Utc::now().timestamp_millis();
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err(("failed".to_string(), "Empty command".to_string(), 0));
    }
    if let Some(pattern) = check_destructive_command(trimmed) {
        return Err((
            "failed".to_string(),
            format!("Blocked by sandbox: matched destructive command pattern '{pattern}'"),
            0,
        ));
    }

    let root_path = Path::new(cwd.trim());
    let canonical_root = match tokio::fs::canonicalize(root_path).await {
        Ok(p) if p.is_dir() => p,
        _ => {
            return Err((
                "failed".to_string(),
                format!("Invalid working directory: {}", cwd.trim()),
                0,
            ));
        }
    };

    let mut proc_cmd = shell_command_for_os(trimmed);
    proc_cmd
        .current_dir(&canonical_root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let child = match proc_cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let elapsed = (Utc::now().timestamp_millis() - started).max(1) as u64;
            return Err((
                "failed".to_string(),
                format!("Failed to launch shell command: {err}"),
                elapsed,
            ));
        }
    };

    let wait_fut = child.wait_with_output();
    tokio::pin!(wait_fut);

    tokio::select! {
        res = &mut wait_fut => {
            let elapsed = (Utc::now().timestamp_millis() - started).max(1) as u64;
            match res {
                Ok(out) => Ok((
                    out.status.code().unwrap_or(-1),
                    String::from_utf8_lossy(&out.stdout).into_owned(),
                    String::from_utf8_lossy(&out.stderr).into_owned(),
                    elapsed,
                )),
                Err(err) => Err((
                    "failed".to_string(),
                    format!("Shell execution error: {err}"),
                    elapsed,
                )),
            }
        }
        _ = tokio::time::sleep(Duration::from_secs(timeout_secs)) => {
            let elapsed = (Utc::now().timestamp_millis() - started).max(1) as u64;
            Err((
                "failed".to_string(),
                format!("Shell command timed out after {timeout_secs}s"),
                elapsed,
            ))
        }
        _ = &mut *cancel_rx => {
            let elapsed = (Utc::now().timestamp_millis() - started).max(1) as u64;
            Err(("aborted".to_string(), "Aborted by user".to_string(), elapsed))
        }
    }
}

fn maybe_prepare_worktree(base_cwd: &str, run_id: &str, enabled: bool) -> Option<PreparedWorktree> {
    if !enabled {
        return None;
    }
    let ctx = inspect_git_context(Path::new(base_cwd)).ok()?;
    let repo_root = PathBuf::from(&ctx.repo_root);
    let short = run_id.chars().filter(|c| c.is_ascii_alphanumeric()).take(12).collect::<String>();
    let short = if short.is_empty() {
        format!("{}", Utc::now().timestamp_millis())
    } else {
        short
    };
    let branch_name = format!("mateone/sched-{short}");
    let wt_path = repo_root.join(".mateone-worktrees").join(format!("sched-{short}"));
    if let Some(parent) = wt_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if create_worktree(&repo_root, &wt_path, &branch_name).is_ok() {
        Some(PreparedWorktree {
            repo_root,
            worktree_path: wt_path,
            branch_name,
        })
    } else {
        None
    }
}

fn cleanup_worktree_after_run(wt: PreparedWorktree, summary: &mut String) {
    match cleanup_worktree_safe(&wt.repo_root, &wt.worktree_path, false) {
        Ok(res) if res.reason == "dirty_kept" => {
            if !summary.is_empty() {
                summary.push('\n');
            }
            summary.push_str(&format!("[worktree preserved: {}]", wt.branch_name));
        }
        Ok(_) => {}
        Err(err) => {
            tracing::warn!(branch = %wt.branch_name, error = %err, "failed to clean schedule worktree");
        }
    }
}

fn persist_agent_session(
    local_store: &LocalWorkspaceStore,
    schedule: &LocalScheduleRecord,
    cwd: &str,
    prompt: &str,
    assistant_text: &str,
) -> (Option<String>, Option<String>) {
    let mut reused = false;
    let session_id = if schedule.persistent_session {
        if let Some(existing_id) = schedule
            .target_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if local_store.get_session_detail(existing_id).is_some() {
                reused = true;
                Some(existing_id.to_string())
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    let sid = match session_id {
        Some(id) => id,
        None => {
            let req = CreateLocalSessionReq {
                title: Some(format!("[自动化] {}", schedule.name)),
                harness_kind: Some(schedule.agent_kind.clone()),
                provider_id: None,
                model_id: schedule.model.clone().filter(|m| !m.trim().is_empty()),
                working_dir: Some(cwd.to_string()),
                source: Some("automation".to_string()),
                im_inbox_bound: Some(false),
            };
            match local_store.create_session(req) {
                Ok(view) => view.session.id,
                Err(err) => {
                    tracing::warn!(schedule_id = %schedule.id, error = %err, "failed to persist schedule session");
                    return (None, None);
                }
            }
        }
    };

    let _ = local_store.append_message(
        &sid,
        AppendLocalMessageReq {
            role: "user".to_string(),
            harness_kind: Some(schedule.agent_kind.clone()),
            sender_name: Some("Automation".to_string()),
            content_text: prompt.to_string(),
            tool_calls_json: None,
            usage_json: None,
        },
    );
    let _ = local_store.append_message(
        &sid,
        AppendLocalMessageReq {
            role: "assistant".to_string(),
            harness_kind: Some(schedule.agent_kind.clone()),
            sender_name: Some(schedule.agent_kind.clone()),
            content_text: assistant_text.to_string(),
            tool_calls_json: None,
            usage_json: None,
        },
    );

    let persist_target = if schedule.persistent_session && !reused {
        Some(sid.clone())
    } else {
        None
    };
    (Some(sid), persist_target)
}

async fn call_local_bridge_completion(
    prompt: &str,
    model: Option<&str>,
    system_prompt: Option<&str>,
    cancel_rx: &mut oneshot::Receiver<()>,
) -> Option<String> {
    let resolved_model = match model.map(str::trim).filter(|s| !s.is_empty()) {
        Some(m) => m.to_string(),
        None => resolve_bridge_active_model(Some(DEFAULT_LOCAL_BRIDGE_URL)).await?,
    };
    let mut messages = Vec::new();
    if let Some(sys) = system_prompt.map(str::trim).filter(|s| !s.is_empty()) {
        messages.push(serde_json::json!({ "role": "system", "content": sys }));
    }
    messages.push(serde_json::json!({ "role": "user", "content": prompt }));
    let payload = serde_json::json!({
        "model": resolved_model,
        "messages": messages,
        "stream": false
    });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(CLI_SCHEDULE_TIMEOUT_SECS))
        .build()
        .ok()?;
    let url = format!("{DEFAULT_LOCAL_BRIDGE_URL}/v1/chat/completions");
    let mut builder = client.post(url).json(&payload);
    if let Some(token) = mateone_core::http_security::configured_local_token() {
        builder = builder
            .header("Authorization", format!("Bearer {token}"))
            .header("X-MateOne-Local-Token", token);
    }
    let req_fut = builder.send();
    tokio::pin!(req_fut);
    let resp = tokio::select! {
        r = &mut req_fut => r.ok()?,
        _ = &mut *cancel_rx => return None,
    };
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<serde_json::Value>().await.ok()?;
    val.pointer("/choices/0/message/content")
        .and_then(serde_json::Value::as_str)
        .map(ToString::to_string)
}

pub async fn execute_schedule_run(
    registry: &SessionRegistry,
    local_store: &LocalWorkspaceStore,
    schedule: &LocalScheduleRecord,
    req: &TriggerScheduleReq,
    run_id: &str,
    started_at: i64,
    mut cancel_rx: oneshot::Receiver<()>,
) -> ScheduleExecOutcome {
    if req.precheck_passed == Some(false) {
        return ScheduleExecOutcome {
            status: "skipped_precheck".to_string(),
            output_summary: "Precheck skipped (local sandbox policy)".to_string(),
            duration_ms: 0,
            session_id: None,
            persist_target_session_id: None,
        };
    }
    if req.worktree_hibernated == Some(true) {
        return ScheduleExecOutcome {
            status: "hibernated".to_string(),
            output_summary: "Deferred while worktree hibernated".to_string(),
            duration_ms: 0,
            session_id: None,
            persist_target_session_id: None,
        };
    }

    let base_cwd = resolve_working_dir(schedule.working_dir.as_deref());

    // Pre-run hook check (runs before creating worktree or burning LLM tokens).
    if let Some(hook_cmd) = schedule
        .pre_run_hook
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        match run_cancellable_shell(&base_cwd, hook_cmd, PRE_HOOK_TIMEOUT_SECS, &mut cancel_rx).await
        {
            Ok((0, _, _, _)) => {}
            Ok((code, stdout, stderr, elapsed)) => {
                let detail = if !stderr.trim().is_empty() {
                    stderr.trim()
                } else {
                    stdout.trim()
                };
                let summary = if detail.is_empty() {
                    format!("Pre-run hook exited with code {code} (skipped)")
                } else {
                    format!(
                        "Pre-run hook exited with code {code} (skipped): {}",
                        truncate_chars(detail, 500)
                    )
                };
                return ScheduleExecOutcome {
                    status: "skipped_precheck".to_string(),
                    output_summary: summary,
                    duration_ms: elapsed,
                    session_id: None,
                    persist_target_session_id: None,
                };
            }
            Err((status, msg, elapsed)) => {
                return ScheduleExecOutcome {
                    status,
                    output_summary: format!("Pre-run hook: {msg}"),
                    duration_ms: elapsed,
                    session_id: None,
                    persist_target_session_id: None,
                };
            }
        }
    }

    let prepared_wt = maybe_prepare_worktree(&base_cwd, run_id, schedule.use_worktree);
    let exec_cwd = prepared_wt
        .as_ref()
        .map(|wt| wt.worktree_path.display().to_string())
        .unwrap_or_else(|| base_cwd.clone());

    let mut outcome = if matches!(
        schedule.execution_mode.to_ascii_lowercase().as_str(),
        "shell" | "command" | "script"
    ) {
        match run_cancellable_shell(
            &exec_cwd,
            &schedule.prompt_or_command,
            SHELL_SCHEDULE_TIMEOUT_SECS,
            &mut cancel_rx,
        )
        .await
        {
            Ok((0, stdout, _, elapsed)) => {
                let summary = if stdout.trim().is_empty() {
                    format!("Shell command succeeded (exit 0) in {exec_cwd}")
                } else {
                    truncate_chars(&stdout, SUMMARY_MAX_CHARS)
                };
                ScheduleExecOutcome {
                    status: "succeeded".to_string(),
                    output_summary: summary,
                    duration_ms: elapsed,
                    session_id: None,
                    persist_target_session_id: None,
                }
            }
            Ok((code, stdout, stderr, elapsed)) => {
                let err_text = if stderr.trim().is_empty() {
                    stdout.trim()
                } else {
                    stderr.trim()
                };
                let summary = if err_text.is_empty() {
                    format!("Shell command exited with code {code}")
                } else {
                    format!("Exit {code}: {}", truncate_chars(err_text, 1500))
                };
                ScheduleExecOutcome {
                    status: "failed".to_string(),
                    output_summary: summary,
                    duration_ms: elapsed,
                    session_id: None,
                    persist_target_session_id: None,
                }
            }
            Err((status, msg, elapsed)) => ScheduleExecOutcome {
                status,
                output_summary: msg,
                duration_ms: elapsed,
                session_id: None,
                persist_target_session_id: None,
            },
        }
    } else {
        execute_agent_schedule_turn(
            registry,
            local_store,
            schedule,
            &exec_cwd,
            started_at,
            &mut cancel_rx,
        )
        .await
    };

    if let Some(wt) = prepared_wt {
        cleanup_worktree_after_run(wt, &mut outcome.output_summary);
    }

    outcome
}

fn finalize_agent_output(
    local_store: &LocalWorkspaceStore,
    schedule: &LocalScheduleRecord,
    cwd: &str,
    prompt: &str,
    full_output: &str,
    started_at: i64,
) -> ScheduleExecOutcome {
    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
    if schedule.silent_when_idle && is_idle_marker(full_output) {
        return ScheduleExecOutcome {
            status: "skipped_idle".to_string(),
            output_summary: "No action needed (silent idle skip)".to_string(),
            duration_ms: elapsed,
            session_id: None,
            persist_target_session_id: None,
        };
    }
    let (session_id, persist_target_session_id) =
        persist_agent_session(local_store, schedule, cwd, prompt, full_output);
    ScheduleExecOutcome {
        status: "succeeded".to_string(),
        output_summary: truncate_chars(full_output, SUMMARY_MAX_CHARS),
        duration_ms: elapsed,
        session_id,
        persist_target_session_id,
    }
}

fn normalize_schedule_permission_mode(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim).unwrap_or("plan") {
        "acceptEdits" => "acceptEdits",
        "default" => "default",
        "auto" => "auto",
        "bypassPermissions" | "full" | "full-access" => "bypassPermissions",
        _ => "plan",
    }
}

fn collect_cli_schedule_output(canonical: &str, stdout_raw: &str) -> String {
    let mut collected = String::new();
    let mut last_result_text: Option<String> = None;
    let mut saw_partial_delta = false;

    for line in stdout_raw.lines() {
        let (events, meta) = parse_cli_output_line(canonical, line);
        if let Some(rt) = meta
            .result_text
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            last_result_text = Some(rt);
        }
        for ev in events {
            match ev {
                CliStreamEvent::Delta { delta } => {
                    if !delta.is_empty() {
                        saw_partial_delta = true;
                        collected.push_str(&delta);
                    }
                }
                CliStreamEvent::Done { final_text, .. }
                    if !saw_partial_delta && collected.is_empty() && !final_text.trim().is_empty() =>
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

    if !collected.trim().is_empty() {
        collected.trim().to_string()
    } else if let Some(rt) = last_result_text {
        rt
    } else if !stdout_raw.trim().is_empty() {
        stdout_raw.trim().to_string()
    } else {
        String::new()
    }
}

async fn execute_agent_schedule_turn(
    registry: &SessionRegistry,
    local_store: &LocalWorkspaceStore,
    schedule: &LocalScheduleRecord,
    cwd: &str,
    started_at: i64,
    cancel_rx: &mut oneshot::Receiver<()>,
) -> ScheduleExecOutcome {
    let prompt = if schedule.prompt_or_command.trim().is_empty() {
        schedule.name.clone()
    } else {
        schedule.prompt_or_command.clone()
    };

    let system_prompt = if schedule.silent_when_idle {
        Some("If there are no new items, changes, or actions required, reply with exactly NO_ACTION.".to_string())
    } else {
        None
    };

    let credential_mode = match schedule
        .credential_mode
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("bridge") => CliCredentialMode::Bridge,
        _ => CliCredentialMode::Native,
    };

    let mut effective_model = schedule
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let (base_url, api_key) = if credential_mode == CliCredentialMode::Bridge {
        if effective_model.is_none() {
            effective_model = resolve_bridge_active_model(Some(DEFAULT_LOCAL_BRIDGE_URL)).await;
        }
        (
            Some(DEFAULT_LOCAL_BRIDGE_URL.to_string()),
            Some("mateone-local-bridge".to_string()),
        )
    } else {
        (None, None)
    };

    let permission_mode = normalize_schedule_permission_mode(schedule.permission_mode.as_deref());

    let raw_kind = schedule.agent_kind.trim().to_ascii_lowercase();
    let use_cli_probe = !matches!(raw_kind.as_str(), "" | "native" | "local" | "bridge");

    if use_cli_probe {
        let canonical = normalize_harness_kind(&schedule.agent_kind);
        let cli_req = CliTurnStreamRequest {
            harness_kind: canonical.to_string(),
            cwd: cwd.to_string(),
            prompt: prompt.clone(),
            session_id: None,
            interactive_permissions: Some(false),
            model: effective_model.clone(),
            permission_mode: Some(permission_mode.to_string()),
            resume_session_id: None,
            credential_mode,
            base_url: base_url.clone(),
            api_key: api_key.clone(),
            binary_path: None,
            reasoning_effort: schedule.reasoning_effort.clone().filter(|s| !s.trim().is_empty()),
            system_prompt: system_prompt.clone(),
            images: Vec::new(),
        };
        let mut spec = build_cli_command_spec(&cli_req);
        let candidates = resolve_cli_binary_candidates(canonical, &spec.binary);
        if let Some(resolved_bin) = find_binary_candidates(&candidates) {
            let mut env_map = build_cli_env_for_request(
                canonical,
                credential_mode,
                base_url.as_deref(),
                api_key.as_deref(),
                effective_model.as_deref(),
                &std::env::vars().collect(),
            );
            if matches!(canonical, "claude-code" | "codex") {
                if let Some(target) = mcp_inject::probe_local_mcp_gateway().await {
                    mcp_inject::apply_cli_mcp_injection(
                        canonical,
                        &mut spec.args,
                        &mut env_map,
                        &target,
                    );
                }
            }
            let mut cmd = Command::new(&resolved_bin);
            cmd.args(&spec.args)
                .current_dir(cwd)
                .env_clear()
                .envs(env_map)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .kill_on_drop(true);

            let child = match cmd.spawn() {
                Ok(c) => c,
                Err(err) => {
                    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
                    return ScheduleExecOutcome {
                        status: "failed".to_string(),
                        output_summary: format!("Failed to launch CLI '{}': {err}", spec.binary),
                        duration_ms: elapsed,
                        session_id: None,
                        persist_target_session_id: None,
                    };
                }
            };

            let wait_fut = child.wait_with_output();
            tokio::pin!(wait_fut);

            let out = tokio::select! {
                res = &mut wait_fut => res,
                _ = tokio::time::sleep(Duration::from_secs(CLI_SCHEDULE_TIMEOUT_SECS)) => {
                    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
                    return ScheduleExecOutcome {
                        status: "failed".to_string(),
                        output_summary: format!("CLI '{}' timed out after {CLI_SCHEDULE_TIMEOUT_SECS}s", spec.binary),
                        duration_ms: elapsed,
                        session_id: None,
                        persist_target_session_id: None,
                    };
                }
                _ = &mut *cancel_rx => {
                    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
                    return ScheduleExecOutcome {
                        status: "aborted".to_string(),
                        output_summary: "Aborted by user".to_string(),
                        duration_ms: elapsed,
                        session_id: None,
                        persist_target_session_id: None,
                    };
                }
            };

            match out {
                Ok(out) => {
                    let stdout_raw = String::from_utf8_lossy(&out.stdout);
                    let stderr_raw = String::from_utf8_lossy(&out.stderr);
                    let full_output = collect_cli_schedule_output(canonical, &stdout_raw);

                    if out.status.success() {
                        let final_text = if full_output.is_empty() {
                            format!("CLI {canonical} completed in {cwd}")
                        } else {
                            full_output
                        };
                        return finalize_agent_output(
                            local_store,
                            schedule,
                            cwd,
                            &prompt,
                            &final_text,
                            started_at,
                        );
                    }
                    let err_detail = if !stderr_raw.trim().is_empty() {
                        stderr_raw.trim()
                    } else if !full_output.is_empty() {
                        full_output.as_str()
                    } else {
                        "CLI exited with non-zero status"
                    };
                    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
                    return ScheduleExecOutcome {
                        status: "failed".to_string(),
                        output_summary: format!(
                            "CLI {canonical} exit {}: {}",
                            out.status.code().unwrap_or(1),
                            truncate_chars(err_detail, 1500)
                        ),
                        duration_ms: elapsed,
                        session_id: None,
                        persist_target_session_id: None,
                    };
                }
                Err(err) => {
                    let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
                    return ScheduleExecOutcome {
                        status: "failed".to_string(),
                        output_summary: format!("Failed to read CLI '{}' output: {err}", spec.binary),
                        duration_ms: elapsed,
                        session_id: None,
                        persist_target_session_id: None,
                    };
                }
            }
        } else if credential_mode != CliCredentialMode::Bridge {
            let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
            return ScheduleExecOutcome {
                status: "failed".to_string(),
                output_summary: format!(
                    "CLI binary '{}' not found on PATH (tried: {})",
                    spec.binary,
                    candidates.join(", ")
                ),
                duration_ms: elapsed,
                session_id: None,
                persist_target_session_id: None,
            };
        }
    }

    if raw_kind == "bridge" || credential_mode == CliCredentialMode::Bridge {
        if let Some(reply) = call_local_bridge_completion(
            &prompt,
            effective_model.as_deref(),
            system_prompt.as_deref(),
            cancel_rx,
        )
        .await
        {
            return finalize_agent_output(
                local_store,
                schedule,
                cwd,
                &prompt,
                &reply,
                started_at,
            );
        }
        if cancel_rx.try_recv().is_ok() {
            let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
            return ScheduleExecOutcome {
                status: "aborted".to_string(),
                output_summary: "Aborted by user".to_string(),
                duration_ms: elapsed,
                session_id: None,
                persist_target_session_id: None,
            };
        }
        let elapsed = (Utc::now().timestamp_millis() - started_at).max(1) as u64;
        return ScheduleExecOutcome {
            status: "failed".to_string(),
            output_summary: "Local LLM bridge completion failed".to_string(),
            duration_ms: elapsed,
            session_id: None,
            persist_target_session_id: None,
        };
    }

    let harness = parse_harness_kind(&schedule.agent_kind);
    let temp_id = format!("sched_sess_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    let _snap = registry.create_session(Some(temp_id.clone()), harness, cwd.to_string(), Some(16));
    let events = registry
        .execute_turn(
            &temp_id,
            &TurnRequest {
                prompt: prompt.clone(),
                model: effective_model,
                system_prompt,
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
    finalize_agent_output(local_store, schedule, cwd, &prompt, &final_text, started_at)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_autonomous_permission_modes() {
        assert_eq!(normalize_schedule_permission_mode(Some("auto")), "auto");
        assert_eq!(
            normalize_schedule_permission_mode(Some("bypassPermissions")),
            "bypassPermissions"
        );
        assert_eq!(
            normalize_schedule_permission_mode(Some("full")),
            "bypassPermissions"
        );
        assert_eq!(
            normalize_schedule_permission_mode(Some("full-access")),
            "bypassPermissions"
        );
        assert_eq!(
            normalize_schedule_permission_mode(Some("acceptEdits")),
            "acceptEdits"
        );
        assert_eq!(normalize_schedule_permission_mode(Some("default")), "default");
        assert_eq!(normalize_schedule_permission_mode(Some("unknown")), "plan");
        assert_eq!(normalize_schedule_permission_mode(None), "plan");
    }

    #[test]
    fn extracts_result_text_from_claude_result_event_without_deltas() {
        let stdout = r#"{"type":"result","subtype":"success","result":"Schedule check passed: 0 errors"}"#;
        assert_eq!(
            collect_cli_schedule_output("claude-code", stdout),
            "Schedule check passed: 0 errors"
        );
    }
}
