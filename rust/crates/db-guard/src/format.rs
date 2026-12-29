//! Pure-Rust SQL formatter and AST linter powered by `sqlparser`.

use std::time::Instant;

use mateone_db_core::DbEngine;
use serde::{Deserialize, Serialize};
use sqlparser::parser::Parser;
use sqlparser::tokenizer::{Token, Tokenizer, Whitespace};

use crate::ast::{analyze_sql, dialect_for, SqlAnalysis, SqlGuardPolicy};

const UPPER_KEYWORDS: &[&str] = &[
    "SELECT", "DISTINCT", "FROM", "WHERE", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "OUTER",
    "CROSS", "NATURAL", "ON", "USING", "AND", "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE",
    "LIKE", "ILIKE", "SIMILAR", "BETWEEN", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END", "AS",
    "GROUP", "BY", "ORDER", "ASC", "DESC", "NULLS", "FIRST", "LAST", "HAVING", "LIMIT", "OFFSET",
    "FETCH", "NEXT", "ROWS", "ONLY", "UNION", "INTERSECT", "EXCEPT", "ALL", "WITH", "RECURSIVE",
    "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "RETURNING", "CONFLICT", "DO",
    "NOTHING", "EXPLAIN", "ANALYZE", "VERBOSE", "FORMAT", "CREATE", "TABLE", "INDEX", "VIEW",
    "DROP", "ALTER", "ADD", "COLUMN", "PRIMARY", "KEY", "FOREIGN", "REFERENCES", "DEFAULT",
    "CONSTRAINT", "UNIQUE", "CHECK", "CAST", "OVER", "PARTITION", "WINDOW", "FILTER", "COALESCE",
    "NULLIF", "GREATEST", "LEAST", "SHOW", "DESCRIBE", "PRAGMA", "BEGIN", "COMMIT", "ROLLBACK",
];

const CLAUSE_BREAK_KEYWORDS: &[&str] = &[
    "SELECT", "FROM", "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "UNION",
    "INTERSECT", "EXCEPT", "SET", "VALUES", "RETURNING", "WINDOW",
];

const JOIN_START_KEYWORDS: &[&str] = &["JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlFormatResult {
    pub formatted_sql: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlLintResult {
    pub valid: bool,
    pub error_message: Option<String>,
    pub error_line: Option<u64>,
    pub error_column: Option<u64>,
    pub statement_count: usize,
    pub analysis: SqlAnalysis,
    pub elapsed_ms: u64,
}

fn is_upper_keyword(upper: &str) -> bool {
    UPPER_KEYWORDS.contains(&upper)
}

fn is_clause_break(upper: &str) -> bool {
    CLAUSE_BREAK_KEYWORDS.contains(&upper)
}

fn is_join_start(upper: &str) -> bool {
    JOIN_START_KEYWORDS.contains(&upper)
}

fn needs_no_space_before(tok: &Token) -> bool {
    matches!(
        tok,
        Token::Comma
            | Token::SemiColon
            | Token::RParen
            | Token::RBracket
            | Token::Period
            | Token::DoubleColon
            | Token::Colon
            | Token::Arrow
            | Token::LongArrow
            | Token::HashArrow
            | Token::HashLongArrow
    )
}

fn needs_no_space_after(tok: &Token) -> bool {
    matches!(
        tok,
        Token::LParen
            | Token::LBracket
            | Token::Period
            | Token::DoubleColon
            | Token::Colon
            | Token::Arrow
            | Token::LongArrow
            | Token::HashArrow
            | Token::HashLongArrow
    )
}

/// Format SQL using the engine's `sqlparser` tokenizer so strings, dollar-quoted
/// literals, quoted identifiers, and comments are preserved verbatim.
pub fn format_sql(sql: &str, engine: DbEngine, compact: bool) -> Result<SqlFormatResult, String> {
    let started = Instant::now();
    let trimmed = sql.trim();
    if trimmed.is_empty() {
        return Ok(SqlFormatResult {
            formatted_sql: String::new(),
            elapsed_ms: 0,
        });
    }

    let dialect = dialect_for(engine);
    let tokens = Tokenizer::new(dialect.as_ref(), trimmed)
        .tokenize_with_location()
        .map_err(|e| format!("tokenize failed: {e}"))?;

    let mut out = String::with_capacity(trimmed.len() + 32);
    let mut prev_tok: Option<&Token> = None;
    let mut prev_word_upper: Option<String> = None;
    let mut paren_depth: usize = 0;
    let mut current_clause = String::new();
    let mut line_has_content = false;
    let mut pending_comment_newline = false;

    let push_newline = |buf: &mut String, indent: usize, line_has_content: &mut bool| {
        while buf.ends_with(' ') || buf.ends_with('\t') {
            buf.pop();
        }
        if !buf.is_empty() && !buf.ends_with('\n') {
            buf.push('\n');
        }
        for _ in 0..indent {
            buf.push(' ');
        }
        *line_has_content = false;
    };

    for tws in &tokens {
        let tok = &tws.token;
        match tok {
            Token::Whitespace(Whitespace::Space | Whitespace::Tab | Whitespace::Newline) => {
                continue;
            }
            Token::Whitespace(Whitespace::SingleLineComment { prefix, comment }) => {
                if !out.is_empty() && !out.ends_with('\n') && !out.ends_with(' ') {
                    out.push(' ');
                }
                let clean = comment.trim_end_matches(['\r', '\n']);
                out.push_str(prefix);
                out.push_str(clean);
                out.push('\n');
                prev_tok = None;
                line_has_content = false;
                pending_comment_newline = true;
                continue;
            }
            Token::Whitespace(Whitespace::MultiLineComment(comment)) => {
                if !out.is_empty() && !out.ends_with('\n') && !out.ends_with(' ') {
                    out.push(' ');
                }
                out.push_str("/*");
                out.push_str(comment);
                out.push_str("*/");
                if compact {
                    out.push(' ');
                }
                prev_tok = None;
                line_has_content = true;
                continue;
            }
            _ => {}
        }

        if pending_comment_newline {
            pending_comment_newline = false;
            if !compact && paren_depth == 0 && (current_clause == "SELECT" || current_clause == "WHERE") {
                out.push_str("  ");
            }
        }

        let word_upper = match tok {
            Token::Word(w) if w.quote_style.is_none() => Some(w.value.to_ascii_uppercase()),
            _ => None,
        };

        if !compact {
            if matches!(tok, Token::SemiColon) && paren_depth == 0 {
                while out.ends_with(' ') {
                    out.pop();
                }
                out.push(';');
                out.push('\n');
                out.push('\n');
                prev_tok = None;
                prev_word_upper = None;
                current_clause.clear();
                line_has_content = false;
                continue;
            }

            if paren_depth == 0 {
                if let Some(ref upper) = word_upper {
                    let prev_is_join_mod = matches!(
                        prev_word_upper.as_deref(),
                        Some("LEFT" | "RIGHT" | "INNER" | "FULL" | "OUTER" | "CROSS" | "NATURAL")
                    );
                    let prev_is_order_or_group =
                        matches!(prev_word_upper.as_deref(), Some("ORDER" | "GROUP"));
                    let prev_is_union =
                        matches!(prev_word_upper.as_deref(), Some("UNION" | "INTERSECT" | "EXCEPT"));
                    let skip_after_order_group =
                        prev_is_order_or_group && upper != "ORDER" && upper != "GROUP";

                    if is_clause_break(upper) && !skip_after_order_group {
                        if !(upper == "LIMIT" && current_clause == "FETCH") {
                            if line_has_content || !out.is_empty() {
                                push_newline(&mut out, 0, &mut line_has_content);
                            }
                            current_clause = upper.clone();
                        }
                    } else if is_join_start(upper) && !prev_is_join_mod && !prev_is_union {
                        if line_has_content || !out.is_empty() {
                            push_newline(&mut out, 0, &mut line_has_content);
                        }
                        current_clause = "JOIN".to_string();
                    } else if (upper == "AND" || upper == "OR")
                        && matches!(current_clause.as_str(), "WHERE" | "HAVING" | "ON")
                    {
                        push_newline(&mut out, 2, &mut line_has_content);
                    }
                }
            }
        }

        // Spacing between consecutive tokens
        if line_has_content {
            let no_space_before = needs_no_space_before(tok);
            let no_space_after = prev_tok.is_some_and(needs_no_space_after);
            if !no_space_before && !no_space_after && !out.ends_with(' ') && !out.ends_with('\n') {
                out.push(' ');
            }
        }

        // Emit token text
        match tok {
            Token::Word(w) if w.quote_style.is_none() => {
                let upper = w.value.to_ascii_uppercase();
                if is_upper_keyword(&upper) {
                    out.push_str(&upper);
                } else {
                    out.push_str(&w.value);
                }
            }
            _ => {
                out.push_str(&tok.to_string());
            }
        }
        line_has_content = true;

        // Track paren depth and pretty line breaks after SELECT commas
        match tok {
            Token::LParen => paren_depth += 1,
            Token::RParen => paren_depth = paren_depth.saturating_sub(1),
            Token::Comma if !compact && paren_depth == 0 && current_clause == "SELECT" => {
                push_newline(&mut out, 2, &mut line_has_content);
            }
            _ => {}
        }

        if let Some(ref upper) = word_upper {
            if upper == "ON" && paren_depth == 0 && current_clause == "JOIN" {
                current_clause = "ON".to_string();
            }
            if upper == "BY" && paren_depth == 0 && prev_word_upper.as_deref() == Some("GROUP") {
                current_clause = "GROUP".to_string();
            }
            prev_word_upper = Some(upper.clone());
        } else {
            prev_word_upper = None;
        }
        prev_tok = Some(tok);
    }

    let formatted = out.trim().to_string();
    Ok(SqlFormatResult {
        formatted_sql: formatted,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn parse_location_from_error(msg: &str) -> (Option<u64>, Option<u64>) {
    let mut line = None;
    let mut col = None;
    if let Some(idx) = msg.find("Line:") {
        let rest = msg[idx + 5..].trim_start();
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(v) = digits.parse::<u64>() {
            line = Some(v);
        }
    }
    if let Some(idx) = msg.find("Column:") {
        let rest = msg[idx + 7..].trim_start();
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(v) = digits.parse::<u64>() {
            col = Some(v);
        }
    }
    (line, col)
}

/// Lint SQL syntax and run the AST safety guard against `policy`.
pub fn lint_sql(sql: &str, engine: DbEngine, policy: &SqlGuardPolicy) -> SqlLintResult {
    let started = Instant::now();
    let trimmed = sql.trim();
    let analysis = analyze_sql(trimmed, engine, policy);
    if trimmed.is_empty() {
        return SqlLintResult {
            valid: true,
            error_message: None,
            error_line: None,
            error_column: None,
            statement_count: 0,
            analysis,
            elapsed_ms: started.elapsed().as_millis() as u64,
        };
    }

    let dialect = dialect_for(engine);
    match Parser::parse_sql(dialect.as_ref(), trimmed) {
        Ok(stmts) => SqlLintResult {
            valid: true,
            error_message: None,
            error_line: None,
            error_column: None,
            statement_count: stmts.len(),
            analysis,
            elapsed_ms: started.elapsed().as_millis() as u64,
        },
        Err(err) => {
            if analysis.statement_kind == "PRAGMA_READ" && analysis.allowed_direct_read {
                return SqlLintResult {
                    valid: true,
                    error_message: None,
                    error_line: None,
                    error_column: None,
                    statement_count: 1,
                    analysis,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                };
            }
            let msg = err.to_string();
            let (line, col) = parse_location_from_error(&msg);
            SqlLintResult {
                valid: false,
                error_message: Some(msg),
                error_line: line,
                error_column: col,
                statement_count: 0,
                analysis,
                elapsed_ms: started.elapsed().as_millis() as u64,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ast::SqlRiskClass;

    #[test]
    fn formats_pg_query_and_preserves_literals_and_comments() {
        let raw = "select a.id, a.name, 'from where join' as note -- keep me\nfrom users a left join orders o on a.id = o.user_id where a.active = true and o.total > 100 order by a.id desc limit 20";
        let res = format_sql(raw, DbEngine::Postgresql, false).unwrap();
        assert!(res.formatted_sql.contains("SELECT a.id,\n  a.name,"));
        assert!(res.formatted_sql.contains("'from where join'"));
        assert!(res.formatted_sql.contains("-- keep me"));
        assert!(res.formatted_sql.contains("\nFROM users a\nLEFT JOIN orders o ON a.id = o.user_id"));
        assert!(res.formatted_sql.contains("\nWHERE a.active = TRUE\n  AND o.total > 100"));
        assert!(res.formatted_sql.contains("\nORDER BY a.id DESC\nLIMIT 20"));
    }

    #[test]
    fn compacts_sql_into_single_line() {
        let raw = "SELECT   id,\n  name\nFROM\n  users\nWHERE  active = true;";
        let res = format_sql(raw, DbEngine::Mysql, true).unwrap();
        assert!(!res.formatted_sql.contains('\n'));
        assert_eq!(res.formatted_sql, "SELECT id, name FROM users WHERE active = TRUE;");
    }

    #[test]
    fn lints_valid_and_invalid_sql_with_location() {
        let policy = SqlGuardPolicy::default();
        let ok = lint_sql("SELECT id FROM users", DbEngine::Postgresql, &policy);
        assert!(ok.valid);
        assert_eq!(ok.statement_count, 1);
        assert_eq!(ok.analysis.classification, SqlRiskClass::SafeRead);

        let bad = lint_sql("SELECT id\nFROMM users", DbEngine::Postgresql, &policy);
        assert!(!bad.valid);
        assert!(bad.error_message.is_some());
        assert_eq!(bad.error_line, Some(2));
        assert!(bad.error_column.is_some());
    }
}
