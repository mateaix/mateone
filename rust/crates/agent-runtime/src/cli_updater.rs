use std::process::Stdio;
use std::time::Duration;

use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::cli_adapter::{inspect_local_cli_harnesses, CliPeerDescriptor};

const CHECK_TIMEOUT_SECS: u64 = 6;
const UPDATE_EXEC_TIMEOUT_SECS: u64 = 180;

#[derive(Debug, Clone, Copy)]
struct CliPackageSpec {
    kind: &'static str,
    npm_package: Option<&'static str>,
    brew_formula: Option<&'static str>,
}

const CLI_PACKAGE_SPECS: &[CliPackageSpec] = &[
    CliPackageSpec {
        kind: "claude-code",
        npm_package: Some("@anthropic-ai/claude-code"),
        brew_formula: Some("claude-code"),
    },
    CliPackageSpec {
        kind: "codex",
        npm_package: Some("@openai/codex"),
        brew_formula: Some("codex"),
    },
    CliPackageSpec {
        kind: "gemini-cli",
        npm_package: Some("@google/gemini-cli"),
        brew_formula: Some("gemini-cli"),
    },
    CliPackageSpec {
        kind: "qwen-code",
        npm_package: Some("@qwen-code/qwen-code"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "qoder",
        npm_package: Some("@qoder-ai/qodercli"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "codebuddy",
        npm_package: Some("@tencent-ai/codebuddy-code"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "deepseek-harness",
        npm_package: Some("@deepseek-ai/dsh"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "iflow",
        npm_package: Some("@iflow-ai/iflow-cli"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "trae",
        npm_package: Some("@trae-ai/cli"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "opencode",
        npm_package: Some("opencode-ai"),
        brew_formula: Some("opencode"),
    },
    CliPackageSpec {
        kind: "aider",
        npm_package: None,
        brew_formula: Some("aider"),
    },
    CliPackageSpec {
        kind: "github-copilot",
        npm_package: Some("@github/copilot"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "goose",
        npm_package: None,
        brew_formula: Some("block-goose-cli"),
    },
    CliPackageSpec {
        kind: "amp",
        npm_package: Some("@sourcegraph/amp"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "cline",
        npm_package: Some("cline"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "auggie",
        npm_package: Some("@augmentcode/auggie"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "kilo",
        npm_package: Some("@kilocode/cli"),
        brew_formula: None,
    },
    CliPackageSpec {
        kind: "crush",
        npm_package: None,
        brew_formula: Some("crush"),
    },
    CliPackageSpec {
        kind: "rovo-dev",
        npm_package: None,
        brew_formula: Some("acli"),
    },
    CliPackageSpec {
        kind: "roo-code",
        npm_package: Some("@roo-code/cli"),
        brew_formula: None,
    },
];

fn lookup_package_spec(kind: &str) -> Option<&'static CliPackageSpec> {
    CLI_PACKAGE_SPECS.iter().find(|s| s.kind == kind)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliUpdatePlan {
    pub can_auto_update: bool,
    pub program: Option<String>,
    pub args: Vec<String>,
    pub working_dir: Option<String>,
    pub update_command: Option<String>,
    pub read_only_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliUpdateCheckItem {
    pub kind: String,
    pub display_name: String,
    pub current_version: Option<String>,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub install_source: Option<String>,
    pub writable: bool,
    pub can_auto_update: bool,
    pub update_command: Option<String>,
    pub read_only_reason: Option<String>,
    pub check_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliUpdateRunResult {
    pub kind: String,
    pub ok: bool,
    pub command: String,
    pub previous_version: Option<String>,
    pub new_version: Option<String>,
    pub output: String,
    pub error: Option<String>,
}

pub fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    for token in raw.split(|c: char| !(c.is_ascii_alphanumeric() || c == '.' || c == '-')) {
        let trimmed = token.trim_start_matches(['v', 'V']);
        let base = trimmed.split('-').next().unwrap_or("");
        let mut parts = base.split('.');
        let (Some(maj), Some(min), Some(pat)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        if parts.next().is_some() {
            continue;
        }
        if let (Ok(a), Ok(b), Ok(c)) = (maj.parse::<u64>(), min.parse::<u64>(), pat.parse::<u64>()) {
            return Some((a, b, c));
        }
    }
    None
}

pub fn is_newer_version(current: Option<&str>, latest: Option<&str>) -> bool {
    let (Some(cur), Some(lat)) = (current, latest) else {
        return false;
    };
    let (Some(c_ver), Some(l_ver)) = (parse_semver_tuple(cur), parse_semver_tuple(lat)) else {
        return false;
    };
    l_ver > c_ver
}

pub fn extract_failure_reason(stderr: &str, stdout: &str, exit_code: i32) -> String {
    let combined = format!("{stderr}\n{stdout}");
    let mut prioritized: Vec<&str> = Vec::new();
    for line in combined.lines() {
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        let lower = t.to_ascii_lowercase();
        if lower.starts_with("npm error")
            || lower.starts_with("npm err!")
            || lower.starts_with("error:")
            || lower.contains("eacces")
            || lower.contains("eperm")
            || lower.contains("enotfound")
            || lower.contains("etarget")
        {
            prioritized.push(t);
        }
    }
    let chosen = if !prioritized.is_empty() {
        prioritized
            .into_iter()
            .take(3)
            .collect::<Vec<_>>()
            .join(" | ")
    } else {
        combined
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .take(3)
            .collect::<Vec<_>>()
            .join(" | ")
    };

    if chosen.is_empty() {
        return format!("Package manager exited with code {exit_code}");
    }
    chosen.chars().take(320).collect()
}

pub fn build_update_plan(peer: &CliPeerDescriptor) -> CliUpdatePlan {
    let spec = lookup_package_spec(&peer.kind);
    let source = peer.install_source.as_deref().unwrap_or("standalone");
    let writable = peer.writable.unwrap_or(true);

    if source == "app-bundle" {
        return CliUpdatePlan {
            can_auto_update: false,
            program: None,
            args: Vec::new(),
            working_dir: None,
            update_command: None,
            read_only_reason: Some(
                "Managed by desktop app bundle; update through the parent application.".to_string(),
            ),
        };
    }

    let (program, args, cmd_str) = match source {
        "homebrew" => match spec.and_then(|s| s.brew_formula) {
            Some(formula) => (
                Some("brew".to_string()),
                vec!["upgrade".to_string(), formula.to_string()],
                Some(format!("brew upgrade {formula}")),
            ),
            None => (None, Vec::new(), peer.install_hint.clone()),
        },
        "volta" => match spec.and_then(|s| s.npm_package) {
            Some(pkg) => {
                let target = format!("{pkg}@latest");
                (
                    Some("volta".to_string()),
                    vec!["install".to_string(), target.clone()],
                    Some(format!("volta install {target}")),
                )
            }
            None => (None, Vec::new(), peer.install_hint.clone()),
        },
        "mise" => match spec.and_then(|s| s.npm_package) {
            Some(pkg) => {
                let target = format!("npm:{pkg}");
                (
                    Some("mise".to_string()),
                    vec!["upgrade".to_string(), target.clone()],
                    Some(format!("mise upgrade {target}")),
                )
            }
            None => (None, Vec::new(), peer.install_hint.clone()),
        },
        "npm" => match spec.and_then(|s| s.npm_package) {
            Some(pkg) => {
                let target = format!("{pkg}@latest");
                (
                    Some("npm".to_string()),
                    vec!["install".to_string(), "-g".to_string(), target.clone()],
                    Some(format!("npm install -g {target}")),
                )
            }
            None => (None, Vec::new(), peer.install_hint.clone()),
        },
        _ => (None, Vec::new(), peer.install_hint.clone()),
    };

    if !writable {
        return CliUpdatePlan {
            can_auto_update: false,
            program: None,
            args: Vec::new(),
            working_dir: None,
            update_command: cmd_str,
            read_only_reason: Some(
                "Installed in a read-only or root-owned location; upgrade manually or reinstall in user space."
                    .to_string(),
            ),
        };
    }

    let can_auto_update = program.is_some();
    let working_dir = peer
        .resolved_path
        .as_deref()
        .and_then(|p| std::path::Path::new(p).parent())
        .map(|p| p.display().to_string());

    CliUpdatePlan {
        can_auto_update,
        program,
        args,
        working_dir,
        update_command: cmd_str,
        read_only_reason: None,
    }
}

async fn fetch_homebrew_latest(formula: &str) -> Result<String, String> {
    let mut cmd = Command::new("brew");
    cmd.args(["info", "--json=v2", formula])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let out = tokio::time::timeout(Duration::from_secs(CHECK_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "brew info timed out".to_string())?
        .map_err(|e| format!("brew info failed: {e}"))?;
    if !out.status.success() {
        return Err(extract_failure_reason(
            &String::from_utf8_lossy(&out.stderr),
            &String::from_utf8_lossy(&out.stdout),
            out.status.code().unwrap_or(1),
        ));
    }
    let val: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("invalid brew JSON: {e}"))?;
    val.get("formulae")
        .and_then(|v| v.get(0))
        .and_then(|f| f.get("versions"))
        .and_then(|v| v.get("stable"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("stable version missing for formula {formula}"))
}

async fn fetch_npm_latest(http: &reqwest::Client, pkg: &str) -> Result<String, String> {
    let url = format!("https://registry.npmjs.org/{pkg}/latest");
    let resp = tokio::time::timeout(Duration::from_secs(CHECK_TIMEOUT_SECS), http.get(&url).send())
        .await
        .map_err(|_| "registry lookup timed out".to_string())?
        .map_err(|e| format!("registry lookup failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("registry HTTP {}", resp.status().as_u16()));
    }
    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("invalid registry response: {e}"))?;
    val.get("version")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("latest version missing for {pkg}"))
}

pub async fn check_local_cli_updates(http: &reqwest::Client) -> Vec<CliUpdateCheckItem> {
    let peers = inspect_local_cli_harnesses().await;
    let futs = peers.into_iter().filter(|p| p.available).map(|peer| {
        let client = http.clone();
        async move {
            let plan = build_update_plan(&peer);
            let spec = lookup_package_spec(&peer.kind);
            let source = peer.install_source.as_deref().unwrap_or("standalone");

            let (latest_version, check_error) = if source == "homebrew" {
                match spec.and_then(|s| s.brew_formula) {
                    Some(formula) => match fetch_homebrew_latest(formula).await {
                        Ok(v) => (Some(v), None),
                        Err(e) => (None, Some(e)),
                    },
                    None => (None, None),
                }
            } else if matches!(source, "npm" | "volta" | "mise") {
                match spec.and_then(|s| s.npm_package) {
                    Some(pkg) => match fetch_npm_latest(&client, pkg).await {
                        Ok(v) => (Some(v), None),
                        Err(e) => (None, Some(e)),
                    },
                    None => (None, None),
                }
            } else {
                (None, None)
            };

            let update_available =
                is_newer_version(peer.version.as_deref(), latest_version.as_deref());

            CliUpdateCheckItem {
                kind: peer.kind,
                display_name: peer.display_name,
                current_version: peer.version,
                latest_version,
                update_available,
                install_source: peer.install_source,
                writable: peer.writable.unwrap_or(true),
                can_auto_update: plan.can_auto_update,
                update_command: plan.update_command,
                read_only_reason: plan.read_only_reason,
                check_error,
            }
        }
    });

    futures::future::join_all(futs).await
}

pub async fn execute_local_cli_update(
    kind: &str,
) -> Result<CliUpdateRunResult, (StatusCode, String)> {
    let target_kind = kind.trim();
    let peers = inspect_local_cli_harnesses().await;
    let Some(peer) = peers.into_iter().find(|p| p.kind == target_kind) else {
        return Err((
            StatusCode::NOT_FOUND,
            format!("Unknown CLI peer: {target_kind}"),
        ));
    };
    if !peer.available {
        return Err((
            StatusCode::BAD_REQUEST,
            format!("{} is not installed on this machine", peer.display_name),
        ));
    }

    let plan = build_update_plan(&peer);
    if !plan.can_auto_update {
        let msg = plan.read_only_reason.unwrap_or_else(|| {
            match &plan.update_command {
                Some(cmd) => format!("Automatic update unavailable; run `{cmd}` manually."),
                None => "Automatic update is not supported for this standalone install.".to_string(),
            }
        });
        return Err((StatusCode::BAD_REQUEST, msg));
    }

    let program = plan.program.unwrap_or_default();
    let command_label = plan
        .update_command
        .unwrap_or_else(|| format!("{program} {}", plan.args.join(" ")));
    let previous_version = peer.version.clone();

    let mut cmd = Command::new(&program);
    cmd.args(&plan.args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = plan.working_dir.as_deref() {
        let path = std::path::Path::new(dir);
        if path.is_dir() {
            cmd.current_dir(path);
        }
    }

    let out = match tokio::time::timeout(Duration::from_secs(UPDATE_EXEC_TIMEOUT_SECS), cmd.output())
        .await
    {
        Ok(Ok(o)) => o,
        Ok(Err(err)) => {
            return Ok(CliUpdateRunResult {
                kind: target_kind.to_string(),
                ok: false,
                command: command_label,
                previous_version,
                new_version: None,
                output: String::new(),
                error: Some(format!("Failed to start {program}: {err}")),
            });
        }
        Err(_) => {
            return Ok(CliUpdateRunResult {
                kind: target_kind.to_string(),
                ok: false,
                command: command_label.clone(),
                previous_version,
                new_version: None,
                output: String::new(),
                error: Some(format!(
                    "Update timed out after {UPDATE_EXEC_TIMEOUT_SECS}s while running `{command_label}`"
                )),
            });
        }
    };

    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() {
        let code = out.status.code().unwrap_or(1);
        return Ok(CliUpdateRunResult {
            kind: target_kind.to_string(),
            ok: false,
            command: command_label,
            previous_version,
            new_version: None,
            output: stdout.chars().take(1200).collect(),
            error: Some(extract_failure_reason(&stderr, &stdout, code)),
        });
    }

    let new_version = inspect_local_cli_harnesses()
        .await
        .into_iter()
        .find(|p| p.kind == target_kind)
        .and_then(|p| p.version);

    Ok(CliUpdateRunResult {
        kind: target_kind.to_string(),
        ok: true,
        command: command_label,
        previous_version,
        new_version,
        output: stdout.trim().chars().take(1200).collect(),
        error: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli_adapter::CliCapabilities;

    fn dummy_peer(kind: &str, install_source: &str, writable: bool) -> CliPeerDescriptor {
        CliPeerDescriptor {
            kind: kind.to_string(),
            binary: kind.to_string(),
            display_name: kind.to_string(),
            region: "global".to_string(),
            vendor: "Test".to_string(),
            brand_key: kind.to_string(),
            available: true,
            version: Some("1.0.0".to_string()),
            resolved_path: Some("/Users/dev/.local/bin/codex".to_string()),
            logged_in: true,
            auth_summary: None,
            login_command: None,
            protocol: "stdio".to_string(),
            install_hint: Some("npm i -g @openai/codex".to_string()),
            install_source: Some(install_source.to_string()),
            writable: Some(writable),
            default_models: Vec::new(),
            detected_model: None,
            capabilities: CliCapabilities {
                streaming: true,
                tools: true,
                resume: false,
                worktrees: false,
                plan_mode: false,
                effort: false,
                custom_base_url: false,
                cancel: false,
                permission_modes: Vec::new(),
            },
        }
    }

    #[test]
    fn parses_semver_and_detects_newer_versions() {
        assert_eq!(parse_semver_tuple("codex-cli 0.42.1"), Some((0, 42, 1)));
        assert_eq!(parse_semver_tuple("v2.1.0 (Claude Code)"), Some((2, 1, 0)));
        assert!(is_newer_version(Some("0.42.1"), Some("0.43.0")));
        assert!(!is_newer_version(Some("0.43.0"), Some("0.43.0")));
        assert!(!is_newer_version(Some("1.0.0"), Some("0.99.9")));
    }

    #[test]
    fn builds_package_manager_aware_update_plans() {
        let brew = build_update_plan(&dummy_peer("codex", "homebrew", true));
        assert!(brew.can_auto_update);
        assert_eq!(brew.program.as_deref(), Some("brew"));
        assert_eq!(brew.args, vec!["upgrade", "codex"]);

        let volta = build_update_plan(&dummy_peer("codex", "volta", true));
        assert!(volta.can_auto_update);
        assert_eq!(volta.program.as_deref(), Some("volta"));
        assert_eq!(volta.args, vec!["install", "@openai/codex@latest"]);

        let mise = build_update_plan(&dummy_peer("gemini-cli", "mise", true));
        assert!(mise.can_auto_update);
        assert_eq!(mise.program.as_deref(), Some("mise"));
        assert_eq!(mise.args, vec!["upgrade", "npm:@google/gemini-cli"]);

        let npm_ro = build_update_plan(&dummy_peer("codex", "npm", false));
        assert!(!npm_ro.can_auto_update);
        assert!(npm_ro.read_only_reason.is_some());
        assert_eq!(npm_ro.update_command.as_deref(), Some("npm install -g @openai/codex@latest"));

        let app_bundle = build_update_plan(&dummy_peer("workbuddy", "app-bundle", true));
        assert!(!app_bundle.can_auto_update);
        assert!(app_bundle.read_only_reason.is_some());
    }

    #[test]
    fn extracts_npm_and_brew_failure_reason() {
        let stderr = "npm notice New patch version of npm available\nnpm error code EACCES\nnpm error syscall rename /usr/local/lib/node_modules\n";
        let reason = extract_failure_reason(stderr, "", 1);
        assert!(reason.contains("npm error code EACCES"));
        assert!(!reason.contains("npm notice"));
    }
}
