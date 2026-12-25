use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OutlineHeading {
    pub level: usize,
    pub text: String,
    pub line: usize,
}

pub fn extract_markdown_outline(markdown: &str) -> Vec<OutlineHeading> {
    let mut headings = Vec::new();
    let mut in_fence = false;
    for (idx, line) in markdown.lines().enumerate() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || !trimmed.starts_with('#') {
            continue;
        }
        let level = trimmed.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&level) {
            let rest = trimmed[level..].trim();
            if !rest.is_empty() && trimmed.chars().nth(level).is_some_and(|c| c.is_whitespace()) {
                headings.push(OutlineHeading {
                    level,
                    text: rest.to_string(),
                    line: idx + 1,
                });
            }
        }
    }
    headings
}

pub fn parse_csv_table(csv: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    for line in csv.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let mut cells = Vec::new();
        let mut current = String::new();
        let mut in_quotes = false;
        let mut chars = line.chars().peekable();
        while let Some(ch) = chars.next() {
            match ch {
                '"' => {
                    if in_quotes && chars.peek() == Some(&'"') {
                        current.push('"');
                        chars.next();
                    } else {
                        in_quotes = !in_quotes;
                    }
                }
                ',' if !in_quotes => {
                    cells.push(current.trim().to_string());
                    current.clear();
                }
                _ => current.push(ch),
            }
        }
        cells.push(current.trim().to_string());
        rows.push(cells);
    }
    rows
}

pub fn render_markdown_table(rows: &[Vec<String>]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let cols = rows.iter().map(|r| r.len()).max().unwrap_or(0);
    if cols == 0 {
        return String::new();
    }
    let pad_row = |row: &[String]| -> String {
        let mut padded = Vec::with_capacity(cols);
        for i in 0..cols {
            let cell = row.get(i).map(String::as_str).unwrap_or("");
            padded.push(cell.replace('|', "\\|"));
        }
        format!("| {} |", padded.join(" | "))
    };
    let mut out = Vec::with_capacity(rows.len() + 1);
    out.push(pad_row(&rows[0]));
    let sep: Vec<String> = vec!["---".to_string(); cols];
    out.push(format!("| {} |", sep.join(" | ")));
    for row in &rows[1..] {
        out.push(pad_row(row));
    }
    out.join("\n")
}

pub fn install_doc_tools(host: &McpGatewayHost) {
    host.register_tool(
        McpToolDefinition {
            name: "doc_outline".to_string(),
            description: "Extract structured ATX headings from Markdown content".to_string(),
            input_schema: serde_json::json!({
                "type": "object",
                "properties": { "markdown": { "type": "string" } },
                "required": ["markdown"]
            }),
            server_id: Some("mateone-docs".to_string()),
        },
        Arc::new(|args| {
            let md = args.get("markdown").and_then(|v| v.as_str()).unwrap_or("");
            let headings = extract_markdown_outline(md);
            McpToolCallResult::text(
                format!("Extracted {} headings", headings.len()),
                serde_json::to_value(headings).ok(),
            )
        }),
    );

    host.register_tool(
        McpToolDefinition {
            name: "doc_csv_to_table".to_string(),
            description: "Parse CSV text and render a normalized Markdown table".to_string(),
            input_schema: serde_json::json!({
                "type": "object",
                "properties": { "csv": { "type": "string" } },
                "required": ["csv"]
            }),
            server_id: Some("mateone-docs".to_string()),
        },
        Arc::new(|args| {
            let csv = args.get("csv").and_then(|v| v.as_str()).unwrap_or("");
            let rows = parse_csv_table(csv);
            let table = render_markdown_table(&rows);
            McpToolCallResult::text(
                table.clone(),
                Some(serde_json::json!({ "rowCount": rows.len(), "markdown": table })),
            )
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_outline_skipping_fences() {
        let md = "# Title\n```bash\n# not a heading\n```\n## Details\n### Sub";
        let outline = extract_markdown_outline(md);
        assert_eq!(outline.len(), 3);
        assert_eq!(outline[0].text, "Title");
        assert_eq!(outline[1].level, 2);
        assert_eq!(outline[2].line, 6);
    }

    #[test]
    fn parses_csv_and_renders_markdown_table() {
        let rows = parse_csv_table("name,role\n\"Alice, M\",lead\nBob,dev");
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[1][0], "Alice, M");
        let table = render_markdown_table(&rows);
        assert!(table.contains("| name | role |"));
        assert!(table.contains("| --- | --- |"));
        assert!(table.contains("| Alice, M | lead |"));
    }
}
