use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::process::Command;

const MAX_OUTPUT_BYTES: usize = 64 * 1024;
const DESTRUCTIVE_PATTERNS: &[&str] = &[
    "rm -rf /",
    "rm -rf ~",
    "mkfs",
    "dd if=",
    ":(){",
    "shutdown",
    "reboot",
    "halt",
    "> /dev/sd",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliHarnessAvailability {
    pub kind: String,
    pub binary: String,
    pub available: bool,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellExecRequest {
    pub root: String,
    pub command: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellExecResult {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
    pub blocked: bool,
    pub blocked_reason: Option<String>,
}

pub(crate) fn check_destructive_command(command: &str) -> Option<&'static str> {
    let normalized = command.to_ascii_lowercase();
    DESTRUCTIVE_PATTERNS
        .iter()
        .copied()
        .find(|pattern| normalized.contains(pattern))
}

fn truncate_output(bytes: Vec<u8>) -> String {
    if bytes.len() <= MAX_OUTPUT_BYTES {
        return String::from_utf8_lossy(&bytes).into_owned();
    }
    let mut s = String::from_utf8_lossy(&bytes[..MAX_OUTPUT_BYTES]).into_owned();
    s.push_str("\n...[output truncated at 64KB]");
    s
}

async fn probe_single_cli(kind: &str, binary: &str) -> CliHarnessAvailability {
    let mut cmd = Command::new(binary);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    match tokio::time::timeout(Duration::from_millis(800), cmd.output()).await {
        Ok(Ok(out)) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout);
            let version = text
                .lines()
                .next()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            CliHarnessAvailability {
                kind: kind.to_string(),
                binary: binary.to_string(),
                available: true,
                version,
            }
        }
        _ => CliHarnessAvailability {
            kind: kind.to_string(),
            binary: binary.to_string(),
            available: false,
            version: None,
        },
    }
}

pub async fn detect_local_cli_harnesses() -> Vec<CliHarnessAvailability> {
    let (claude, codex, pi) = tokio::join!(
        probe_single_cli("claude-code", "claude"),
        probe_single_cli("codex", "codex"),
        probe_single_cli("pi", "pi"),
    );
    vec![claude, codex, pi]
}

pub async fn run_workspace_command(
    root: &str,
    command: &str,
    timeout_secs: u64,
) -> ShellExecResult {
    let trimmed_cmd = command.trim();
    if trimmed_cmd.is_empty() {
        return ShellExecResult {
            exit_code: 2,
            stdout: String::new(),
            stderr: "command must not be empty".to_string(),
            duration_ms: 0,
            blocked: true,
            blocked_reason: Some("empty command".to_string()),
        };
    }

    if let Some(pattern) = check_destructive_command(trimmed_cmd) {
        return ShellExecResult {
            exit_code: 126,
            stdout: String::new(),
            stderr: format!("Blocked potentially destructive pattern: {pattern}"),
            duration_ms: 0,
            blocked: true,
            blocked_reason: Some(format!("Matched destructive command pattern: {pattern}")),
        };
    }

    let root_path = Path::new(root.trim());
    let canonical_root = match tokio::fs::canonicalize(root_path).await {
        Ok(p) if p.is_dir() => p,
        _ => {
            return ShellExecResult {
                exit_code: 1,
                stdout: String::new(),
                stderr: format!("Invalid workspace directory: {}", root.trim()),
                duration_ms: 0,
                blocked: false,
                blocked_reason: None,
            };
        }
    };

    let clamped_timeout = timeout_secs.clamp(1, 30);
    let started = Instant::now();

    let mut proc_cmd = if cfg!(target_os = "windows") {
        let mut c = Command::new("cmd");
        c.args(["/C", trimmed_cmd]);
        c
    } else {
        let mut c = Command::new("/bin/sh");
        c.args(["-lc", trimmed_cmd]);
        c
    };
    proc_cmd
        .current_dir(&canonical_root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    match tokio::time::timeout(Duration::from_secs(clamped_timeout), proc_cmd.output()).await {
        Ok(Ok(output)) => ShellExecResult {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: truncate_output(output.stdout),
            stderr: truncate_output(output.stderr),
            duration_ms: started.elapsed().as_millis() as u64,
            blocked: false,
            blocked_reason: None,
        },
        Ok(Err(err)) => ShellExecResult {
            exit_code: 1,
            stdout: String::new(),
            stderr: format!("Failed to spawn command: {err}"),
            duration_ms: started.elapsed().as_millis() as u64,
            blocked: false,
            blocked_reason: None,
        },
        Err(_) => ShellExecResult {
            exit_code: 124,
            stdout: String::new(),
            stderr: format!("Command timed out after {clamped_timeout}s"),
            duration_ms: started.elapsed().as_millis() as u64,
            blocked: false,
            blocked_reason: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn safe_command_executes_and_returns_stdout() {
        let res = run_workspace_command(".", "echo mateone-ok", 5).await;
        assert!(!res.blocked);
        assert_eq!(res.exit_code, 0);
        assert_eq!(res.stdout.trim(), "mateone-ok");
    }

    #[tokio::test]
    async fn destructive_command_is_blocked_without_running() {
        let res = run_workspace_command(".", "rm -rf /", 5).await;
        assert!(res.blocked);
        assert_eq!(res.exit_code, 126);
        assert!(res.blocked_reason.as_deref().unwrap_or("").contains("rm -rf /"));
    }

    #[tokio::test]
    async fn local_cli_detection_returns_all_three_harnesses() {
        let found = detect_local_cli_harnesses().await;
        assert_eq!(found.len(), 3);
        assert_eq!(found[0].kind, "claude-code");
        assert_eq!(found[1].kind, "codex");
        assert_eq!(found[2].kind, "pi");
    }
}
