mod command;
mod images;
pub mod mcp_inject;
mod parser;
mod peers;
mod probe;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_sys_prompt;
#[cfg(test)]
mod tests_tool_payload;
mod types;

use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Instant;

use axum::response::sse::Event;
use futures::stream::Stream;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use crate::change_set::{capture_workspace_pre_turn_snapshot, ChangeSetTracker};
use crate::turn_guard::{
    format_tool_loop_error, format_turn_stall_error, ToolLoopDetector, TurnGuardConfig,
};

pub(crate) use command::{classify_cli_error, format_empty_cli_output_error};
pub use command::{
    build_cli_command_spec, build_cli_command_spec_with_images, build_cli_env,
    build_cli_env_for_request, codex_custom_provider_config_args, normalize_harness_kind,
    normalize_openai_v1_base_url,
};
pub use images::{
    append_image_path_hints, load_image_base64, prepare_cli_prompt_and_images, PreparedCliImages,
    ResolvedCliImage,
};
pub use parser::{parse_cli_output_line, ParsedLineMeta};
pub(crate) use parser::{
    preview_json, to_sse_event, TOOL_INPUT_PREVIEW_MAX_CHARS, TOOL_OUTPUT_PREVIEW_MAX_CHARS,
};
pub(crate) use probe::{find_binary_candidates, probe_cli_configured_model};
pub use probe::{
    inspect_local_cli_harnesses, inspect_local_cli_harnesses_with_refresh,
    warm_local_cli_harness_cache,
};
pub use types::{
    ActiveCliTurns, ActiveTurnMeta, CliCapabilities, CliCommandSpec, CliCredentialMode,
    CliImageAttachment, CliPeerDescriptor, CliStreamEvent, CliTurnStreamRequest,
};

const PURE_CHAT_SYSTEM_DIRECTIVE: &str = "Pure-chat mode (no workspace folder bound): answer directly, concisely, and accurately. Do NOT scan, explore, or search filesystem/git directories or launch codebase exploration subagents. Write prose, outlines, reports, and SOPs directly as normal Markdown in your reply (do NOT wrap the whole document in a ```markdown code fence). Put code snippets and single-file HTML prototypes in fenced code blocks instead of writing files to disk, unless the user explicitly asks to save or edit local files.";

pub(crate) fn select_bridge_model_from_discovery(val: &serde_json::Value) -> Option<String> {
    let models = val.get("models")?.as_array()?;
    let candidates: Vec<(String, bool)> = models
        .iter()
        .filter_map(|m| {
            let id = m.get("id")?.as_str()?.trim();
            if id.is_empty() || id.to_ascii_lowercase().contains("embed") {
                return None;
            }
            let is_magpie = m
                .get("runtime")
                .and_then(serde_json::Value::as_str)
                .is_some_and(|r| r.eq_ignore_ascii_case("magpie"));
            Some((id.to_string(), is_magpie))
        })
        .collect();
    if candidates.is_empty() {
        return None;
    }
    let magpie: Vec<&String> = candidates
        .iter()
        .filter_map(|(id, is_m)| is_m.then_some(id))
        .collect();
    if !magpie.is_empty() {
        return magpie
            .iter()
            .find(|id| {
                let lower = id.to_ascii_lowercase();
                lower.contains("sol")
                    || lower.contains("sonnet")
                    || lower.contains("flash")
                    || lower.contains("mini")
                    || lower.contains("terra")
            })
            .copied()
            .or_else(|| magpie.first().copied())
            .cloned();
    }
    candidates
        .iter()
        .map(|(id, _)| id)
        .find(|id| {
            let lower = id.to_ascii_lowercase();
            lower.contains("gemma") || lower.contains("qwen") || lower.contains("llama")
        })
        .or_else(|| candidates.first().map(|(id, _)| id))
        .cloned()
}

pub(crate) async fn resolve_bridge_active_model(base_url: Option<&str>) -> Option<String> {
    let base = base_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("http://127.0.0.1:8081")
        .trim_end_matches('/');
    let root = base.strip_suffix("/v1").unwrap_or(base);
    let url = format!("{root}/v1/discovery/local");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(400))
        .build()
        .ok()?;
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<serde_json::Value>().await.ok()?;
    select_bridge_model_from_discovery(&val)
}

pub(crate) fn is_pure_chat_cwd(cwd: &str) -> bool {
    let trimmed = cwd.trim();
    trimmed.is_empty() || trimmed == "."
}

pub(crate) fn resolve_pure_chat_sandbox_dir() -> PathBuf {
    probe::home_dir()
        .map(|h| h.join(".mateone").join("pure-chat-sandbox"))
        .unwrap_or_else(|| std::env::temp_dir().join("mateone-pure-chat-sandbox"))
}

pub(crate) fn enrich_pure_chat_request(
    req: &CliTurnStreamRequest,
    is_pure_chat: bool,
) -> CliTurnStreamRequest {
    let mut effective = req.clone();
    if !is_pure_chat {
        return effective;
    }
    let has_resume = effective
        .resume_session_id
        .as_deref()
        .map(str::trim)
        .is_some_and(|s| !s.is_empty());
    if has_resume {
        return effective;
    }
    let existing = effective.system_prompt.as_deref().unwrap_or("").trim();
    if !existing.contains("Pure-chat mode (no workspace folder bound)") {
        effective.system_prompt = Some(if existing.is_empty() {
            PURE_CHAT_SYSTEM_DIRECTIVE.to_string()
        } else {
            format!("{PURE_CHAT_SYSTEM_DIRECTIVE}\n\n{existing}")
        });
    }
    effective
}

pub fn spawn_cli_turn_stream(
    req: CliTurnStreamRequest,
    active_turns: Arc<ActiveCliTurns>,
    change_sets: Arc<ChangeSetTracker>,
) -> impl Stream<Item = Result<Event, Infallible>> + Send {
    let (tx, rx) = mpsc::channel::<Result<Event, Infallible>>(64);

    tokio::spawn(async move {
        let canonical = normalize_harness_kind(&req.harness_kind).to_string();
        let turn_id = format!("clit_{}", &Uuid::new_v4().simple().to_string()[..12]);
        let started = Instant::now();

        let is_pure_chat = is_pure_chat_cwd(&req.cwd);
        let cwd_path = if is_pure_chat {
            let sandbox = resolve_pure_chat_sandbox_dir();
            let _ = tokio::fs::create_dir_all(&sandbox).await;
            sandbox
        } else {
            PathBuf::from(req.cwd.trim())
        };
        let canonical_cwd = match tokio::fs::canonicalize(&cwd_path).await {
            Ok(p) if p.is_dir() => p,
            _ => {
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: format!("Invalid workspace directory: {}", req.cwd.trim()),
                        exit_code: 1,
                        stderr: String::new(),
                    }))
                    .await;
                return;
            }
        };

        let effective_req = enrich_pure_chat_request(&req, is_pure_chat);
        let pre_snapshot = if is_pure_chat {
            None
        } else {
            let cwd_for_pre = canonical_cwd.clone();
            tokio::task::spawn_blocking(move || capture_workspace_pre_turn_snapshot(&cwd_for_pre))
                .await
                .ok()
                .flatten()
        };

        if let Some(sid) = req.session_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if active_turns.is_session_closed(sid) {
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: "task_closed: This session has been closed.".to_string(),
                        exit_code: 403,
                        stderr: String::new(),
                    }))
                    .await;
                return;
            }
        }

        let mut cancel_rx = active_turns.register_for_session(&turn_id, req.session_id.as_deref());

        run_cli_turn_inner(
            &effective_req,
            &canonical,
            &canonical_cwd,
            &turn_id,
            &active_turns,
            &mut cancel_rx,
            &tx,
            started,
        )
        .await;

        if !tx.is_closed() {
            if let Some(pre) = pre_snapshot {
                let sid = req
                    .session_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&turn_id)
                    .to_string();
                let tid = turn_id.clone();
                let tracker = Arc::clone(&change_sets);
                if let Ok(Some(cs)) = tokio::task::spawn_blocking(move || {
                    tracker.finalize_workspace_turn_change_set(&sid, &tid, &pre)
                })
                .await
                {
                    let _ = tx
                        .send(to_sse_event(&CliStreamEvent::TurnChangeSet {
                            turn_id: cs.turn_id,
                            session_id: cs.session_id,
                            worktree_branch: cs.worktree_branch,
                            files_count: cs.files.len(),
                            total_added: cs.total_added,
                            total_removed: cs.total_removed,
                            files: cs.files,
                        }))
                        .await;
                }
            }
        }
    });

    ReceiverStream::new(rx)
}

pub(crate) fn is_claude_auto_mode_unsupported(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    let perm_flag_err = lower.contains("permission-mode")
        && (lower.contains("invalid")
            || lower.contains("unknown")
            || lower.contains("unsupported")
            || lower.contains("not a valid"));
    let auto_mode_err = lower.contains("auto mode")
        && (lower.contains("not available")
            || lower.contains("not supported")
            || lower.contains("unavailable")
            || lower.contains("requires"));
    perm_flag_err || auto_mode_err
}

pub(crate) fn resolve_cli_binary_candidates<'a>(
    canonical: &str,
    default_bin: &'a str,
) -> Vec<&'a str> {
    match canonical {
        "qoder" => vec!["qodercli", "qoderclicn", "qoder"],
        "deepseek-harness" => vec!["dsh", "deepseek-harness"],
        "codebuddy" => vec!["codebuddy", "codebuddy-code", "cbc"],
        "workbuddy" => vec!["workbuddy", "workbuddy-cli", "workbuddy-acp"],
        "taiyi" => vec!["taiyi"],
        "github-copilot" => vec!["copilot", "github-copilot-cli"],
        _ => vec![default_bin],
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_cli_turn_inner(
    req: &CliTurnStreamRequest,
    canonical: &str,
    canonical_cwd: &Path,
    turn_id: &str,
    active_turns: &Arc<ActiveCliTurns>,
    cancel_rx: &mut oneshot::Receiver<()>,
    tx: &mpsc::Sender<Result<Event, Infallible>>,
    started: Instant,
) {
    let mut active_req = req.clone();
    let mut allow_auto_fallback = true;
    loop {
        if canonical == "codex" {
            let outcome = crate::codex_app_server::run_codex_app_server_turn(
                &active_req,
                canonical_cwd,
                turn_id,
                active_turns,
                cancel_rx,
                tx,
                started,
            )
            .await;
            match outcome {
                crate::codex_app_server::CodexRunOutcome::Finished => return,
                crate::codex_app_server::CodexRunOutcome::FallbackToExec(reason) => {
                    let _ = tx
                        .send(to_sse_event(&CliStreamEvent::Status {
                            stage: "fallback_exec".to_string(),
                            message: "Codex 常驻服务不可用，已切换标准模式继续…".to_string(),
                            detail: Some(reason),
                        }))
                        .await;
                }
            }
        }

        if let Some(acp_profile) = crate::acp_client::acp_profile_for_harness(canonical) {
            let outcome = crate::acp_client::run_acp_turn(
                acp_profile,
                &active_req,
                canonical_cwd,
                turn_id,
                active_turns,
                cancel_rx,
                tx,
                started,
            )
            .await;
            if matches!(outcome, crate::acp_client::AcpRunOutcome::Finished) {
                return;
            }
        }

        let prepared = prepare_cli_prompt_and_images(&active_req.prompt, &active_req.images);
        let mut spec = build_cli_command_spec_with_images(
            &active_req,
            &prepared.clean_prompt,
            &prepared.images,
        );
        let req = &active_req;
    let resolved_bin = req
        .binary_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            let candidates = resolve_cli_binary_candidates(canonical, &spec.binary);
            find_binary_candidates(&candidates).unwrap_or_else(|| spec.binary.clone())
        });
    let base_env: BTreeMap<String, String> = std::env::vars().collect();
    let mut child_env = build_cli_env_for_request(
        canonical,
        req.credential_mode,
        req.base_url.as_deref(),
        req.api_key.as_deref(),
        req.model.as_deref(),
        &base_env,
    );
    if matches!(canonical, "claude-code" | "codex") {
        if let Some(target) = mcp_inject::probe_local_mcp_gateway().await {
            mcp_inject::apply_cli_mcp_injection(
                canonical,
                &mut spec.args,
                &mut child_env,
                &target,
            );
        }
    }

    let mut cmd = Command::new(&resolved_bin);
    cmd.args(&spec.args)
        .current_dir(canonical_cwd)
        .env_clear()
        .envs(child_env)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            active_turns.remove(turn_id);
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: format!(
                        "Failed to launch CLI '{}' ({}). Ensure it is installed and on PATH.",
                        resolved_bin, err
                    ),
                    exit_code: 127,
                    stderr: err.to_string(),
                }))
                .await;
            return;
        }
    };

    let pid = child.id().unwrap_or(0);
    let cwd_str = canonical_cwd.to_string_lossy().into_owned();
    active_turns.update_turn_meta(turn_id, canonical, &cwd_str, pid);
    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Start {
            turn_id: turn_id.to_string(),
            harness: canonical.to_string(),
            binary: spec.binary.clone(),
            cwd: cwd_str,
            pid,
        }))
        .await;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let stderr_handle = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(se) = stderr {
            let mut reader = BufReader::new(se).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if collected.len() < 16 * 1024 {
                    collected.push_str(&line);
                    collected.push('\n');
                }
            }
        }
        collected
    });

    let mut accumulated_text = String::new();
    let mut saw_partial_delta = false;
    let mut external_session_id: Option<String> = None;
    let mut result_text: Option<String> = None;
    let mut input_tokens = 0u64;
    let mut output_tokens = 0u64;
    let mut resolved_model: Option<String> = None;
    let mut cancelled = false;
    let mut guard_error: Option<String> = None;

    let guard_cfg = TurnGuardConfig::from_env();
    let mut stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
    let mut loop_detector = ToolLoopDetector::new(guard_cfg.max_identical_tool_calls);

    if let Some(so) = stdout {
        let mut lines = BufReader::new(so).lines();
        loop {
            tokio::select! {
                _ = &mut *cancel_rx => {
                    cancelled = true;
                    kill_child_process_tree(&mut child);
                    break;
                }
                _ = tx.closed() => {
                    cancelled = true;
                    kill_child_process_tree(&mut child);
                    break;
                }
                _ = tokio::time::sleep_until(stall_deadline) => {
                    guard_error = Some(format_turn_stall_error(
                        canonical,
                        guard_cfg.stall_timeout.as_secs(),
                    ));
                    kill_child_process_tree(&mut child);
                    break;
                }
                line_res = lines.next_line() => {
                    match line_res {
                        Ok(Some(line)) => {
                            if !line.trim().is_empty() {
                                stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
                            }
                            let (events, meta) = parse_cli_output_line(canonical, &line);
                            if meta.is_partial_stream_delta {
                                saw_partial_delta = true;
                            }
                            if let Some(sid) = meta.external_session_id {
                                external_session_id = Some(sid);
                            }
                            if let Some(rt) = meta.result_text {
                                result_text = Some(rt);
                            }
                            if let Some(m) = meta.model {
                                resolved_model = Some(m);
                            }
                            let prev_in = input_tokens;
                            let prev_out = output_tokens;
                            if let Some(it) = meta.input_tokens {
                                input_tokens = it;
                            }
                            if let Some(ot) = meta.output_tokens {
                                output_tokens = ot;
                            }
                            if input_tokens != prev_in || output_tokens != prev_out {
                                let _ = tx
                                    .send(to_sse_event(&CliStreamEvent::UsageUpdate {
                                        input_tokens,
                                        output_tokens,
                                    }))
                                    .await;
                            }
                            for ev in events {
                                if !meta.is_partial_stream_delta
                                    && saw_partial_delta
                                    && matches!(
                                        ev,
                                        CliStreamEvent::Delta { .. }
                                            | CliStreamEvent::Thinking { .. }
                                    )
                                {
                                    continue;
                                }
                                if let Some(tripped) = loop_detector.observe(&ev) {
                                    guard_error = Some(format_tool_loop_error(canonical, &tripped));
                                    kill_child_process_tree(&mut child);
                                    break;
                                }
                                if let CliStreamEvent::Delta { ref delta } = ev {
                                    accumulated_text.push_str(delta);
                                }
                                if tx.send(to_sse_event(&ev)).await.is_err() {
                                    kill_child_process_tree(&mut child);
                                    cancelled = true;
                                    break;
                                }
                            }
                            if cancelled || guard_error.is_some() {
                                break;
                            }
                        }
                        Ok(None) => break,
                        Err(_) => break,
                    }
                }
            }
        }
    }

    let status = child.wait().await;
    active_turns.remove(turn_id);
    let stderr_text = stderr_handle.await.unwrap_or_default();
    let duration_ms = started.elapsed().as_millis() as u64;
    let exit_code = status.as_ref().ok().and_then(|s| s.code()).unwrap_or(-1);

    if let Some(err_msg) = guard_error {
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: err_msg,
                exit_code,
                stderr: stderr_text,
            }))
            .await;
        return;
    }

    let final_text = if !accumulated_text.trim().is_empty() {
        accumulated_text
    } else {
        result_text.unwrap_or_default()
    };
    if input_tokens == 0 {
        input_tokens = (prepared.clean_prompt.len() / 4).max(1) as u64;
    }
    if output_tokens == 0 && !final_text.is_empty() {
        output_tokens = (final_text.len() / 4).max(1) as u64;
    }

    let resolved_model = if req.credential_mode == CliCredentialMode::Bridge {
        let stream_model = resolved_model.filter(|s| {
            !matches!(
                s.trim().to_ascii_lowercase().as_str(),
                "" | "__kimi_env_model__" | "auto" | "bridge-auto" | "default" | "kimi-for-coding"
            )
        });
        match stream_model {
            Some(m) => Some(m),
            None => resolve_bridge_active_model(req.base_url.as_deref()).await,
        }
    } else {
        resolved_model
            .filter(|s| {
                !matches!(
                    s.trim().to_ascii_lowercase().as_str(),
                    "" | "__kimi_env_model__" | "auto" | "bridge-auto" | "default"
                )
            })
            .or_else(|| {
                req.model
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| {
                        !matches!(
                            s.to_ascii_lowercase().as_str(),
                            "" | "__kimi_env_model__" | "auto" | "bridge-auto" | "default"
                        )
                    })
                    .map(ToString::to_string)
            })
            .or_else(|| probe::probe_cli_configured_model(canonical))
    };

    if cancelled {
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Done {
                turn_id: turn_id.to_string(),
                harness: canonical.to_string(),
                final_text: if final_text.is_empty() {
                    "[CLI turn cancelled]".to_string()
                } else {
                    final_text
                },
                external_session_id,
                input_tokens,
                output_tokens,
                resolved_model: resolved_model.clone(),
                duration_ms,
                exit_code,
            }))
            .await;
        return;
    }

    if !cancelled
        && allow_auto_fallback
        && canonical == "claude-code"
        && active_req.permission_mode.as_deref() == Some("auto")
        && final_text.trim().is_empty()
        && exit_code != 0
        && is_claude_auto_mode_unsupported(&stderr_text)
    {
        allow_auto_fallback = false;
        active_req.permission_mode = Some("acceptEdits".to_string());
        continue;
    }

    if !cancelled && final_text.trim().is_empty() {
        let msg = format_empty_cli_output_error(canonical, &stderr_text, exit_code);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: msg,
                exit_code,
                stderr: stderr_text,
            }))
            .await;
        return;
    }

    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Done {
            turn_id: turn_id.to_string(),
            harness: canonical.to_string(),
            final_text,
            external_session_id,
            input_tokens,
            output_tokens,
            resolved_model,
            duration_ms,
            exit_code,
        }))
        .await;
    break;
    }
}

fn kill_child_process_tree(child: &mut tokio::process::Child) {
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        let _ = std::process::Command::new("kill")
            .args(["-KILL", &format!("-{}", pid)])
            .status();
    }
    let _ = child.start_kill();
}
