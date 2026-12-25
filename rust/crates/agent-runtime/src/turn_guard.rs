use std::time::Duration;

use serde::Serialize;

use crate::cli_adapter::CliStreamEvent;

const DEFAULT_TURN_STALL_SECS: u64 = 120;
const MIN_TURN_STALL_SECS: u64 = 5;
const MAX_TURN_STALL_SECS: u64 = 600;

const DEFAULT_TOOL_LOOP_THRESHOLD: usize = 4;
const MIN_TOOL_LOOP_THRESHOLD: usize = 2;
const MAX_TOOL_LOOP_THRESHOLD: usize = 20;

/// Runtime safety limits preventing indefinite hung turns or runaway identical tool-call loops.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TurnGuardConfig {
    pub stall_timeout: Duration,
    pub max_identical_tool_calls: usize,
}

impl Default for TurnGuardConfig {
    fn default() -> Self {
        Self {
            stall_timeout: Duration::from_secs(DEFAULT_TURN_STALL_SECS),
            max_identical_tool_calls: DEFAULT_TOOL_LOOP_THRESHOLD,
        }
    }
}

impl TurnGuardConfig {
    /// Load bounded guard thresholds from environment variables, falling back to safe defaults.
    pub fn from_env() -> Self {
        let stall_secs = std::env::var("MATEONE_TURN_STALL_SECS")
            .ok()
            .and_then(|v| v.trim().parse::<u64>().ok())
            .unwrap_or(DEFAULT_TURN_STALL_SECS)
            .clamp(MIN_TURN_STALL_SECS, MAX_TURN_STALL_SECS);
        let threshold = std::env::var("MATEONE_TOOL_LOOP_THRESHOLD")
            .ok()
            .and_then(|v| v.trim().parse::<usize>().ok())
            .unwrap_or(DEFAULT_TOOL_LOOP_THRESHOLD)
            .clamp(MIN_TOOL_LOOP_THRESHOLD, MAX_TOOL_LOOP_THRESHOLD);
        Self {
            stall_timeout: Duration::from_secs(stall_secs),
            max_identical_tool_calls: threshold,
        }
    }
}

/// Snapshot telemetry for warm subprocess pools.
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PoolStats {
    pub idle_processes: usize,
    pub active_keys: usize,
    pub evicted_total: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WarmPoolEntry {
    pub harness: String,
    pub cwd: String,
    pub pid: u32,
    pub idle_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolLoopTripped {
    pub tool_name: String,
    pub repeat_count: usize,
    pub input_preview: String,
}

/// Detects consecutive identical tool invocations without textual progress.
#[derive(Debug, Clone)]
pub struct ToolLoopDetector {
    threshold: usize,
    last_signature: Option<(String, String)>,
    streak: usize,
    seen_tool_call_ids: std::collections::HashSet<String>,
}

impl ToolLoopDetector {
    pub fn new(threshold: usize) -> Self {
        Self {
            threshold: threshold.max(MIN_TOOL_LOOP_THRESHOLD),
            last_signature: None,
            streak: 0,
            seen_tool_call_ids: std::collections::HashSet::new(),
        }
    }

    pub fn observe(&mut self, ev: &CliStreamEvent) -> Option<ToolLoopTripped> {
        match ev {
            CliStreamEvent::ToolCall {
                tool_call_id,
                tool_name,
                input_preview,
                ..
            } => {
                let id_trimmed = tool_call_id.trim();
                let norm_name = tool_name.trim().to_ascii_lowercase();
                let norm_input = input_preview.trim().to_string();
                if !id_trimmed.is_empty() && norm_input.is_empty() {
                    return None;
                }
                if !id_trimmed.is_empty() && !self.seen_tool_call_ids.insert(id_trimmed.to_string())
                {
                    return None;
                }
                let sig = (norm_name, norm_input);
                if self.last_signature.as_ref() == Some(&sig) {
                    self.streak += 1;
                } else {
                    self.last_signature = Some(sig);
                    self.streak = 1;
                }
                if self.streak >= self.threshold {
                    return Some(ToolLoopTripped {
                        tool_name: tool_name.clone(),
                        repeat_count: self.streak,
                        input_preview: input_preview.clone(),
                    });
                }
                None
            }
            CliStreamEvent::Delta { delta } => {
                if !delta.trim().is_empty() {
                    self.reset();
                }
                None
            }
            _ => None,
        }
    }

    pub fn reset(&mut self) {
        self.last_signature = None;
        self.streak = 0;
        self.seen_tool_call_ids.clear();
    }
}

pub fn format_turn_stall_error(harness: &str, idle_secs: u64) -> String {
    format!(
        "[CLI_TURN_STALLED] {harness} exceeded {idle_secs}s without stdout activity and was safely terminated. \
         Retry the turn or check upstream network/local engine health."
    )
}

pub fn format_tool_loop_error(harness: &str, tripped: &ToolLoopTripped) -> String {
    let preview = if tripped.input_preview.is_empty() {
        "{}".to_string()
    } else {
        tripped.input_preview.chars().take(120).collect()
    };
    format!(
        "[CLI_TOOL_LOOP_DETECTED] {harness} repeated identical tool call '{}' {} times without progress (args: {}). \
         The runaway loop was halted automatically.",
        tripped.tool_name, tripped.repeat_count, preview
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_stall_and_tool_loop_diagnostics() {
        let stall = format_turn_stall_error("gemini-cli", 120);
        assert!(stall.starts_with("[CLI_TURN_STALLED]"));
        assert!(stall.contains("120s"));

        let loop_err = format_tool_loop_error(
            "opencode",
            &ToolLoopTripped {
                tool_name: "read_file".to_string(),
                repeat_count: 4,
                input_preview: "src/main.rs".to_string(),
            },
        );
        assert!(loop_err.starts_with("[CLI_TOOL_LOOP_DETECTED]"));
        assert!(loop_err.contains("read_file"));
        assert!(loop_err.contains("4 times"));
    }

    #[test]
    fn detects_repeated_identical_tool_calls_and_resets_on_progress_or_new_args() {
        let mut detector = ToolLoopDetector::new(4);
        let mk_call = |id: &str, name: &str, input: &str| CliStreamEvent::ToolCall {
            tool_call_id: id.to_string(),
            tool_name: name.to_string(),
            input_preview: input.to_string(),
        };

        assert!(detector.observe(&mk_call("1", "Bash", "ls")).is_none());
        assert!(detector.observe(&mk_call("2", "bash", " ls ")).is_none());
        assert!(detector.observe(&mk_call("3", "Bash", "ls")).is_none());
        // Delta resets the streak
        assert!(detector
            .observe(&CliStreamEvent::Delta {
                delta: "Let me try another directory.".to_string(),
            })
            .is_none());

        // Different input resets streak too
        assert!(detector.observe(&mk_call("4", "Bash", "pwd")).is_none());
        assert!(detector.observe(&mk_call("5", "Bash", "ls")).is_none());
        assert!(detector.observe(&mk_call("6", "Bash", "ls")).is_none());
        assert!(detector.observe(&mk_call("7", "Bash", "ls")).is_none());
        let tripped = detector
            .observe(&mk_call("8", "Bash", "ls"))
            .expect("4th identical call should trip circuit");
        assert_eq!(tripped.repeat_count, 4);
        assert_eq!(tripped.tool_name, "Bash");
    }

    #[test]
    fn ignores_streaming_updates_with_same_tool_call_id() {
        let mut detector = ToolLoopDetector::new(4);
        let mk_call = |id: &str, name: &str, input: &str| CliStreamEvent::ToolCall {
            tool_call_id: id.to_string(),
            tool_name: name.to_string(),
            input_preview: input.to_string(),
        };

        // 10 streaming progress chunks for one long Write call must never trip the guard.
        for _ in 0..10 {
            assert!(detector
                .observe(&mk_call("call_write_1", "Write", "team-weekly.html"))
                .is_none());
        }

        // 4 distinct tool_call_ids with identical tool/input must still trip.
        assert!(detector
            .observe(&mk_call("call_write_2", "Write", "team-weekly.html"))
            .is_none());
        assert!(detector
            .observe(&mk_call("call_write_3", "Write", "team-weekly.html"))
            .is_none());
        let tripped = detector
            .observe(&mk_call("call_write_4", "Write", "team-weekly.html"))
            .expect("4th distinct identical Write call should trip circuit");
        assert_eq!(tripped.repeat_count, 4);
        assert_eq!(tripped.tool_name, "Write");
    }

    #[test]
    fn ignores_empty_arg_streaming_stubs_and_checks_real_args() {
        let mut detector = ToolLoopDetector::new(4);
        let mk_call = |id: &str, name: &str, input: &str| CliStreamEvent::ToolCall {
            tool_call_id: id.to_string(),
            tool_name: name.to_string(),
            input_preview: input.to_string(),
        };

        // 4 initial ACP stub frames with empty input_preview must never trip.
        for id in ["r1", "r2", "r3", "r4"] {
            assert!(detector.observe(&mk_call(id, "Read", "")).is_none());
        }

        // Follow-up updates revealing 4 distinct paths must never trip.
        assert!(detector.observe(&mk_call("r1", "Read", "REQUIREMENTS.md")).is_none());
        assert!(detector.observe(&mk_call("r2", "Read", "ARCHITECTURE.md")).is_none());
        assert!(detector.observe(&mk_call("r3", "Read", "CONVENTIONS.md")).is_none());
        assert!(detector.observe(&mk_call("r4", "Read", "ACCEPTANCE.md")).is_none());

        // 4 distinct tool_call_ids with identical non-empty args must still trip.
        assert!(detector.observe(&mk_call("s1", "Read", "same.md")).is_none());
        assert!(detector.observe(&mk_call("s2", "Read", "same.md")).is_none());
        assert!(detector.observe(&mk_call("s3", "Read", "same.md")).is_none());
        let tripped = detector
            .observe(&mk_call("s4", "Read", "same.md"))
            .expect("4th identical non-empty Read should trip");
        assert_eq!(tripped.repeat_count, 4);
        assert_eq!(tripped.tool_name, "Read");
        assert_eq!(tripped.input_preview, "same.md");
    }
}
