use super::*;

#[test]
fn maps_system_prompt_to_native_flags_and_clean_fallback() {
    let base = |harness: &str, resume: Option<&str>, sys: Option<&str>| CliTurnStreamRequest {
        harness_kind: harness.into(),
        cwd: "/tmp".into(),
        prompt: "Inspect repo".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: None,
        resume_session_id: resume.map(str::to_string),
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: sys.map(str::to_string),
        images: Vec::new(),
    };

    let cc = build_cli_command_spec(&base("claude-code", None, Some("Role A")));
    let cc_idx = cc.args.iter().position(|a| a == "--append-system-prompt").expect("claude flag");
    assert_eq!(cc.args[cc_idx + 1], "Role A");
    assert_eq!(cc.args[1], "Inspect repo");

    let pi = build_cli_command_spec(&base("pi", None, Some("Role Pi")));
    let pi_idx = pi.args.iter().position(|a| a == "--append-system-prompt").expect("pi flag");
    assert_eq!(pi.args[pi_idx + 1], "Role Pi");

    let codex_fresh = build_cli_command_spec(&base("codex", None, Some("Role Codex")));
    assert!(codex_fresh.args.iter().any(|a| a == "developer_instructions=\"Role Codex\""));
    assert_eq!(codex_fresh.args.last().map(String::as_str), Some("Inspect repo"));

    let codex_resume = build_cli_command_spec(&base("codex", Some("th_1"), Some("Role Codex")));
    assert!(!codex_resume.args.iter().any(|a| a.starts_with("developer_instructions=")));
    assert_eq!(codex_resume.args.last().map(String::as_str), Some("Inspect repo"));

    let generic_fresh = build_cli_command_spec(&base("qwen-code", None, Some("Role Q")));
    assert!(generic_fresh.args.iter().any(|a| a == "Role Q\n\n---\n\nInspect repo"));
    assert!(!generic_fresh.args.iter().any(|a| a.contains("[COMPANION")));

    let generic_resume = build_cli_command_spec(&base("qwen-code", Some("s_1"), Some("Role Q")));
    assert!(generic_resume.args.iter().any(|a| a == "Inspect repo"));
    assert!(!generic_resume.args.iter().any(|a| a.contains("Role Q")));
}
