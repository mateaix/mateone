use super::{parse_cli_output_line, CliStreamEvent};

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
