use std::collections::BTreeMap;

use serde_json::Value;
use uuid::Uuid;

use super::probe::{
    parse_codex_config_model, probe_cursor_login_in_dir, probe_gemini_login_in_dir,
    probe_kimi_login_in_dir, probe_opencode_login_in_dir, probe_taiyi_login_in_dir,
    probe_workbuddy_login_in_dir, read_kimi_configured_models_in_dir,
};
use super::*;

#[test]
fn classifies_cli_install_sources() {
    use super::types::classify_install_source;
    assert_eq!(classify_install_source("/opt/homebrew/bin/claude"), "homebrew");
    assert_eq!(classify_install_source("/Users/demo/.volta/bin/codex"), "volta");
    assert_eq!(classify_install_source("/Users/demo/.local/share/mise/shims/gemini"), "mise");
    assert_eq!(classify_install_source("/usr/local/lib/node_modules/@openai/codex/bin/codex.js"), "npm");
    assert_eq!(classify_install_source("/Applications/WorkBuddy.app/Contents/MacOS/WorkBuddy"), "app-bundle");
    assert_eq!(classify_install_source("/Users/demo/.local/bin/kimi"), "standalone");
}

#[test]
fn claude_bridge_env_strips_oauth_conflicts_and_sets_bridge_target() {
    let mut base = BTreeMap::new();
    base.insert("CLAUDE_CODE_OAUTH_TOKEN".into(), "oauth_secret".into());
    base.insert("ANTHROPIC_AUTH_TOKEN".into(), "legacy_auth".into());
    base.insert("PATH".into(), "/usr/bin".into());

    let out = build_cli_env(
        "claude-code",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        &base,
    );
    assert!(!out.contains_key("CLAUDE_CODE_OAUTH_TOKEN"));
    assert!(!out.contains_key("ANTHROPIC_AUTH_TOKEN"));
    assert_eq!(
        out.get("ANTHROPIC_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:8081")
    );
    assert_eq!(
        out.get("ANTHROPIC_API_KEY").map(String::as_str),
        Some("mateone-local-bridge")
    );
    assert!(out.get("NO_PROXY").unwrap().contains("127.0.0.1"));
    assert_eq!(out.get("TERM").map(String::as_str), Some("dumb"));
}

#[test]
fn builds_command_specs_for_all_cli_peers() {
    let cc = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "claude-code".into(),
        cwd: "/tmp".into(),
        prompt: "Explain main.rs".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("claude-sonnet-4-6".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: Some("sess_abc".into()),
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(cc.binary, "claude");
    assert!(cc.args.contains(&"--output-format".into()));
    assert!(cc.args.contains(&"stream-json".into()));
    assert!(cc.args.contains(&"--include-partial-messages".into()));
    assert!(cc.args.contains(&"--resume".into()));
    assert!(cc.args.contains(&"plan".into()));

    let codex = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Run tests".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("gpt-5.4".into()),
        permission_mode: Some("acceptEdits".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(codex.binary, "codex");
    assert_eq!(codex.args[0], "exec");
    assert!(codex.args.contains(&"--json".into()));
    assert!(codex.args.contains(&"workspace-write".into()));

    let kimi = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "kimi".into(),
        cwd: "/tmp".into(),
        prompt: "你好".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("kimi-k2.5".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: Some("ks_1".into()),
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(kimi.binary, "kimi");
    assert!(!kimi.args.contains(&"--plan".into()));
    assert!(!kimi.args.contains(&"--auto".into()));
    assert!(kimi.args.contains(&"stream-json".into()));
    assert!(kimi.args.contains(&"-S".into()));

    let kimi_bypass = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "kimi".into(),
        cwd: "/tmp".into(),
        prompt: "Run".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: Some("bypassPermissions".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert!(!kimi_bypass.args.contains(&"--auto".into()));
    assert!(kimi_bypass.args.contains(&"-y".into()));

    let qoder = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "qoder".into(),
        cwd: "/tmp".into(),
        prompt: "Analyze".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("qwen3-coder-plus".into()),
        permission_mode: Some("bypassPermissions".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(qoder.binary, "qodercli");
    assert!(qoder.args.contains(&"-f".into()));
    assert!(qoder.args.contains(&"--yolo".into()));

    let cursor = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "cursor".into(),
        cwd: "/tmp".into(),
        prompt: "Fix bug".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: Some("plan".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(cursor.binary, "cursor-agent");
    assert!(cursor.args.contains(&"--stream-partial-output".into()));
    assert!(cursor.args.contains(&"--plan".into()));
}

#[test]
fn parses_claude_codex_and_pi_ndjson_lines() {
    let cc_partial = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Token"}}}"#;
    let (pevs_cc, pmeta_cc) = parse_cli_output_line("claude-code", cc_partial);
    assert!(pmeta_cc.is_partial_stream_delta);
    assert_eq!(pevs_cc, vec![CliStreamEvent::Delta { delta: "Token".into() }]);

    let cc_think_partial = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Plan step"}}}"#;
    let (tevs_cc, tmeta_cc) = parse_cli_output_line("claude-code", cc_think_partial);
    assert!(tmeta_cc.is_partial_stream_delta);
    assert_eq!(
        tevs_cc,
        vec![CliStreamEvent::Thinking {
            delta: "Plan step".into()
        }]
    );

    let cc_line = r#"{"type":"assistant","session_id":"cc_123","message":{"content":[{"type":"thinking","thinking":"Inspecting tree"},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}},{"type":"text","text":"Hello world"}]}}"#;
    let (evs, meta) = parse_cli_output_line("claude-code", cc_line);
    assert_eq!(meta.external_session_id.as_deref(), Some("cc_123"));
    assert_eq!(evs.len(), 3);
    assert!(matches!(evs[0], CliStreamEvent::Thinking { .. }));
    assert!(matches!(evs[1], CliStreamEvent::ToolCall { .. }));
    assert!(matches!(evs[2], CliStreamEvent::Delta { .. }));

    let codex_line =
        r#"{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"Codex reply"}}"#;
    let (cevs, _) = parse_cli_output_line("codex", codex_line);
    assert_eq!(cevs.len(), 1);
    assert!(matches!(cevs[0], CliStreamEvent::Delta { ref delta } if delta == "Codex reply"));

    let pi_line =
        r#"{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Pi chunk"}}"#;
    let (pevs, _) = parse_cli_output_line("pi", pi_line);
    assert_eq!(pevs.len(), 1);
    assert!(matches!(pevs[0], CliStreamEvent::Delta { ref delta } if delta == "Pi chunk"));

    let kimi_meta = r#"{"role":"meta","type":"system.version","version":"2.4.1"}"#;
    let (mevs, _) = parse_cli_output_line("kimi-code", kimi_meta);
    assert!(mevs.is_empty());

    let kimi_msg = r#"{"role":"assistant","content":"Kimi reply"}"#;
    let (kevs, _) = parse_cli_output_line("kimi-code", kimi_msg);
    assert_eq!(
        kevs,
        vec![CliStreamEvent::Delta {
            delta: "Kimi reply".into()
        }]
    );
}

#[tokio::test]
async fn active_cli_turns_cancels_registered_turn() {
    let reg = ActiveCliTurns::new();
    let rx = reg.register("turn_test_1");
    assert!(reg.cancel("turn_test_1"));
    assert!(!reg.cancel("turn_test_1"));
    assert!(rx.await.is_ok());
}

#[test]
fn kimi_login_probe_distinguishes_empty_from_valid_credentials() {
    let dir = std::env::temp_dir().join(format!("mateone_kimi_probe_{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(dir.join("credentials")).unwrap();
    std::fs::create_dir_all(dir.join("oauth")).unwrap();

    // Empty OAuth json + 0-byte oauth marker + empty api_key in config.toml -> not logged in
    std::fs::write(
        dir.join("credentials/kimi-code.json"),
        r#"{"access_token":"","refresh_token":"","expires_at":0,"scope":"kimi-code","token_type":"Bearer","expires_in":0}"#,
    )
    .unwrap();
    std::fs::write(dir.join("oauth/kimi-code"), b"").unwrap();
    std::fs::write(
        dir.join("config.toml"),
        "default_model = \"kimi-code/k3\"\n[providers.\"managed:kimi-code\"]\ntype = \"kimi\"\napi_key = \"\"\n[models.\"kimi-code/k3\"]\nprovider = \"managed:kimi-code\"\n[models.\"kimi-code/kimi-for-coding\"]\nprovider = \"managed:kimi-code\"\n",
    )
    .unwrap();

    let (logged, summary) = probe_kimi_login_in_dir(Some(&dir), |_| None);
    assert!(!logged);
    assert!(summary.unwrap_or_default().contains("kimi login"));

    let models = read_kimi_configured_models_in_dir(Some(&dir));
    assert_eq!(models, vec!["kimi-code/k3", "kimi-code/kimi-for-coding"]);

    // Non-empty access_token -> logged in
    std::fs::write(
        dir.join("credentials/kimi-code.json"),
        r#"{"access_token":"tok_abc123","refresh_token":"ref_xyz","expires_at":0}"#,
    )
    .unwrap();
    let (logged2, _) = probe_kimi_login_in_dir(Some(&dir), |_| None);
    assert!(logged2);

    // Fallback to config.toml api_key when credentials json is cleared
    std::fs::write(dir.join("credentials/kimi-code.json"), r#"{"access_token":""}"#).unwrap();
    std::fs::write(
        dir.join("config.toml"),
        "default_model = \"kimi-code/k3\"\n[providers.\"managed:kimi-code\"]\napi_key = \"sk-kimi-123\"\n",
    )
    .unwrap();
    let (logged3, src3) = probe_kimi_login_in_dir(Some(&dir), |_| None);
    assert!(logged3);
    assert_eq!(src3.as_deref(), Some("~/.kimi-code/config.toml"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn kimi_bridge_env_and_command_spec_and_error_classification() {
    let mut base = BTreeMap::new();
    base.insert("PATH".into(), "/usr/bin".into());

    let env = build_cli_env_for_request(
        "kimi-code",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        Some("kimi-code/k3"),
        &base,
    );
    assert_eq!(
        env.get("KIMI_MODEL_PROVIDER_TYPE").map(String::as_str),
        Some("kimi")
    );
    assert_eq!(
        env.get("KIMI_MODEL_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:8081/v1")
    );
    assert_eq!(
        env.get("KIMI_MODEL_API_KEY").map(String::as_str),
        Some("mateone-local-bridge")
    );
    assert_eq!(
        env.get("KIMI_MODEL_NAME").map(String::as_str),
        Some("kimi-code/k3")
    );
    assert!(env
        .get("KIMI_CODE_HOME")
        .is_some_and(|v| v.contains("kimi-bridge-home")));

    let (hint_evs, hint_meta) = parse_cli_output_line(
        "kimi-code",
        r#"{"role":"meta","type":"session.resume_hint","session_id":"session_123"}"#,
    );
    assert!(hint_evs.is_empty());
    assert_eq!(hint_meta.external_session_id.as_deref(), Some("session_123"));

    let bridge_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "kimi-code".into(),
        cwd: "/tmp".into(),
        prompt: "hi".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("kimi-code/k3".into()),
        permission_mode: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Bridge,
        base_url: Some("http://127.0.0.1:8081".into()),
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert!(!bridge_spec.args.contains(&"-m".into()));

    let err_msg = classify_cli_error(
        "kimi-code",
        "error: failed to run prompt: provider managed:kimi-code has no credential configured",
        1,
    );
    assert!(err_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
    assert!(err_msg.contains("kimi login"));
}

#[test]
fn gemini_and_cursor_login_probes_reject_empty_settings_and_accept_real_tokens() {
    let gdir = std::env::temp_dir().join(format!("mateone_gemini_probe_{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(&gdir).unwrap();
    std::fs::write(gdir.join("settings.json"), r#"{"security":{"auth":{}}}"#).unwrap();
    let (g_logged, _) = probe_gemini_login_in_dir(Some(&gdir), |_| None);
    assert!(!g_logged);

    std::fs::write(gdir.join("oauth_creds.json"), r#"{"access_token":"ya29.real"}"#).unwrap();
    let (g_logged2, g_src2) = probe_gemini_login_in_dir(Some(&gdir), |_| None);
    assert!(g_logged2);
    assert_eq!(g_src2.as_deref(), Some("~/.gemini/oauth_creds.json"));
    let _ = std::fs::remove_dir_all(&gdir);

    let cdir = std::env::temp_dir().join(format!("mateone_cursor_probe_{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(&cdir).unwrap();
    std::fs::write(cdir.join("cli-config.json"), r#"{"version":1}"#).unwrap();
    std::fs::write(cdir.join("agent-cli-state.json"), r#"{"version":1}"#).unwrap();
    let (c_logged, _) = probe_cursor_login_in_dir(Some(&cdir), |_| None);
    assert!(!c_logged);

    std::fs::write(cdir.join("auth.json"), r#"{"accessToken":"cur_tok_123"}"#).unwrap();
    let (c_logged2, c_src2) = probe_cursor_login_in_dir(Some(&cdir), |_| None);
    assert!(c_logged2);
    assert_eq!(c_src2.as_deref(), Some("~/.cursor/auth.json"));
    let _ = std::fs::remove_dir_all(&cdir);
}

#[test]
fn classify_cli_error_detects_gemini_cursor_and_empty_output() {
    let gem_msg = classify_cli_error(
        "gemini-cli",
        "Please set an Auth method in your /Users/demo/.gemini/settings.json",
        1,
    );
    assert!(gem_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
    assert!(gem_msg.contains("gemini"));

    let cur_msg = classify_cli_error(
        "cursor-agent",
        "Error: Authentication required. Please run 'agent login' first, or set CURSOR_API_KEY.",
        1,
    );
    assert!(cur_msg.starts_with("[CLI_LOGIN_REQUIRED]"));
    assert!(cur_msg.contains("cursor-agent login"));

    let empty_msg = format_empty_cli_output_error("opencode", "", 0);
    assert!(empty_msg.contains("without producing any output"));
}

#[test]
fn opencode_and_gemini_bridge_env_and_deep_probes_work() {
    let mut base = BTreeMap::new();
    base.insert("PATH".into(), "/usr/bin".into());

    let oc_env = build_cli_env_for_request(
        "opencode",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        Some("gemma4:latest"),
        &base,
    );
    let cfg_raw = oc_env.get("OPENCODE_CONFIG_CONTENT").expect("opencode config");
    let cfg_val: Value = serde_json::from_str(cfg_raw).unwrap();
    assert_eq!(cfg_val["model"], "mateone/gemma4:latest");
    assert_eq!(
        cfg_val["provider"]["mateone"]["options"]["baseURL"],
        "http://127.0.0.1:8081/v1"
    );

    let gem_env = build_cli_env_for_request(
        "gemini-cli",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        None,
        &base,
    );
    assert_eq!(
        gem_env.get("GOOGLE_GEMINI_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:8081")
    );
    assert_eq!(
        gem_env.get("GEMINI_API_KEY").map(String::as_str),
        Some("mateone-local-bridge")
    );

    let dir = std::env::temp_dir().join(format!("mateone_oc_probe_{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("auth.json"), "{}").unwrap();
    let (oc_ok1, _) = probe_opencode_login_in_dir(Some(&dir), None, |_| None);
    assert!(!oc_ok1);

    std::fs::write(dir.join("auth.json"), r#"{"openai":{"key":"sk-123"}}"#).unwrap();
    let (oc_ok2, _) = probe_opencode_login_in_dir(Some(&dir), None, |_| None);
    assert!(oc_ok2);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn parses_claude_live_tool_start_cursor_tool_and_pi_thinking_events() {
    let (c_evs, _) = parse_cli_output_line(
        "claude-code",
        r#"{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use","id":"tu_1","name":"Bash"}}}"#,
    );
    assert_eq!(
        c_evs,
        vec![CliStreamEvent::ToolCall {
            tool_call_id: "tu_1".into(),
            tool_name: "Bash".into(),
            input_preview: String::new(),
        }]
    );

    let (cur_t, _) = parse_cli_output_line(
        "cursor-agent",
        r#"{"type":"thinking","subtype":"delta","text":"Checking repo"}"#,
    );
    assert_eq!(
        cur_t,
        vec![CliStreamEvent::Thinking {
            delta: "Checking repo".into()
        }]
    );

    let (cur_tc, _) = parse_cli_output_line(
        "cursor-agent",
        r#"{"type":"tool_call","subtype":"started","call_id":"cur_1","tool_call":{"readToolCall":{"args":{"path":"README.md"}}}}"#,
    );
    assert!(matches!(
        cur_tc.first(),
        Some(CliStreamEvent::ToolCall { tool_call_id, tool_name, .. }) if tool_call_id == "cur_1" && tool_name == "read"
    ));

    let (pi_th, _) = parse_cli_output_line(
        "pi",
        r#"{"type":"message_update","assistantMessageEvent":{"type":"thinking_delta","delta":"Step by step"}}"#,
    );
    assert_eq!(
        pi_th,
        vec![CliStreamEvent::Thinking {
            delta: "Step by step".into()
        }]
    );
}

#[test]
fn deepseek_harness_env_command_spec_and_auth_classification() {
    assert_eq!(normalize_harness_kind("dsh"), "deepseek-harness");
    assert_eq!(normalize_harness_kind("deepseek"), "deepseek-harness");
    assert_eq!(normalize_harness_kind("deepseek-harness"), "deepseek-harness");

    let mut base = BTreeMap::new();
    base.insert("PATH".into(), "/usr/bin".into());

    let bridge_env = build_cli_env_for_request(
        "deepseek-harness",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        Some("sk-bridge-ds"),
        Some("deepseek-reasoner"),
        &base,
    );
    assert_eq!(
        bridge_env.get("DEEPSEEK_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:8081/v1")
    );
    assert_eq!(
        bridge_env.get("DEEPSEEK_API_KEY").map(String::as_str),
        Some("sk-bridge-ds")
    );
    assert_eq!(
        bridge_env.get("DEEPSEEK_MODEL").map(String::as_str),
        Some("deepseek-reasoner")
    );

    let spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "deepseek-harness".into(),
        cwd: "/tmp".into(),
        prompt: "Audit SQL queries".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("deepseek-v4-pro".into()),
        permission_mode: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(spec.binary, "dsh");
    assert_eq!(
        spec.args,
        vec!["--profile", "headless", "Audit SQL queries"]
    );

    let err = classify_cli_error(
        "deepseek-harness",
        "Error: DEEPSEEK_API_KEY missing or invalid (401)",
        1,
    );
    assert!(err.starts_with("[CLI_LOGIN_REQUIRED]"));
    assert!(err.contains("DEEPSEEK_API_KEY"));
}

#[test]
fn detects_configured_and_runtime_cli_models() {
    let basic_toml = r#"
model_reasoning_effort = "low"
model = "gpt-6.3-astra"
[model_providers.magpie]
model = "should-ignore"
"#;
    assert_eq!(
        parse_codex_config_model(basic_toml).as_deref(),
        Some("gpt-6.3-astra")
    );

    let profile_toml = r#"
model = "gpt-5.4"
profile = "fast"
[profiles.fast]
model = "gpt-5.4-mini"
"#;
    assert_eq!(
        parse_codex_config_model(profile_toml).as_deref(),
        Some("gpt-5.4-mini")
    );

    let (_, claude_assistant_meta) = parse_cli_output_line(
        "claude-code",
        r#"{"type":"assistant","message":{"model":"claude-sonnet-4-6-20260101","content":[{"type":"text","text":"hi"}]}}"#,
    );
    assert_eq!(
        claude_assistant_meta.model.as_deref(),
        Some("claude-sonnet-4-6-20260101")
    );

    let (_, claude_result_meta) = parse_cli_output_line(
        "claude-code",
        r#"{"type":"result","result":"ok","modelUsage":{"claude-opus-4-6":{"inputTokens":10}}}"#,
    );
    assert_eq!(claude_result_meta.model.as_deref(), Some("claude-opus-4-6"));

    let (_, gemini_result_meta) = parse_cli_output_line(
        "gemini-cli",
        r#"{"type":"result","stats":{"models":{"gemini-2.5-pro":{"tokens":42}}}}"#,
    );
    assert_eq!(gemini_result_meta.model.as_deref(), Some("gemini-2.5-pro"));

    let acp_session = serde_json::json!({
        "models": {
            "currentModelId": "deepseek-reasoner"
        }
    });
    assert_eq!(
        crate::acp_client::extract_acp_current_model(&acp_session).as_deref(),
        Some("deepseek-reasoner")
    );
}

#[test]
fn workbuddy_codebuddy_taiyi_and_qoderclicn_integration_works() {
    assert_eq!(normalize_harness_kind("workbuddy"), "workbuddy");
    assert_eq!(normalize_harness_kind("wb"), "workbuddy");
    assert_eq!(normalize_harness_kind("codebuddy-code"), "codebuddy");
    assert_eq!(normalize_harness_kind("cbc"), "codebuddy");
    assert_eq!(normalize_harness_kind("taiyi"), "taiyi");
    assert_eq!(normalize_harness_kind("太一工作"), "taiyi");
    assert_eq!(normalize_harness_kind("qoderclicn"), "qoder");

    let wb = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "workbuddy".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Review PR".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("hunyuan-turbos".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: Some("wb_1".into()),
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(wb.binary, "workbuddy");
    assert!(wb.args.contains(&"--permission-mode".into()));
    assert!(wb.args.contains(&"plan".into()));
    assert!(wb.args.contains(&"--resume".into()));

    let ty = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "太一工作".into(),
        cwd: "/tmp/docs".into(),
        prompt: "总结纪要".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: Some("acceptEdits".into()),
        resume_session_id: Some("conv_99".into()),
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(ty.binary, "taiyi");
    assert_eq!(&ty.args[..4], &["exec", "--json", "--client", "mateone"]);
    assert!(ty.args.contains(&"--conversation".into()));
    assert!(ty.args.contains(&"conv_99".into()));
    assert!(ty.args.contains(&"--mode".into()));
    assert!(ty.args.contains(&"auto".into()));

    let (ev, meta) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":1,"type":"thread.started","conversationId":"84bc9117-4d10-4da3-b5ed-d3c93279a04e"}"#,
    );
    assert!(ev.is_empty());
    assert_eq!(
        meta.external_session_id.as_deref(),
        Some("84bc9117-4d10-4da3-b5ed-d3c93279a04e")
    );

    let root = std::env::temp_dir().join(format!("mateone-twb-{}", Uuid::new_v4().simple()));
    let taiyi_dir = root.join(".taiyi");
    let wb_dir = root.join(".workbuddy");
    std::fs::create_dir_all(&taiyi_dir).unwrap();
    std::fs::create_dir_all(&wb_dir).unwrap();
    std::fs::write(
        taiyi_dir.join("desktop.json"),
        r#"{"port":52770,"version":"0.9.0"}"#,
    )
    .unwrap();
    std::fs::write(
        wb_dir.join("settings.json"),
        r#"{"enabledPlugins":{"agent-team@codebuddy":true}}"#,
    )
    .unwrap();

    let (ty_ok, ty_sum) = probe_taiyi_login_in_dir(Some(&taiyi_dir), |_| None);
    assert!(ty_ok);
    assert!(ty_sum.unwrap().contains("52770"));

    let (wb_ok, wb_sum) = probe_workbuddy_login_in_dir(&[wb_dir], |_| None);
    assert!(wb_ok);
    assert!(wb_sum.unwrap().contains("settings.json"));

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn codex_custom_provider_config_args_handles_native_bridge_and_custom_modes() {
    assert!(codex_custom_provider_config_args(
        CliCredentialMode::Native,
        Some("http://127.0.0.1:3425/v1")
    )
    .is_empty());

    let from_root = codex_custom_provider_config_args(
        CliCredentialMode::Custom,
        Some("http://127.0.0.1:3425/"),
    );
    let from_v1 = codex_custom_provider_config_args(
        CliCredentialMode::Custom,
        Some("http://127.0.0.1:3425/v1"),
    );
    assert_eq!(from_root, from_v1);
    assert_eq!(from_v1.len(), 4);
    assert_eq!(from_v1[0], "-c");
    assert_eq!(from_v1[1], "model_provider=\"mateone_custom\"");
    assert_eq!(from_v1[2], "-c");
    assert!(from_v1[3].contains("base_url=\"http://127.0.0.1:3425/v1\""));
    assert!(from_v1[3].contains("wire_api=\"responses\""));
    assert!(from_v1[3].contains("env_key=\"OPENAI_API_KEY\""));
    assert!(from_v1[3].contains("requires_openai_auth=false"));
    assert!(from_v1[3].contains("supports_websockets=false"));

    let bridge =
        codex_custom_provider_config_args(CliCredentialMode::Bridge, Some("http://127.0.0.1:8081"));
    assert_eq!(bridge.len(), 4);
    assert!(bridge[3].contains("base_url=\"http://127.0.0.1:8081/v1\""));
}

#[test]
fn builds_codex_command_specs_with_custom_provider_prefix_and_preserves_native() {
    let native_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Ping".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("gpt-5.4".into()),
        permission_mode: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(native_spec.args[0], "exec");

    let custom_fresh = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Reply OK".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("codex/gpt-6.3-astra".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Custom,
        base_url: Some("http://127.0.0.1:3425/v1".into()),
        api_key: Some("mateone-magpie-local".into()),
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(custom_fresh.args[0], "-c");
    assert_eq!(custom_fresh.args[1], "model_provider=\"mateone_custom\"");
    assert_eq!(custom_fresh.args[2], "-c");
    assert_eq!(custom_fresh.args[4], "exec");
    assert!(custom_fresh.args.contains(&"codex/gpt-6.3-astra".into()));

    let custom_resume = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Follow up".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("codex/gpt-6.3-astra".into()),
        permission_mode: None,
        resume_session_id: Some("thread_123".into()),
        credential_mode: CliCredentialMode::Custom,
        base_url: Some("http://127.0.0.1:3425".into()),
        api_key: Some("mateone-magpie-local".into()),
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(custom_resume.args[0], "-c");
    assert_eq!(custom_resume.args[4], "exec");
    assert_eq!(custom_resume.args[5], "resume");
    assert_eq!(custom_resume.args[6], "thread_123");

    let mut base = BTreeMap::new();
    base.insert("OPENAI_API_KEY".into(), "real-secret".into());
    let out = build_cli_env(
        "codex",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        &base,
    );
    assert_eq!(
        out.get("OPENAI_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:8081/v1")
    );
    assert_eq!(
        out.get("OPENAI_API_KEY").map(String::as_str),
        Some("mateone-local-bridge")
    );

    let claude_custom = build_cli_env(
        "claude-code",
        CliCredentialMode::Custom,
        Some("http://127.0.0.1:3425/v1/"),
        Some("mateone-magpie-local"),
        &base,
    );
    assert_eq!(
        claude_custom.get("ANTHROPIC_BASE_URL").map(String::as_str),
        Some("http://127.0.0.1:3425")
    );
    assert_eq!(
        claude_custom.get("ANTHROPIC_API_KEY").map(String::as_str),
        Some("mateone-magpie-local")
    );
}

#[test]
fn codex_and_claude_reasoning_effort_args() {
    let codex_xhigh = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Analyze lock contention".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("gpt-5.4".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: Some("xhigh".into()),
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(codex_xhigh.args[0], "-c");
    assert_eq!(codex_xhigh.args[1], "model_reasoning_effort=\"xhigh\"");
    assert_eq!(codex_xhigh.args[2], "exec");

    let codex_auto = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Ping".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: Some("auto".into()),
        system_prompt: None,
        images: Vec::new(),
    });
    assert_eq!(codex_auto.args[0], "exec");

    let claude_high = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "claude-code".into(),
        cwd: "/tmp/repo".into(),
        prompt: "Review diff".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: None,
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: Some("high".into()),
        system_prompt: None,
        images: Vec::new(),
    });
    let eff_idx = claude_high
        .args
        .iter()
        .position(|a| a == "--effort")
        .expect("--effort flag present");
    assert_eq!(claude_high.args[eff_idx + 1], "high");
}

#[cfg(unix)]
#[tokio::test]
async fn dropping_cli_sse_stream_kills_child_process_and_clears_active_turn() {
    use futures::StreamExt;
    use std::os::unix::fs::PermissionsExt;

    let tmp_dir = std::env::temp_dir().join(format!("mateone-sse-drop-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let script_path = tmp_dir.join("slow-cli.sh");
    let grandchild_pid_path = tmp_dir.join("grandchild.pid");
    let grandchild_tmp_path = tmp_dir.join("grandchild.pid.tmp");
    let script_body = format!(
        "#!/bin/sh\n/bin/sleep 30 &\necho $! > \"{}\"\nmv \"{}\" \"{}\"\nwait\n",
        grandchild_tmp_path.to_string_lossy(),
        grandchild_tmp_path.to_string_lossy(),
        grandchild_pid_path.to_string_lossy()
    );
    std::fs::write(&script_path, script_body).unwrap();
    let mut perms = std::fs::metadata(&script_path).unwrap().permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(&script_path, perms).unwrap();

    let active_turns = Arc::new(ActiveCliTurns::new());
    let change_sets = Arc::new(ChangeSetTracker::new());

    let stream = spawn_cli_turn_stream(
        CliTurnStreamRequest {
            harness_kind: "claude-code".into(),
            cwd: tmp_dir.to_string_lossy().into_owned(),
            prompt: "hello".into(),
            session_id: Some("sess_drop_test".into()),
            interactive_permissions: None,
            model: None,
            permission_mode: None,
            resume_session_id: None,
            credential_mode: CliCredentialMode::Native,
            base_url: None,
            api_key: None,
            binary_path: Some(script_path.to_string_lossy().into_owned()),
            reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
        },
        Arc::clone(&active_turns),
        change_sets,
    );
    let mut stream = Box::pin(stream);

    // Wait for the initial Start event so the child process has spawned
    let first = tokio::time::timeout(std::time::Duration::from_secs(5), stream.next())
        .await
        .expect("timed out waiting for Start event")
        .expect("stream ended before Start event");
    assert!(first.is_ok());

    let active = active_turns.list_active_turns();
    assert_eq!(active.len(), 1);
    let child_pid = active[0].pid;
    assert!(child_pid > 0);

    // Wait for the shell to record the spawned grandchild sleep PID
    let gp_deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
    let grandchild_pid: u32 = loop {
        if let Ok(raw) = std::fs::read_to_string(&grandchild_pid_path) {
            if let Ok(parsed) = raw.trim().parse::<u32>() {
                if parsed > 0 {
                    break parsed;
                }
            }
        }
        assert!(
            tokio::time::Instant::now() < gp_deadline,
            "timed out waiting for grandchild sleep PID"
        );
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    };

    // Simulate client SSE disconnect by dropping the stream receiver
    drop(stream);

    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(2);
    loop {
        if active_turns.list_active_turns().is_empty() {
            break;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "active turn was not cleaned up after SSE disconnect"
        );
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }

    for pid in [child_pid, grandchild_pid] {
        let still_alive = std::process::Command::new("kill")
            .args(["-0", &pid.to_string()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        assert!(
            !still_alive,
            "process {} should have been killed via process group on SSE disconnect",
            pid
        );
    }

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn parses_taiyi_exec_jsonl_deltas_answer_and_camel_case_usage() {
    let (ev1, m1) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":1,"type":"thread.started","conversationId":"f37de39d-efd4-47d1-bfd2-052f17594d44"}"#,
    );
    assert!(ev1.is_empty());
    assert_eq!(
        m1.external_session_id.as_deref(),
        Some("f37de39d-efd4-47d1-bfd2-052f17594d44")
    );

    let (ev_think, m_think) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":2,"type":"thinking.delta","text":"checking workspace"}"#,
    );
    assert!(m_think.is_partial_stream_delta);
    assert_eq!(
        ev_think,
        vec![CliStreamEvent::Thinking {
            delta: "checking workspace".into()
        }]
    );

    let (ev_tc, _) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":3,"type":"tool.started","callId":"tc_1","toolName":"read_file","args":{"path":"README.md"}}"#,
    );
    assert_eq!(
        ev_tc,
        vec![CliStreamEvent::ToolCall {
            tool_call_id: "tc_1".into(),
            tool_name: "read_file".into(),
            input_preview: r#"{"path":"README.md"}"#.into(),
        }]
    );

    let (ev_tr, _) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":4,"type":"tool.completed","callId":"tc_1","toolName":"read_file","output":"MateOne README"}"#,
    );
    assert_eq!(
        ev_tr,
        vec![CliStreamEvent::ToolResult {
            tool_call_id: "tc_1".into(),
            tool_name: "read_file".into(),
            output_preview: "MateOne README".into(),
            is_error: false,
        }]
    );

    let (ev2, m2) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":5,"type":"agent_message.delta","text":"OK-TAIYI"}"#,
    );
    assert!(m2.is_partial_stream_delta);
    assert_eq!(
        ev2,
        vec![CliStreamEvent::Delta {
            delta: "OK-TAIYI".into()
        }]
    );

    let (ev3, m3) = parse_cli_output_line(
        "taiyi",
        r#"{"seq":6,"type":"turn.completed","answer":"OK-TAIYI","usage":{"inputTokens":1754,"outputTokens":256}}"#,
    );
    assert!(ev3.is_empty());
    assert_eq!(m3.result_text.as_deref(), Some("OK-TAIYI"));
    assert_eq!(m3.input_tokens, Some(1754));
    assert_eq!(m3.output_tokens, Some(256));

    // Also verify opencode Bridge config disables external plugins cleanly
    let base = BTreeMap::new();
    let oc_env = build_cli_env_for_request(
        "opencode",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        Some("gemma4:latest"),
        &base,
    );
    let cfg_json: Value =
        serde_json::from_str(oc_env.get("OPENCODE_CONFIG_CONTENT").unwrap()).unwrap();
    assert_eq!(cfg_json["plugin"], serde_json::json!([]));
    assert_eq!(cfg_json["model"], "mateone/gemma4:latest");
    assert_eq!(
        cfg_json["provider"]["mateone"]["models"]["gemma4:latest"]["attachment"],
        serde_json::json!(true)
    );
    assert_eq!(
        cfg_json["provider"]["mateone"]["models"]["gemma4:latest"]["modalities"]["input"],
        serde_json::json!(["text", "image"])
    );
}

#[test]
fn builds_multimodal_image_flags_for_codex_and_opencode_without_base64() {
    let img = ResolvedCliImage {
        name: "shot.png".into(),
        mime_type: "image/png".into(),
        local_path: Some("/tmp/shot.png".into()),
        data_url: Some("data:image/png;base64,VERYSECRETBASE64".into()),
        raw_base64: Some("VERYSECRETBASE64".into()),
    };
    let codex_req = CliTurnStreamRequest {
        harness_kind: "codex".into(),
        cwd: "/tmp".into(),
        prompt: "raw prompt".into(),
        session_id: None,
        interactive_permissions: None,
        model: None,
        permission_mode: Some("plan".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Native,
        base_url: None,
        api_key: None,
        binary_path: None,
        reasoning_effort: None,
        system_prompt: None,
        images: Vec::new(),
    };
    let codex_spec = build_cli_command_spec_with_images(&codex_req, "Describe it", &[img.clone()]);
    assert!(codex_spec.args.windows(2).any(|w| w == ["-i", "/tmp/shot.png"]));
    assert!(!codex_spec.args.iter().any(|a| a.contains("VERYSECRETBASE64")));

    let oc_req = CliTurnStreamRequest {
        harness_kind: "opencode".into(),
        ..codex_req.clone()
    };
    let oc_spec = build_cli_command_spec_with_images(&oc_req, "Describe it", &[img.clone()]);
    assert!(oc_spec.args.windows(2).any(|w| w == ["-f", "/tmp/shot.png"]));
    assert!(!oc_spec.args.iter().any(|a| a.contains("VERYSECRETBASE64")));

    let gemini_req = CliTurnStreamRequest {
        harness_kind: "gemini".into(),
        ..codex_req
    };
    let gemini_spec = build_cli_command_spec_with_images(&gemini_req, "Describe it", &[img]);
    assert!(gemini_spec.args.iter().any(|a| a.contains("[Attached image file: /tmp/shot.png]")));
    assert!(!gemini_spec.args.iter().any(|a| a.contains("VERYSECRETBASE64")));
}

#[test]
fn supports_six_new_cli_peers_aider_images_broken_shim_and_acp_profiles() {
    use super::peers::all_peer_specs;
    use super::probe::is_broken_cli_shim;
    use crate::acp_client::acp_profile_for_harness;

    let specs = all_peer_specs();
    assert_eq!(specs.len(), 30);
    for expected in [
        "aider",
        "github-copilot",
        "goose",
        "amp",
        "droid",
        "cline",
        "kiro",
        "auggie",
        "kilo",
        "crush",
        "vibe",
        "openhands",
        "rovo-dev",
        "roo-code",
        "plandex",
    ] {
        assert!(specs.iter().any(|s| s.kind == expected), "missing peer {expected}");
    }

    assert_eq!(normalize_harness_kind("copilot"), "github-copilot");
    assert_eq!(normalize_harness_kind("factory-droid"), "droid");
    assert_eq!(normalize_harness_kind("amp-cli"), "amp");
    assert_eq!(normalize_harness_kind("cline-cli"), "cline");
    assert_eq!(normalize_harness_kind("goose"), "goose");
    assert_eq!(normalize_harness_kind("aider"), "aider");

    // Broken platform-missing shim detection
    assert!(is_broken_cli_shim("Could not find the Cline CLI binary for your platform.\nTry reinstalling: npm install -g cline"));
    assert!(is_broken_cli_shim("cannot execute binary file"));
    assert!(!is_broken_cli_shim("aider 0.86.2"));

    // ACP profiles for copilot and goose
    assert_eq!(acp_profile_for_harness("github-copilot").unwrap().binary_label, "copilot --acp");
    assert_eq!(acp_profile_for_harness("goose").unwrap().binary_label, "goose acp");

    // Aider bridge mode model prefixing, plan mode, effort, and --read image flag
    let img = ResolvedCliImage {
        name: "ui.png".into(),
        mime_type: "image/png".into(),
        local_path: Some("/tmp/ui.png".into()),
        data_url: None,
        raw_base64: None,
    };
    let aider_req = CliTurnStreamRequest {
        harness_kind: "aider".into(),
        cwd: "/tmp".into(),
        prompt: "Review UI".into(),
        session_id: None,
        interactive_permissions: None,
        model: Some("gemma4:latest".into()),
        permission_mode: Some("plan".into()),
        resume_session_id: None,
        credential_mode: CliCredentialMode::Bridge,
        base_url: Some("http://127.0.0.1:8081".into()),
        api_key: None,
        binary_path: None,
        reasoning_effort: Some("high".into()),
        system_prompt: None,
        images: Vec::new(),
    };
    let aider_spec = build_cli_command_spec_with_images(&aider_req, "Review UI", &[img]);
    assert_eq!(aider_spec.binary, "aider");
    assert!(aider_spec.args.windows(2).any(|w| w == ["--model", "openai/gemma4:latest"]));
    assert!(aider_spec.args.windows(2).any(|w| w == ["--chat-mode", "ask"]));
    assert!(aider_spec.args.windows(2).any(|w| w == ["--reasoning-effort", "high"]));
    assert!(aider_spec.args.windows(2).any(|w| w == ["--read", "/tmp/ui.png"]));
    assert!(aider_spec.args.windows(2).any(|w| w == ["--message", "Review UI"]));

    let aider_env = build_cli_env_for_request(
        "aider",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        Some("gemma4:latest"),
        &BTreeMap::new(),
    );
    assert_eq!(aider_env.get("OPENAI_API_BASE").map(String::as_str), Some("http://127.0.0.1:8081/v1"));

    let goose_env = build_cli_env_for_request(
        "goose",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081/v1"),
        None,
        Some("gpt-5.4"),
        &BTreeMap::new(),
    );
    assert_eq!(goose_env.get("OPENAI_HOST").map(String::as_str), Some("http://127.0.0.1:8081"));
    assert_eq!(goose_env.get("GOOSE_PROVIDER").map(String::as_str), Some("openai"));
    assert_eq!(goose_env.get("GOOSE_MODEL").map(String::as_str), Some("gpt-5.4"));

    // Other new CLI command specs
    let copilot_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "github-copilot".into(),
        permission_mode: Some("bypassPermissions".into()),
        model: Some("gpt-5.4".into()),
        ..aider_req.clone()
    });
    assert_eq!(copilot_spec.binary, "copilot");
    assert!(copilot_spec.args.contains(&"--allow-all-tools".into()));

    let goose_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "goose".into(),
        ..aider_req.clone()
    });
    assert_eq!(goose_spec.binary, "goose");
    assert!(goose_spec.args.contains(&"--no-session".into()));

    let amp_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "amp".into(),
        ..aider_req.clone()
    });
    assert_eq!(amp_spec.binary, "amp");
    assert!(amp_spec.args.contains(&"-x".into()));

    let droid_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "droid".into(),
        permission_mode: Some("plan".into()),
        ..aider_req.clone()
    });
    assert_eq!(droid_spec.binary, "droid");
    assert!(droid_spec.args.windows(2).any(|w| w == ["--auto", "low"]));

    let cline_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "cline".into(),
        permission_mode: Some("plan".into()),
        ..aider_req.clone()
    });
    assert_eq!(cline_spec.binary, "cline");
    assert!(cline_spec.args.contains(&"--plan".into()));

    // Round 2 expanded peers: kiro, auggie, kilo, crush
    assert_eq!(normalize_harness_kind("kiro-cli"), "kiro");
    assert_eq!(normalize_harness_kind("augment-code"), "auggie");
    assert_eq!(normalize_harness_kind("kilocode"), "kilo");
    assert_eq!(normalize_harness_kind("charm-crush"), "crush");

    assert_eq!(acp_profile_for_harness("kiro").unwrap().binary_label, "kiro-cli acp");
    assert_eq!(acp_profile_for_harness("auggie").unwrap().binary_label, "auggie --acp");
    assert_eq!(acp_profile_for_harness("kilo").unwrap().binary_label, "kilo acp");

    let kiro_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "kiro".into(),
        permission_mode: Some("bypassPermissions".into()),
        ..aider_req.clone()
    });
    assert_eq!(kiro_spec.binary, "kiro-cli");
    assert!(kiro_spec.args.contains(&"--trust-all-tools".into()));
    assert!(kiro_spec.args.contains(&"--no-interactive".into()));

    let auggie_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "auggie".into(),
        ..aider_req.clone()
    });
    assert_eq!(auggie_spec.binary, "auggie");
    assert!(auggie_spec.args.contains(&"--print".into()));

    let kilo_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "kilo".into(),
        permission_mode: Some("plan".into()),
        ..aider_req.clone()
    });
    assert_eq!(kilo_spec.binary, "kilo");
    assert!(kilo_spec.args.windows(2).any(|w| w == ["--mode", "ask"]));

    let crush_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "crush".into(),
        ..aider_req.clone()
    });
    assert_eq!(crush_spec.binary, "crush");
    assert_eq!(crush_spec.args[0], "run");

    // Round 3 expanded peers: vibe, openhands, rovo-dev
    assert_eq!(normalize_harness_kind("mistral-vibe"), "vibe");
    assert_eq!(normalize_harness_kind("open-hands"), "openhands");
    assert_eq!(normalize_harness_kind("acli"), "rovo-dev");

    assert_eq!(acp_profile_for_harness("vibe").unwrap().binary_label, "vibe --acp");
    assert_eq!(acp_profile_for_harness("rovo-dev").unwrap().binary_label, "acli rovodev acp");

    let vibe_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "vibe".into(),
        permission_mode: Some("bypassPermissions".into()),
        ..aider_req.clone()
    });
    assert_eq!(vibe_spec.binary, "vibe");
    assert!(vibe_spec.args.contains(&"--auto-approve".into()));

    let oh_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "openhands".into(),
        ..aider_req.clone()
    });
    assert_eq!(oh_spec.binary, "openhands");
    assert!(oh_spec.args.contains(&"--headless".into()));

    let rovo_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "rovo-dev".into(),
        permission_mode: Some("bypassPermissions".into()),
        ..aider_req.clone()
    });
    assert_eq!(rovo_spec.binary, "acli");
    assert!(rovo_spec.args.contains(&"--yolo".into()));

    let oh_env = build_cli_env_for_request(
        "openhands",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        Some("gpt-5.4"),
        &BTreeMap::new(),
    );
    assert_eq!(oh_env.get("LLM_BASE_URL").map(String::as_str), Some("http://127.0.0.1:8081/v1"));
    assert_eq!(oh_env.get("LLM_API_KEY").map(String::as_str), Some("mateone-local-bridge"));
    assert_eq!(oh_env.get("LLM_MODEL").map(String::as_str), Some("gpt-5.4"));

    // Round 4 expanded peers: roo-code, plandex (total 30)
    assert_eq!(normalize_harness_kind("roo-cli"), "roo-code");
    assert_eq!(normalize_harness_kind("pdx"), "plandex");

    let roo_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "roo-code".into(),
        permission_mode: Some("plan".into()),
        model: Some("claude-sonnet-4-6".into()),
        ..aider_req.clone()
    });
    assert_eq!(roo_spec.binary, "roo");
    assert!(roo_spec.args.contains(&"stream-json".into()));
    assert!(roo_spec.args.windows(2).any(|w| w == ["--mode", "ask"]));

    let roo_env = build_cli_env_for_request(
        "roo-code",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081/v1"),
        None,
        None,
        &BTreeMap::new(),
    );
    assert_eq!(roo_env.get("ANTHROPIC_BASE_URL").map(String::as_str), Some("http://127.0.0.1:8081"));
    assert_eq!(roo_env.get("ROO_API_KEY").map(String::as_str), Some("mateone-local-bridge"));

    let plandex_spec = build_cli_command_spec(&CliTurnStreamRequest {
        harness_kind: "plandex".into(),
        permission_mode: Some("plan".into()),
        ..aider_req
    });
    assert_eq!(plandex_spec.binary, "plandex");
    assert_eq!(plandex_spec.args[0], "tell");
    assert!(plandex_spec.args.contains(&"--no-auto-apply".into()));

    let plandex_env = build_cli_env_for_request(
        "plandex",
        CliCredentialMode::Bridge,
        Some("http://127.0.0.1:8081"),
        None,
        None,
        &BTreeMap::new(),
    );
    assert_eq!(plandex_env.get("OPENAI_API_BASE").map(String::as_str), Some("http://127.0.0.1:8081/v1"));
}

#[test]
fn parses_aider_banners_goose_messages_cline_say_and_yaml_models() {
    use super::probe::parse_yaml_scalar_field;

    // Aider banner noise is filtered out, reply text is preserved
    for noise in [
        "Aider v0.86.2",
        "Main model: openai/gemma4:latest with whole edit format",
        "Weak model: openai/gemma4:latest",
        "Git repo: .git with 12 files",
        "Repo-map: using 1024 tokens",
        "Tokens: 120 sent, 30 received.",
        "Cost: $0.00 message, $0.00 session.",
        "────────────────────",
    ] {
        let (evs, _) = parse_cli_output_line("aider", noise);
        assert!(evs.is_empty(), "expected banner filtered: {noise}");
    }
    let (reply_evs, _) = parse_cli_output_line("aider", "OK");
    assert!(matches!(reply_evs.first(), Some(CliStreamEvent::Delta { delta }) if delta == "OK\n"));

    // Cline headless JSON `type: "say"`
    let (cline_txt, _) = parse_cli_output_line("cline", r#"{"type":"say","say":"text","text":"Hello Cline"}"#);
    assert!(matches!(cline_txt.first(), Some(CliStreamEvent::Delta { delta }) if delta == "Hello Cline"));
    let (cline_think, _) = parse_cli_output_line("cline", r#"{"type":"say","say":"reasoning","text":"Checking file"}"#);
    assert!(matches!(cline_think.first(), Some(CliStreamEvent::Thinking { delta }) if delta == "Checking file"));
    let (cline_skip, _) = parse_cli_output_line("cline", r#"{"type":"say","say":"api_req_started","text":"{}"}"#);
    assert!(cline_skip.is_empty());

    // Goose stream-json message.content array
    let goose_line = r#"{"type":"message","message":{"role":"assistant","content":[{"type":"text","text":"Done"},{"type":"toolRequest","id":"tr_1","toolCall":{"value":{"name":"read_file","arguments":{"path":"README.md"}}}},{"type":"toolResponse","id":"tr_1","toolResult":{"status":"success","value":"ok"}}]}}"#;
    let (goose_evs, _) = parse_cli_output_line("goose", goose_line);
    assert_eq!(goose_evs.len(), 3);
    assert!(matches!(&goose_evs[0], CliStreamEvent::Delta { delta } if delta == "Done"));
    assert!(matches!(&goose_evs[1], CliStreamEvent::ToolCall { tool_name, .. } if tool_name == "read_file"));
    assert!(matches!(&goose_evs[2], CliStreamEvent::ToolResult { is_error: false, .. }));

    // YAML scalar model extraction for Aider & Goose
    let aider_yaml = "# config\nmodel: 'anthropic/claude-sonnet-4-6' # inline\nnested:\n  model: ignore-me\n";
    assert_eq!(
        parse_yaml_scalar_field(aider_yaml, &["model"]).as_deref(),
        Some("anthropic/claude-sonnet-4-6")
    );
    let goose_yaml = "GOOSE_PROVIDER: openai\nGOOSE_MODEL: \"gpt-5.4\"\n";
    assert_eq!(
        parse_yaml_scalar_field(goose_yaml, &["GOOSE_MODEL", "model"]).as_deref(),
        Some("gpt-5.4")
    );
}
