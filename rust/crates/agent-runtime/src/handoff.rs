use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::harness::HarnessKind;
use crate::registry::TranscriptEntry;

pub const DEFAULT_TOOL_RESULT_MAX_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolResultDiagnostics {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ok: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_error: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolResultCompactionMarker {
    #[serde(rename = "type")]
    pub marker_type: String,
    pub version: u32,
    pub original_bytes: usize,
    pub compacted_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostics: Option<ToolResultDiagnostics>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompactedToolResult {
    pub content: String,
    pub marker: Option<ToolResultCompactionMarker>,
}

/// Extracts structured diagnostics from a tool result payload.
pub fn extract_tool_result_diagnostics(raw: &str) -> Option<ToolResultDiagnostics> {
    let trimmed = raw.trim();
    let (inner, is_tag_error) = if let Some(stripped) = trimmed
        .strip_prefix("<tool_use_error>")
        .and_then(|s| s.strip_suffix("</tool_use_error>"))
    {
        (stripped.trim(), true)
    } else {
        (trimmed, false)
    };

    if let Ok(val) = serde_json::from_str::<Value>(inner) {
        if let Some(obj) = val.as_object() {
            let ok = obj.get("ok").and_then(Value::as_bool);
            let is_error = obj
                .get("isError")
                .or_else(|| obj.get("is_error"))
                .and_then(Value::as_bool)
                .or(if is_tag_error { Some(true) } else { None });
            let error_code = obj
                .get("errorCode")
                .or_else(|| obj.get("error_code"))
                .and_then(Value::as_str)
                .map(ToString::to_string);
            let outcome = obj
                .get("outcome")
                .and_then(Value::as_str)
                .filter(|v| matches!(*v, "confirmed" | "unknown" | "failed"))
                .map(ToString::to_string);
            if ok.is_some() || is_error.is_some() || error_code.is_some() || outcome.is_some() {
                return Some(ToolResultDiagnostics {
                    ok,
                    is_error,
                    error_code,
                    outcome,
                });
            }
        }
    }

    if is_tag_error {
        return Some(ToolResultDiagnostics {
            ok: Some(false),
            is_error: Some(true),
            error_code: None,
            outcome: Some("failed".into()),
        });
    }
    None
}

/// Compacts oversized tool results to `max_bytes` while preserving diagnostics metadata.
pub fn compact_tool_result(raw: &str, max_bytes: usize) -> CompactedToolResult {
    if raw.len() <= max_bytes {
        return CompactedToolResult {
            content: raw.to_string(),
            marker: None,
        };
    }

    let diagnostics = extract_tool_result_diagnostics(raw);
    let mut split = max_bytes.min(raw.len());
    while split > 0 && !raw.is_char_boundary(split) {
        split -= 1;
    }

    let mut content = raw[..split].to_string();
    if let Some(ref diag) = diagnostics {
        if let Ok(diag_json) = serde_json::to_string(diag) {
            content.push_str("\n\n[tool result diagnostics: ");
            content.push_str(&diag_json);
            content.push(']');
        }
    }
    content.push_str("\n\n[tool result truncated: stored first 8KB]");

    CompactedToolResult {
        content,
        marker: Some(ToolResultCompactionMarker {
            marker_type: "tool_result_compacted".into(),
            version: 1,
            original_bytes: raw.len(),
            compacted_at: Utc::now().timestamp_millis(),
            diagnostics,
        }),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum HandoffDepth {
    Compact,
    #[default]
    Detailed,
}

impl HandoffDepth {
    pub fn from_str_lossy(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_lowercase).as_deref() {
            Some("compact") => Self::Compact,
            _ => Self::Detailed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HandoffPackage {
    pub session_id: String,
    pub from_harness: HarnessKind,
    pub to_harness: HarnessKind,
    pub reason: String,
    pub compacted_entries: usize,
    pub total_entries: usize,
    pub deduplicated_entries: usize,
    pub depth: HandoffDepth,
    pub context_prompt: String,
    pub created_at_ms: i64,
}

fn dedupe_transcript_entries(transcript: &[TranscriptEntry]) -> (Vec<&TranscriptEntry>, usize) {
    let mut seen_assistant_hashes: std::collections::HashSet<String> =
        std::collections::HashSet::new();
    let mut rev_kept = Vec::with_capacity(transcript.len());
    let mut deduped = 0usize;

    // Walk backward so we always keep the most recent version of unchanged assistant text.
    for entry in transcript.iter().rev() {
        let normalized = entry
            .content
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if normalized.is_empty() {
            deduped += 1;
            continue;
        }
        if entry.role == "assistant" && !seen_assistant_hashes.insert(normalized) {
            deduped += 1;
            continue;
        }
        rev_kept.push(entry);
    }
    rev_kept.reverse();
    (rev_kept, deduped)
}

/// Converts a session transcript from `from_harness` to `to_harness`, compacting oversized entries
/// and enforcing a character budget (`max_chars`).
pub fn build_cross_harness_handoff(
    session_id: &str,
    from_harness: HarnessKind,
    to_harness: HarnessKind,
    reason: &str,
    transcript: &[TranscriptEntry],
    max_chars: usize,
) -> HandoffPackage {
    build_cross_harness_handoff_with_options(
        session_id,
        from_harness,
        to_harness,
        reason,
        transcript,
        max_chars,
        HandoffDepth::Detailed,
        None,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn build_cross_harness_handoff_with_options(
    session_id: &str,
    from_harness: HarnessKind,
    to_harness: HarnessKind,
    reason: &str,
    transcript: &[TranscriptEntry],
    max_chars: usize,
    depth: HandoffDepth,
    working_dir: Option<&str>,
) -> HandoffPackage {
    let (deduped_entries, deduplicated_entries) = dedupe_transcript_entries(transcript);
    let selected_entries: Vec<&TranscriptEntry> = if depth == HandoffDepth::Compact
        && deduped_entries.len() > 5
    {
        let mut subset = vec![deduped_entries[0]];
        subset.extend_from_slice(&deduped_entries[deduped_entries.len() - 4..]);
        subset
    } else {
        deduped_entries
    };

    let mut compacted_entries = 0usize;
    let mut lines: Vec<String> = Vec::with_capacity(selected_entries.len());

    let per_entry_cap = if depth == HandoffDepth::Compact {
        1600
    } else {
        DEFAULT_TOOL_RESULT_MAX_BYTES
    };

    for entry in &selected_entries {
        let res = compact_tool_result(&entry.content, per_entry_cap);
        if res.marker.is_some() {
            compacted_entries += 1;
        }
        lines.push(format!("[{}:{}] {}", entry.role, entry.harness.as_str(), res.content));
    }

    // Keep most recent turns within `max_chars`
    let mut kept = Vec::new();
    let mut used = 0usize;
    for line in lines.iter().rev() {
        if used + line.len() + 2 > max_chars && !kept.is_empty() {
            break;
        }
        used += line.len() + 2;
        kept.push(line.as_str());
    }
    kept.reverse();

    let ws_line = working_dir
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|w| format!("workspace: {w} | "))
        .unwrap_or_default();

    let header = format!(
        "[Cross-Harness Handoff: {} -> {} | {}depth: {:?} | reason: {} | turns: {}/{}]\n\n",
        from_harness.as_str(),
        to_harness.as_str(),
        ws_line,
        depth,
        reason,
        kept.len(),
        transcript.len()
    );
    let mut context_prompt = String::with_capacity(header.len() + used);
    context_prompt.push_str(&header);
    context_prompt.push_str(&kept.join("\n\n"));

    HandoffPackage {
        session_id: session_id.to_string(),
        from_harness,
        to_harness,
        reason: reason.to_string(),
        compacted_entries,
        total_entries: transcript.len(),
        deduplicated_entries,
        depth,
        context_prompt,
        created_at_ms: Utc::now().timestamp_millis(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compacts_large_tool_result_and_preserves_diagnostics() {
        let big = format!(
            "{{\"ok\":false,\"isError\":true,\"errorCode\":\"TIMEOUT\",\"outcome\":\"failed\",\"payload\":\"{}\"}}",
            "x".repeat(12_000)
        );
        let compacted = compact_tool_result(&big, DEFAULT_TOOL_RESULT_MAX_BYTES);
        assert!(compacted.marker.is_some());
        let marker = compacted.marker.unwrap();
        assert_eq!(marker.marker_type, "tool_result_compacted");
        assert_eq!(marker.diagnostics.as_ref().unwrap().error_code.as_deref(), Some("TIMEOUT"));
        assert!(compacted.content.contains("[tool result diagnostics:"));
        assert!(compacted.content.ends_with("[tool result truncated: stored first 8KB]"));
    }

    #[test]
    fn builds_cross_harness_handoff_respecting_budget() {
        let entries = vec![
            TranscriptEntry {
                id: "m1".into(),
                role: "user".into(),
                harness: HarnessKind::ClaudeCode,
                content: "Inspect architecture".into(),
                created_at_ms: 1,
            },
            TranscriptEntry {
                id: "m2".into(),
                role: "assistant".into(),
                harness: HarnessKind::ClaudeCode,
                content: "Found 4 DDD layers".into(),
                created_at_ms: 2,
            },
        ];
        let pkg = build_cross_harness_handoff(
            "sess_1",
            HarnessKind::ClaudeCode,
            HarnessKind::Codex,
            "user_switched_harness",
            &entries,
            4096,
        );
        assert_eq!(pkg.from_harness, HarnessKind::ClaudeCode);
        assert_eq!(pkg.to_harness, HarnessKind::Codex);
        assert!(pkg.context_prompt.contains("claude-code -> codex"));
        assert!(pkg.context_prompt.contains("Found 4 DDD layers"));
    }

    #[test]
    fn deduplicates_repeated_assistant_turns_and_supports_compact_depth() {
        let entries: Vec<TranscriptEntry> = (0..7)
            .map(|i| TranscriptEntry {
                id: format!("m{i}"),
                role: if i % 2 == 0 { "user" } else { "assistant" }.into(),
                harness: HarnessKind::ClaudeCode,
                content: if i % 2 == 1 {
                    "Repeated assistant reply".into()
                } else {
                    format!("User step {i}")
                },
                created_at_ms: i as i64,
            })
            .collect();
        let pkg = build_cross_harness_handoff_with_options(
            "sess_2",
            HarnessKind::ClaudeCode,
            HarnessKind::Codex,
            "continue",
            &entries,
            8192,
            HandoffDepth::Compact,
            Some("/tmp/repo"),
        );
        assert_eq!(pkg.deduplicated_entries, 2);
        assert!(pkg.context_prompt.contains("workspace: /tmp/repo"));
        assert!(pkg.context_prompt.contains("User step 0"));
        assert!(pkg.context_prompt.contains("User step 6"));
    }
}
