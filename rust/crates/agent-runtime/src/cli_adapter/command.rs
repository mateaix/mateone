use std::collections::BTreeMap;

use super::images::{append_image_path_hints, ResolvedCliImage};
use super::probe::{home_dir, read_kimi_configured_models};
use super::types::{
    CliCommandSpec, CliCredentialMode, CliTurnStreamRequest, CLAUDE_SENSITIVE_ENV_KEYS,
    CODEX_SENSITIVE_ENV_KEYS,
};

pub fn normalize_harness_kind(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "claude-code" | "claude" | "cc" => "claude-code",
        "codex" => "codex",
        "pi" => "pi",
        "gemini-cli" | "gemini" => "gemini-cli",
        "opencode" | "acp" => "opencode",
        "kimi-code" | "kimi" | "kimi-cli" => "kimi-code",
        "deepseek-harness" | "deepseek" | "deepseek-cli" | "dsh" => "deepseek-harness",
        "qoder" | "qodercli" | "qoderclicn" | "qoder-cli" => "qoder",
        "qwen-code" | "qwen" | "qwen-cli" => "qwen-code",
        "codebuddy" | "codebuddy-cli" | "codebuddy-code" | "cbc" => "codebuddy",
        "workbuddy" | "workbuddy-cli" | "workbuddy-acp" | "wb" => "workbuddy",
        "taiyi" | "taiyi-work" | "taiyi-cli" | "太一工作" | "太一" => "taiyi",
        "iflow" | "iflow-cli" => "iflow",
        "trae" | "trae-cli" => "trae",
        "cursor-agent" | "cursor" => "cursor-agent",
        "aider" => "aider",
        "github-copilot" | "copilot" | "github-copilot-cli" => "github-copilot",
        "goose" => "goose",
        "amp" | "amp-cli" => "amp",
        "droid" | "factory" | "factory-droid" => "droid",
        "cline" | "cline-cli" => "cline",
        "kiro" | "kiro-cli" | "aws-kiro" => "kiro",
        "auggie" | "augment" | "augment-code" => "auggie",
        "kilo" | "kilocode" | "kilo-code" => "kilo",
        "crush" | "charm-crush" => "crush",
        "vibe" | "mistral-vibe" => "vibe",
        "openhands" | "open-hands" => "openhands",
        "rovo-dev" | "rovodev" | "acli" => "rovo-dev",
        "roo-code" | "roo" | "roo-cli" => "roo-code",
        "plandex" | "pdx" => "plandex",
        _ => "claude-code",
    }
}

/// Normalize an OpenAI-compatible base URL so it ends with `/v1`.
pub fn normalize_openai_v1_base_url(base_url: Option<&str>) -> Option<String> {
    let trimmed = base_url.map(str::trim).filter(|s| !s.is_empty())?;
    let without_slash = trimmed.trim_end_matches('/');
    if without_slash.is_empty() {
        return None;
    }
    if without_slash.ends_with("/v1") {
        Some(without_slash.to_string())
    } else {
        Some(format!("{without_slash}/v1"))
    }
}

/// Build `-c` TOML config override arguments for Codex when using Bridge or Custom endpoints.
pub fn codex_custom_provider_config_args(
    credential_mode: CliCredentialMode,
    base_url: Option<&str>,
) -> Vec<String> {
    if credential_mode == CliCredentialMode::Native {
        return Vec::new();
    }
    let Some(api_v1) = normalize_openai_v1_base_url(base_url) else {
        return Vec::new();
    };
    let escaped_url = serde_json::to_string(&api_v1).unwrap_or_else(|_| format!("\"{api_v1}\""));
    vec![
        "-c".to_string(),
        "model_provider=\"mateone_custom\"".to_string(),
        "-c".to_string(),
        format!(
            "model_providers.mateone_custom={{name=\"MateOne Custom\",base_url={escaped_url},wire_api=\"responses\",env_key=\"OPENAI_API_KEY\",requires_openai_auth=false,supports_websockets=false}}"
        ),
    ]
}

pub fn build_cli_env(
    harness_kind: &str,
    credential_mode: CliCredentialMode,
    base_url: Option<&str>,
    api_key: Option<&str>,
    existing_env: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    build_cli_env_for_request(
        harness_kind,
        credential_mode,
        base_url,
        api_key,
        None,
        existing_env,
    )
}

pub fn build_cli_env_for_request(
    harness_kind: &str,
    credential_mode: CliCredentialMode,
    base_url: Option<&str>,
    api_key: Option<&str>,
    model: Option<&str>,
    existing_env: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    let mut env = existing_env.clone();
    let canonical = normalize_harness_kind(harness_kind);

    if credential_mode != CliCredentialMode::Native {
        match canonical {
            "claude-code" => {
                for key in CLAUDE_SENSITIVE_ENV_KEYS {
                    env.remove(*key);
                }
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
                    if !root.is_empty() {
                        env.insert("ANTHROPIC_BASE_URL".to_string(), root.to_string());
                    }
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("ANTHROPIC_API_KEY".to_string(), effective_key.to_string());
            }
            "codex" => {
                for key in CODEX_SENSITIVE_ENV_KEYS {
                    env.remove(*key);
                }
                if let Some(api_v1) = normalize_openai_v1_base_url(base_url) {
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
            }
            "gemini-cli" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert(
                        "GOOGLE_GEMINI_BASE_URL".to_string(),
                        url.trim_end_matches('/').to_string(),
                    );
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("GEMINI_API_KEY".to_string(), effective_key.to_string());
            }
            "opencode" => {
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1.clone());
                    let model_id = model
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && *s != "auto")
                        .unwrap_or("bridge-auto");
                    let cfg = serde_json::json!({
                        "$schema": "https://opencode.ai/config.json",
                        "plugin": [],
                        "provider": {
                            "mateone": {
                                "npm": "@ai-sdk/openai-compatible",
                                "name": "MateOne Bridge",
                                "options": {
                                    "baseURL": api_v1,
                                    "apiKey": effective_key
                                },
                                "models": {
                                    model_id: {
                                        "name": model_id,
                                        "attachment": true,
                                        "modalities": {
                                            "input": ["text", "image"],
                                            "output": ["text"]
                                        }
                                    }
                                }
                            }
                        },
                        "model": format!("mateone/{model_id}")
                    });
                    env.insert("OPENCODE_CONFIG_CONTENT".to_string(), cfg.to_string());
                }
            }
            "kimi-code" => {
                // kimi v2+ uses the KIMI_MODEL_* env overlay for __kimi_env_model__ instead of KIMI_API_KEY
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("KIMI_MODEL_BASE_URL".to_string(), api_v1);
                    env.insert("KIMI_BASE_URL".to_string(), trimmed.to_string());
                    env.insert("OPENAI_BASE_URL".to_string(), trimmed.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("KIMI_MODEL_PROVIDER_TYPE".to_string(), "kimi".to_string());
                env.insert("KIMI_MODEL_API_KEY".to_string(), effective_key.to_string());
                env.insert("KIMI_API_KEY".to_string(), effective_key.to_string());
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                let model_name = model
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("kimi-for-coding");
                env.insert("KIMI_MODEL_NAME".to_string(), model_name.to_string());
                // Isolate bridge home so broken native mcp.json (e.g. unreachable MCP servers) does not stall startup for 30s
                if env.get("KIMI_CODE_HOME").is_none_or(|v| v.trim().is_empty()) {
                    let bridge_home = home_dir()
                        .map(|h| h.join(".mateone").join("kimi-bridge-home"))
                        .unwrap_or_else(|| {
                            std::env::temp_dir().join("mateone-kimi-bridge-home")
                        });
                    let _ = std::fs::create_dir_all(&bridge_home);
                    env.insert(
                        "KIMI_CODE_HOME".to_string(),
                        bridge_home.to_string_lossy().into_owned(),
                    );
                }
            }
            "deepseek-harness" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("DEEPSEEK_BASE_URL".to_string(), api_v1.clone());
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("DEEPSEEK_API_KEY".to_string(), effective_key.to_string());
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
                    env.insert("DEEPSEEK_MODEL".to_string(), m.to_string());
                    env.insert("OPENAI_MODEL".to_string(), m.to_string());
                }
            }
            "qoder" | "qwen-code" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                    env.insert("DASHSCOPE_BASE_URL".to_string(), trimmed.to_string());
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("DASHSCOPE_API_KEY".to_string(), effective_key.to_string());
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
                    env.insert("OPENAI_MODEL".to_string(), m.to_string());
                }
            }
            "taiyi" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert("TAIYI_ENDPOINT".to_string(), url.to_string());
                }
                if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
                    env.insert("TAIYI_TOKEN".to_string(), key.to_string());
                }
            }
            "aider" => {
                if let Some(api_v1) = normalize_openai_v1_base_url(base_url) {
                    env.insert("OPENAI_API_BASE".to_string(), api_v1.clone());
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
            }
            "goose" => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
                    if !root.is_empty() {
                        env.insert("OPENAI_HOST".to_string(), root.to_string());
                    }
                    let api_v1 = normalize_openai_v1_base_url(base_url).unwrap_or_else(|| trimmed.to_string());
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                env.insert("GOOSE_PROVIDER".to_string(), "openai".to_string());
                if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
                    env.insert("GOOSE_MODEL".to_string(), m.to_string());
                }
            }
            _ => {
                if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                    let trimmed = url.trim_end_matches('/');
                    let api_v1 = if trimmed.ends_with("/v1") {
                        trimmed.to_string()
                    } else {
                        format!("{trimmed}/v1")
                    };
                    env.insert("OPENAI_BASE_URL".to_string(), api_v1);
                }
                let effective_key = api_key
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("mateone-local-bridge");
                env.insert("OPENAI_API_KEY".to_string(), effective_key.to_string());
                match canonical {
                    "codebuddy" => {
                        env.insert("CODEBUDDY_API_KEY".to_string(), effective_key.to_string());
                    }
                    "workbuddy" => {
                        env.insert("WORKBUDDY_API_KEY".to_string(), effective_key.to_string());
                        env.insert("CODEBUDDY_API_KEY".to_string(), effective_key.to_string());
                    }
                    "iflow" => {
                        env.insert("IFLOW_API_KEY".to_string(), effective_key.to_string());
                    }
                    "trae" => {
                        env.insert("TRAE_API_KEY".to_string(), effective_key.to_string());
                        env.insert("ARK_API_KEY".to_string(), effective_key.to_string());
                    }
                    "amp" => {
                        env.insert("AMP_API_KEY".to_string(), effective_key.to_string());
                    }
                    "droid" => {
                        env.insert("FACTORY_API_KEY".to_string(), effective_key.to_string());
                    }
                    "cline" => {
                        env.insert("CLINE_API_KEY".to_string(), effective_key.to_string());
                    }
                    "kilo" | "crush" => {
                        if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                            let trimmed = url.trim_end_matches('/');
                            let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
                            if !root.is_empty() {
                                env.insert("ANTHROPIC_BASE_URL".to_string(), root.to_string());
                            }
                        }
                        env.insert("ANTHROPIC_API_KEY".to_string(), effective_key.to_string());
                    }
                    "vibe" => {
                        env.insert("MISTRAL_API_KEY".to_string(), effective_key.to_string());
                    }
                    "openhands" => {
                        env.insert("LLM_API_KEY".to_string(), effective_key.to_string());
                        if let Some(api_v1) = normalize_openai_v1_base_url(base_url) {
                            env.insert("LLM_BASE_URL".to_string(), api_v1);
                        }
                        if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
                            env.insert("LLM_MODEL".to_string(), m.to_string());
                        }
                    }
                    "roo-code" => {
                        if let Some(url) = base_url.map(str::trim).filter(|s| !s.is_empty()) {
                            let trimmed = url.trim_end_matches('/');
                            let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
                            if !root.is_empty() {
                                env.insert("ANTHROPIC_BASE_URL".to_string(), root.to_string());
                            }
                        }
                        env.insert("ANTHROPIC_API_KEY".to_string(), effective_key.to_string());
                        env.insert("ROO_API_KEY".to_string(), effective_key.to_string());
                    }
                    "plandex" => {
                        if let Some(api_v1) = normalize_openai_v1_base_url(base_url) {
                            env.insert("OPENAI_API_BASE".to_string(), api_v1);
                        }
                    }
                    _ => {}
                }
            }
        }
    } else if canonical == "deepseek-harness" {
        if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
            env.insert("DEEPSEEK_MODEL".to_string(), m.to_string());
        }
    }

    // Plain-text terminal & loopback NO_PROXY guards
    env.entry("PYTHONUTF8".to_string())
        .or_insert_with(|| "1".to_string());
    env.entry("PYTHONIOENCODING".to_string())
        .or_insert_with(|| "utf-8".to_string());
    env.insert("TERM".to_string(), "dumb".to_string());
    env.insert("NO_COLOR".to_string(), "1".to_string());

    let mut no_proxy: Vec<String> = env
        .get("NO_PROXY")
        .or_else(|| env.get("no_proxy"))
        .map(|s| {
            s.split(',')
                .map(|p| p.trim().to_string())
                .filter(|p| !p.is_empty())
                .collect()
        })
        .unwrap_or_default();
    for host in ["127.0.0.1", "localhost", "::1"] {
        if !no_proxy.iter().any(|h| h == host) {
            no_proxy.push(host.to_string());
        }
    }
    env.insert("NO_PROXY".to_string(), no_proxy.join(","));
    env.remove("no_proxy");
    env
}

fn normalize_reasoning_effort(raw: Option<&str>) -> Option<&'static str> {
    let normalized = raw.map(str::trim).unwrap_or("").to_ascii_lowercase();
    match normalized.as_str() {
        "minimal" => Some("minimal"),
        "low" => Some("low"),
        "medium" | "med" => Some("medium"),
        "high" => Some("high"),
        "xhigh" => Some("xhigh"),
        "max" => Some("max"),
        _ => None,
    }
}

pub fn build_cli_command_spec(req: &CliTurnStreamRequest) -> CliCommandSpec {
    build_cli_command_spec_with_images(req, &req.prompt, &[])
}

pub fn build_cli_command_spec_with_images(
    req: &CliTurnStreamRequest,
    clean_prompt: &str,
    images: &[ResolvedCliImage],
) -> CliCommandSpec {
    let canonical = normalize_harness_kind(&req.harness_kind);
    let image_paths: Vec<&str> = images
        .iter()
        .filter_map(|img| img.local_path.as_deref())
        .collect();
    let supports_native_image_flag = matches!(canonical, "codex" | "opencode" | "aider") && !image_paths.is_empty();
    let base_prompt_text = if supports_native_image_flag {
        clean_prompt.to_string()
    } else {
        append_image_path_hints(clean_prompt, images)
    };
    let model = req.model.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let effort = normalize_reasoning_effort(req.reasoning_effort.as_deref());
    let resume = req
        .resume_session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let perm = req
        .permission_mode
        .as_deref()
        .map(str::trim)
        .unwrap_or("default");
    let sys_prompt = req
        .system_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let supports_native_sys_prompt = matches!(canonical, "claude-code" | "pi" | "codex");
    let prompt_text = if !supports_native_sys_prompt && resume.is_none() {
        if let Some(sp) = sys_prompt {
            format!("{sp}\n\n---\n\n{base_prompt_text}")
        } else {
            base_prompt_text
        }
    } else {
        base_prompt_text
    };

    match canonical {
        "claude-code" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--include-partial-messages".to_string(),
                "--verbose".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(eff) = effort {
                let claude_eff = match eff {
                    "xhigh" | "max" => "high",
                    "minimal" => "low",
                    other => other,
                };
                args.push("--effort".to_string());
                args.push(claude_eff.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            if let Some(sp) = sys_prompt {
                args.push("--append-system-prompt".to_string());
                args.push(sp.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("plan".to_string());
                }
                "auto" => {
                    args.push("--permission-mode".to_string());
                    args.push("auto".to_string());
                }
                "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("acceptEdits".to_string());
                }
                "bypassPermissions" => {
                    args.push("--dangerously-skip-permissions".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "claude".to_string(),
                args,
            }
        }
        "codex" => {
            let mut args =
                codex_custom_provider_config_args(req.credential_mode, req.base_url.as_deref());
            if let Some(eff) = effort {
                args.push("-c".to_string());
                args.push(format!("model_reasoning_effort=\"{eff}\""));
            }
            if let Some(sid) = resume {
                args.extend([
                    "exec".to_string(),
                    "resume".to_string(),
                    sid.to_string(),
                    "--json".to_string(),
                ]);
                if let Some(m) = model {
                    args.push("--model".to_string());
                    args.push(m.to_string());
                }
                match perm {
                    "bypassPermissions" => {
                        args.push("--dangerously-bypass-approvals-and-sandbox".to_string());
                    }
                    "plan" => {
                        args.push("-c".to_string());
                        args.push("sandbox_mode=\"read-only\"".to_string());
                    }
                    "auto" | "acceptEdits" => {
                        args.push("-c".to_string());
                        args.push("sandbox_mode=\"workspace-write\"".to_string());
                    }
                    _ => {
                        args.push("-c".to_string());
                        args.push("sandbox_mode=\"workspace-write\"".to_string());
                    }
                }
                args.push(prompt_text.clone());
                CliCommandSpec {
                    binary: "codex".to_string(),
                    args,
                }
            } else {
                args.extend([
                    "exec".to_string(),
                    "--json".to_string(),
                    "-C".to_string(),
                    req.cwd.clone(),
                ]);
                for path in &image_paths {
                    args.push("-i".to_string());
                    args.push((*path).to_string());
                }
                if let Some(m) = model {
                    args.push("--model".to_string());
                    args.push(m.to_string());
                }
                if let Some(sp) = sys_prompt {
                    args.push("-c".to_string());
                    args.push(format!(
                        "developer_instructions={}",
                        serde_json::to_string(sp).unwrap_or_default()
                    ));
                }
                match perm {
                    "plan" => {
                        args.push("--sandbox".to_string());
                        args.push("read-only".to_string());
                    }
                    "auto" | "acceptEdits" => {
                        args.push("--approve-for-me".to_string());
                    }
                    "bypassPermissions" => {
                        args.push("--dangerously-bypass-approvals-and-sandbox".to_string());
                    }
                    _ => {
                        args.push("--sandbox".to_string());
                        args.push("workspace-write".to_string());
                    }
                }
                args.push(prompt_text.clone());
                CliCommandSpec {
                    binary: "codex".to_string(),
                    args,
                }
            }
        }
        "pi" => {
            let mut args = vec![
                "--mode".to_string(),
                "json".to_string(),
                "-p".to_string(),
                prompt_text.clone(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--session".to_string());
                args.push(sid.to_string());
            }
            if let Some(sp) = sys_prompt {
                args.push("--append-system-prompt".to_string());
                args.push(sp.to_string());
            }
            CliCommandSpec {
                binary: "pi".to_string(),
                args,
            }
        }
        "gemini-cli" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--skip-trust".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("-r".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--approval-mode".to_string());
                    args.push("plan".to_string());
                }
                "auto" | "acceptEdits" => {
                    args.push("--approval-mode".to_string());
                    args.push("auto_edit".to_string());
                }
                "bypassPermissions" => {
                    args.push("--approval-mode".to_string());
                    args.push("yolo".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "gemini".to_string(),
                args,
            }
        }
        "kimi-code" => {
            // Note: `kimi` rejects combining --prompt with --plan, so use -p + --output-format stream-json cleanly.
            // In Bridge/Custom mode, `kimi` automatically runs `__kimi_env_model__` from KIMI_MODEL_* env vars and
            // rejects passing an unconfigured `-m` alias. In Native mode, only pass `-m` if declared in config.toml.
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if req.credential_mode == CliCredentialMode::Native {
                if let Some(m) = model {
                    let configured = read_kimi_configured_models();
                    if configured.iter().any(|c| c == m) {
                        args.push("-m".to_string());
                        args.push(m.to_string());
                    }
                }
            }
            if let Some(sid) = resume {
                args.push("-S".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "auto" | "acceptEdits" => args.push("-y".to_string()),
                "bypassPermissions" => args.push("--auto".to_string()),
                _ => {}
            }
            CliCommandSpec {
                binary: "kimi".to_string(),
                args,
            }
        }
        "qoder" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "-f".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("-r".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "auto" | "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("auto".to_string());
                }
                "bypassPermissions" => {
                    args.push("--dangerously-skip-permissions".to_string());
                }
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("default".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "qodercli".to_string(),
                args,
            }
        }
        "qwen-code" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("-m".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "auto" | "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("auto".to_string());
                }
                "bypassPermissions" => {
                    args.push("--dangerously-skip-permissions".to_string());
                }
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("default".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "qwen".to_string(),
                args,
            }
        }
        "codebuddy" | "workbuddy" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("plan".to_string());
                }
                "auto" | "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("acceptEdits".to_string());
                }
                "bypassPermissions" => args.push("-y".to_string()),
                _ => {}
            }
            CliCommandSpec {
                binary: canonical.to_string(),
                args,
            }
        }
        "taiyi" => {
            let mut args = vec![
                "exec".to_string(),
                "--json".to_string(),
                "--client".to_string(),
                "mateone".to_string(),
            ];
            let trimmed_cwd = req.cwd.trim();
            if trimmed_cwd.is_empty() || trimmed_cwd == "." {
                args.push("--no-cwd".to_string());
            } else {
                args.push("-C".to_string());
                args.push(trimmed_cwd.to_string());
            }
            if let Some(sid) = resume {
                args.push("--conversation".to_string());
                args.push(sid.to_string());
            }
            let mode = match perm {
                "plan" => "ask",
                "auto" | "acceptEdits" => "auto",
                "bypassPermissions" => "full",
                _ => "standard",
            };
            args.push("--mode".to_string());
            args.push(mode.to_string());
            args.push(prompt_text.clone());
            CliCommandSpec {
                binary: "taiyi".to_string(),
                args,
            }
        }
        "cursor-agent" => {
            let mut args = vec![
                "-p".to_string(),
                prompt_text.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--stream-partial-output".to_string(),
                "--approve-mcps".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if let Some(sid) = resume {
                args.push("--resume".to_string());
                args.push(sid.to_string());
            }
            match perm {
                "plan" => args.push("--plan".to_string()),
                "bypassPermissions" => args.push("-f".to_string()),
                _ => {}
            }
            CliCommandSpec {
                binary: "cursor-agent".to_string(),
                args,
            }
        }
        "deepseek-harness" => CliCommandSpec {
            binary: "dsh".to_string(),
            args: vec![
                "--profile".to_string(),
                "headless".to_string(),
                prompt_text.clone(),
            ],
        },
        "iflow" | "trae" => {
            let mut args = vec!["-p".to_string(), prompt_text.clone()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            CliCommandSpec {
                binary: canonical.to_string(),
                args,
            }
        }
        "aider" => {
            let mut args = vec![
                "--yes-always".to_string(),
                "--no-auto-commits".to_string(),
                "--no-pretty".to_string(),
                "--no-fancy-input".to_string(),
                "--no-check-update".to_string(),
            ];
            if perm == "plan" {
                args.push("--chat-mode".to_string());
                args.push("ask".to_string());
            }
            if let Some(m) = model {
                let effective_model = if req.credential_mode != CliCredentialMode::Native && !m.contains('/') {
                    format!("openai/{m}")
                } else {
                    m.to_string()
                };
                args.push("--model".to_string());
                args.push(effective_model);
            }
            if let Some(eff) = effort {
                args.push("--reasoning-effort".to_string());
                args.push(eff.to_string());
            }
            for path in &image_paths {
                args.push("--read".to_string());
                args.push((*path).to_string());
            }
            args.push("--message".to_string());
            args.push(prompt_text);
            CliCommandSpec {
                binary: "aider".to_string(),
                args,
            }
        }
        "github-copilot" => {
            let mut args = vec!["-p".to_string(), prompt_text, "--silent".to_string()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if perm == "bypassPermissions" {
                args.push("--allow-all-tools".to_string());
            }
            CliCommandSpec {
                binary: "copilot".to_string(),
                args,
            }
        }
        "goose" => {
            let mut args = vec![
                "run".to_string(),
                "--no-session".to_string(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push("-t".to_string());
            args.push(prompt_text);
            CliCommandSpec {
                binary: "goose".to_string(),
                args,
            }
        }
        "amp" => {
            let mut args = vec!["-x".to_string(), prompt_text, "--stream-json".to_string()];
            if perm == "bypassPermissions" {
                args.push("--dangerously-allow-all".to_string());
            }
            CliCommandSpec {
                binary: "amp".to_string(),
                args,
            }
        }
        "droid" => {
            let mut args = vec![
                "exec".to_string(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            match perm {
                "plan" => {
                    args.push("--auto".to_string());
                    args.push("low".to_string());
                }
                "auto" | "acceptEdits" => {
                    args.push("--auto".to_string());
                    args.push("medium".to_string());
                }
                "bypassPermissions" => {
                    args.push("--auto".to_string());
                    args.push("high".to_string());
                }
                _ => {}
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "droid".to_string(),
                args,
            }
        }
        "cline" => {
            let mut args = vec!["-y".to_string(), prompt_text, "--output-format".to_string(), "json".to_string()];
            if perm == "plan" {
                args.push("--plan".to_string());
            }
            CliCommandSpec {
                binary: "cline".to_string(),
                args,
            }
        }
        "kiro" => {
            let mut args = vec!["chat".to_string(), "--no-interactive".to_string()];
            if perm == "bypassPermissions" {
                args.push("--trust-all-tools".to_string());
            }
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "kiro-cli".to_string(),
                args,
            }
        }
        "auggie" => {
            let mut args = vec!["--print".to_string(), "--quiet".to_string()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "auggie".to_string(),
                args,
            }
        }
        "kilo" => {
            let mut args = vec!["run".to_string(), "--auto".to_string()];
            if perm == "plan" {
                args.push("--mode".to_string());
                args.push("ask".to_string());
            }
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "kilo".to_string(),
                args,
            }
        }
        "crush" => {
            let mut args = vec!["run".to_string()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "crush".to_string(),
                args,
            }
        }
        "vibe" => {
            let mut args = vec!["-p".to_string(), prompt_text];
            if perm == "bypassPermissions" {
                args.push("--auto-approve".to_string());
            }
            CliCommandSpec {
                binary: "vibe".to_string(),
                args,
            }
        }
        "openhands" => {
            let mut args = vec!["--headless".to_string(), "-t".to_string(), prompt_text];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            CliCommandSpec {
                binary: "openhands".to_string(),
                args,
            }
        }
        "rovo-dev" => {
            let mut args = vec!["rovodev".to_string(), "run".to_string(), prompt_text];
            match perm {
                "auto" | "acceptEdits" => {
                    args.push("--permission-mode".to_string());
                    args.push("auto".to_string());
                }
                "bypassPermissions" => {
                    args.push("--dangerously-skip-permissions".to_string());
                }
                "plan" => {
                    args.push("--permission-mode".to_string());
                    args.push("default".to_string());
                }
                _ => {}
            }
            CliCommandSpec {
                binary: "acli".to_string(),
                args,
            }
        }
        "roo-code" => {
            let mut args = vec![
                "--print".to_string(),
                "--output-format".to_string(),
                "stream-json".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            if perm == "plan" {
                args.push("--mode".to_string());
                args.push("ask".to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "roo".to_string(),
                args,
            }
        }
        "plandex" => {
            let mut args = vec!["tell".to_string(), prompt_text];
            if perm == "plan" {
                args.push("--no-auto-apply".to_string());
            } else if perm == "bypassPermissions" {
                args.push("--auto-confirm".to_string());
            }
            CliCommandSpec {
                binary: "plandex".to_string(),
                args,
            }
        }
        _ => {
            let mut args = vec!["run".to_string()];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            for path in &image_paths {
                args.push("-f".to_string());
                args.push((*path).to_string());
            }
            args.push(prompt_text);
            CliCommandSpec {
                binary: "opencode".to_string(),
                args,
            }
        }
    }
}

pub(crate) fn classify_cli_error(canonical: &str, stderr_text: &str, exit_code: i32) -> String {
    let trimmed = stderr_text.trim();
    let lower = trimmed.to_ascii_lowercase();
    let is_auth_err = [
        "has no credential configured",
        "not logged in",
        "login required",
        "authentication required",
        "please set an auth method",
        "auth method",
        "gemini api key is missing",
        "missing or not configured",
        "opencode auth login",
        "qodercli login",
        "no credentials",
        "run 'agent login'",
        "agent login",
        "cursor_api_key",
        "gemini_api_key",
        "deepseek_api_key",
        "unauthorized",
        "invalid api key",
        "no api key",
        "401",
    ]
    .iter()
    .any(|needle| lower.contains(needle));

    if is_auth_err {
        let login_hint = match canonical {
            "kimi-code" => "kimi login（中国区可使用 kimi login --region mainland-cn）",
            "deepseek-harness" => "export DEEPSEEK_API_KEY=<your-key>（或执行 npx @deepseek-ai/dsh web 配置）",
            "claude-code" => "claude login",
            "codex" => "codex login",
            "qoder" => "qodercli login",
            "gemini-cli" => "gemini",
            "qwen-code" => "qwen",
            "cursor-agent" => "cursor-agent login",
            "opencode" => "opencode auth login",
            "codebuddy" => "codebuddy",
            "workbuddy" => "workbuddy",
            "taiyi" => "taiyi doctor（请先打开「太一工作」桌面端并开启本机智能体访问）",
            "iflow" => "iflow",
            "trae" => "trae",
            "aider" => "export OPENAI_API_KEY=<your-key>",
            "github-copilot" => "copilot /login",
            "goose" => "goose configure",
            "amp" => "amp login",
            "droid" => "droid",
            "cline" => "cline auth",
            "kiro" => "kiro-cli login",
            "auggie" => "auggie login",
            "kilo" => "kilo auth",
            "crush" => "export OPENAI_API_KEY=<your-key>",
            "vibe" => "export MISTRAL_API_KEY=<your-key>",
            "openhands" => "export LLM_API_KEY=<your-key>",
            "rovo-dev" => "acli rovodev auth login",
            "roo-code" => "roo auth",
            "plandex" => "export OPENAI_API_KEY=<your-key>",
            _ => "对应的 CLI 登录命令",
        };
        return format!(
            "[CLI_LOGIN_REQUIRED] {canonical} 当前缺少可用登录凭证。请在终端执行 `{login_hint}` 完成登录，或点击下方「改用 Bridge 代理模式」（也可在输入框「对话模式与偏好 -> 本机 CLI 权限与凭据 -> 高级凭据」中切换）。\n原始信息: {trimmed}"
        );
    }

    let is_context_overflow = [
        "413",
        "payload too large",
        "request entity too large",
        "request_too_large",
        "context_length_exceeded",
        "maximum context length",
        "prompt is too long",
        "context window exceeded",
        "too many tokens",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if is_context_overflow {
        return format!(
            "[CLI_CONTEXT_OVERFLOW] {canonical} 当前会话上下文或请求体超出模型上限，请点击「压缩上下文」或开启新会话后重试。\n原始信息: {trimmed}"
        );
    }

    let is_rate_limited = [
        "429",
        "rate limit",
        "rate_limit",
        "too many requests",
        "quota exceeded",
        "insufficient_quota",
        "overloaded_error",
        "capacity exhausted",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if is_rate_limited {
        return format!(
            "[CLI_RATE_LIMITED] {canonical} 触发限流或额度不足，请稍后重试，或点击下方切换其他模型/引擎。\n原始信息: {trimmed}"
        );
    }

    let is_model_unavailable = [
        "model_not_found",
        "model not found",
        "unsupported model",
        "invalid model",
        "unknown model",
        "does not have access to model",
        "model is not supported",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if is_model_unavailable {
        return format!(
            "[CLI_MODEL_UNAVAILABLE] {canonical} 请求的模型当前不可用，请换选其他模型或切换为「Bridge 代理模式」。\n原始信息: {trimmed}"
        );
    }

    let is_upstream_unreachable = [
        "upstream_loopback_refused",
        "econnrefused",
        "connection refused",
        "failed to connect",
        "502 bad gateway",
        "503 service unavailable",
        "504 gateway timeout",
        "gateway timeout",
        "dns error",
        "network error",
        "timed out",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if is_upstream_unreachable {
        return format!(
            "[CLI_UPSTREAM_UNREACHABLE] {canonical} 无法连接到上游服务或本机代理，请检查网络、Magpie / Ollama 或重试。\n原始信息: {trimmed}"
        );
    }

    if !trimmed.is_empty() {
        trimmed.to_string()
    } else {
        format!("CLI exited with status code {exit_code}")
    }
}

pub(crate) fn format_empty_cli_output_error(
    canonical: &str,
    stderr_text: &str,
    exit_code: i32,
) -> String {
    if !stderr_text.trim().is_empty() {
        classify_cli_error(canonical, stderr_text, exit_code)
    } else {
        format!(
            "{canonical} exited with status code {exit_code} without producing any output. Check CLI login, model config, or switch to Bridge mode."
        )
    }
}
