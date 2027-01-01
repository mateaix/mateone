use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use redis::aio::ConnectionManager;
use redis::Value as RVal;
use serde_json::{json, Value};
use tokio::sync::Mutex;

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, QueryResult,
    SchemaOverview, TableDetail, TableSummary,
};

const SAFE_READ_COMMANDS: &[&str] = &[
    "PING", "INFO", "DBSIZE", "SCAN", "TYPE", "TTL", "PTTL", "GET", "MGET", "EXISTS",
    "STRLEN", "HGET", "HGETALL", "HLEN", "HKEYS", "LLEN", "LRANGE", "SCARD", "SMEMBERS",
    "ZCARD", "ZRANGE", "ZREVRANGE", "ZSCORE", "XLEN", "XRANGE", "SLOWLOG", "MEMORY",
    "CLIENT", "COMMAND", "TIME", "LASTSAVE",
];

const BLOCKED_COMMANDS: &[&str] = &[
    "FLUSHALL", "FLUSHDB", "SHUTDOWN", "DEBUG", "EVAL", "EVALSHA", "SCRIPT", "MODULE",
    "CONFIG", "SLAVEOF", "REPLICAOF", "MIGRATE", "RESTORE", "KEYS",
];

pub struct RedisDriver {
    conn: Mutex<ConnectionManager>,
    db_index: i64,
}

impl RedisDriver {
    pub async fn connect(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
        timeout_secs: u64,
    ) -> Result<Self, DbError> {
        let scheme = match ssl_mode {
            DbSslMode::Require | DbSslMode::VerifyFull => "rediss",
            _ => "redis",
        };
        let db_index = database.trim().parse::<i64>().unwrap_or(0).clamp(0, 63);
        let auth = match (username.trim(), password) {
            (u, Some(pw)) if !u.is_empty() && !pw.is_empty() => format!("{u}:{pw}@"),
            (_, Some(pw)) if !pw.is_empty() => format!(":{pw}@"),
            _ => String::new(),
        };
        let url = format!("{scheme}://{auth}{host}:{port}/{db_index}");
        let client = redis::Client::open(url)
            .map_err(|e| DbError::InvalidDsn(format!("invalid redis URL: {e}")))?;
        let mgr = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(2, 60)),
            ConnectionManager::new(client),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::ConnectionFailed(format!("redis connect failed: {e}")))?;
        Ok(Self {
            conn: Mutex::new(mgr),
            db_index,
        })
    }
}

pub fn validate_redis_read_command(raw: &str) -> Result<Vec<String>, DbError> {
    let tokens = split_redis_tokens(raw);
    let Some(first) = tokens.first() else {
        return Err(DbError::QueryFailed("empty Redis command".into()));
    };
    let upper = first.to_ascii_uppercase();
    if upper == "KEYS" {
        return Err(DbError::ReadOnlyRejected(
            "KEYS * blocks single-threaded Redis; use SCAN 0 MATCH * COUNT 100 instead".into(),
        ));
    }
    if BLOCKED_COMMANDS.contains(&upper.as_str()) {
        return Err(DbError::ReadOnlyRejected(format!(
            "Redis command '{upper}' is blocked for safety"
        )));
    }
    if !SAFE_READ_COMMANDS.contains(&upper.as_str()) {
        return Err(DbError::ReadOnlyRejected(format!(
            "Redis command '{upper}' is not in the read-only allowlist"
        )));
    }
    if upper == "CLIENT" && tokens.get(1).is_some_and(|s| !s.eq_ignore_ascii_case("LIST")) {
        return Err(DbError::ReadOnlyRejected("only CLIENT LIST is allowed read-only".into()));
    }
    if upper == "SLOWLOG" && tokens.get(1).is_some_and(|s| !s.eq_ignore_ascii_case("GET") && !s.eq_ignore_ascii_case("LEN")) {
        return Err(DbError::ReadOnlyRejected("only SLOWLOG GET/LEN is allowed read-only".into()));
    }
    Ok(tokens)
}

fn split_redis_tokens(raw: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    for ch in raw.trim().chars() {
        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) => cur.push(ch),
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch.is_whitespace() => {
                if !cur.is_empty() {
                    out.push(std::mem::take(&mut cur));
                }
            }
            None => cur.push(ch),
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

fn rval_to_json(v: RVal) -> Value {
    match v {
        RVal::Nil => Value::Null,
        RVal::Int(i) => Value::from(i),
        RVal::BulkString(b) => Value::String(String::from_utf8_lossy(&b).into_owned()),
        RVal::SimpleString(s) => Value::String(s),
        RVal::Okay => Value::String("OK".into()),
        RVal::Array(arr) => Value::Array(arr.into_iter().map(rval_to_json).collect()),
        RVal::Boolean(b) => Value::Bool(b),
        RVal::Double(d) => serde_json::Number::from_f64(d).map(Value::Number).unwrap_or(Value::Null),
        other => Value::String(format!("{other:?}")),
    }
}

#[async_trait]
impl DbDriver for RedisDriver {
    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        let mut conn = self.conn.lock().await;
        let _: String = redis::cmd("PING")
            .query_async(&mut *conn)
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let mut conn = self.conn.lock().await;
        let info: String = redis::cmd("INFO")
            .arg("server")
            .query_async(&mut *conn)
            .await
            .unwrap_or_default();
        let mut ver = "unknown".to_string();
        let mut is_valkey = false;
        for line in info.lines() {
            if let Some(v) = line.strip_prefix("valkey_version:") {
                ver = v.trim().to_string();
                is_valkey = true;
            } else if !is_valkey {
                if let Some(v) = line.strip_prefix("redis_version:") {
                    ver = v.trim().to_string();
                }
            }
        }
        Ok(DbFingerprint {
            server_version: ver,
            variant: if is_valkey { "Valkey".into() } else { "Redis".into() },
            charset: None,
            timezone: None,
            is_read_only_replica: false,
            capabilities: DbCapabilities {
                has_pg_stat_statements: false,
                has_performance_schema: false,
                has_sys_schema: false,
                can_explain: false,
                is_superuser_or_admin: false,
            },
        })
    }

    async fn list_schemas(&self) -> Result<SchemaOverview, DbError> {
        let mut conn = self.conn.lock().await;
        let mut db_indices = BTreeSet::new();
        db_indices.insert(self.db_index);
        if let Ok(info) = redis::cmd("INFO").arg("keyspace").query_async::<String>(&mut *conn).await {
            for line in info.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("db") {
                    if let Some((num_str, _)) = rest.split_once(':') {
                        if let Ok(idx) = num_str.parse::<i64>() {
                            db_indices.insert(idx);
                        }
                    }
                }
            }
        }
        let schemas: Vec<String> = db_indices.into_iter().map(|i| format!("db{i}")).collect();
        Ok(SchemaOverview {
            schemas,
            default_schema: Some(format!("db{}", self.db_index)),
        })
    }

    async fn list_tables(
        &self,
        _schema: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<TableSummary>, DbError> {
        let mut conn = self.conn.lock().await;
        let pattern = search
            .filter(|s| !s.trim().is_empty())
            .map(|s| format!("*{}*", s.trim()))
            .unwrap_or_else(|| "*".into());
        let (_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(0)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(150)
            .query_async(&mut *conn)
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let mut prefixes = BTreeSet::new();
        for k in keys {
            if let Some((prefix, _)) = k.split_once(':') {
                prefixes.insert(format!("{prefix}:*"));
            } else {
                prefixes.insert(k);
            }
        }
        Ok(prefixes
            .into_iter()
            .map(|name| TableSummary {
                schema: format!("db{}", self.db_index),
                name,
                table_type: "KEYSPACE".into(),
                estimated_rows: None,
                size_bytes: None,
                comment: Some("Sampled via non-blocking SCAN".into()),
            })
            .collect())
    }

    async fn describe_table(
        &self,
        _schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let mut conn = self.conn.lock().await;
        if table.contains('*') {
            let (_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(0)
                .arg("MATCH")
                .arg(table)
                .arg("COUNT")
                .arg(100)
                .query_async(&mut *conn)
                .await
                .map_err(|e| DbError::QueryFailed(e.to_string()))?;
            let sampled_count = keys.len();
            if let Some(sample) = keys.first() {
                let sample_type: String = redis::cmd("TYPE")
                    .arg(sample)
                    .query_async(&mut *conn)
                    .await
                    .unwrap_or_else(|_| "unknown".into());
                let sample_ttl: i64 = redis::cmd("TTL")
                    .arg(sample)
                    .query_async(&mut *conn)
                    .await
                    .unwrap_or(-2);
                let sample_mem: Option<i64> = redis::cmd("MEMORY")
                    .arg("USAGE")
                    .arg(sample)
                    .query_async(&mut *conn)
                    .await
                    .ok();
                let mut columns = vec![
                    ColumnInfo {
                        name: "type".into(),
                        data_type: "STRING".into(),
                        nullable: false,
                        default_value: Some(sample_type),
                        is_primary_key: false,
                        comment: None,
                    },
                    ColumnInfo {
                        name: "ttl_secs".into(),
                        data_type: "INTEGER".into(),
                        nullable: false,
                        default_value: Some(sample_ttl.to_string()),
                        is_primary_key: false,
                        comment: None,
                    },
                ];
                if let Some(mb) = sample_mem {
                    columns.push(ColumnInfo {
                        name: "memory_bytes".into(),
                        data_type: "INTEGER".into(),
                        nullable: true,
                        default_value: Some(mb.to_string()),
                        is_primary_key: false,
                        comment: None,
                    });
                }
                columns.push(ColumnInfo {
                    name: "sampled_count".into(),
                    data_type: "INTEGER".into(),
                    nullable: false,
                    default_value: Some(sampled_count.to_string()),
                    is_primary_key: false,
                    comment: None,
                });
                columns.push(ColumnInfo {
                    name: "sample_keys".into(),
                    data_type: "TEXT".into(),
                    nullable: true,
                    default_value: Some(
                        keys.iter().take(5).cloned().collect::<Vec<_>>().join(", "),
                    ),
                    is_primary_key: false,
                    comment: None,
                });
                return Ok(TableDetail {
                    schema: format!("db{}", self.db_index),
                    name: table.to_string(),
                    columns,
                    primary_key: Vec::new(),
                    indexes: Vec::new(),
                    foreign_keys: Vec::new(),
                    ddl: None,
                    estimated_rows: Some(sampled_count as i64),
                    size_bytes: sample_mem,
                });
            }
            return Ok(TableDetail {
                schema: format!("db{}", self.db_index),
                name: table.to_string(),
                columns: vec![
                    ColumnInfo {
                        name: "type".into(),
                        data_type: "STRING".into(),
                        nullable: false,
                        default_value: Some("none".into()),
                        is_primary_key: false,
                        comment: None,
                    },
                    ColumnInfo {
                        name: "sampled_count".into(),
                        data_type: "INTEGER".into(),
                        nullable: false,
                        default_value: Some("0".into()),
                        is_primary_key: false,
                        comment: None,
                    },
                ],
                primary_key: Vec::new(),
                indexes: Vec::new(),
                foreign_keys: Vec::new(),
                ddl: None,
                estimated_rows: Some(0),
                size_bytes: None,
            });
        }
        let key_type: String = redis::cmd("TYPE")
            .arg(table)
            .query_async(&mut *conn)
            .await
            .unwrap_or_else(|_| "unknown".into());
        let ttl: i64 = redis::cmd("TTL")
            .arg(table)
            .query_async(&mut *conn)
            .await
            .unwrap_or(-2);
        let mem_bytes: Option<i64> = redis::cmd("MEMORY")
            .arg("USAGE")
            .arg(table)
            .query_async(&mut *conn)
            .await
            .ok();
        let mut columns = vec![
            ColumnInfo {
                name: "type".into(),
                data_type: "STRING".into(),
                nullable: false,
                default_value: Some(key_type),
                is_primary_key: false,
                comment: None,
            },
            ColumnInfo {
                name: "ttl_secs".into(),
                data_type: "INTEGER".into(),
                nullable: false,
                default_value: Some(ttl.to_string()),
                is_primary_key: false,
                comment: None,
            },
        ];
        if let Some(mb) = mem_bytes {
            columns.push(ColumnInfo {
                name: "memory_bytes".into(),
                data_type: "INTEGER".into(),
                nullable: true,
                default_value: Some(mb.to_string()),
                is_primary_key: false,
                comment: None,
            });
        }
        Ok(TableDetail {
            schema: format!("db{}", self.db_index),
            name: table.to_string(),
            columns,
            primary_key: Vec::new(),
            indexes: Vec::new(),
            foreign_keys: Vec::new(),
            ddl: None,
            estimated_rows: None,
            size_bytes: mem_bytes,
        })
    }

    async fn execute_query(
        &self,
        sql: &str,
        _max_rows: usize,
        timeout_secs: u64,
        _read_only: bool,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let tokens = validate_redis_read_command(sql)?;
        let mut cmd = redis::cmd(&tokens[0]);
        for arg in &tokens[1..] {
            cmd.arg(arg);
        }
        let mut conn = self.conn.lock().await;
        let val: RVal = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 60)),
            cmd.query_async(&mut *conn),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(QueryResult {
            columns: vec!["command".into(), "result".into()],
            column_types: vec!["TEXT".into(), "JSON".into()],
            rows: vec![vec![json!(tokens[0].to_ascii_uppercase()), rval_to_json(val)]],
            row_count: 1,
            affected_rows: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
            truncated: false,
            limit_injected: false,
            masked_columns: Vec::new(),
            executed_sql: sql.to_string(),
        })
    }

    async fn execute_statement(
        &self,
        _sql: &str,
        _timeout_secs: u64,
    ) -> Result<QueryResult, DbError> {
        Err(DbError::ReadOnlyRejected(
            "Redis mutations are disabled through SQL execute endpoint".into(),
        ))
    }

    async fn explain(&self, sql: &str, _timeout_secs: u64) -> Result<ExplainResult, DbError> {
        Ok(ExplainResult {
            sql: sql.to_string(),
            plan_text: "Redis commands execute directly on the in-memory event loop; avoid KEYS * and unbounded HGETALL on large keys.".into(),
            plan_json: None,
            elapsed_ms: 0,
        })
    }
}
