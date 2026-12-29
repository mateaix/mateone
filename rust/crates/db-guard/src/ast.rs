use mateone_db_core::{DbEngine, DbEnvironment};
use serde::{Deserialize, Serialize};
use sqlparser::ast::{
    BinaryOperator, Expr, FunctionArg, FunctionArgExpr, FunctionArguments, LimitClause, Query,
    SelectItem, SetExpr, Statement, UnaryOperator, Value as SqlValue,
};
use sqlparser::dialect::{
    ClickHouseDialect, Dialect, GenericDialect, MsSqlDialect, MySqlDialect, PostgreSqlDialect,
    SQLiteDialect,
};
use sqlparser::parser::Parser;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SqlRiskClass {
    SafeRead,
    GuardedWrite,
    HighRisk,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlGuardPolicy {
    pub read_only_lock: bool,
    pub environment: DbEnvironment,
    pub max_rows: usize,
    pub allow_multi_statement: bool,
}

impl Default for SqlGuardPolicy {
    fn default() -> Self {
        Self {
            read_only_lock: true,
            environment: DbEnvironment::Dev,
            max_rows: 200,
            allow_multi_statement: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlAnalysis {
    pub original_sql: String,
    pub rewritten_sql: String,
    pub classification: SqlRiskClass,
    pub statement_kind: String,
    pub allowed_direct_read: bool,
    pub requires_approval: bool,
    pub limit_injected: bool,
    pub warnings: Vec<String>,
    pub block_reason: Option<String>,
    #[serde(default)]
    pub sensitive_projection_indices: Vec<usize>,
}

pub(crate) fn dialect_for(engine: DbEngine) -> Box<dyn Dialect> {
    match engine {
        DbEngine::Postgresql
        | DbEngine::Cockroachdb
        | DbEngine::Timescaledb
        | DbEngine::Opengauss
        | DbEngine::Kingbase => Box::new(PostgreSqlDialect {}),
        DbEngine::Mysql
        | DbEngine::Mariadb
        | DbEngine::Tidb
        | DbEngine::Oceanbase
        | DbEngine::Polardb
        | DbEngine::Starrocks
        | DbEngine::Doris => Box::new(MySqlDialect {}),
        DbEngine::Sqlite | DbEngine::Duckdb => Box::new(SQLiteDialect {}),
        DbEngine::Mssql => Box::new(MsSqlDialect {}),
        DbEngine::Clickhouse => Box::new(ClickHouseDialect {}),
        _ => Box::new(GenericDialect {}),
    }
}

/// Analyze SQL against dialect AST rules and return safety classification + rewritten SQL.
pub fn analyze_sql(sql: &str, engine: DbEngine, policy: &SqlGuardPolicy) -> SqlAnalysis {
    let trimmed = sql.trim();
    if trimmed.is_empty() {
        return blocked(trimmed, "Empty SQL statement", "EMPTY");
    }

    // Reject dangerous comment-smuggling null bytes
    if trimmed.contains('\0') {
        return blocked(trimmed, "SQL contains null byte", "INVALID");
    }

    let dialect = dialect_for(engine);
    let parsed = Parser::parse_sql(dialect.as_ref(), trimmed);
    let statements = match parsed {
        Ok(stmts) => stmts,
        Err(err) => {
            if engine == DbEngine::Sqlite && is_safe_sqlite_read_pragma_call(trimmed) {
                return SqlAnalysis {
                    original_sql: trimmed.to_string(),
                    rewritten_sql: trimmed.trim_end_matches(';').trim().to_string(),
                    classification: SqlRiskClass::SafeRead,
                    statement_kind: "PRAGMA_READ".into(),
                    allowed_direct_read: true,
                    requires_approval: false,
                    limit_injected: false,
                    warnings: Vec::new(),
                    block_reason: None,
                    sensitive_projection_indices: Vec::new(),
                };
            }
            return SqlAnalysis {
                original_sql: trimmed.to_string(),
                rewritten_sql: trimmed.to_string(),
                classification: SqlRiskClass::HighRisk,
                statement_kind: "PARSE_ERROR".into(),
                allowed_direct_read: false,
                requires_approval: true,
                limit_injected: false,
                warnings: vec![format!("AST parse failed: {err}")],
                block_reason: Some(format!("Unable to verify SQL safety via AST parser: {err}")),
                sensitive_projection_indices: Vec::new(),
            };
        }
    };

    if statements.is_empty() {
        return blocked(trimmed, "No SQL statement found", "EMPTY");
    }

    let mut warnings = Vec::new();
    if statements.len() > 1 {
        if !policy.allow_multi_statement {
            return SqlAnalysis {
                original_sql: trimmed.to_string(),
                rewritten_sql: trimmed.to_string(),
                classification: SqlRiskClass::HighRisk,
                statement_kind: "MULTI_STATEMENT".into(),
                allowed_direct_read: false,
                requires_approval: true,
                limit_injected: false,
                warnings: vec![format!(
                    "Detected {} statements in a single request",
                    statements.len()
                )],
                block_reason: Some(
                    "Multi-statement SQL is blocked for read-only safety".into(),
                ),
                sensitive_projection_indices: Vec::new(),
            };
        }
        warnings.push(format!("Multi-statement batch ({} statements)", statements.len()));
    }

    let mut worst_class = SqlRiskClass::SafeRead;
    let mut kinds = Vec::new();
    for stmt in &statements {
        let (cls, kind, stmt_warnings) = classify_statement(stmt);
        warnings.extend(stmt_warnings);
        kinds.push(kind);
        worst_class = escalate(worst_class, cls);
    }

    let statement_kind = kinds.join("+");
    let mut rewritten_sql = trimmed.trim_end_matches(';').trim().to_string();
    let mut limit_injected = false;

    if worst_class == SqlRiskClass::SafeRead
        && statements.len() == 1
        && policy.max_rows > 0
    {
        if let Statement::Query(ref q) = statements[0] {
            let needs_limit = q.limit_clause.is_none() && q.fetch.is_none();
            if needs_limit && engine != DbEngine::Mssql {
                // Inject LIMIT directly onto the AST node so duplicate column names in JOINs
                // (e.g. `SELECT a.id, b.id FROM a JOIN b`) never fail subquery column checks.
                let mut cloned = (**q).clone();
                cloned.limit_clause = Some(LimitClause::LimitOffset {
                    limit: Some(Expr::value(SqlValue::Number(policy.max_rows.to_string(), false))),
                    offset: None,
                    limit_by: Vec::new(),
                });
                rewritten_sql = cloned.to_string();
                limit_injected = true;
            }
        }
    }

    let is_prod = policy.environment == DbEnvironment::Prod;
    let allowed_direct_read = worst_class == SqlRiskClass::SafeRead;
    let requires_approval = match worst_class {
        SqlRiskClass::SafeRead => false,
        SqlRiskClass::GuardedWrite => policy.read_only_lock || is_prod,
        SqlRiskClass::HighRisk => true,
    };

    let block_reason = if !allowed_direct_read && (policy.read_only_lock || is_prod) {
        Some(match worst_class {
            SqlRiskClass::HighRisk => {
                "High-risk SQL (DDL, unbounded write, or write-in-CTE) requires explicit approval".into()
            }
            SqlRiskClass::GuardedWrite => {
                if is_prod {
                    "Production connection requires approval before executing write SQL".into()
                } else {
                    "Connection is protected by read-only lock; unlock or approve to write".into()
                }
            }
            SqlRiskClass::SafeRead => unreachable!(),
        })
    } else if worst_class == SqlRiskClass::HighRisk {
        Some("High-risk SQL requires explicit approval".into())
    } else {
        None
    };

    let sensitive_projection_indices = if statements.len() == 1 {
        if let Statement::Query(ref q) = statements[0] {
            detect_sensitive_projections(q)
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };

    SqlAnalysis {
        original_sql: trimmed.to_string(),
        rewritten_sql,
        classification: worst_class,
        statement_kind,
        allowed_direct_read,
        requires_approval,
        limit_injected,
        warnings,
        block_reason,
        sensitive_projection_indices,
    }
}

fn escalate(a: SqlRiskClass, b: SqlRiskClass) -> SqlRiskClass {
    match (a, b) {
        (SqlRiskClass::HighRisk, _) | (_, SqlRiskClass::HighRisk) => SqlRiskClass::HighRisk,
        (SqlRiskClass::GuardedWrite, _) | (_, SqlRiskClass::GuardedWrite) => {
            SqlRiskClass::GuardedWrite
        }
        _ => SqlRiskClass::SafeRead,
    }
}

fn blocked(sql: &str, reason: &str, kind: &str) -> SqlAnalysis {
    SqlAnalysis {
        original_sql: sql.to_string(),
        rewritten_sql: sql.to_string(),
        classification: SqlRiskClass::HighRisk,
        statement_kind: kind.into(),
        allowed_direct_read: false,
        requires_approval: true,
        limit_injected: false,
        warnings: vec![reason.to_string()],
        block_reason: Some(reason.to_string()),
        sensitive_projection_indices: Vec::new(),
    }
}

fn detect_sensitive_projections(q: &Query) -> Vec<usize> {
    let SetExpr::Select(ref sel) = *q.body else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, item) in sel.projection.iter().enumerate() {
        let expr = match item {
            SelectItem::UnnamedExpr(e) => Some(e),
            SelectItem::ExprWithAlias { expr, .. } => Some(expr),
            _ => None,
        };
        if let Some(e) = expr {
            if expr_references_sensitive_column(e) {
                out.push(idx);
            }
        }
    }
    out
}

fn expr_references_sensitive_column(expr: &Expr) -> bool {
    match expr {
        Expr::Identifier(ident) => crate::masking::is_sensitive_column(&ident.value),
        Expr::CompoundIdentifier(parts) => parts
            .last()
            .is_some_and(|ident| crate::masking::is_sensitive_column(&ident.value)),
        Expr::Nested(inner)
        | Expr::UnaryOp { expr: inner, .. }
        | Expr::Cast { expr: inner, .. } => expr_references_sensitive_column(inner),
        Expr::BinaryOp { left, right, .. } => {
            expr_references_sensitive_column(left) || expr_references_sensitive_column(right)
        }
        Expr::Function(func) => match &func.args {
            FunctionArguments::List(list) => list.args.iter().any(|arg| match arg {
                FunctionArg::Unnamed(FunctionArgExpr::Expr(e))
                | FunctionArg::Named {
                    arg: FunctionArgExpr::Expr(e),
                    ..
                } => expr_references_sensitive_column(e),
                _ => false,
            }),
            _ => false,
        },
        Expr::Case {
            operand,
            conditions,
            else_result,
            ..
        } => {
            operand
                .as_deref()
                .is_some_and(expr_references_sensitive_column)
                || conditions.iter().any(|cw| {
                    expr_references_sensitive_column(&cw.condition)
                        || expr_references_sensitive_column(&cw.result)
                })
                || else_result
                    .as_deref()
                    .is_some_and(expr_references_sensitive_column)
        }
        Expr::Substring { expr: inner, .. } => expr_references_sensitive_column(inner),
        Expr::Trim { expr: inner, .. } => expr_references_sensitive_column(inner),
        _ => false,
    }
}

fn classify_statement(stmt: &Statement) -> (SqlRiskClass, String, Vec<String>) {
    let mut warnings = Vec::new();
    match stmt {
        Statement::Query(q) => {
            let mut cls = SqlRiskClass::SafeRead;
            if query_contains_mutation(q) {
                cls = SqlRiskClass::HighRisk;
                warnings.push("Query contains data-modifying CTE or nested mutation".into());
            }
            if query_has_select_into(q) {
                cls = SqlRiskClass::HighRisk;
                warnings.push("SELECT ... INTO creates or overwrites a table".into());
            }
            if query_contains_locking_clause(q) {
                cls = escalate(cls, SqlRiskClass::GuardedWrite);
                warnings.push("Query acquires row locks (FOR UPDATE/SHARE)".into());
            }
            if query_contains_dangerous_function(q) {
                cls = SqlRiskClass::HighRisk;
                warnings.push("Query invokes potentially unsafe side-effect function".into());
            }
            (cls, "SELECT".into(), warnings)
        }
        Statement::Explain { statement, analyze, .. } => {
            let (inner_cls, inner_kind, mut inner_warn) = classify_statement(statement);
            if *analyze && inner_cls != SqlRiskClass::SafeRead {
                inner_warn.push(format!("EXPLAIN ANALYZE executes inner {inner_kind} statement!"));
                (SqlRiskClass::HighRisk, format!("EXPLAIN_ANALYZE_{inner_kind}"), inner_warn)
            } else {
                (SqlRiskClass::SafeRead, "EXPLAIN".into(), inner_warn)
            }
        }
        Statement::ShowTables { .. }
        | Statement::ShowColumns { .. }
        | Statement::ShowVariable { .. }
        | Statement::ShowVariables { .. }
        | Statement::ShowStatus { .. }
        | Statement::ShowCreate { .. }
        | Statement::ShowFunctions { .. }
        | Statement::ShowDatabases { .. }
        | Statement::ShowCollation { .. }
        | Statement::Use { .. } => (SqlRiskClass::SafeRead, "SHOW".into(), warnings),
        Statement::Pragma { name, value, .. } => {
            let n = name.to_string().to_ascii_lowercase();
            let safe_read_pragmas = [
                "table_info",
                "table_xinfo",
                "index_list",
                "index_info",
                "index_xinfo",
                "foreign_key_list",
                "foreign_key_check",
                "integrity_check",
                "quick_check",
                "database_list",
                "page_count",
                "page_size",
                "freelist_count",
                "journal_mode",
                "encoding",
                "compile_options",
                "collation_list",
            ];
            if value.is_some() {
                warnings.push(format!("PRAGMA {n} attempts to mutate runtime setting"));
                (SqlRiskClass::HighRisk, "PRAGMA_WRITE".into(), warnings)
            } else if safe_read_pragmas.iter().any(|p| n == *p) {
                (SqlRiskClass::SafeRead, "PRAGMA_READ".into(), warnings)
            } else {
                warnings.push(format!("PRAGMA {n} is not in the read-only allowlist"));
                (SqlRiskClass::HighRisk, "PRAGMA".into(), warnings)
            }
        }
        Statement::Insert(_) => (SqlRiskClass::GuardedWrite, "INSERT".into(), warnings),
        Statement::Update(u) => {
            if let Some(ref sel) = u.selection {
                if is_tautology(sel) {
                    warnings.push("UPDATE WHERE clause appears tautological (affects all rows)".into());
                    (SqlRiskClass::HighRisk, "UPDATE_UNBOUNDED".into(), warnings)
                } else {
                    (SqlRiskClass::GuardedWrite, "UPDATE".into(), warnings)
                }
            } else {
                warnings.push("UPDATE has no WHERE clause (modifies entire table)".into());
                (SqlRiskClass::HighRisk, "UPDATE_UNBOUNDED".into(), warnings)
            }
        }
        Statement::Delete(d) => {
            if let Some(ref sel) = d.selection {
                if is_tautology(sel) {
                    warnings.push("DELETE WHERE clause appears tautological (deletes all rows)".into());
                    (SqlRiskClass::HighRisk, "DELETE_UNBOUNDED".into(), warnings)
                } else {
                    (SqlRiskClass::GuardedWrite, "DELETE".into(), warnings)
                }
            } else {
                warnings.push("DELETE has no WHERE clause (deletes entire table)".into());
                (SqlRiskClass::HighRisk, "DELETE_UNBOUNDED".into(), warnings)
            }
        }
        Statement::Drop { .. } => {
            warnings.push("DROP permanently removes schema objects and data".into());
            (SqlRiskClass::HighRisk, "DROP".into(), warnings)
        }
        Statement::Truncate { .. } => {
            warnings.push("TRUNCATE deletes all rows in target table(s)".into());
            (SqlRiskClass::HighRisk, "TRUNCATE".into(), warnings)
        }
        Statement::AlterTable { .. }
        | Statement::AlterIndex { .. }
        | Statement::AlterView { .. } => {
            warnings.push("ALTER modifies table/index schema and may lock large tables".into());
            (SqlRiskClass::HighRisk, "ALTER".into(), warnings)
        }
        Statement::CreateTable(_)
        | Statement::CreateIndex(_)
        | Statement::CreateView(_) => {
            warnings.push("DDL CREATE modifies database schema".into());
            (SqlRiskClass::HighRisk, "CREATE".into(), warnings)
        }
        Statement::Grant { .. } | Statement::Revoke { .. } => {
            warnings.push("Permission-changing statement (GRANT/REVOKE)".into());
            (SqlRiskClass::HighRisk, "DCL".into(), warnings)
        }
        other => {
            let kind = format!("{other:?}")
                .split('{')
                .next()
                .unwrap_or("OTHER")
                .split('(')
                .next()
                .unwrap_or("OTHER")
                .trim()
                .to_ascii_uppercase();
            warnings.push(format!("Statement kind {kind} requires explicit review"));
            (SqlRiskClass::HighRisk, kind, warnings)
        }
    }
}

fn query_contains_mutation(q: &Query) -> bool {
    if let Some(ref with) = q.with {
        for cte in &with.cte_tables {
            if query_contains_mutation(&cte.query) {
                return true;
            }
        }
    }
    set_expr_contains_mutation(&q.body)
}

fn set_expr_contains_mutation(expr: &SetExpr) -> bool {
    match expr {
        SetExpr::Insert(_) | SetExpr::Update(_) | SetExpr::Delete(_) | SetExpr::Merge(_) => true,
        SetExpr::Query(inner) => query_contains_mutation(inner),
        SetExpr::SetOperation { left, right, .. } => {
            set_expr_contains_mutation(left) || set_expr_contains_mutation(right)
        }
        _ => false,
    }
}

fn query_has_select_into(q: &Query) -> bool {
    match q.body.as_ref() {
        SetExpr::Select(sel) => sel.into.is_some(),
        SetExpr::Query(inner) => query_has_select_into(inner),
        _ => false,
    }
}

fn query_contains_locking_clause(q: &Query) -> bool {
    !q.locks.is_empty()
}

fn query_contains_dangerous_function(q: &Query) -> bool {
    let lower = q.to_string().to_ascii_lowercase();
    // Collapse ASCII whitespace before '(' so `pg_sleep (10)` cannot bypass checks.
    let compact: String = lower
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();
    let needles = [
        "pg_read_file(",
        "pg_read_binary_file(",
        "pg_ls_dir(",
        "pg_terminate_backend(",
        "pg_cancel_backend(",
        "pg_sleep(",
        "load_file(",
        "lo_import(",
        "lo_export(",
        "dblink(",
        "xp_cmdshell",
        "sleep(",
        "benchmark(",
    ];
    needles.iter().any(|n| compact.contains(n))
}

fn is_safe_sqlite_read_pragma_call(raw: &str) -> bool {
    let body = raw.trim().trim_end_matches(';').trim();
    if body.contains(';') || body.contains('=') {
        return false;
    }
    let Some(rest) = body
        .strip_prefix("PRAGMA ")
        .or_else(|| body.strip_prefix("pragma "))
        .map(str::trim)
    else {
        return false;
    };
    let lower = rest.to_ascii_lowercase();
    let Some((name, arg_part)) = lower.split_once('(') else {
        return false;
    };
    let Some(arg) = arg_part.strip_suffix(')') else {
        return false;
    };
    let safe_names = [
        "table_info",
        "table_xinfo",
        "index_list",
        "index_info",
        "index_xinfo",
        "foreign_key_list",
    ];
    if !safe_names.contains(&name.trim()) {
        return false;
    }
    let clean_arg = arg.trim().trim_matches('"').trim_matches('\'');
    !clean_arg.is_empty()
        && clean_arg
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn is_tautology(expr: &Expr) -> bool {
    match expr {
        Expr::Nested(inner) => is_tautology(inner),
        Expr::Value(v) => match &v.value {
            SqlValue::Boolean(true) => true,
            SqlValue::Number(n, _) => n.parse::<f64>().is_ok_and(|x| x != 0.0),
            _ => false,
        },
        Expr::UnaryOp {
            op: UnaryOperator::Not,
            expr: inner,
        } => match inner.as_ref() {
            Expr::Value(v) => match &v.value {
                SqlValue::Boolean(false) => true,
                SqlValue::Number(n, _) => n.parse::<f64>().is_ok_and(|x| x == 0.0),
                _ => false,
            },
            _ => false,
        },
        Expr::BinaryOp { left, op, right } => match op {
            BinaryOperator::Eq => left == right,
            BinaryOperator::NotEq => {
                matches!((left.as_ref(), right.as_ref()), (Expr::Value(a), Expr::Value(b)) if a.value != b.value)
            }
            BinaryOperator::Or => is_tautology(left) || is_tautology(right),
            _ => false,
        },
        _ => false,
    }
}
