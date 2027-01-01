#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

pub mod detect;
pub mod driver;
pub mod drivers;
pub mod error;
pub mod model;
pub mod payload_guard;
pub mod pool;
pub mod vault;

pub use detect::{
    discover_workspace_configs, has_sqlite_magic, parse_dsn_or_input, parse_mysql_greeting_bytes,
    probe_local_services, ParsedDsn,
};
pub use driver::DbDriver;
pub use error::DbError;
pub use model::{
    ColumnInfo, DbCapabilities, DbConnectionAsset, DbConnectionStatus, DbConnectionTestResult,
    DbEngine, DbEnvironment, DbFingerprint, DbSslMode, DbWireFamily, DiscoveredDataSource,
    ExplainResult, ForeignKeyInfo, IndexInfo, QueryResult, SchemaOverview, TableDetail,
    TableSummary, UpsertDbConnectionRequest,
};
pub use payload_guard::{
    enforce_payload_budget, estimate_value_bytes, truncate_cell_value, MAX_CELL_CHARS,
    MAX_PAYLOAD_BYTES,
};
pub use pool::DbConnectionManager;
pub use vault::DbConnectionStore;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drivers::sqlite::SqliteDriver;
    use mateone_ops_platform::MemorySecretStore;
    use std::sync::Arc;

    #[test]
    fn parses_multi_dialect_dsns_and_jdbc_urls() {
        let pg = parse_dsn_or_input("postgresql://alice:s%40cret@db.internal:5432/orders?sslmode=require").unwrap();
        assert_eq!(pg.engine, DbEngine::Postgresql);
        assert_eq!(pg.host, "db.internal");
        assert_eq!(pg.port, 5432);
        assert_eq!(pg.database, "orders");
        assert_eq!(pg.username, "alice");
        assert_eq!(pg.password.as_deref(), Some("s@cret"));
        assert_eq!(pg.ssl_mode, DbSslMode::Require);

        let tidb = parse_dsn_or_input("jdbc:mysql://root:pw@127.0.0.1:4000/app_db").unwrap();
        assert_eq!(tidb.engine, DbEngine::Tidb);
        assert_eq!(tidb.port, 4000);
        assert_eq!(tidb.database, "app_db");

        let mssql = parse_dsn_or_input("jdbc:sqlserver://sql.local:1433;databaseName=erp;user=sa;password=x;encrypt=true").unwrap();
        assert_eq!(mssql.engine, DbEngine::Mssql);
        assert_eq!(mssql.database, "erp");
        assert_eq!(mssql.ssl_mode, DbSslMode::Require);

        let kv = parse_dsn_or_input("host=10.0.0.5 port=5433 dbname=analytics user=bi sslmode=prefer").unwrap();
        assert_eq!(kv.engine, DbEngine::Postgresql);
        assert_eq!(kv.host, "10.0.0.5");
        assert_eq!(kv.port, 5433);
        assert_eq!(kv.database, "analytics");

        let es = parse_dsn_or_input("https://127.0.0.1:9200").unwrap();
        assert_eq!(es.engine, DbEngine::Elasticsearch);
        assert_eq!(es.port, 9200);
        assert_eq!(es.ssl_mode, DbSslMode::Require);

        let ch = parse_dsn_or_input("http://127.0.0.1:8123/analytics").unwrap();
        assert_eq!(ch.engine, DbEngine::Clickhouse);
        assert_eq!(ch.port, 8123);
        assert_eq!(ch.database, "analytics");

        assert!(parse_dsn_or_input("https://example.com").is_err());
    }

    #[test]
    fn parses_mysql_greeting_variants() {
        let make = |ver: &str| {
            let mut v = vec![0u8, 0, 0, 0, 0x0a];
            v.extend_from_slice(ver.as_bytes());
            v.push(0);
            v
        };
        assert_eq!(
            parse_mysql_greeting_bytes(&make("8.0.11-TiDB-v7.5.1")),
            Some(("8.0.11-TiDB-v7.5.1".into(), "TiDB".into()))
        );
        assert_eq!(
            parse_mysql_greeting_bytes(&make("11.2.2-MariaDB")),
            Some(("11.2.2-MariaDB".into(), "MariaDB".into()))
        );
        assert_eq!(
            parse_mysql_greeting_bytes(&make("5.7.25-OceanBase_CE-v4.2.1")),
            Some(("5.7.25-OceanBase_CE-v4.2.1".into(), "OceanBase".into()))
        );
    }

    #[tokio::test]
    async fn sqlite_driver_end_to_end_and_vault_redaction() {
        let dir = std::env::temp_dir().join(format!("mateone-db-core-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("sample.sqlite");
        {
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE); \
                 INSERT INTO users VALUES (1, 'Alice', 'a@example.com'), (2, 'Bob', 'b@example.com');",
            )
            .unwrap();
        }
        assert!(has_sqlite_magic(&db_path));

        let drv = SqliteDriver::new(db_path.to_string_lossy().into_owned(), true).unwrap();
        let fp = drv.fingerprint().await.unwrap();
        assert!(fp.variant.contains("SQLite"));
        let tables = drv.list_tables(None, None).await.unwrap();
        assert_eq!(tables.len(), 1);
        assert_eq!(tables[0].name, "users");
        let detail = drv.describe_table(None, "users").await.unwrap();
        assert_eq!(detail.primary_key, vec!["id".to_string()]);
        assert_eq!(detail.columns.len(), 3);
        let q = drv.execute_query("SELECT id, name FROM users ORDER BY id", 10, 5, true).await.unwrap();
        assert_eq!(q.row_count, 2);
        let exp = drv.explain("SELECT * FROM users WHERE id = 1", 5).await.unwrap();
        assert!(!exp.plan_text.is_empty());

        let store = DbConnectionStore::open_at(dir.join("connections.json"), Arc::new(MemorySecretStore::new()));
        let saved = store.upsert(UpsertDbConnectionRequest {
            name: "prod-pg".into(),
            engine: DbEngine::Postgresql,
            environment: DbEnvironment::Prod,
            host: "127.0.0.1".into(),
            username: "reader".into(),
            password: Some("super-secret-value".into()),
            ..Default::default()
        }).unwrap();
        assert!(saved.read_only_lock);
        assert!(saved.has_password_secret);
        let json = std::fs::read_to_string(dir.join("connections.json")).unwrap();
        assert!(!json.contains("super-secret-value"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn test_draft_checks_sqlite_without_persisting_and_reports_unreachable_pg_detail() {
        let dir = std::env::temp_dir().join(format!(
            "mateone-db-draft-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("draft.sqlite");
        {
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            conn.execute_batch("CREATE TABLE t (id INTEGER PRIMARY KEY);")
                .unwrap();
        }
        let secrets: Arc<dyn mateone_ops_platform::SecretStore> =
            Arc::new(MemorySecretStore::new());
        let store = Arc::new(DbConnectionStore::open_at(
            dir.join("connections.json"),
            Arc::clone(&secrets),
        ));
        let host_store = Arc::new(mateone_ssh_core::HostAssetStore::open_at(
            dir.join("ssh_hosts.json"),
            Arc::clone(&secrets),
        ));
        let host_keys = Arc::new(mateone_ssh_core::HostKeyStore::open_at(
            dir.join("known_hosts.json"),
        ));
        let ssh_pool = Arc::new(mateone_ssh_core::SshConnectionPool::new(
            host_store,
            host_keys,
        ));
        let manager = DbConnectionManager::new(Arc::clone(&store), ssh_pool);

        let res = manager
            .test_draft(&UpsertDbConnectionRequest {
                name: "draft-sqlite".into(),
                engine: DbEngine::Sqlite,
                file_path: Some(db_path.to_string_lossy().into_owned()),
                ..Default::default()
            })
            .await
            .unwrap();
        assert!(res.ok);
        assert!(res
            .detected_variant
            .as_deref()
            .is_some_and(|v| v.contains("SQLite")));
        assert!(store.list().is_empty());

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let err = manager
            .test_draft(&UpsertDbConnectionRequest {
                name: "draft-pg-closed".into(),
                engine: DbEngine::Postgresql,
                host: "127.0.0.1".into(),
                port: closed_port,
                database: "postgres".into(),
                username: "postgres".into(),
                timeout_secs: Some(3),
                ..Default::default()
            })
            .await
            .unwrap_err();
        let msg = err.to_string().to_ascii_lowercase();
        assert!(
            msg.contains("refused") || msg.contains("connect") || msg.contains("io error"),
            "expected descriptive connect error, got: {err}"
        );
        assert!(store.list().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
