use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use tokio::sync::Semaphore;

const MAX_OUTPUT_BYTES: usize = 64 * 1024;
static HEAVY_COMMAND_SEMAPHORE: OnceLock<Arc<Semaphore>> = OnceLock::new();
static HEAVY_COMMAND_LIMIT: OnceLock<usize> = OnceLock::new();
static ACTIVE_HEAVY_COMMANDS: AtomicUsize = AtomicUsize::new(0);

fn heavy_command_limit() -> usize {
    *HEAVY_COMMAND_LIMIT.get_or_init(|| {
        let cpus = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        (cpus / 4).clamp(1, 4)
    })
}

fn heavy_command_semaphore() -> Arc<Semaphore> {
    Arc::clone(
        HEAVY_COMMAND_SEMAPHORE.get_or_init(|| Arc::new(Semaphore::new(heavy_command_limit()))),
    )
}

struct HeavyPermitGuard {
    _permit: tokio::sync::OwnedSemaphorePermit,
}

impl Drop for HeavyPermitGuard {
    fn drop(&mut self) {
        ACTIVE_HEAVY_COMMANDS.fetch_sub(1, Ordering::AcqRel);
    }
}

pub fn heavy_command_concurrency_stats() -> (usize, usize) {
    (
        ACTIVE_HEAVY_COMMANDS.load(Ordering::Acquire),
        heavy_command_limit(),
    )
}

pub fn is_heavy_command(command: &str) -> bool {
    let lower = command.trim().to_ascii_lowercase();
    const HEAVY_SUBSTRINGS: &[&str] = &[
        "cargo build",
        "cargo test",
        "cargo check",
        "cargo clippy",
        "cargo doc",
        "rustc ",
        "npm install",
        "npm ci",
        "npm run build",
        "npm test",
        "pnpm install",
        "pnpm build",
        "pnpm test",
        "yarn install",
        "yarn build",
        "yarn test",
        "bun install",
        "bun build",
        "bun test",
        "vitest",
        "jest",
        "pytest",
        "docker build",
        "xcodebuild",
        "webpack",
        "vite build",
        "cmake --build",
        "go build",
        "go test",
        "gradle",
        "mvn ",
    ];
    if HEAVY_SUBSTRINGS.iter().any(|p| lower.contains(p)) {
        return true;
    }
    lower
        .split(|c: char| c.is_whitespace() || c == '&' || c == '|' || c == ';')
        .any(|tok| matches!(tok, "tsc" | "make"))
}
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

pub(crate) fn collapse_carriage_return_progress(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    let has_bare_cr = {
        let bytes = text.as_bytes();
        bytes
            .iter()
            .enumerate()
            .any(|(i, &b)| b == b'\r' && bytes.get(i + 1) != Some(&b'\n'))
    };
    if !has_bare_cr {
        return text.to_string();
    }
    let mut lines = text.split('\n').peekable();
    let mut out = String::with_capacity(text.len());
    while let Some(line) = lines.next() {
        let has_next = lines.peek().is_some();
        let crlf = has_next && line.ends_with('\r');
        let body = if crlf { &line[..line.len() - 1] } else { line };
        if body.contains('\r') {
            let latest = body
                .split('\r')
                .rev()
                .find(|part| !part.is_empty())
                .unwrap_or("");
            out.push_str(latest);
            if crlf {
                out.push('\r');
            }
        } else {
            out.push_str(line);
        }
        if has_next {
            out.push('\n');
        }
    }
    out
}

fn floor_char_boundary(s: &str, mut idx: usize) -> usize {
    idx = idx.min(s.len());
    while idx > 0 && !s.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

fn ceil_char_boundary(s: &str, mut idx: usize) -> usize {
    idx = idx.min(s.len());
    while idx < s.len() && !s.is_char_boundary(idx) {
        idx += 1;
    }
    idx
}

pub(crate) fn truncate_output_with_limit(text: &str, max_bytes: usize) -> String {
    let collapsed = collapse_carriage_return_progress(text);
    if collapsed.len() <= max_bytes {
        return collapsed;
    }
    let marker_reserve = 96usize;
    let body_budget = max_bytes.saturating_sub(marker_reserve);
    if body_budget == 0 {
        let end = floor_char_boundary(&collapsed, max_bytes);
        return format!("{}\n...[output truncated]", &collapsed[..end]);
    }

    let head_budget = body_budget / 3;
    let tail_budget = body_budget.saturating_sub(head_budget);

    let mut head_end = floor_char_boundary(&collapsed, head_budget);
    if let Some(nl) = collapsed[..head_end].rfind('\n') {
        if nl >= head_budget / 2 {
            head_end = nl;
        }
    }

    let raw_tail_start = collapsed.len().saturating_sub(tail_budget).max(head_end);
    let mut tail_start = ceil_char_boundary(&collapsed, raw_tail_start);
    let snap_window = tail_budget / 2;
    let snap_end = floor_char_boundary(&collapsed, tail_start.saturating_add(snap_window));
    if let Some(rel_nl) = collapsed[tail_start..snap_end].find('\n') {
        tail_start = tail_start + rel_nl + 1;
    }
    tail_start = tail_start.max(head_end).min(collapsed.len());

    let omitted = &collapsed[head_end..tail_start];
    let omitted_bytes = omitted.len();
    let omitted_lines = omitted.bytes().filter(|&b| b == b'\n').count();
    let marker = format!(
        "\n\n... [{omitted_lines} lines / {omitted_bytes} bytes omitted] ...\n\n"
    );
    let mut out = String::with_capacity(head_end + marker.len() + (collapsed.len() - tail_start));
    out.push_str(&collapsed[..head_end]);
    out.push_str(&marker);
    out.push_str(&collapsed[tail_start..]);
    out
}

fn truncate_output(bytes: Vec<u8>) -> String {
    let text = String::from_utf8_lossy(&bytes);
    truncate_output_with_limit(&text, MAX_OUTPUT_BYTES)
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
    let _heavy_guard = if is_heavy_command(trimmed_cmd) {
        let sem = heavy_command_semaphore();
        match sem.acquire_owned().await {
            Ok(permit) => {
                ACTIVE_HEAVY_COMMANDS.fetch_add(1, Ordering::AcqRel);
                Some(HeavyPermitGuard { _permit: permit })
            }
            Err(_) => None,
        }
    } else {
        None
    };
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

    #[test]
    fn collapses_carriage_return_progress_preserving_crlf() {
        let raw = "header\r\nDownloading 10%\rDownloading 55%\rDownloading 100%\r\n\rdone\n";
        assert_eq!(
            collapse_carriage_return_progress(raw),
            "header\r\nDownloading 100%\r\ndone\n"
        );
        let crlf_only = "line1\r\nline2\r\n";
        assert_eq!(collapse_carriage_return_progress(crlf_only), crlf_only);
    }

    #[test]
    fn truncates_head_and_tail_preserving_final_error_and_utf8() {
        let mut lines = vec!["START_HEADER_LINE".to_string()];
        for i in 0..40 {
            lines.push(format!("中间日志第 {i} 行 padding padding padding padding"));
        }
        lines.push("FATAL_TAIL_ERROR: assertion failed at main.rs:42".to_string());
        let raw = lines.join("\n");

        let out = truncate_output_with_limit(&raw, 420);
        assert!(out.contains("START_HEADER_LINE"));
        assert!(out.contains("FATAL_TAIL_ERROR: assertion failed at main.rs:42"));
        assert!(out.contains("lines /"));
        assert!(out.contains("bytes omitted"));
    }

    #[test]
    fn classifies_heavy_commands_and_bounds_concurrency_ledger() {
        assert!(is_heavy_command("cargo test --workspace"));
        assert!(is_heavy_command("pnpm build && tsc --noEmit"));
        assert!(is_heavy_command("npx vitest run"));
        assert!(!is_heavy_command("git status"));
        assert!(!is_heavy_command("ls -la src/"));
        assert!(!is_heavy_command("echo hello"));

        let (_active, max) = heavy_command_concurrency_stats();
        assert!((1..=4).contains(&max));
    }
}
