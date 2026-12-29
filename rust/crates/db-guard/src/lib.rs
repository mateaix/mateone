#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

pub mod approval;
pub mod ast;
pub mod audit;
pub mod format;
pub mod masking;

pub use approval::{DbApprovalStore, DbProposalStatus, DbSqlProposal};
pub use ast::{analyze_sql, SqlAnalysis, SqlGuardPolicy, SqlRiskClass};
pub use audit::{
    hash_sql, redact_sql_literals, AuditChainVerification, AuditFilter, DbAuditEntry, DbAuditLedger,
};
pub use format::{format_sql, lint_sql, SqlFormatResult, SqlLintResult};
pub use masking::{
    is_sensitive_column, mask_query_result, mask_query_result_with_indices, matches_sensitive_value,
};

#[cfg(test)]
mod tests {
    use super::*;
    use mateone_db_core::{DbEngine, DbEnvironment, QueryResult};
    use serde_json::json;

    #[test]
    fn classifies_reads_injects_limit_and_blocks_sneaky_mutations() {
        let policy = SqlGuardPolicy {
            read_only_lock: true,
            environment: DbEnvironment::Prod,
            max_rows: 100,
            allow_multi_statement: false,
        };

        let sel = analyze_sql("SELECT id, name FROM users", DbEngine::Postgresql, &policy);
        assert_eq!(sel.classification, SqlRiskClass::SafeRead);
        assert!(sel.allowed_direct_read);
        assert!(sel.limit_injected);
        assert!(sel.rewritten_sql.contains("LIMIT 100"));

        let cte_del = analyze_sql(
            "WITH d AS (DELETE FROM users WHERE id = 1 RETURNING *) SELECT * FROM d",
            DbEngine::Postgresql,
            &policy,
        );
        assert_eq!(cte_del.classification, SqlRiskClass::HighRisk);
        assert!(!cte_del.allowed_direct_read);

        let multi = analyze_sql("SELECT 1; DROP TABLE users;", DbEngine::Postgresql, &policy);
        assert_eq!(multi.classification, SqlRiskClass::HighRisk);
        assert!(!multi.allowed_direct_read);

        let upd_taut = analyze_sql("UPDATE users SET active = false WHERE 1 = 1", DbEngine::Mysql, &policy);
        assert_eq!(upd_taut.classification, SqlRiskClass::HighRisk);

        let upd_ok = analyze_sql("UPDATE users SET active = false WHERE id = 42", DbEngine::Mysql, &policy);
        assert_eq!(upd_ok.classification, SqlRiskClass::GuardedWrite);
        assert!(upd_ok.requires_approval);

        let exp_an_del = analyze_sql("EXPLAIN ANALYZE DELETE FROM users WHERE id = 1", DbEngine::Postgresql, &policy);
        assert_eq!(exp_an_del.classification, SqlRiskClass::HighRisk);

        let pragma_mut = analyze_sql("PRAGMA writable_schema = ON", DbEngine::Sqlite, &policy);
        assert_eq!(pragma_mut.classification, SqlRiskClass::HighRisk);

        let spaced_fn = analyze_sql("SELECT pg_sleep (5)", DbEngine::Postgresql, &policy);
        assert_eq!(spaced_fn.classification, SqlRiskClass::HighRisk);

        let join_dup = analyze_sql("SELECT a.id, b.id FROM a JOIN b ON a.id = b.a_id", DbEngine::Postgresql, &policy);
        assert_eq!(join_dup.classification, SqlRiskClass::SafeRead);
        assert!(join_dup.limit_injected);
        assert!(!join_dup.rewritten_sql.contains("_mateone_q"));
        assert!(join_dup.rewritten_sql.ends_with("LIMIT 100"));

        let del_truthy = analyze_sql("DELETE FROM users WHERE 1", DbEngine::Mysql, &policy);
        assert_eq!(del_truthy.classification, SqlRiskClass::HighRisk);

        let upd_not_false = analyze_sql("UPDATE users SET x = 1 WHERE NOT false", DbEngine::Postgresql, &policy);
        assert_eq!(upd_not_false.classification, SqlRiskClass::HighRisk);
    }

    #[test]
    fn masks_sensitive_columns_and_enforces_toctou_approval() {
        let mut res = QueryResult {
            columns: vec!["id".into(), "password_hash".into(), "phone".into()],
            column_types: vec!["INT".into(), "TEXT".into(), "TEXT".into()],
            rows: vec![vec![json!(1), json!("$2b$secret123"), json!("13800138000")]],
            row_count: 1,
            affected_rows: None,
            elapsed_ms: 2,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: "SELECT * FROM u".into(),
        };
        mask_query_result(&mut res);
        assert_eq!(res.masked_columns, vec!["password_hash", "phone"]);
        assert_eq!(res.rows[0][1], json!("$2***"));
        assert_eq!(res.rows[0][2], json!("138****8000"));

        let store = DbApprovalStore::new();
        let policy = SqlGuardPolicy::default();
        let analysis = analyze_sql("DELETE FROM tmp WHERE id = 9", DbEngine::Postgresql, &policy);
        let prop = store.propose("c1", "DELETE FROM tmp WHERE id = 9", analysis, "cleanup".into(), None);
        let approved = store.decide(&prop.id, true).unwrap();
        let token = approved.approval_token.unwrap();
        assert!(store.consume_token(&token, "c1", "DELETE FROM tmp WHERE id = 10").is_err());
        assert!(store.consume_token(&token, "c1", "DELETE FROM tmp WHERE id = 9").is_ok());
        assert!(store.consume_token(&token, "c1", "DELETE FROM tmp WHERE id = 9").is_err());
    }
}
