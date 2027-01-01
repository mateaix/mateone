use super::{
    build_cli_command_spec, parse_cli_output_line, peers::all_peer_specs, CliCredentialMode,
    CliStreamEvent, CliTurnStreamRequest,
};

#[test]
fn tool_result_preview_preserves_multiline_output_above_legacy_180_cap() {
    let lines = (1..=6)
        .map(|i| {
            format!(
                "{i:07x} perf(runtime): preserve full diagnostic output line {i} for lightbox inspection"
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    assert!(lines.chars().count() > 450);

    let line = serde_json::json!({
        "type": "item.completed",
        "item": {
            "id": "cmd_git_log",
            "type": "command_execution",
            "command": "git log -6 --oneline",
            "exit_code": 0,
            "aggregated_output": lines
        }
    })
    .to_string();

    let (events, _) = parse_cli_output_line("codex", &line);
    assert!(matches!(
        events.first(),
        Some(CliStreamEvent::ToolResult { output_preview, is_error: false, .. })
            if output_preview == &lines
    ));
}

#[test]
fn taiyi_uses_no_cwd_for_pure_chat_and_qoder_reports_no_custom_base_url() {
    let mk_req = |cwd: &str| CliTurnStreamRequest {
        harness_kind: "taiyi".into(),
        cwd: cwd.into(),
        prompt: "hi".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: Some("default".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    };

    let pure_chat = build_cli_command_spec(&mk_req("."));
    assert!(pure_chat.args.contains(&"--no-cwd".into()));
    assert!(!pure_chat.args.contains(&"-C".into()));

    let repo_chat = build_cli_command_spec(&mk_req("/tmp/repo"));
    assert!(repo_chat.args.contains(&"-C".into()));
    assert!(repo_chat.args.contains(&"/tmp/repo".into()));
    assert!(!repo_chat.args.contains(&"--no-cwd".into()));

    let qoder = all_peer_specs()
        .into_iter()
        .find(|spec| spec.kind == "qoder")
        .expect("qoder peer spec must exist");
    assert!(!qoder.capabilities.custom_base_url);
}

#[test]
fn pure_chat_sandbox_enrichment_and_updated_auth_guidance() {
    use super::{classify_cli_error, enrich_pure_chat_request, is_pure_chat_cwd};

    assert!(is_pure_chat_cwd(""));
    assert!(is_pure_chat_cwd("."));
    assert!(is_pure_chat_cwd("  .  "));
    assert!(!is_pure_chat_cwd("/tmp/repo"));

    let base_req = CliTurnStreamRequest {
        harness_kind: "kimi-code".into(),
        cwd: ".".into(),
        prompt: "Write a PRD".into(),
        session_id: None,
        model: None,
        binary_path: None,
        permission_mode: None,
        reasoning_effort: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        system_prompt: Some("PM standards".into()),
        images: Vec::new(),
        interactive_permissions: None,
    };
    let enriched = enrich_pure_chat_request(&base_req, true);
    let sp = enriched.system_prompt.expect("system_prompt must be set");
    assert!(sp.contains("Pure-chat mode (no workspace folder bound)"));
    assert!(sp.contains("do NOT wrap the whole document"));
    assert!(sp.contains("single-file HTML prototypes in fenced code blocks"));
    assert!(sp.contains("PM standards"));
    assert_eq!(enriched.cwd, ".");

    let mut resumed_req = base_req.clone();
    resumed_req.resume_session_id = Some("session_abc".into());
    let enriched_resumed = enrich_pure_chat_request(&resumed_req, true);
    assert_eq!(enriched_resumed.system_prompt.as_deref(), Some("PM standards"));

    let auth_msg = classify_cli_error("kimi-code", "Authentication required", 1);
    assert!(auth_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
    assert!(!auth_msg.contains("设置 -> CLI 引擎"));
    assert!(auth_msg.contains("改用 Bridge 代理模式"));
    assert!(auth_msg.contains("对话模式与偏好 -> 本机 CLI 权限与凭据 -> 高级凭据"));

    let rl_msg = classify_cli_error("codex", "HTTP 429 rate limit exceeded", 1);
    assert!(rl_msg.starts_with("[CLI_RATE_LIMITED]"));

    let model_msg = classify_cli_error("claude-code", "error: model_not_found", 1);
    assert!(model_msg.starts_with("[CLI_MODEL_UNAVAILABLE]"));

    let net_msg = classify_cli_error("kimi-code", "ECONNREFUSED 127.0.0.1:3425", 1);
    assert!(net_msg.starts_with("[CLI_UPSTREAM_UNREACHABLE]"));

    let acp_err = crate::acp_client::extract_acp_error_text(&serde_json::json!({
        "message": "Internal error",
        "data": { "details": "HTTP 429 too many requests" }
    }));
    assert!(acp_err.contains("Internal error"));
    assert!(acp_err.contains("HTTP 429 too many requests"));
    assert!(classify_cli_error("kimi-code", &acp_err, 1).starts_with("[CLI_RATE_LIMITED]"));

    let discovered = serde_json::json!({
        "models": [
            { "id": "qwen3.5:9b", "runtime": "ollama" },
            { "id": "codex/gpt-6.3-astra", "runtime": "magpie" },
            { "id": "codex/gpt-6.2-sol", "runtime": "magpie" }
        ]
    });
    assert_eq!(
        super::select_bridge_model_from_discovery(&discovered).as_deref(),
        Some("codex/gpt-6.2-sol")
    );
}

#[test]
fn preview_json_folds_cr_progress_and_preserves_head_and_tail() {
    let raw = format!(
        "START_CMD\nBuilding 1%\rBuilding 100%\n{}\nFINAL_ERROR: boom",
        "middle log payload line\n".repeat(40)
    );
    let preview = super::parser::preview_json(&serde_json::Value::String(raw), 220);
    assert!(preview.contains("START_CMD"));
    assert!(preview.contains("Building 100%"));
    assert!(!preview.contains("Building 1%"));
    assert!(preview.contains("FINAL_ERROR: boom"));
    assert!(preview.contains("chars omitted"));
}

#[test]
fn classify_cli_error_detects_context_overflow_before_rate_limit() {
    let msg_413 = super::classify_cli_error("claude-code", "HTTP 413 Payload Too Large", 1);
    assert!(msg_413.starts_with("[CLI_CONTEXT_OVERFLOW]"), "got {msg_413}");
    let msg_ctx = super::classify_cli_error("codex", "error: context_length_exceeded", 1);
    assert!(msg_ctx.starts_with("[CLI_CONTEXT_OVERFLOW]"), "got {msg_ctx}");
}
