use std::time::{Duration, Instant};

use async_trait::async_trait;
use mysql_async::prelude::*;
use mysql_async::{OptsBuilder, Pool, Row, SslOpts, Value as MyVal};
use serde_json::{json, Value};

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, ForeignKeyInfo,
    IndexInfo, QueryResult, SchemaOverview, TableDetail, TableSummary,
};

pub struct MysqlDriver {
    pool: Pool,
    default_db: String,
    read_only_default: bool,
}

impl MysqlDriver {
    pub fn new(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
        _timeout_secs: u64,
        read_only_default: bool,
    ) -> Result<Self, DbError> {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let mut opts = OptsBuilder::default()
            .ip_or_hostname(host)
            .tcp_port(port)
            .prefer_socket(false);
        if !database.is_empty() {
            opts = opts.db_name(Some(database));
        }
        if !username.is_empty() {
            opts = opts.user(Some(username));
        }
        if let Some(pw) = password {
            opts = opts.pass(Some(pw));
        }
        match ssl_mode {
            DbSslMode::Disable => {
                opts = opts.ssl_opts(None::<SslOpts>);
            }
            DbSslMode::Prefer | DbSslMode::Require => {
                let ssl = SslOpts::default()
                    .with_danger_accept_invalid_certs(ssl_mode == DbSslMode::Prefer);
                opts = opts.ssl_opts(Some(ssl));
            }
            DbSslMode::VerifyFull => {
                opts = opts.ssl_opts(Some(SslOpts::default()));
            }
        }
        let pool = Pool::new(opts);
        Ok(Self {
            pool,
            default_db: database.to_string(),
            read_only_default,
        })
    }
}

fn my_val_to_json(val: MyVal) -> Value {
    match val {
        MyVal::NULL => Value::Null,
        MyVal::Int(i) => Value::from(i),
        MyVal::UInt(u) => Value::from(u),
        MyVal::Float(f) => serde_json::Number::from_f64(f64::from(f))
            .map(Value::Number)
            .unwrap_or(Value::Null),
        MyVal::Double(d) => serde_json::Number::from_f64(d)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        MyVal::Bytes(b) => match String::from_utf8(b) {
            Ok(s) => Value::String(s),
            Err(err) => {
                let bytes = err.into_bytes();
                if bytes.len() <= 64 {
                    Value::String(format!("0x{}", hex::encode(bytes)))
                } else {
                    Value::String(format!("<BYTES {} bytes>", bytes.len()))
                }
            }
        },
        MyVal::Date(y, m, d, h, min, s, us) => {
            if h == 0 && min == 0 && s == 0 && us == 0 {
                Value::String(format!("{y:04}-{m:02}-{d:02}"))
            } else if us == 0 {
                Value::String(format!("{y:04}-{m:02}-{d:02} {h:02}:{min:02}:{s:02}"))
            } else {
                Value::String(format!("{y:04}-{m:02}-{d:02} {h:02}:{min:02}:{s:02}.{us:06}"))
            }
        }
        MyVal::Time(neg, d, h, m, s, us) => {
            let sign = if neg { "-" } else { "" };
            let total_h = u64::from(d) * 24 + u64::from(h);
            if us == 0 {
                Value::String(format!("{sign}{total_h:02}:{m:02}:{s:02}"))
            } else {
                Value::String(format!("{sign}{total_h:02}:{m:02}:{s:02}.{us:06}"))
            }
        }
    }
}

pub(crate) fn format_mysql_column_type(ct: mysql_async::consts::ColumnType) -> String {
    use mysql_async::consts::ColumnType as CT;
    match ct {
        CT::MYSQL_TYPE_TINY => "TINYINT",
        CT::MYSQL_TYPE_SHORT => "SMALLINT",
        CT::MYSQL_TYPE_INT24 => "MEDIUMINT",
        CT::MYSQL_TYPE_LONG => "INT",
        CT::MYSQL_TYPE_LONGLONG => "BIGINT",
        CT::MYSQL_TYPE_FLOAT => "FLOAT",
        CT::MYSQL_TYPE_DOUBLE => "DOUBLE",
        CT::MYSQL_TYPE_DECIMAL | CT::MYSQL_TYPE_NEWDECIMAL => "DECIMAL",
        CT::MYSQL_TYPE_DATE | CT::MYSQL_TYPE_NEWDATE => "DATE",
        CT::MYSQL_TYPE_TIME | CT::MYSQL_TYPE_TIME2 => "TIME",
        CT::MYSQL_TYPE_DATETIME | CT::MYSQL_TYPE_DATETIME2 => "DATETIME",
        CT::MYSQL_TYPE_TIMESTAMP | CT::MYSQL_TYPE_TIMESTAMP2 => "TIMESTAMP",
        CT::MYSQL_TYPE_YEAR => "YEAR",
        CT::MYSQL_TYPE_VARCHAR | CT::MYSQL_TYPE_VAR_STRING => "VARCHAR",
        CT::MYSQL_TYPE_STRING => "CHAR",
        CT::MYSQL_TYPE_JSON => "JSON",
        CT::MYSQL_TYPE_BIT => "BIT",
        CT::MYSQL_TYPE_ENUM => "ENUM",
        CT::MYSQL_TYPE_SET => "SET",
        CT::MYSQL_TYPE_TINY_BLOB => "TINYBLOB",
        CT::MYSQL_TYPE_BLOB => "BLOB/TEXT",
        CT::MYSQL_TYPE_MEDIUM_BLOB => "MEDIUMBLOB",
        CT::MYSQL_TYPE_LONG_BLOB => "LONGBLOB",
        CT::MYSQL_TYPE_GEOMETRY => "GEOMETRY",
        CT::MYSQL_TYPE_NULL => "NULL",
        _ => "TEXT",
    }
    .to_string()
}

fn my_val_to_json_with_type(val: MyVal, ct: mysql_async::consts::ColumnType) -> Value {
    use mysql_async::consts::ColumnType as CT;
    match (val, ct) {
        (
            MyVal::Bytes(b),
            CT::MYSQL_TYPE_TINY
            | CT::MYSQL_TYPE_SHORT
            | CT::MYSQL_TYPE_INT24
            | CT::MYSQL_TYPE_LONG
            | CT::MYSQL_TYPE_LONGLONG,
        ) => {
            if let Ok(s) = std::str::from_utf8(&b) {
                let trimmed = s.trim();
                if let Ok(i) = trimmed.parse::<i64>() {
                    return Value::from(i);
                }
                if let Ok(u) = trimmed.parse::<u64>() {
                    return Value::from(u);
                }
            }
            my_val_to_json(MyVal::Bytes(b))
        }
        (MyVal::Bytes(b), CT::MYSQL_TYPE_FLOAT | CT::MYSQL_TYPE_DOUBLE) => {
            if let Ok(s) = std::str::from_utf8(&b) {
                if let Ok(f) = s.trim().parse::<f64>() {
                    if let Some(n) = serde_json::Number::from_f64(f) {
                        return Value::Number(n);
                    }
                }
            }
            my_val_to_json(MyVal::Bytes(b))
        }
        (other, _) => my_val_to_json(other),
    }
}

fn row_opt_string(r: &Row, idx: usize) -> Option<String> {
    match r.as_ref(idx) {
        None | Some(MyVal::NULL) => None,
        Some(v) => match my_val_to_json(v.clone()) {
            Value::Null => None,
            Value::String(s) => Some(s),
            other => Some(other.to_string()),
        },
    }
}

fn row_opt_i64(r: &Row, idx: usize) -> Option<i64> {
    match r.get_opt::<Option<i64>, _>(idx) {
        Some(Ok(v)) => v,
        _ => row_opt_string(r, idx).and_then(|s| s.trim().parse::<i64>().ok()),
    }
}

fn my_rows_to_query_result(rows: Vec<Row>, max_rows: usize, elapsed_ms: u64, sql: String) -> QueryResult {
    let columns: Vec<String> = rows
        .first()
        .map(|r| r.columns_ref().iter().map(|c| c.name_str().into_owned()).collect())
        .unwrap_or_default();
    let column_types: Vec<String> = rows
        .first()
        .map(|r| {
            r.columns_ref()
                .iter()
                .map(|c| format_mysql_column_type(c.column_type()))
                .collect()
        })
        .unwrap_or_default();
    let truncated = rows.len() > max_rows;
    let mut out_rows = Vec::with_capacity(rows.len().min(max_rows));
    for row in rows.into_iter().take(max_rows) {
        let col_types: Vec<_> = row.columns_ref().iter().map(|c| c.column_type()).collect();
        let mut vals = Vec::with_capacity(col_types.len());
        for (i, ct) in col_types.into_iter().enumerate() {
            let v: MyVal = row.as_ref(i).cloned().unwrap_or(MyVal::NULL);
            vals.push(my_val_to_json_with_type(v, ct));
        }
        out_rows.push(vals);
    }
    let row_count = out_rows.len();
    QueryResult {
        columns,
        column_types,
        rows: out_rows,
        row_count,
        affected_rows: None,
        elapsed_ms,
        truncated,
        limit_injected: false,
        masked_columns: Vec::new(),
        executed_sql: sql,
    }
}

#[async_trait]
impl DbDriver for MysqlDriver {
    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        conn.ping()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        let ver: String = conn
            .query_first("SELECT VERSION()")
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| "unknown".into());
        let vl = ver.to_ascii_lowercase();
        let variant = if vl.contains("tidb") {
            "TiDB"
        } else if vl.contains("mariadb") {
            "MariaDB"
        } else if vl.contains("oceanbase") {
            "OceanBase"
        } else if vl.contains("starrocks") {
            "StarRocks"
        } else if vl.contains("doris") {
            "Apache Doris"
        } else if vl.contains("polardb") {
            "PolarDB"
        } else {
            "MySQL"
        }
        .to_string();
        let charset: Option<String> = conn
            .query_first("SELECT @@character_set_server")
            .await
            .ok()
            .flatten();
        let timezone: Option<String> = conn
            .query_first("SELECT @@time_zone")
            .await
            .ok()
            .flatten();
        let ro_val: i64 = conn
            .query_first("SELECT @@read_only")
            .await
            .ok()
            .flatten()
            .unwrap_or(0);
        let perf_val: String = conn
            .query_first("SELECT @@performance_schema")
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| "0".into());

        Ok(DbFingerprint {
            server_version: ver,
            variant,
            charset,
            timezone,
            is_read_only_replica: ro_val != 0,
            capabilities: DbCapabilities {
                has_pg_stat_statements: false,
                has_performance_schema: perf_val == "1" || perf_val.eq_ignore_ascii_case("on"),
                has_sys_schema: true,
                can_explain: true,
                is_superuser_or_admin: false,
            },
        })
    }

    async fn list_schemas(&self) -> Result<SchemaOverview, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        let schemas: Vec<String> = conn
            .query(
                "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA \
                 WHERE SCHEMA_NAME NOT IN ('information_schema','performance_schema','mysql','sys') \
                 ORDER BY SCHEMA_NAME",
            )
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let default_schema = if !self.default_db.is_empty() {
            Some(self.default_db.clone())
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
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        let db = if let Some(s) = schema.filter(|s| !s.trim().is_empty()) {
            s.trim().to_string()
        } else if !self.default_db.trim().is_empty() {
            self.default_db.trim().to_string()
        } else {
            let active: Option<String> = conn.query_first("SELECT DATABASE()").await.ok().flatten();
            if let Some(a) = active.filter(|s| !s.trim().is_empty()) {
                a
            } else {
                conn.query_first(
                    "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA \
                     WHERE SCHEMA_NAME NOT IN ('information_schema','performance_schema','mysql','sys') \
                     ORDER BY SCHEMA_NAME LIMIT 1",
                )
                .await
                .ok()
                .flatten()
                .unwrap_or_default()
            }
        };
        if db.is_empty() {
            return Ok(Vec::new());
        }
        let pat = search
            .map(|s| format!("%{}%", s.trim().to_ascii_lowercase()))
            .unwrap_or_else(|| "%".into());
        let rows: Vec<Row> = conn
            .exec(
                "SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS, \
                 COALESCE(DATA_LENGTH,0) + COALESCE(INDEX_LENGTH,0), TABLE_COMMENT \
                 FROM information_schema.TABLES \
                 WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) LIKE ? \
                 ORDER BY TABLE_NAME LIMIT 500",
                (db, pat),
            )
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(rows
            .into_iter()
            .map(|r| TableSummary {
                schema: row_opt_string(&r, 0).unwrap_or_default(),
                name: row_opt_string(&r, 1).unwrap_or_default(),
                table_type: row_opt_string(&r, 2).unwrap_or_else(|| "BASE TABLE".into()),
                estimated_rows: row_opt_i64(&r, 3),
                size_bytes: row_opt_i64(&r, 4),
                comment: row_opt_string(&r, 5).filter(|s| !s.is_empty()),
            })
            .collect())
    }

    async fn describe_table(
        &self,
        schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let db = schema
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(self.default_db.as_str());
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        let col_rows: Vec<Row> = conn
            .exec(
                "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, COLUMN_COMMENT \
                 FROM information_schema.COLUMNS \
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                 ORDER BY ORDINAL_POSITION",
                (db, table),
            )
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        if col_rows.is_empty() {
            return Err(DbError::NotFound(format!("table '{db}.{table}' not found")));
        }
        let mut columns = Vec::with_capacity(col_rows.len());
        let mut primary_key = Vec::new();
        for r in col_rows {
            let name = row_opt_string(&r, 0).unwrap_or_default();
            let key = row_opt_string(&r, 4).unwrap_or_default();
            let is_pk = key == "PRI";
            if is_pk {
                primary_key.push(name.clone());
            }
            columns.push(ColumnInfo {
                name,
                data_type: row_opt_string(&r, 1).unwrap_or_default(),
                nullable: row_opt_string(&r, 2).as_deref() == Some("YES"),
                default_value: row_opt_string(&r, 3),
                is_primary_key: is_pk,
                comment: row_opt_string(&r, 5).filter(|s| !s.is_empty()),
            });
        }

        let idx_rows: Vec<Row> = conn
            .exec(
                "SELECT INDEX_NAME, NON_UNIQUE, COLUMN_NAME, INDEX_TYPE \
                 FROM information_schema.STATISTICS \
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                 ORDER BY INDEX_NAME, SEQ_IN_INDEX",
                (db, table),
            )
            .await
            .unwrap_or_default();
        let mut indexes: Vec<IndexInfo> = Vec::new();
        for r in idx_rows {
            let idx_name = row_opt_string(&r, 0).unwrap_or_default();
            let non_unique = row_opt_i64(&r, 1).unwrap_or(1);
            let col_name = row_opt_string(&r, 2).unwrap_or_default();
            let idx_type = row_opt_string(&r, 3);
            if let Some(existing) = indexes.iter_mut().find(|i| i.name == idx_name) {
                existing.columns.push(col_name);
            } else {
                indexes.push(IndexInfo {
                    primary: idx_name == "PRIMARY",
                    name: idx_name,
                    columns: vec![col_name],
                    unique: non_unique == 0,
                    index_type: idx_type,
                });
            }
        }

        let fk_rows: Vec<Row> = conn
            .exec(
                "SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME \
                 FROM information_schema.KEY_COLUMN_USAGE \
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL",
                (db, table),
            )
            .await
            .unwrap_or_default();
        let foreign_keys = fk_rows
            .into_iter()
            .map(|r| ForeignKeyInfo {
                name: row_opt_string(&r, 0).unwrap_or_default(),
                column: row_opt_string(&r, 1).unwrap_or_default(),
                ref_table: row_opt_string(&r, 2).unwrap_or_default(),
                ref_column: row_opt_string(&r, 3).unwrap_or_default(),
            })
            .collect();

        let ddl_row: Option<Row> = conn
            .query_first(format!("SHOW CREATE TABLE `{}`.`{}`", db.replace('`', "``"), table.replace('`', "``")))
            .await
            .ok()
            .flatten();
        let ddl = ddl_row.and_then(|r| row_opt_string(&r, 1));

        let stats_row: Option<Row> = conn
            .exec_first(
                "SELECT TABLE_ROWS, COALESCE(DATA_LENGTH,0) + COALESCE(INDEX_LENGTH,0) \
                 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
                (db, table),
            )
            .await
            .ok()
            .flatten();
        let estimated_rows = stats_row.as_ref().and_then(|r| row_opt_i64(r, 0));
        let size_bytes = stats_row.as_ref().and_then(|r| row_opt_i64(r, 1));

        Ok(TableDetail {
            schema: db.to_string(),
            name: table.to_string(),
            columns,
            primary_key,
            indexes,
            foreign_keys,
            ddl,
            estimated_rows,
            size_bytes,
        })
    }

    async fn execute_query(
        &self,
        sql: &str,
        max_rows: usize,
        timeout_secs: u64,
        read_only: bool,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let mut conn = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(2, 60)),
            self.pool.get_conn(),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;

        let timeout_ms = timeout_secs.clamp(1, 120) * 1000;
        let _ = conn
            .query_drop(format!("SET SESSION MAX_EXECUTION_TIME = {timeout_ms}"))
            .await;
        if read_only || self.read_only_default {
            let _ = conn.query_drop("SET TRANSACTION READ ONLY").await;
        }
        let rows: Vec<Row> = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            conn.query(sql),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(e.to_string()))?;

        Ok(my_rows_to_query_result(
            rows,
            max_rows.clamp(1, 5000),
            start.elapsed().as_millis() as u64,
            sql.to_string(),
        ))
    }

    async fn execute_statement(
        &self,
        sql: &str,
        timeout_secs: u64,
    ) -> Result<QueryResult, DbError> {
        if self.read_only_default {
            return Err(DbError::ReadOnlyRejected("connection is read-only".into()));
        }
        let start = Instant::now();
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        let res = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            conn.query_iter(sql),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let affected = res.affected_rows();
        let _ = res.drop_result().await;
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

    async fn explain(&self, sql: &str, timeout_secs: u64) -> Result<ExplainResult, DbError> {
        let trimmed = sql.trim().trim_end_matches(';');
        let explain_sql = format!("EXPLAIN {trimmed}");
        let res = self.execute_query(&explain_sql, 100, timeout_secs, true).await?;
        let lines: Vec<String> = res
            .rows
            .iter()
            .map(|r| {
                r.iter()
                    .map(|v| v.to_string())
                    .collect::<Vec<_>>()
                    .join(" | ")
            })
            .collect();
        Ok(ExplainResult {
            sql: explain_sql,
            plan_text: lines.join("\n"),
            plan_json: Some(json!({ "columns": res.columns, "rows": res.rows })),
            elapsed_ms: res.elapsed_ms,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mysql_async::consts::ColumnType as CT;

    #[test]
    fn maps_mysql_wire_types_to_readable_sql_names() {
        assert_eq!(format_mysql_column_type(CT::MYSQL_TYPE_LONGLONG), "BIGINT");
        assert_eq!(format_mysql_column_type(CT::MYSQL_TYPE_VAR_STRING), "VARCHAR");
        assert_eq!(format_mysql_column_type(CT::MYSQL_TYPE_NEWDECIMAL), "DECIMAL");
        assert_eq!(format_mysql_column_type(CT::MYSQL_TYPE_JSON), "JSON");
        assert_eq!(format_mysql_column_type(CT::MYSQL_TYPE_DATETIME2), "DATETIME");
    }

    #[test]
    fn coerces_mysql_text_protocol_numbers_and_preserves_decimal_strings() {
        assert_eq!(my_val_to_json_with_type(MyVal::NULL, CT::MYSQL_TYPE_LONG), Value::Null);
        assert_eq!(
            my_val_to_json_with_type(MyVal::Bytes(b"42".to_vec()), CT::MYSQL_TYPE_LONG),
            json!(42)
        );
        assert_eq!(
            my_val_to_json_with_type(MyVal::Bytes(b"-7".to_vec()), CT::MYSQL_TYPE_LONGLONG),
            json!(-7)
        );
        assert_eq!(
            my_val_to_json_with_type(MyVal::Bytes(b"3.5".to_vec()), CT::MYSQL_TYPE_DOUBLE),
            json!(3.5)
        );
        assert_eq!(
            my_val_to_json_with_type(MyVal::Bytes(b"99.50".to_vec()), CT::MYSQL_TYPE_NEWDECIMAL),
            json!("99.50")
        );
    }
}
