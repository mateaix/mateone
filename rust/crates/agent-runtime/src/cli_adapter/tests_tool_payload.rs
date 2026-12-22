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
