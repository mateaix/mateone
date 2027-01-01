mod pool;
mod protocol;

use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use axum::response::sse::Event;
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot};

use crate::cli_adapter::{
    append_image_path_hints, build_cli_env_for_request, classify_cli_error,
    find_binary_candidates, format_empty_cli_output_error, load_image_base64,
    prepare_cli_prompt_and_images, to_sse_event, ActiveCliTurns, CliCredentialMode,
    CliStreamEvent, CliTurnStreamRequest,
};
use crate::permission_gate::{
    assess_permission_risk, build_permission_fingerprint, now_millis,
    should_prompt_interactively, PendingPermissionRequest, PermissionDecision, PromptDecision,
};
use crate::turn_guard::{
    format_tool_loop_error, format_turn_stall_error, ToolLoopDetector, TurnGuardConfig,
};

pub use pool::{
    acp_profile_for_harness, AcpPeerProfile, AcpPoolKey, AcpProcess, AcpProcessPool, RpcError,
};
pub use protocol::{extract_acp_current_model, translate_acp_session_update, AcpTurnTrackState};

use protocol::{
    extract_acp_content_preview, extract_acp_permission_options,
    find_model_config_action, resolve_acp_mode_action, select_acp_option_for_decision,
    ModelConfigAction, ResolvedModeAction,
};

pub enum AcpRunOutcome {
    Finished,
    FallbackToExec(String),
}

pub(crate) fn is_placeholder_model_id(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.is_empty()
        || matches!(
            lower.as_str(),
            "__kimi_env_model__" | "auto" | "bridge-auto" | "default" | "kimi-for-coding"
        )
}

pub(crate) fn extract_acp_error_text(err: &Value) -> String {
    let base = err
        .get("message")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ACP prompt error");
    let detail = err.get("data").and_then(|d| {
        if let Some(s) = d.as_str() {
            let t = s.trim();
            (!t.is_empty()).then(|| t.to_string())
        } else {
            for key in ["details", "message", "error"] {
                if let Some(s) = d.get(key).and_then(Value::as_str) {
                    let t = s.trim();
                    if !t.is_empty() {
                        return Some(t.to_string());
                    }
                }
            }
            None
        }
    });
    match detail {
        Some(d) if !base.to_lowercase().contains(&d.to_lowercase()) => format!("{base} ({d})"),
        _ => base.to_string(),
    }
}

fn clean_non_placeholder_model(opt: Option<String>) -> Option<String> {
    opt.map(|s| s.trim().to_string())
        .filter(|s| !is_placeholder_model_id(s))
}

pub(crate) fn prepend_acp_system_prompt(
    system_prompt: Option<&str>,
    prompt_text: String,
    is_fresh_session: bool,
) -> String {
    if !is_fresh_session {
        return prompt_text;
    }
    match system_prompt.map(str::trim).filter(|s| !s.is_empty()) {
        Some(sp) => format!("{sp}\n\n---\n\n{prompt_text}"),
        None => prompt_text,
    }
}

pub(crate) fn build_acp_http_mcp_server(url: &str, bearer_token: Option<&str>) -> Value {
    let headers = match (
        crate::cli_adapter::mcp_inject::is_loopback_http_url(url),
        bearer_token.map(str::trim).filter(|s| !s.is_empty()),
    ) {
        (true, Some(tok)) => json!([{ "name": "Authorization", "value": format!("Bearer {tok}") }]),
        _ => json!([]),
    };
    json!({ "type": "http", "name": "mateone", "url": url, "headers": headers })
}

async fn resolve_local_mcp_servers_for_acp(supports_http_mcp: bool) -> Vec<Value> {
    if !supports_http_mcp {
        return crate::cli_adapter::mcp_inject::load_external_stdio_mcps_for_acp();
    }
    let Some(target) = crate::cli_adapter::mcp_inject::probe_local_mcp_gateway().await else {
        return Vec::new();
    };
    vec![build_acp_http_mcp_server(
        &target.url,
        target.bearer_token.as_deref(),
    )]
}

async fn open_acp_session(
    proc: &mut AcpProcess,
    cwd_str: &str,
    perm: &str,
    resume: Option<&str>,
) -> (Result<Value, RpcError>, bool) {
    let mcp_servers = resolve_local_mcp_servers_for_acp(proc.supports_http_mcp).await;
    if let Some(sid) = resume {
        let mut methods: Vec<&str> = Vec::new();
        if proc.supports_load_session {
            methods.push("session/load");
        }
        if proc.supports_resume_session {
            methods.push("session/resume");
        }
        if methods.is_empty() {
            methods.push("session/resume");
        }
        let mut resolved: Option<Result<Value, RpcError>> = None;
        for m in methods {
            match proc
                .send_rpc_and_wait(
                    m,
                    json!({
                        "sessionId": sid,
                        "cwd": cwd_str,
                        "mcpServers": mcp_servers
                    }),
                    perm,
                )
                .await
            {
                Ok(v) => return (Ok(v), true),
                Err(e) if e.is_auth_required() => {
                    resolved = Some(Err(e));
                    break;
                }
                Err(_) if !mcp_servers.is_empty() => {
                    // Preserve session history if peer rejects HTTP MCP descriptors on load/resume.
                    let retry = json!({ "sessionId": sid, "cwd": cwd_str, "mcpServers": [] });
                    match proc.send_rpc_and_wait(m, retry, perm).await {
                        Ok(v) => return (Ok(v), true),
                        Err(e2) if e2.is_auth_required() => {
                            resolved = Some(Err(e2));
                            break;
                        }
                        Err(_) => continue,
                    }
                }
                Err(_) => continue,
            }
        }
        if let Some(res) = resolved {
            return (res, false);
        }
    }
    (
        start_acp_new_session_with_retry(proc, cwd_str, perm, &mcp_servers).await,
        false,
    )
}

async fn start_acp_new_session_with_retry(
    proc: &mut AcpProcess,
    cwd_str: &str,
    perm: &str,
    mcp_servers: &[Value],
) -> Result<Value, RpcError> {
    let params = json!({
        "cwd": cwd_str,
        "mcpServers": mcp_servers
    });
    match proc.send_rpc_and_wait("session/new", params.clone(), perm).await {
        Ok(v) => Ok(v),
        Err(e) if !e.is_auth_required() && !mcp_servers.is_empty() => {
            // Fallback gracefully if an ACP peer rejects HTTP MCP server descriptors.
            proc.send_rpc_and_wait(
                "session/new",
                json!({
                    "cwd": cwd_str,
                    "mcpServers": []
                }),
                perm,
            )
            .await
        }
        Err(e) if e.code == Some(-32603) => {
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            proc.send_rpc_and_wait("session/new", params, perm).await
        }
        Err(e) => Err(e),
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn run_acp_turn(
    profile: AcpPeerProfile,
    req: &CliTurnStreamRequest,
    canonical_cwd: &Path,
    turn_id: &str,
    active_turns: &Arc<ActiveCliTurns>,
    cancel_rx: &mut oneshot::Receiver<()>,
    tx: &mpsc::Sender<Result<Event, Infallible>>,
    started: Instant,
) -> AcpRunOutcome {
    let resolved_bin = req
        .binary_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            find_binary_candidates(profile.binary_candidates)
                .unwrap_or_else(|| profile.binary_candidates[0].to_string())
        });

    let base_env: BTreeMap<String, String> = std::env::vars().collect();
    let child_env = build_cli_env_for_request(
        profile.canonical_kind,
        req.credential_mode,
        req.base_url.as_deref(),
        req.api_key.as_deref(),
        req.model.as_deref(),
        &base_env,
    );
    let pool_key = AcpPoolKey::from_req(profile.canonical_kind, canonical_cwd, &resolved_bin, req);

    let (mut proc, used_warm) = match active_turns.acp_pool.take_warm(&pool_key) {
        Some(p) => (p, true),
        None => match AcpProcess::spawn(profile, &resolved_bin, canonical_cwd, &child_env).await {
            Ok(p) => (p, false),
            Err(reason) => {
                let lower = reason.to_ascii_lowercase();
                if lower.contains("no such file or directory")
                    || lower.contains("not found")
                    || lower.contains("os error 2")
                {
                    active_turns.remove(turn_id);
                    let _ = tx
                        .send(to_sse_event(&CliStreamEvent::Error {
                            message: format!(
                                "Failed to launch CLI '{}' ({}). Ensure it is installed and on PATH.",
                                resolved_bin, reason
                            ),
                            exit_code: 127,
                            stderr: reason,
                        }))
                        .await;
                    return AcpRunOutcome::Finished;
                }
                return AcpRunOutcome::FallbackToExec(reason);
            }
        },
    };

    let perm = req
        .permission_mode
        .as_deref()
        .map(str::trim)
        .unwrap_or("default");
    let cwd_str = canonical_cwd.to_string_lossy().into_owned();
    let model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let resume = req
        .resume_session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let (mut session_res, mut resumed_existing) =
        open_acp_session(&mut proc, &cwd_str, perm, resume).await;

    // Auto-respawn once if a stale warm pooled ACP worker fails non-auth session open.
    if used_warm {
        if let Err(ref rpc_err) = session_res {
            if !rpc_err.is_auth_required() {
                proc.kill().await;
                if let Ok(fresh) =
                    AcpProcess::spawn(profile, &resolved_bin, canonical_cwd, &child_env).await
                {
                    proc = fresh;
                    let retry = open_acp_session(&mut proc, &cwd_str, perm, resume).await;
                    session_res = retry.0;
                    resumed_existing = retry.1;
                }
            }
        }
    }

    let session_val = match session_res {
        Ok(v) => v,
        Err(rpc_err) => {
            let stderr_text = proc.stderr_tail.lock().clone();
            proc.kill().await;
            if rpc_err.is_auth_required() {
                active_turns.remove(turn_id);
                let _ = tx
                    .send(to_sse_event(&CliStreamEvent::Error {
                        message: classify_cli_error(profile.canonical_kind, &rpc_err.message, 1),
                        exit_code: 1,
                        stderr: stderr_text,
                    }))
                    .await;
                return AcpRunOutcome::Finished;
            }
            return AcpRunOutcome::FallbackToExec(format!(
                "{} session start failed: {}",
                profile.binary_label, rpc_err.message
            ));
        }
    };

    let session_id = session_val
        .get("sessionId")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| resume.map(str::to_string));

    let Some(session_id) = session_id else {
        proc.kill().await;
        return AcpRunOutcome::FallbackToExec(format!(
            "{} session/new did not return sessionId",
            profile.binary_label
        ));
    };

    match resolve_acp_mode_action(&session_val, perm) {
        Some(ResolvedModeAction::SetConfigOption(val)) => {
            let _ = proc
                .send_rpc_and_wait(
                    "session/set_config_option",
                    json!({
                        "sessionId": session_id,
                        "configId": "mode",
                        "value": val
                    }),
                    perm,
                )
                .await;
        }
        Some(ResolvedModeAction::SetMode(mode_id)) => {
            let _ = proc
                .send_rpc_and_wait(
                    "session/set_mode",
                    json!({
                        "sessionId": session_id,
                        "modeId": mode_id
                    }),
                    perm,
                )
                .await;
        }
        None => {}
    }

    let mut resolved_model = extract_acp_current_model(&session_val);

    if req.credential_mode == CliCredentialMode::Native
        || profile.canonical_kind == "deepseek-harness"
    {
        if let Some(m) = model {
            match find_model_config_action(&session_val, m) {
                Some(ModelConfigAction::SetConfigOption(val)) => {
                    if proc
                        .send_rpc_and_wait(
                            "session/set_config_option",
                            json!({
                                "sessionId": session_id,
                                "configId": "model",
                                "value": val
                            }),
                            perm,
                        )
                        .await
                        .is_ok()
                    {
                        resolved_model = Some(val);
                    }
                }
                Some(ModelConfigAction::SetModel(model_id))
                    if proc
                        .send_rpc_and_wait(
                            "session/set_model",
                            json!({
                                "sessionId": session_id,
                                "modelId": model_id
                            }),
                            perm,
                        )
                        .await
                        .is_ok() =>
                {
                    resolved_model = Some(model_id);
                }
                Some(ModelConfigAction::SetModel(_)) => {}
                None => {}
            }
        }
    }

    active_turns.update_turn_meta(turn_id, profile.canonical_kind, &cwd_str, proc.pid);

    if tx
        .send(to_sse_event(&CliStreamEvent::Start {
            turn_id: turn_id.to_string(),
            harness: profile.canonical_kind.to_string(),
            binary: profile.binary_label.to_string(),
            cwd: cwd_str.clone(),
            pid: proc.pid,
        }))
        .await
        .is_err()
    {
        let _ = proc
            .write_json(&json!({
                "jsonrpc": "2.0",
                "method": "session/cancel",
                "params": { "sessionId": session_id }
            }))
            .await;
        proc.kill().await;
        active_turns.remove(turn_id);
        return AcpRunOutcome::Finished;
    }

    let prepared = prepare_cli_prompt_and_images(&req.prompt, &req.images);
    let mut acp_prompt_blocks: Vec<Value> = Vec::new();
    let mut fallback_images = Vec::new();
    for img in &prepared.images {
        if proc.supports_image_prompt {
            if let Some(b64) = load_image_base64(img) {
                acp_prompt_blocks.push(json!({
                    "type": "image",
                    "mimeType": img.mime_type,
                    "data": b64
                }));
                continue;
            }
        }
        fallback_images.push(img.clone());
    }
    let prompt_text = prepend_acp_system_prompt(
        req.system_prompt.as_deref(),
        append_image_path_hints(&prepared.clean_prompt, &fallback_images),
        !resumed_existing,
    );
    acp_prompt_blocks.insert(0, json!({ "type": "text", "text": prompt_text }));

    let prompt_req_id = proc.next_id;
    proc.next_id += 1;
    if let Err(err) = proc
        .write_json(&json!({
            "jsonrpc": "2.0",
            "id": prompt_req_id,
            "method": "session/prompt",
            "params": {
                "sessionId": session_id,
                "prompt": acp_prompt_blocks
            }
        }))
        .await
    {
        proc.kill().await;
        active_turns.remove(turn_id);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: err,
                exit_code: 1,
                stderr: String::new(),
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    let interactive_perms = req.interactive_permissions.unwrap_or(true);
    let perm_scope = req
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(turn_id);

    let mut track = AcpTurnTrackState {
        external_session_id: Some(session_id.clone()),
        ..Default::default()
    };
    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Status {
            stage: "session_bound".to_string(),
            message: "Session attached".to_string(),
            detail: Some(session_id.clone()),
        }))
        .await;
    let mut accumulated_text = String::new();
    let mut cancelled = false;
    let mut clean_finish = false;
    let mut turn_error: Option<String> = None;

    let guard_cfg = TurnGuardConfig::from_env();
    let mut stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
    let mut loop_detector = ToolLoopDetector::new(guard_cfg.max_identical_tool_calls);

    loop {
        tokio::select! {
            _ = &mut *cancel_rx => {
                cancelled = true;
                let _ = proc
                    .write_json(&json!({
                        "jsonrpc": "2.0",
                        "method": "session/cancel",
                        "params": { "sessionId": session_id }
                    }))
                    .await;
                break;
            }
            _ = tx.closed() => {
                cancelled = true;
                let _ = proc
                    .write_json(&json!({
                        "jsonrpc": "2.0",
                        "method": "session/cancel",
                        "params": { "sessionId": session_id }
                    }))
                    .await;
                break;
            }
            _ = tokio::time::sleep_until(stall_deadline) => {
                turn_error = Some(format_turn_stall_error(
                    profile.canonical_kind,
                    guard_cfg.stall_timeout.as_secs(),
                ));
                let _ = proc
                    .write_json(&json!({
                        "jsonrpc": "2.0",
                        "method": "session/cancel",
                        "params": { "sessionId": session_id }
                    }))
                    .await;
                break;
            }
            line_res = proc.stdout_lines.next_line() => {
                match line_res {
                    Ok(Some(line)) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;
                        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                            continue;
                        };

                        if val.get("id").and_then(Value::as_u64) == Some(prompt_req_id)
                            && val.get("method").is_none()
                        {
                            if let Some(err) = val.get("error") {
                                let msg = extract_acp_error_text(err);
                                turn_error = Some(classify_cli_error(profile.canonical_kind, &msg, 1));
                            } else {
                                if let Some(m) = val.pointer("/result/model").and_then(Value::as_str) {
                                    let trimmed = m.trim();
                                    if !trimmed.is_empty() {
                                        track.resolved_model = Some(trimmed.to_string());
                                    }
                                }
                                if let Some(u) = val.pointer("/result/usage") {
                                    if let Some(it) = u.get("inputTokens").and_then(Value::as_u64) {
                                        if it > 0 {
                                            track.input_tokens = it;
                                        }
                                    }
                                    if let Some(ot) = u.get("outputTokens").and_then(Value::as_u64) {
                                        if ot > 0 {
                                            track.output_tokens = ot;
                                        }
                                    }
                                }
                                clean_finish = true;
                            }
                            break;
                        }

                        if let (Some(srv_id), Some(srv_method)) =
                            (val.get("id"), val.get("method").and_then(Value::as_str))
                        {
                            let srv_params = val.get("params").unwrap_or(&Value::Null);
                            if srv_method == "session/request_permission" {
                                let tool_call = srv_params.get("toolCall").unwrap_or(srv_params);
                                let p_kind = tool_call
                                    .get("kind")
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_string();
                                let p_title = tool_call
                                    .get("title")
                                    .and_then(Value::as_str)
                                    .map(str::trim)
                                    .filter(|s| !s.is_empty())
                                    .unwrap_or("Tool permission request")
                                    .to_string();
                                let p_detail = extract_acp_content_preview(tool_call, false);
                                let (risk, mut risk_reasons) =
                                    assess_permission_risk(&p_kind, &p_title, &p_detail);
                                let fp = build_permission_fingerprint(&p_kind, &p_title, &p_detail);
                                let mut prompt_decision =
                                    should_prompt_interactively(perm, risk, interactive_perms);
                                if prompt_decision == PromptDecision::AiReview {
                                    let review = crate::auto_reviewer::evaluate_auto_permission(
                                        &crate::auto_reviewer::AutoReviewInput {
                                            kind: p_kind.clone(),
                                            title: p_title.clone(),
                                            detail: p_detail.clone(),
                                            workspace_root: Some(req.cwd.clone()),
                                            user_intent: Some(req.prompt.clone()),
                                            harness: Some(profile.canonical_kind.to_string()),
                                            bridge_url: None,
                                        },
                                    )
                                    .await;
                                    match review.verdict {
                                        crate::auto_reviewer::AutoReviewVerdict::Allow => {
                                            prompt_decision = PromptDecision::AutoAllow;
                                        }
                                        crate::auto_reviewer::AutoReviewVerdict::Block => {
                                            prompt_decision = PromptDecision::AutoReject;
                                        }
                                        crate::auto_reviewer::AutoReviewVerdict::Ask => {
                                            if !review.reason.is_empty() {
                                                risk_reasons.push(format!(
                                                    "[AI Auto Review · {}] {}",
                                                    review.source, review.reason
                                                ));
                                            }
                                            prompt_decision = PromptDecision::PromptUser;
                                        }
                                    }
                                }

                                let chosen_option_id = match prompt_decision {
                                    PromptDecision::AutoReject => select_acp_option_for_decision(
                                        srv_params,
                                        PermissionDecision::Reject,
                                        None,
                                    ),
                                    PromptDecision::AutoAllow => select_acp_option_for_decision(
                                        srv_params,
                                        PermissionDecision::AllowOnce,
                                        None,
                                    ),
                                    PromptDecision::AiReview | PromptDecision::PromptUser => {
                                        if active_turns
                                            .permission_gate
                                            .is_session_granted(perm_scope, &p_kind, &fp)
                                        {
                                            select_acp_option_for_decision(
                                                srv_params,
                                                PermissionDecision::AllowSession,
                                                None,
                                            )
                                        } else {
                                            let request_id = format!(
                                                "perm_{}",
                                                &uuid::Uuid::new_v4().simple().to_string()[..12]
                                            );
                                            let options = extract_acp_permission_options(srv_params);
                                            let pending_req = PendingPermissionRequest {
                                                request_id: request_id.clone(),
                                                turn_id: turn_id.to_string(),
                                                session_id: req.session_id.clone(),
                                                harness: profile.canonical_kind.to_string(),
                                                kind: p_kind,
                                                title: p_title,
                                                detail: p_detail,
                                                risk_level: risk,
                                                risk_reasons,
                                                options,
                                                created_at_ms: now_millis(),
                                            };
                                            let res_rx = active_turns
                                                .permission_gate
                                                .register_request(pending_req.clone());
                                            let _ = tx
                                                .send(to_sse_event(&CliStreamEvent::PermissionRequest {
                                                    request_id: pending_req.request_id,
                                                    turn_id: pending_req.turn_id,
                                                    harness: pending_req.harness,
                                                    kind: pending_req.kind,
                                                    title: pending_req.title,
                                                    detail: pending_req.detail,
                                                    risk_level: pending_req.risk_level.as_str().to_string(),
                                                    risk_reasons: pending_req.risk_reasons,
                                                    options: pending_req.options,
                                                }))
                                                .await;

                                            let resolved = tokio::select! {
                                                _ = &mut *cancel_rx => {
                                                    cancelled = true;
                                                    None
                                                }
                                                _ = tx.closed() => {
                                                    cancelled = true;
                                                    None
                                                }
                                                r = res_rx => r.ok(),
                                                _ = tokio::time::sleep(std::time::Duration::from_secs(300)) => {
                                                    active_turns.permission_gate.cancel_for_turn(turn_id);
                                                    None
                                                }
                                            };
                                            stall_deadline = tokio::time::Instant::now() + guard_cfg.stall_timeout;

                                            if cancelled {
                                                let _ = proc
                                                    .write_json(&json!({
                                                        "jsonrpc": "2.0",
                                                        "method": "session/cancel",
                                                        "params": { "sessionId": session_id }
                                                    }))
                                                    .await;
                                                break;
                                            }

                                            let (decision, opt_override) = match resolved {
                                                Some(r) => (r.decision, r.option_id),
                                                None => (PermissionDecision::Reject, None),
                                            };
                                            let picked = select_acp_option_for_decision(
                                                srv_params,
                                                decision,
                                                opt_override.as_deref(),
                                            );
                                            let _ = tx
                                                .send(to_sse_event(&CliStreamEvent::PermissionResolved {
                                                    request_id,
                                                    decision: decision.as_str().to_string(),
                                                    option_id: Some(picked.clone()),
                                                }))
                                                .await;
                                            picked
                                        }
                                    }
                                };

                                if proc
                                    .write_json(&json!({
                                        "jsonrpc": "2.0",
                                        "id": srv_id,
                                        "result": {
                                            "outcome": {
                                                "outcome": "selected",
                                                "optionId": chosen_option_id
                                            }
                                        }
                                    }))
                                    .await
                                    .is_err()
                                {
                                    break;
                                }
                                continue;
                            }

                            if proc
                                .reply_server_request(srv_id, srv_method, srv_params, perm)
                                .await
                                .is_err()
                            {
                                break;
                            }
                            continue;
                        }

                        let method_name = val.get("method").and_then(Value::as_str).unwrap_or("");
                        let child_update_events: Option<Vec<CliStreamEvent>> =
                            if method_name == "opencode/session/child_update"
                                || method_name == "_opencode/session/child_update"
                            {
                                let params = val.get("params").unwrap_or(&Value::Null);
                                let ctype = params.get("type").and_then(Value::as_str).unwrap_or("");
                                if ctype == "status" {
                                    let st = params
                                        .get("status")
                                        .and_then(Value::as_str)
                                        .unwrap_or("");
                                    let label = params
                                        .get("title")
                                        .or_else(|| params.get("childSessionId"))
                                        .and_then(Value::as_str)
                                        .unwrap_or("subagent");
                                    if matches!(st, "running" | "completed" | "failed") {
                                        Some(vec![CliStreamEvent::Thinking {
                                            delta: format!("\n[Subagent {label}: {st}]\n"),
                                        }])
                                    } else {
                                        None
                                    }
                                } else if ctype == "update" && params.get("update").is_some() {
                                    Some(translate_acp_session_update(
                                        &json!({
                                            "sessionId": session_id,
                                            "update": params["update"]
                                        }),
                                        &mut track,
                                    ))
                                } else {
                                    None
                                }
                            } else {
                                None
                            };

                        if method_name == "session/update" || child_update_events.is_some() {
                            let params = val.get("params").unwrap_or(&Value::Null);
                            let prev_in = track.input_tokens;
                            let prev_out = track.output_tokens;
                            let ev_list = child_update_events
                                .unwrap_or_else(|| translate_acp_session_update(params, &mut track));
                            for ev in ev_list {
                                if let Some(tripped) = loop_detector.observe(&ev) {
                                    turn_error = Some(format_tool_loop_error(profile.canonical_kind, &tripped));
                                    let _ = proc
                                        .write_json(&json!({
                                            "jsonrpc": "2.0",
                                            "method": "session/cancel",
                                            "params": { "sessionId": session_id }
                                        }))
                                        .await;
                                    break;
                                }
                                if let CliStreamEvent::Delta { ref delta } = ev {
                                    accumulated_text.push_str(delta);
                                }
                                if tx.send(to_sse_event(&ev)).await.is_err() {
                                    cancelled = true;
                                    let _ = proc
                                        .write_json(&json!({
                                            "jsonrpc": "2.0",
                                            "method": "session/cancel",
                                            "params": { "sessionId": session_id }
                                        }))
                                        .await;
                                    break;
                                }
                            }
                            if (track.input_tokens != prev_in || track.output_tokens != prev_out)
                                && !cancelled
                                && turn_error.is_none()
                            {
                                let _ = tx
                                    .send(to_sse_event(&CliStreamEvent::UsageUpdate {
                                        input_tokens: track.input_tokens,
                                        output_tokens: track.output_tokens,
                                    }))
                                    .await;
                            }
                            if cancelled || turn_error.is_some() {
                                break;
                            }
                        }
                    }
                    Ok(None) | Err(_) => {
                        if !clean_finish && turn_error.is_none() {
                            turn_error = Some(format!(
                                "{} exited unexpectedly before completing the turn",
                                profile.binary_label
                            ));
                        }
                        break;
                    }
                }
            }
        }
    }

    active_turns.remove(turn_id);
    let stderr_text = proc.stderr_tail.lock().clone();

    if clean_finish && !cancelled && turn_error.is_none() {
        active_turns.acp_pool.return_warm(pool_key, proc);
    } else {
        proc.kill().await;
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    let mut input_tokens = track.input_tokens;
    let mut output_tokens = track.output_tokens;
    if input_tokens == 0 {
        input_tokens = (prepared.clean_prompt.len() / 4).max(1) as u64;
    }
    if output_tokens == 0 && !accumulated_text.is_empty() {
        output_tokens = (accumulated_text.len() / 4).max(1) as u64;
    }

    let resolved_model = if req.credential_mode == CliCredentialMode::Bridge {
        let stream_model = clean_non_placeholder_model(track.resolved_model)
            .or_else(|| clean_non_placeholder_model(resolved_model));
        match stream_model {
            Some(m) => Some(m),
            None => crate::cli_adapter::resolve_bridge_active_model(req.base_url.as_deref()).await,
        }
    } else {
        clean_non_placeholder_model(track.resolved_model)
            .or_else(|| clean_non_placeholder_model(resolved_model))
            .or_else(|| clean_non_placeholder_model(model.map(ToString::to_string)))
            .or_else(|| {
                clean_non_placeholder_model(crate::cli_adapter::probe_cli_configured_model(
                    profile.canonical_kind,
                ))
            })
    };

    if cancelled {
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Done {
                turn_id: turn_id.to_string(),
                harness: profile.canonical_kind.to_string(),
                final_text: if accumulated_text.is_empty() {
                    "[CLI turn cancelled]".to_string()
                } else {
                    accumulated_text
                },
                external_session_id: track.external_session_id,
                input_tokens,
                output_tokens,
                resolved_model: resolved_model.clone(),
                duration_ms,
                exit_code: 0,
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    if let Some(err_msg) = turn_error {
        if accumulated_text.trim().is_empty()
            || err_msg.starts_with("[CLI_TURN_STALLED]")
            || err_msg.starts_with("[CLI_TOOL_LOOP_DETECTED]")
        {
            let _ = tx
                .send(to_sse_event(&CliStreamEvent::Error {
                    message: err_msg,
                    exit_code: 1,
                    stderr: stderr_text,
                }))
                .await;
            return AcpRunOutcome::Finished;
        }
    }

    if accumulated_text.trim().is_empty() {
        let msg = format_empty_cli_output_error(profile.canonical_kind, &stderr_text, 0);
        let _ = tx
            .send(to_sse_event(&CliStreamEvent::Error {
                message: msg,
                exit_code: 0,
                stderr: stderr_text,
            }))
            .await;
        return AcpRunOutcome::Finished;
    }

    let _ = tx
        .send(to_sse_event(&CliStreamEvent::Done {
            turn_id: turn_id.to_string(),
            harness: profile.canonical_kind.to_string(),
            final_text: accumulated_text,
            external_session_id: track.external_session_id,
            input_tokens,
            output_tokens,
            resolved_model,
            duration_ms,
            exit_code: if clean_finish { 0 } else { 130 },
        }))
        .await;
    AcpRunOutcome::Finished
}

#[cfg(test)]
mod tests {
    use super::protocol::{select_permission_option, ResolvedModeAction, resolve_acp_mode_action};
    use super::*;

    #[test]
    fn acp_profile_maps_all_six_acp_cli_peers() {
        assert_eq!(acp_profile_for_harness("kimi-code").unwrap().acp_args, &["acp"]);
        assert_eq!(acp_profile_for_harness("opencode").unwrap().acp_args, &["acp"]);
        assert_eq!(
            acp_profile_for_harness("gemini-cli").unwrap().acp_args,
            &["--acp", "--skip-trust"]
        );
        assert_eq!(acp_profile_for_harness("qoder").unwrap().acp_args, &["--acp"]);
        assert_eq!(acp_profile_for_harness("qwen-code").unwrap().acp_args, &["--acp"]);
        assert_eq!(
            acp_profile_for_harness("iflow").unwrap().acp_args,
            &["--experimental-acp"]
        );
        assert_eq!(
            acp_profile_for_harness("deepseek-harness").unwrap().acp_args,
            &["--profile", "acp"]
        );
        assert!(acp_profile_for_harness("codex").is_none());
        assert!(acp_profile_for_harness("cursor-agent").is_none());

        let dsh_session = json!({
            "models": {
                "availableModels": [
                    { "modelId": "deepseek/deepseek-v4-pro", "name": "DeepSeek V4 Pro" },
                    { "modelId": "deepseek/deepseek-v4-flash", "name": "DeepSeek V4 Flash" }
                ]
            }
        });
        assert!(matches!(
            protocol::find_model_config_action(&dsh_session, "deepseek-v4-pro"),
            Some(ModelConfigAction::SetModel(ref id)) if id == "deepseek/deepseek-v4-pro"
        ));
    }

    #[test]
    fn resolves_mode_ids_for_kimi_and_gemini_modes() {
        let kimi_session = json!({
            "configOptions": [{
                "id": "mode",
                "options": [
                    { "value": "default" },
                    { "value": "plan" },
                    { "value": "auto" },
                    { "value": "yolo" }
                ]
            }]
        });
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "plan"),
            Some(ResolvedModeAction::SetConfigOption("plan".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "acceptEdits"),
            Some(ResolvedModeAction::SetConfigOption("auto".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "bypassPermissions"),
            Some(ResolvedModeAction::SetConfigOption("yolo".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&kimi_session, "default"),
            Some(ResolvedModeAction::SetConfigOption("default".into()))
        );

        let qoder_session = json!({
            "configOptions": [{
                "id": "mode",
                "options": [
                    { "value": "ask" },
                    { "value": "auto" },
                    { "value": "bypass_permissions" }
                ]
            }]
        });
        assert_eq!(
            resolve_acp_mode_action(&qoder_session, "default"),
            Some(ResolvedModeAction::SetConfigOption("ask".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&qoder_session, "bypassPermissions"),
            Some(ResolvedModeAction::SetConfigOption("bypass_permissions".into()))
        );

        let gemini_session = json!({
            "modes": {
                "availableModes": [
                    { "id": "default" },
                    { "id": "autoEdit" },
                    { "id": "yolo" },
                    { "id": "plan" }
                ]
            }
        });
        assert_eq!(
            resolve_acp_mode_action(&gemini_session, "acceptEdits"),
            Some(ResolvedModeAction::SetMode("autoEdit".into()))
        );
        assert_eq!(
            resolve_acp_mode_action(&gemini_session, "plan"),
            Some(ResolvedModeAction::SetMode("plan".into()))
        );
    }

    #[test]
    fn translates_acp_streaming_thought_tools_plan_and_chunks() {
        let mut st = AcpTurnTrackState::default();

        assert!(translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": { "sessionUpdate": "available_commands_update", "availableCommands": [] }
            }),
            &mut st
        )
        .is_empty());
        assert_eq!(st.external_session_id.as_deref(), Some("session_1"));

        let th = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "agent_thought_chunk",
                    "content": { "type": "text", "text": "Let me inspect files." }
                }
            }),
            &mut st,
        );
        assert_eq!(
            th,
            vec![CliStreamEvent::Thinking {
                delta: "Let me inspect files.".into()
            }]
        );

        let pl = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "plan",
                    "entries": [
                        { "content": "List directory" },
                        { "content": "Summarize modules" }
                    ]
                }
            }),
            &mut st,
        );
        assert!(matches!(
            pl.first(),
            Some(CliStreamEvent::Thinking { delta }) if delta.contains("1. List directory")
        ));

        let tc1 = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call",
                    "toolCallId": "0:call_1",
                    "title": "Bash",
                    "kind": "execute",
                    "status": "pending",
                    "content": [{"type": "content", "content": {"type": "text", "text": "{\"command\":\"ls -A\"}"}}]
                }
            }),
            &mut st,
        );
        assert_eq!(
            tc1,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "0:call_1".into(),
                tool_name: "Bash".into(),
                input_preview: "ls -A".into(),
            }]
        );

        let tc2 = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_1",
                    "title": "Running: ls -A",
                    "status": "in_progress",
                    "rawInput": { "command": "ls -A" }
                }
            }),
            &mut st,
        );
        assert_eq!(
            tc2,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "0:call_1".into(),
                tool_name: "Running: ls -A".into(),
                input_preview: "".into(),
            }]
        );

        let tr_ok = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_1",
                    "status": "completed",
                    "content": [{"type": "content", "content": {"type": "text", "text": "Cargo.toml\nsrc"}}]
                }
            }),
            &mut st,
        );
        assert_eq!(
            tr_ok,
            vec![CliStreamEvent::ToolResult {
                tool_call_id: "0:call_1".into(),
                tool_name: "Running: ls -A".into(),
                output_preview: "Cargo.toml\nsrc".into(),
                is_error: false,
            }]
        );

        let tr_err = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "0:call_2",
                    "title": "ReadFile",
                    "status": "failed",
                    "rawOutput": "No such file"
                }
            }),
            &mut st,
        );
        assert_eq!(
            tr_err,
            vec![CliStreamEvent::ToolResult {
                tool_call_id: "0:call_2".into(),
                tool_name: "ReadFile".into(),
                output_preview: "No such file".into(),
                is_error: true,
            }]
        );

        let msg = translate_acp_session_update(
            &json!({
                "sessionId": "session_1",
                "update": {
                    "sessionUpdate": "agent_message_chunk",
                    "content": { "type": "text", "text": "Done!" }
                }
            }),
            &mut st,
        );
        assert_eq!(
            msg,
            vec![CliStreamEvent::Delta {
                delta: "Done!".into()
            }]
        );
    }

    #[test]
    fn selects_permission_options_by_mode() {
        let params = json!({
            "options": [
                { "optionId": "approve_once", "name": "Approve once", "kind": "allow_once" },
                { "optionId": "approve_always", "name": "Approve always", "kind": "allow_always" },
                { "optionId": "reject", "name": "Reject", "kind": "reject_once" }
            ]
        });
        assert_eq!(select_permission_option(&params, "default"), "approve_once");
        assert_eq!(select_permission_option(&params, "acceptEdits"), "approve_once");
        assert_eq!(
            select_permission_option(&params, "bypassPermissions"),
            "approve_always"
        );
        assert_eq!(select_permission_option(&params, "plan"), "reject");
    }

    #[test]
    fn normalizes_opencode_metadata_output_usage_and_placeholder_models() {
        assert!(is_placeholder_model_id("__kimi_env_model__"));
        assert!(is_placeholder_model_id("auto"));
        assert!(is_placeholder_model_id("bridge-auto"));
        assert!(!is_placeholder_model_id("gemma4:latest"));

        let mut st = AcpTurnTrackState::default();
        let tr = translate_acp_session_update(
            &json!({
                "sessionId": "ses_oc_1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "call_oc_1",
                    "title": "Run tests",
                    "status": "completed",
                    "rawOutput": { "metadata": { "exit": 0, "output": "all 42 tests passed" } }
                }
            }),
            &mut st,
        );
        assert_eq!(
            tr,
            vec![CliStreamEvent::ToolResult {
                tool_call_id: "call_oc_1".into(),
                tool_name: "Run tests".into(),
                output_preview: "all 42 tests passed".into(),
                is_error: false,
            }]
        );

        let _ = translate_acp_session_update(
            &json!({
                "sessionId": "ses_oc_1",
                "update": {
                    "sessionUpdate": "usage_update",
                    "inputTokens": 321,
                    "outputTokens": 45
                }
            }),
            &mut st,
        );
        assert_eq!(st.input_tokens, 321);
        assert_eq!(st.output_tokens, 45);
    }

    #[test]
    fn prepends_acp_system_prompt_only_for_fresh_sessions() {
        let fresh = prepend_acp_system_prompt(
            Some("Follow PM standards."),
            "Write a PRD".into(),
            true,
        );
        assert_eq!(fresh, "Follow PM standards.\n\n---\n\nWrite a PRD");

        let resumed = prepend_acp_system_prompt(
            Some("Follow PM standards."),
            "Make HTML prototype".into(),
            false,
        );
        assert_eq!(resumed, "Make HTML prototype");

        let empty_sys = prepend_acp_system_prompt(Some("   "), "Hello".into(), true);
        assert_eq!(empty_sys, "Hello");
    }

    #[test]
    fn deduplicates_acp_tool_preview_and_extracts_task_description() {
        let mut st = AcpTurnTrackState::default();
        let evs = translate_acp_session_update(
            &json!({
                "sessionId": "ses_kimi_1",
                "update": {
                    "sessionUpdate": "tool_call",
                    "toolCallId": "call_exp_1",
                    "title": "Launching explore agent: 探索周报相关代码",
                    "rawInput": {
                        "description": "探索周报相关代码",
                        "prompt": "我需要为团队周报自动汇总功能写一份 PRD",
                        "subagent_type": "explore"
                    }
                }
            }),
            &mut st,
        );
        assert_eq!(
            evs,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "call_exp_1".into(),
                tool_name: "Launching explore agent: 探索周报相关代码".into(),
                input_preview: "".into(),
            }]
        );

        let evs2 = translate_acp_session_update(
            &json!({
                "sessionId": "ses_kimi_1",
                "update": {
                    "sessionUpdate": "tool_call",
                    "toolCallId": "call_exp_2",
                    "title": "Agent",
                    "rawInput": {
                        "task": "梳理登录流程边界条件",
                        "subagent_type": "explore"
                    }
                }
            }),
            &mut st,
        );
        assert_eq!(
            evs2,
            vec![CliStreamEvent::ToolCall {
                tool_call_id: "call_exp_2".into(),
                tool_name: "Agent".into(),
                input_preview: "梳理登录流程边界条件".into(),
            }]
        );
    }

    #[test]
    fn suppresses_redundant_identical_tool_call_updates_and_resets_on_result() {
        let mut st = AcpTurnTrackState::default();
        let initial = translate_acp_session_update(
            &json!({
                "sessionId": "ses_kimi_w",
                "update": {
                    "sessionUpdate": "tool_call",
                    "toolCallId": "call_write_1",
                    "title": "Write",
                    "rawInput": { "path": "team-weekly.html" }
                }
            }),
            &mut st,
        );
        assert_eq!(initial.len(), 1);

        // Repeated identical streaming progress updates for the same toolCallId emit nothing.
        for _ in 0..5 {
            let dup = translate_acp_session_update(
                &json!({
                    "sessionId": "ses_kimi_w",
                    "update": {
                        "sessionUpdate": "tool_call_update",
                        "toolCallId": "call_write_1",
                        "title": "Write",
                        "status": "in_progress",
                        "rawInput": { "path": "team-weekly.html" }
                    }
                }),
                &mut st,
            );
            assert!(dup.is_empty());
        }

        // Completion clears the cache and emits ToolResult.
        let done = translate_acp_session_update(
            &json!({
                "sessionId": "ses_kimi_w",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "call_write_1",
                    "title": "Write",
                    "status": "completed",
                    "rawOutput": { "output": "ok" }
                }
            }),
            &mut st,
        );
        assert_eq!(done.len(), 1);
        assert!(st.tool_last_emitted.is_empty());
    }

    #[test]
    fn builds_acp_http_mcp_descriptor_and_parses_addr() {
        let desc = build_acp_http_mcp_server("http://127.0.0.1:8084/mcp", None);
        assert_eq!(desc["type"], "http");
        assert_eq!(desc["name"], "mateone");
        assert_eq!(desc["url"], "http://127.0.0.1:8084/mcp");
        assert_eq!(desc["headers"], json!([]));

        let authed = build_acp_http_mcp_server("http://127.0.0.1:8084/mcp", Some("secret-tok"));
        assert_eq!(
            authed["headers"],
            json!([{ "name": "Authorization", "value": "Bearer secret-tok" }])
        );

        let non_loopback =
            build_acp_http_mcp_server("https://mcp.example.com/v1", Some("secret-tok"));
        assert_eq!(non_loopback["headers"], json!([]));

        assert_eq!(
            crate::cli_adapter::mcp_inject::parse_tcp_addr_from_url("http://127.0.0.1:8084/mcp")
                .as_deref(),
            Some("127.0.0.1:8084")
        );
        assert_eq!(
            crate::cli_adapter::mcp_inject::parse_tcp_addr_from_url("http://[::1]/mcp").as_deref(),
            Some("[::1]:80")
        );
        assert_eq!(
            crate::cli_adapter::mcp_inject::parse_tcp_addr_from_url("http://[::1]:8084/mcp")
                .as_deref(),
            Some("[::1]:8084")
        );
        assert_eq!(
            crate::cli_adapter::mcp_inject::parse_tcp_addr_from_url("https://mcp.example.com/v1")
                .as_deref(),
            Some("mcp.example.com:443")
        );
        assert_eq!(
            crate::cli_adapter::mcp_inject::parse_tcp_addr_from_url("stdio://foo"),
            None
        );
    }
}
