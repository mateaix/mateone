use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde_json::{json, Value};
use tiberius::{AuthMethod, Client, Config, EncryptionLevel, Row};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, IndexInfo, QueryResult,
    SchemaOverview, TableDetail, TableSummary,
};

pub struct MssqlDriver {
    client: Mutex<Client<Compat<TcpStream>>>,
}

impl MssqlDriver {
    pub async fn connect(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
        timeout_secs: u64,
    ) -> Result<Self, DbError> {
        let mut config = Config::new();
        config.host(host);
        config.port(port);
        if !database.trim().is_empty() {
            config.database(database.trim());
        }
        config.authentication(AuthMethod::sql_server(
            username.trim(),
            password.unwrap_or(""),
        ));
        match ssl_mode {
            DbSslMode::Disable => config.encryption(EncryptionLevel::NotSupported),
            DbSslMode::Prefer => {
                config.encryption(EncryptionLevel::On);
                config.trust_cert();
            }
            DbSslMode::Require => {
                config.encryption(EncryptionLevel::Required);
                config.trust_cert();
            }
            DbSslMode::VerifyFull => {
                config.encryption(EncryptionLevel::Required);
            }
        }
        let addr = config.get_addr();
        let tcp = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(2, 60)),
            TcpStream::connect(&addr),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::ConnectionFailed(format!("mssql tcp connect failed: {e}")))?;
        let _ = tcp.set_nodelay(true);
        let client = Client::connect(config, tcp.compat_write())
            .await
            .map_err(|e| DbError::ConnectionFailed(format!("mssql TDS connect failed: {e}")))?;
        Ok(Self {
            client: Mutex::new(client),
        })
    }
}

fn mssql_cell_to_json(row: &Row, idx: usize) -> Value {
    if let Ok(opt) = row.try_get::<&str, _>(idx) {
        return opt.map(|s| Value::String(s.to_string())).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<i64, _>(idx) {
        return opt.map(Value::from).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<i32, _>(idx) {
        return opt.map(Value::from).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<i16, _>(idx) {
        return opt.map(Value::from).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<u8, _>(idx) {
        return opt.map(Value::from).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<f64, _>(idx) {
        return opt
            .and_then(serde_json::Number::from_f64)
            .map(Value::Number)
            .unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<f32, _>(idx) {
        return opt
            .and_then(|v| serde_json::Number::from_f64(f64::from(v)))
            .map(Value::Number)
            .unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<bool, _>(idx) {
        return opt.map(Value::Bool).unwrap_or(Value::Null);
    }
    if let Ok(opt) = row.try_get::<chrono::NaiveDateTime, _>(idx) {
        return opt.map(|d| Value::String(d.to_string())).unwrap_or(Value::Null);
    }
    Value::Null
}

#[async_trait]
impl DbDriver for MssqlDriver {
    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        let mut client = self.client.lock().await;
        client
            .simple_query("SELECT 1")
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let mut client = self.client.lock().await;
        let rows = client
            .simple_query("SELECT CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(64))")
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let ver = rows
            .first()
            .and_then(|r| r.try_get::<&str, _>(0).ok().flatten())
            .unwrap_or("unknown")
            .to_string();
        Ok(DbFingerprint {
            server_version: ver,
            variant: "SQL Server".into(),
            charset: None,
            timezone: None,
            is_read_only_replica: false,
            capabilities: DbCapabilities {
                has_pg_stat_statements: false,
                has_performance_schema: false,
                has_sys_schema: true,
                can_explain: true,
                is_superuser_or_admin: false,
            },
        })
    }

    async fn list_schemas(&self) -> Result<SchemaOverview, DbError> {
        let mut client = self.client.lock().await;
        let rows = client
            .simple_query("SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA ORDER BY SCHEMA_NAME")
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let schemas: Vec<String> = rows
            .iter()
            .filter_map(|r| r.try_get::<&str, _>(0).ok().flatten().map(ToString::to_string))
            .collect();
        let default_schema = if schemas.iter().any(|s| s == "dbo") {
            Some("dbo".into())
        } else {
            schemas.first().cloned()
        };
        Ok(SchemaOverview {
            schemas,
            default_schema,
        })
    }

    async fn list_tables(
        &self,
        schema: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<TableSummary>, DbError> {
        let sch = schema.unwrap_or("dbo").replace('\'', "''");
        let filter = search
            .map(|s| s.trim().to_ascii_lowercase().replace('\'', "''"))
            .filter(|s| !s.is_empty())
            .map(|s| format!(" AND LOWER(TABLE_NAME) LIKE '%{s}%'"))
            .unwrap_or_default();
        let rich_sql = format!(
            "SELECT TOP 500 s.name, t.name, 'BASE TABLE', SUM(p.rows) AS est_rows \
             FROM sys.tables t \
             JOIN sys.schemas s ON s.schema_id = t.schema_id \
             LEFT JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1) \
             WHERE s.name = '{sch}'{filter_sys} \
             GROUP BY s.name, t.name ORDER BY t.name",
            filter_sys = search
                .map(|s| s.trim().to_ascii_lowercase().replace('\'', "''"))
                .filter(|s| !s.is_empty())
                .map(|s| format!(" AND LOWER(t.name) LIKE '%{s}%'"))
                .unwrap_or_default(),
        );
        let sql = format!(
            "SELECT TOP 500 TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE \
             FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '{sch}'{filter} ORDER BY TABLE_NAME"
        );
        let mut client = self.client.lock().await;
        if let Ok(stream) = client.simple_query(rich_sql).await {
            if let Ok(rows) = stream.into_first_result().await {
                if !rows.is_empty() {
                    return Ok(rows
                        .iter()
                        .map(|r| TableSummary {
                            schema: r.try_get::<&str, _>(0).ok().flatten().unwrap_or("").to_string(),
                            name: r.try_get::<&str, _>(1).ok().flatten().unwrap_or("").to_string(),
                            table_type: "TABLE".into(),
                            estimated_rows: r.try_get::<i64, _>(3).ok().flatten(),
                            size_bytes: None,
                            comment: None,
                        })
                        .collect());
                }
            }
        }
        let rows = client
            .simple_query(sql)
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(rows
            .iter()
            .map(|r| TableSummary {
                schema: r.try_get::<&str, _>(0).ok().flatten().unwrap_or("").to_string(),
                name: r.try_get::<&str, _>(1).ok().flatten().unwrap_or("").to_string(),
                table_type: r.try_get::<&str, _>(2).ok().flatten().unwrap_or("TABLE").to_string(),
                estimated_rows: None,
                size_bytes: None,
                comment: None,
            })
            .collect())
    }

    async fn describe_table(
        &self,
        schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let sch = schema.unwrap_or("dbo").replace('\'', "''");
        let tbl = table.trim().replace('\'', "''");
        let sql = format!(
            "SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT \
             FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '{sch}' AND TABLE_NAME = '{tbl}' \
             ORDER BY ORDINAL_POSITION"
        );
        let mut client = self.client.lock().await;
        let rows = client
            .simple_query(sql)
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        if rows.is_empty() {
            return Err(DbError::NotFound(format!("MSSQL table '{sch}.{tbl}' not found")));
        }
        let columns: Vec<ColumnInfo> = rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.try_get::<&str, _>(0).ok().flatten().unwrap_or("").to_string(),
                data_type: r.try_get::<&str, _>(1).ok().flatten().unwrap_or("").to_string(),
                nullable: r.try_get::<&str, _>(2).ok().flatten().unwrap_or("YES") == "YES",
                default_value: r.try_get::<&str, _>(3).ok().flatten().map(ToString::to_string),
                is_primary_key: false,
                comment: None,
            })
            .collect();
        let idx_sql = format!(
            "SELECT i.name, i.is_unique, i.is_primary_key, c.name AS col_name \
             FROM sys.indexes i \
             JOIN sys.tables t ON t.object_id = i.object_id \
             JOIN sys.schemas s ON s.schema_id = t.schema_id \
             LEFT JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id \
             LEFT JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id \
             WHERE s.name = '{sch}' AND t.name = '{tbl}' AND i.name IS NOT NULL \
             ORDER BY i.name, ic.key_ordinal"
        );
        let idx_rows = client
            .simple_query(idx_sql)
            .await
            .ok()
            .map(|s| s.into_first_result());
        let mut indexes: Vec<IndexInfo> = Vec::new();
        let mut primary_key: Vec<String> = Vec::new();
        if let Some(fut) = idx_rows {
            for r in fut.await.unwrap_or_default() {
                let name = r.try_get::<&str, _>(0).ok().flatten().unwrap_or("").to_string();
                let unique = r.try_get::<bool, _>(1).ok().flatten().unwrap_or(false);
                let primary = r.try_get::<bool, _>(2).ok().flatten().unwrap_or(false);
                let col_name = r.try_get::<&str, _>(3).ok().flatten().map(ToString::to_string);
                if primary {
                    if let Some(ref cn) = col_name {
                        if !primary_key.contains(cn) {
                            primary_key.push(cn.clone());
                        }
                    }
                }
                if let Some(existing) = indexes.iter_mut().find(|i| i.name == name) {
                    if let Some(cn) = col_name {
                        if !existing.columns.contains(&cn) {
                            existing.columns.push(cn);
                        }
                    }
                } else {
                    indexes.push(IndexInfo {
                        name,
                        columns: col_name.into_iter().collect(),
                        unique,
                        primary,
                        index_type: None,
                    });
                }
            }
        }
        let mut columns = columns;
        for col in &mut columns {
            if primary_key.contains(&col.name) {
                col.is_primary_key = true;
            }
        }
        let mut ddl_lines: Vec<String> = columns
            .iter()
            .map(|c| {
                let null_str = if c.nullable { "NULL" } else { "NOT NULL" };
                format!("  [{}] {} {null_str}", c.name, c.data_type)
            })
            .collect();
        if !primary_key.is_empty() {
            let pk_cols = primary_key
                .iter()
                .map(|c| format!("[{c}]"))
                .collect::<Vec<_>>()
                .join(", ");
            ddl_lines.push(format!("  PRIMARY KEY ({pk_cols})"));
        }
        let ddl = format!("CREATE TABLE [{sch}].[{tbl}] (\n{}\n);", ddl_lines.join(",\n"));
        Ok(TableDetail {
            schema: sch,
            name: tbl,
            columns,
            primary_key,
            indexes,
            foreign_keys: Vec::new(),
            ddl: Some(ddl),
            estimated_rows: None,
            size_bytes: None,
        })
    }

    async fn execute_query(
        &self,
        sql: &str,
        max_rows: usize,
        timeout_secs: u64,
        _read_only: bool,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let mut client = self.client.lock().await;
        let stream = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            client.simple_query(sql),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let rows = stream
            .into_first_result()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let columns: Vec<String> = rows
            .first()
            .map(|r| r.columns().iter().map(|c| c.name().to_string()).collect())
            .unwrap_or_default();
        let column_types: Vec<String> = rows
            .first()
            .map(|r| r.columns().iter().map(|c| format!("{:?}", c.column_type())).collect())
            .unwrap_or_default();
        let truncated = rows.len() > max_rows;
        let out_rows: Vec<Vec<Value>> = rows
            .iter()
            .take(max_rows.clamp(1, 5000))
            .map(|r| (0..columns.len()).map(|i| mssql_cell_to_json(r, i)).collect())
            .collect();
        let row_count = out_rows.len();
        Ok(QueryResult {
            columns,
            column_types,
            rows: out_rows,
            row_count,
            affected_rows: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
            truncated,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: sql.to_string(),
        })
    }

    async fn execute_statement(
        &self,
        sql: &str,
        timeout_secs: u64,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let mut client = self.client.lock().await;
        let res = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            client.execute(sql, &[]),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let affected = res.total();
        Ok(QueryResult {
            columns: vec!["affected_rows".into()],
            column_types: vec!["BIGINT".into()],
            rows: vec![vec![json!(affected)]],
            row_count: 1,
            affected_rows: Some(affected),
            elapsed_ms: start.elapsed().as_millis() as u64,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: sql.to_string(),
        })
    }

    async fn explain(&self, sql: &str, _timeout_secs: u64) -> Result<ExplainResult, DbError> {
        let start = Instant::now();
        let mut client = self.client.lock().await;
        let _ = client.simple_query("SET SHOWPLAN_TEXT ON").await;
        let result: Result<Vec<String>, DbError> = match client.simple_query(sql).await {
            Ok(stream) => Ok(stream
                .into_first_result()
                .await
                .unwrap_or_default()
                .iter()
                .filter_map(|r| r.try_get::<&str, _>(0).ok().flatten().map(ToString::to_string))
                .collect::<Vec<_>>()),
            Err(e) => Err(DbError::QueryFailed(e.to_string())),
        };
        let _ = client.simple_query("SET SHOWPLAN_TEXT OFF").await;
        let lines = result?;
        Ok(ExplainResult {
            sql: sql.to_string(),
            plan_text: lines.join("\n"),
            plan_json: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }
}
