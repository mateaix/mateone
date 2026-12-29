#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

pub mod clickhouse;
pub mod model;
pub mod mongodb;
pub mod mssql;
pub mod mysql;
pub mod postgres;
pub mod redis;
pub mod scoring;
pub mod sqlite;

use std::collections::BTreeMap;
use std::time::Instant;

use chrono::Utc;
use mateone_db_core::{DbConnectionAsset, DbDriver, DbWireFamily};
use serde_json::json;

pub use model::{
    FindingSeverity, InspectionCheck, InspectionFinding, InspectionReport, SkippedCheck,
};
pub use scoring::{compute_score_and_grade, render_inspection_markdown};

/// Executes a real dialect-aware, strictly read-only metadata/stats inspection on `driver`.
/// Never runs full-table `COUNT(*)` scans or `ANALYZE`, and degrades gracefully on restricted roles.
pub async fn inspect_connection(asset: &DbConnectionAsset, driver: &dyn DbDriver) -> InspectionReport {
    let start = Instant::now();
    let ping_ms = driver.ping().await.ok();
    let fp = driver.fingerprint().await.ok();

    let mut metrics = BTreeMap::new();
    if let Some(ms) = ping_ms {
        metrics.insert("pingMs".into(), json!(ms));
    }

    let mut report = InspectionReport {
        connection_id: asset.id.clone(),
        connection_name: asset.name.clone(),
        engine: asset.engine,
        variant: fp
            .as_ref()
            .map(|f| f.variant.clone())
            .unwrap_or_else(|| asset.engine.display_name().to_string()),
        version: fp
            .as_ref()
            .map(|f| f.server_version.clone())
            .unwrap_or_else(|| "unknown".into()),
        inspected_at_ms: Utc::now().timestamp_millis(),
        elapsed_ms: 0,
        health_score: 100,
        grade: "A".into(),
        summary: String::new(),
        metrics,
        checks: Vec::new(),
        findings: Vec::new(),
        skipped_checks: Vec::new(),
        markdown: String::new(),
    };

    if let Some(ref f) = fp {
        report.metrics.insert("isReplica".into(), json!(f.is_read_only_replica));
        if let Some(ref cs) = f.charset {
            report.metrics.insert("charset".into(), json!(cs));
        }
    }

    match ping_ms {
        Some(ms) => {
            report.checks.push(InspectionCheck {
                name: "connectivity".into(),
                status: if ms > 500 { "warn".into() } else { "ok".into() },
                detail: format!("ping {ms} ms"),
            });
            if ms > 1000 {
                report.findings.push(InspectionFinding {
                    severity: FindingSeverity::P1,
                    category: "latency".into(),
                    title: format!("数据库往返延迟过高（{ms} ms）"),
                    detail: "请排查网络链路、SSH 跳板负载或实例 CPU 饱和度。".into(),
                    evidence: None,
                    suggested_sql: None,
                });
            }
        }
        None => {
            report.findings.push(InspectionFinding {
                severity: FindingSeverity::P0,
                category: "connectivity".into(),
                title: "无法连通目标数据源".into(),
                detail: "ping 失败，请检查地址、凭据、防火墙或 SSH 隧道状态。".into(),
                evidence: None,
                suggested_sql: None,
            });
            report.elapsed_ms = start.elapsed().as_millis() as u64;
            compute_score_and_grade(&mut report);
            return report;
        }
    }

    match asset.engine.wire_family() {
        DbWireFamily::PostgresWire => postgres::run_postgres_checks(driver, &mut report).await,
        DbWireFamily::MysqlWire => mysql::run_mysql_checks(driver, &mut report).await,
        DbWireFamily::SqliteFile => {
            sqlite::run_sqlite_checks(driver, asset.file_path.as_deref(), &mut report).await;
        }
        DbWireFamily::ClickHouseHttp => clickhouse::run_clickhouse_checks(driver, &mut report).await,
        DbWireFamily::RedisResp => redis::run_redis_checks(driver, &mut report).await,
        DbWireFamily::MssqlWire => mssql::run_mssql_checks(driver, &mut report).await,
        DbWireFamily::MongoWire => mongodb::run_mongodb_checks(driver, &mut report).await,
        DbWireFamily::ElasticsearchHttp => {
            if let Ok(tables) = driver.list_tables(None, None).await {
                report.metrics.insert("indexCount".into(), json!(tables.len()));
                let total_docs: i64 = tables
                    .iter()
                    .filter_map(|t| t.estimated_rows)
                    .sum();
                let total_bytes: i64 = tables
                    .iter()
                    .filter_map(|t| t.size_bytes)
                    .sum();
                report.metrics.insert("totalDocs".into(), json!(total_docs));
                report.metrics.insert("totalStoreMB".into(), json!(format!("{:.1}", total_bytes as f64 / 1_048_576.0)));
                let red_count = tables
                    .iter()
                    .filter(|t| t.comment.as_deref().is_some_and(|c| c.starts_with("red")))
                    .count();
                let yellow_count = tables
                    .iter()
                    .filter(|t| t.comment.as_deref().is_some_and(|c| c.starts_with("yellow")))
                    .count();
                report.checks.push(InspectionCheck {
                    name: "es_indices_health".into(),
                    status: if red_count > 0 { "fail".into() } else if yellow_count > 0 { "warn".into() } else { "ok".into() },
                    detail: format!("{} indices, red={red_count}, yellow={yellow_count}", tables.len()),
                });
                if red_count > 0 {
                    report.findings.push(InspectionFinding {
                        severity: FindingSeverity::P0,
                        category: "cluster".into(),
                        title: format!("发现 {red_count} 个 RED 状态索引"),
                        detail: "存在主分片未分配，部分写入或查询可能失败。".into(),
                        evidence: None,
                        suggested_sql: None,
                    });
                } else if yellow_count > 0 {
                    report.findings.push(InspectionFinding {
                        severity: FindingSeverity::P2,
                        category: "cluster".into(),
                        title: format!("发现 {yellow_count} 个 YELLOW 状态索引"),
                        detail: "副本分片未完全分配，建议检查节点数与 replica 配置。".into(),
                        evidence: None,
                        suggested_sql: None,
                    });
                }
            }
        }
        other => {
            report.skipped_checks.push(SkippedCheck {
                check: "dialect_checks".into(),
                reason: format!("deep inspection is not implemented for {other:?}"),
            });
        }
    }

    report.elapsed_ms = start.elapsed().as_millis() as u64;
    compute_score_and_grade(&mut report);
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use mateone_db_core::drivers::sqlite::SqliteDriver;
    use mateone_db_core::{DbConnectionStatus, DbEngine, DbEnvironment, DbSslMode};

    #[tokio::test]
    async fn sqlite_real_inspection_detects_keyless_and_fk_violations_and_renders_markdown() {
        let dir = std::env::temp_dir().join(format!(
            "mateone-db-inspect-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("audit.sqlite");
        {
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "PRAGMA foreign_keys = OFF; \
                 CREATE TABLE parent (id INTEGER PRIMARY KEY); \
                 CREATE TABLE child (pid INTEGER REFERENCES parent(id)); \
                 CREATE TABLE logs_no_pk (msg TEXT, ts INTEGER); \
                 INSERT INTO child VALUES (999);",
            )
            .unwrap();
        }
        let drv = SqliteDriver::new(db_path.to_string_lossy().into_owned(), true).unwrap();
        let asset = DbConnectionAsset {
            id: "c1".into(),
            name: "Local Audit DB".into(),
            engine: DbEngine::Sqlite,
            detected_variant: None,
            detected_version: None,
            environment: DbEnvironment::Dev,
            read_only_lock: true,
            host: String::new(),
            port: 0,
            database: "audit.sqlite".into(),
            username: String::new(),
            file_path: Some(db_path.to_string_lossy().into_owned()),
            ssl_mode: DbSslMode::Disable,
            ssh_host_id: None,
            tags: Vec::new(),
            mask_sensitive_columns: true,
            max_rows: 200,
            timeout_secs: 15,
            has_password_secret: false,
            status: DbConnectionStatus::Connected,
            last_error: None,
            last_latency_ms: Some(1),
            fingerprint: None,
            source: "test".into(),
            notes: String::new(),
            created_at_ms: 0,
            updated_at_ms: 0,
        };

        let report = inspect_connection(&asset, &drv).await;
        assert!(report.health_score < 100);
        assert!(report.findings.iter().any(|f| f.title.contains("外键约束违例")));
        assert!(report.findings.iter().any(|f| f.title.contains("缺少") || f.title.contains("未声明显式主键")));
        assert!(report.markdown.contains("# 数据库巡检报告：Local Audit DB"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
