use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{DateTime, NaiveDate, NaiveDateTime, NaiveTime, Utc};
use serde_json::{json, Value};
use tokio::sync::Mutex;
use tokio_postgres::types::{FromSql, Type};
use tokio_postgres::{Client, NoTls, Row};
use tokio_postgres_rustls::MakeRustlsConnect;
use uuid::Uuid;

/// Pure-Rust decoder for PostgreSQL binary `NUMERIC` values without adding external crates.
#[derive(Debug, Clone)]
struct PgNumeric(String);

pub(crate) fn decode_pg_numeric_binary(raw: &[u8]) -> Result<String, String> {
    if raw.len() < 8 {
        return Err("numeric binary buffer shorter than 8 bytes".into());
    }
    let ndigits = u16::from_be_bytes([raw[0], raw[1]]) as usize;
    let weight = i16::from_be_bytes([raw[2], raw[3]]) as i32;
    let sign = u16::from_be_bytes([raw[4], raw[5]]);
    let dscale = u16::from_be_bytes([raw[6], raw[7]]) as usize;
    match sign {
        0xC000 => return Ok("NaN".into()),
        0xD000 => return Ok("Infinity".into()),
        0xF000 => return Ok("-Infinity".into()),
        0x0000 | 0x4000 => {}
        other => return Err(format!("unknown numeric sign: {other:#x}")),
    }
    if raw.len() < 8 + ndigits * 2 {
        return Err("numeric binary buffer truncated".into());
    }
    let mut groups = Vec::with_capacity(ndigits);
    for i in 0..ndigits {
        let base = 8 + i * 2;
        groups.push(u16::from_be_bytes([raw[base], raw[base + 1]]));
    }

    let mut out = String::new();
    if sign == 0x4000 {
        out.push('-');
    }

    if ndigits == 0 || weight < 0 {
        out.push('0');
    } else {
        for i in 0..=weight {
            let g = if (i as usize) < groups.len() {
                groups[i as usize]
            } else {
                0
            };
            if i == 0 {
                out.push_str(&g.to_string());
            } else {
                out.push_str(&format!("{g:04}"));
            }
        }
    }

    if dscale > 0 {
        out.push('.');
        let mut frac = String::with_capacity(dscale + 4);
        let first_frac_group = if weight < -1 {
            let lead_zeros = ((-weight - 1) as usize) * 4;
            for _ in 0..lead_zeros.min(dscale) {
                frac.push('0');
            }
            0isize
        } else {
            (weight + 1) as isize
        };
        let mut idx = first_frac_group;
        while frac.len() < dscale {
            let g = if idx >= 0 && (idx as usize) < groups.len() {
                groups[idx as usize]
            } else {
                0
            };
            frac.push_str(&format!("{g:04}"));
            idx += 1;
        }
        frac.truncate(dscale);
        out.push_str(&frac);
    }
    Ok(out)
}

impl<'a> FromSql<'a> for PgNumeric {
    fn from_sql(_ty: &Type, raw: &'a [u8]) -> Result<Self, Box<dyn std::error::Error + Sync + Send>> {
        decode_pg_numeric_binary(raw)
            .map(PgNumeric)
            .map_err(|e| Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, e)) as _)
    }

    fn accepts(ty: &Type) -> bool {
        *ty == Type::NUMERIC
    }
}

pub(crate) fn synthesize_pg_ddl(
    schema: &str,
    table: &str,
    columns: &[ColumnInfo],
    primary_key: &[String],
    indexes: &[IndexInfo],
    foreign_keys: &[ForeignKeyInfo],
) -> String {
    let q = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let mut lines: Vec<String> = columns
        .iter()
        .map(|c| {
            let mut part = format!("  {} {}", q(&c.name), c.data_type);
            if !c.nullable {
                part.push_str(" NOT NULL");
            }
            if let Some(ref def) = c.default_value {
                part.push_str(&format!(" DEFAULT {def}"));
            }
            part
        })
        .collect();
    if !primary_key.is_empty() {
        let pk_cols = primary_key.iter().map(|c| q(c)).collect::<Vec<_>>().join(", ");
        lines.push(format!("  PRIMARY KEY ({pk_cols})"));
    }
    for fk in foreign_keys {
        lines.push(format!(
            "  CONSTRAINT {} FOREIGN KEY ({}) REFERENCES {} ({})",
            q(&fk.name),
            q(&fk.column),
            q(&fk.ref_table),
            q(&fk.ref_column)
        ));
    }
    let mut ddl = format!(
        "CREATE TABLE {}.{} (\n{}\n);",
        q(schema),
        q(table),
        lines.join(",\n")
    );
    for idx in indexes {
        if idx.primary {
            continue;
        }
        let uniq = if idx.unique { "UNIQUE " } else { "" };
        let using = idx
            .index_type
            .as_deref()
            .filter(|t| !t.eq_ignore_ascii_case("btree"))
            .map(|t| format!(" USING {t}"))
            .unwrap_or_default();
        let cols = idx.columns.iter().map(|c| q(c)).collect::<Vec<_>>().join(", ");
        ddl.push_str(&format!(
            "\nCREATE {uniq}INDEX {} ON {}.{}{} ({cols});",
            q(&idx.name),
            q(schema),
            q(table),
            using
        ));
    }
    ddl
}

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, ForeignKeyInfo,
    IndexInfo, QueryResult, SchemaOverview, TableDetail, TableSummary,
};

pub struct PostgresDriver {
    client: Arc<Mutex<Client>>,
    read_only_default: bool,
}

impl PostgresDriver {
    pub async fn connect(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
        timeout_secs: u64,
        read_only_default: bool,
    ) -> Result<Self, DbError> {
        let mut cfg = tokio_postgres::Config::new();
        cfg.host(host);
        cfg.port(port);
        if !database.is_empty() {
            cfg.dbname(database);
        }
        if !username.is_empty() {
            cfg.user(username);
        }
        if let Some(pw) = password {
            cfg.password(pw);
        }
        cfg.connect_timeout(Duration::from_secs(timeout_secs.clamp(2, 60)));

        let client = match ssl_mode {
            DbSslMode::Require | DbSslMode::VerifyFull => connect_tls(&cfg).await?,
            DbSslMode::Prefer => match connect_tls(&cfg).await {
                Ok(c) => c,
                Err(_) => connect_plain(&cfg).await?,
            },
            DbSslMode::Disable => connect_plain(&cfg).await?,
        };

        Ok(Self {
            client: Arc::new(Mutex::new(client)),
            read_only_default,
        })
    }
}

async fn connect_plain(cfg: &tokio_postgres::Config) -> Result<Client, DbError> {
    let (client, connection) = cfg
        .connect(NoTls)
        .await
        .map_err(|e| classify_pg_err(&e))?;
    tokio::spawn(async move {
        if let Err(err) = connection.await {
            tracing::debug!(error = %format_pg_err(&err), "postgres connection task ended");
        }
    });
    Ok(client)
}

async fn connect_tls(cfg: &tokio_postgres::Config) -> Result<Client, DbError> {
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    #[allow(deprecated)]
    let tls_cfg = rustls::ClientConfig::builder()
        .with_root_certificates(roots)
        .with_no_client_auth();
    let tls = MakeRustlsConnect::new(tls_cfg);
    let (client, connection) = cfg
        .connect(tls)
        .await
        .map_err(|e| classify_pg_err(&e))?;
    tokio::spawn(async move {
        if let Err(err) = connection.await {
            tracing::debug!(error = %format_pg_err(&err), "postgres tls connection task ended");
        }
    });
    Ok(client)
}

pub(crate) fn format_pg_err(err: &tokio_postgres::Error) -> String {
    if let Some(db_err) = err.as_db_error() {
        let mut msg = format!(
            "{} ({}): {}",
            db_err.severity(),
            db_err.code().code(),
            db_err.message()
        );
        if let Some(detail) = db_err.detail().filter(|s| !s.trim().is_empty()) {
            msg.push_str(" | detail: ");
            msg.push_str(detail);
        }
        if let Some(hint) = db_err.hint().filter(|s| !s.trim().is_empty()) {
            msg.push_str(" | hint: ");
            msg.push_str(hint);
        }
        return msg;
    }

    let base = err.to_string();
    let mut parts = Vec::new();
    let mut cur = std::error::Error::source(err);
    while let Some(src) = cur {
        let s = src.to_string();
        if !s.is_empty() && s != base && parts.last().map(String::as_str) != Some(s.as_str()) {
            parts.push(s);
        }
        cur = src.source();
    }
    if parts.is_empty() {
        base
    } else {
        format!("{base}: {}", parts.join(": "))
    }
}

fn classify_pg_err(err: &tokio_postgres::Error) -> DbError {
    let msg = format_pg_err(err);
    let lower = msg.to_ascii_lowercase();
    let is_auth_code = err
        .as_db_error()
        .map(|d| matches!(d.code().code().to_ascii_lowercase().as_str(), "28p01" | "28000"))
        .unwrap_or(false);
    if is_auth_code
        || lower.contains("password authentication failed")
        || lower.contains("authentication")
        || lower.contains("password")
    {
        DbError::AuthFailed(msg)
    } else {
        DbError::ConnectionFailed(msg)
    }
}

fn pg_cell_to_json(row: &Row, idx: usize) -> Value {
    let col_type = row.columns()[idx].type_();
    match *col_type {
        Type::BOOL => row.try_get::<_, Option<bool>>(idx).ok().flatten().map(Value::Bool).unwrap_or(Value::Null),
        Type::INT2 => row.try_get::<_, Option<i16>>(idx).ok().flatten().map(Value::from).unwrap_or(Value::Null),
        Type::INT4 => row.try_get::<_, Option<i32>>(idx).ok().flatten().map(Value::from).unwrap_or(Value::Null),
        Type::INT8 => row.try_get::<_, Option<i64>>(idx).ok().flatten().map(Value::from).unwrap_or(Value::Null),
        Type::FLOAT4 => row
            .try_get::<_, Option<f32>>(idx)
            .ok()
            .flatten()
            .and_then(|v| serde_json::Number::from_f64(f64::from(v)))
            .map(Value::Number)
            .unwrap_or(Value::Null),
        Type::FLOAT8 => row
            .try_get::<_, Option<f64>>(idx)
            .ok()
            .flatten()
            .and_then(serde_json::Number::from_f64)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        Type::JSON | Type::JSONB => row.try_get::<_, Option<Value>>(idx).ok().flatten().unwrap_or(Value::Null),
        Type::UUID => row
            .try_get::<_, Option<Uuid>>(idx)
            .ok()
            .flatten()
            .map(|u| Value::String(u.to_string()))
            .unwrap_or(Value::Null),
        Type::TIMESTAMP => row
            .try_get::<_, Option<NaiveDateTime>>(idx)
            .ok()
            .flatten()
            .map(|dt| Value::String(dt.to_string()))
            .unwrap_or(Value::Null),
        Type::TIMESTAMPTZ => row
            .try_get::<_, Option<DateTime<Utc>>>(idx)
            .ok()
            .flatten()
            .map(|dt| Value::String(dt.to_rfc3339()))
            .unwrap_or(Value::Null),
        Type::DATE => row
            .try_get::<_, Option<NaiveDate>>(idx)
            .ok()
            .flatten()
            .map(|d| Value::String(d.to_string()))
            .unwrap_or(Value::Null),
        Type::TIME => row
            .try_get::<_, Option<NaiveTime>>(idx)
            .ok()
            .flatten()
            .map(|t| Value::String(t.to_string()))
            .unwrap_or(Value::Null),
        Type::BYTEA => row
            .try_get::<_, Option<Vec<u8>>>(idx)
            .ok()
            .flatten()
            .map(|b| Value::String(format!("<BYTEA {} bytes>", b.len())))
            .unwrap_or(Value::Null),
        Type::NUMERIC => row
            .try_get::<_, Option<PgNumeric>>(idx)
            .ok()
            .flatten()
            .map(|n| Value::String(n.0))
            .unwrap_or(Value::Null),
        Type::OID => row
            .try_get::<_, Option<u32>>(idx)
            .ok()
            .flatten()
            .map(Value::from)
            .unwrap_or(Value::Null),
        Type::INET | Type::CIDR => row
            .try_get::<_, Option<std::net::IpAddr>>(idx)
            .ok()
            .flatten()
            .map(|ip| Value::String(ip.to_string()))
            .or_else(|| row.try_get::<_, Option<String>>(idx).ok().flatten().map(Value::String))
            .unwrap_or(Value::Null),
        Type::INT2_ARRAY => row
            .try_get::<_, Option<Vec<i16>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(Value::from).collect()))
            .unwrap_or(Value::Null),
        Type::INT4_ARRAY => row
            .try_get::<_, Option<Vec<i32>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(Value::from).collect()))
            .unwrap_or(Value::Null),
        Type::INT8_ARRAY => row
            .try_get::<_, Option<Vec<i64>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(Value::from).collect()))
            .unwrap_or(Value::Null),
        Type::FLOAT4_ARRAY => row
            .try_get::<_, Option<Vec<f32>>>(idx)
            .ok()
            .flatten()
            .map(|v| {
                Value::Array(
                    v.into_iter()
                        .map(|f| serde_json::Number::from_f64(f64::from(f)).map(Value::Number).unwrap_or(Value::Null))
                        .collect(),
                )
            })
            .unwrap_or(Value::Null),
        Type::FLOAT8_ARRAY => row
            .try_get::<_, Option<Vec<f64>>>(idx)
            .ok()
            .flatten()
            .map(|v| {
                Value::Array(
                    v.into_iter()
                        .map(|f| serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null))
                        .collect(),
                )
            })
            .unwrap_or(Value::Null),
        Type::BOOL_ARRAY => row
            .try_get::<_, Option<Vec<bool>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(Value::Bool).collect()))
            .unwrap_or(Value::Null),
        Type::UUID_ARRAY => row
            .try_get::<_, Option<Vec<Uuid>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(|u| Value::String(u.to_string())).collect()))
            .unwrap_or(Value::Null),
        Type::TEXT_ARRAY | Type::VARCHAR_ARRAY => row
            .try_get::<_, Option<Vec<String>>>(idx)
            .ok()
            .flatten()
            .map(|v| Value::Array(v.into_iter().map(Value::String).collect()))
            .unwrap_or(Value::Null),
        Type::BPCHAR | Type::NAME | Type::CHAR | Type::VARCHAR | Type::TEXT => row
            .try_get::<_, Option<String>>(idx)
            .ok()
            .flatten()
            .map(Value::String)
            .unwrap_or(Value::Null),
        _ => {
            if let Ok(opt) = row.try_get::<_, Option<String>>(idx) {
                return opt.map(Value::String).unwrap_or(Value::Null);
            }
            if let Ok(opt) = row.try_get::<_, Option<Vec<String>>>(idx) {
                return opt
                    .map(|v| Value::Array(v.into_iter().map(Value::String).collect()))
                    .unwrap_or(Value::Null);
            }
            Value::String(format!("<{}>", col_type.name()))
        }
    }
}

fn rows_to_query_result(rows: &[Row], max_rows: usize, elapsed_ms: u64, sql: String) -> QueryResult {
    let columns = rows
        .first()
        .map(|r| r.columns().iter().map(|c| c.name().to_string()).collect::<Vec<_>>())
        .unwrap_or_default();
    let column_types = rows
        .first()
        .map(|r| r.columns().iter().map(|c| c.type_().name().to_ascii_uppercase()).collect::<Vec<_>>())
        .unwrap_or_default();
    let truncated = rows.len() > max_rows;
    let take = rows.len().min(max_rows);
    let mut out_rows = Vec::with_capacity(take);
    for row in &rows[..take] {
        let mut vals = Vec::with_capacity(columns.len());
        for i in 0..columns.len() {
            vals.push(pg_cell_to_json(row, i));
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
impl DbDriver for PostgresDriver {
    fn is_alive(&self) -> bool {
        self.client
            .try_lock()
            .map(|c| !c.is_closed())
            .unwrap_or(true)
    }

    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        let client = self.client.lock().await;
        client
            .query_one("SELECT 1", &[])
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let client = self.client.lock().await;
        let version: String = client
            .query_one("SELECT version()", &[])
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok())
            .unwrap_or_else(|| "unknown".into());
        let ver_lower = version.to_ascii_lowercase();
        let variant = if ver_lower.contains("cockroachdb") {
            "CockroachDB"
        } else if ver_lower.contains("opengauss") {
            "openGauss"
        } else if ver_lower.contains("kingbase") {
            "KingbaseES"
        } else if ver_lower.contains("timescale") {
            "TimescaleDB"
        } else {
            "PostgreSQL"
        }
        .to_string();

        let charset: Option<String> = client
            .query_one("SHOW server_encoding", &[])
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok());
        let timezone: Option<String> = client
            .query_one("SHOW TimeZone", &[])
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok());
        let is_read_only_replica: bool = client
            .query_one("SELECT pg_is_in_recovery()", &[])
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok())
            .unwrap_or(false);
        let has_pg_stat_statements: bool = client
            .query_one(
                "SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements')",
                &[],
            )
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok())
            .unwrap_or(false);
        let is_superuser_or_admin: bool = client
            .query_one(
                "SELECT COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false)",
                &[],
            )
            .await
            .ok()
            .and_then(|r| r.try_get(0).ok())
            .unwrap_or(false);

        let short_ver = version
            .split_whitespace()
            .nth(1)
            .unwrap_or(&version)
            .to_string();

        Ok(DbFingerprint {
            server_version: short_ver,
            variant,
            charset,
            timezone,
            is_read_only_replica,
            capabilities: DbCapabilities {
                has_pg_stat_statements,
                has_performance_schema: false,
                has_sys_schema: false,
                can_explain: true,
                is_superuser_or_admin,
            },
        })
    }

    async fn list_schemas(&self) -> Result<SchemaOverview, DbError> {
        let client = self.client.lock().await;
        let rows = client
            .query(
                "SELECT nspname FROM pg_namespace \
                 WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema' \
                 ORDER BY nspname",
                &[],
            )
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        let schemas: Vec<String> = rows.into_iter().filter_map(|r| r.try_get(0).ok()).collect();
        let default_schema = if schemas.iter().any(|s| s == "public") {
            Some("public".into())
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
        let target_schema = schema.unwrap_or("public");
        let pattern = search
            .map(|s| format!("%{}%", s.trim().to_ascii_lowercase()))
            .unwrap_or_else(|| "%".into());
        let client = self.client.lock().await;
        let rows = client
            .query(
                "SELECT n.nspname, c.relname, \
                 CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATVIEW' ELSE 'TABLE' END AS ttype, \
                 c.reltuples::bigint, \
                 pg_total_relation_size(c.oid)::bigint, \
                 obj_description(c.oid, 'pg_class') \
                 FROM pg_class c \
                 JOIN pg_namespace n ON n.oid = c.relnamespace \
                 WHERE n.nspname = $1 AND c.relkind IN ('r','p','v','m') \
                 AND LOWER(c.relname) LIKE $2 \
                 ORDER BY c.relname LIMIT 500",
                &[&target_schema, &pattern],
            )
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        Ok(rows
            .into_iter()
            .map(|r| TableSummary {
                schema: r.try_get(0).unwrap_or_default(),
                name: r.try_get(1).unwrap_or_default(),
                table_type: r.try_get(2).unwrap_or_else(|_| "TABLE".into()),
                estimated_rows: r.try_get::<_, Option<i64>>(3).ok().flatten().filter(|&v| v >= 0),
                size_bytes: r.try_get::<_, Option<i64>>(4).ok().flatten(),
                comment: r.try_get::<_, Option<String>>(5).ok().flatten(),
            })
            .collect())
    }

    async fn describe_table(
        &self,
        schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let target_schema = schema.unwrap_or("public");
        let client = self.client.lock().await;

        let col_rows = client
            .query(
                "SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, \
                 pg_get_expr(d.adbin, d.adrelid), \
                 COALESCE((SELECT true FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)), false), \
                 col_description(c.oid, a.attnum) \
                 FROM pg_attribute a \
                 JOIN pg_class c ON c.oid = a.attrelid \
                 JOIN pg_namespace n ON n.oid = c.relnamespace \
                 LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum \
                 WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped \
                 ORDER BY a.attnum",
                &[&target_schema, &table],
            )
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        if col_rows.is_empty() {
            return Err(DbError::NotFound(format!("table '{target_schema}.{table}' not found")));
        }

        let mut columns = Vec::with_capacity(col_rows.len());
        let mut primary_key = Vec::new();
        for r in col_rows {
            let name: String = r.try_get(0).unwrap_or_default();
            let is_pk: bool = r.try_get(4).unwrap_or(false);
            if is_pk {
                primary_key.push(name.clone());
            }
            columns.push(ColumnInfo {
                name,
                data_type: r.try_get(1).unwrap_or_default(),
                nullable: r.try_get(2).unwrap_or(true),
                default_value: r.try_get(3).ok().flatten(),
                is_primary_key: is_pk,
                comment: r.try_get(5).ok().flatten(),
            });
        }

        let idx_rows = client
            .query(
                "SELECT ic.relname, i.indisunique, i.indisprimary, am.amname, \
                 ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord) \
                       JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum ORDER BY k.ord) \
                 FROM pg_index i \
                 JOIN pg_class t ON t.oid = i.indrelid \
                 JOIN pg_namespace n ON n.oid = t.relnamespace \
                 JOIN pg_class ic ON ic.oid = i.indexrelid \
                 JOIN pg_am am ON am.oid = ic.relam \
                 WHERE n.nspname = $1 AND t.relname = $2 \
                 ORDER BY ic.relname",
                &[&target_schema, &table],
            )
            .await
            .unwrap_or_default();
        let indexes: Vec<IndexInfo> = idx_rows
            .into_iter()
            .map(|r| IndexInfo {
                name: r.try_get(0).unwrap_or_default(),
                unique: r.try_get(1).unwrap_or(false),
                primary: r.try_get(2).unwrap_or(false),
                index_type: r.try_get(3).ok(),
                columns: r.try_get::<_, Vec<String>>(4).unwrap_or_default(),
            })
            .collect();

        let fk_rows = client
            .query(
                "SELECT con.conname, a.attname, rt.relname, ra.attname \
                 FROM pg_constraint con \
                 JOIN pg_class t ON t.oid = con.conrelid \
                 JOIN pg_namespace n ON n.oid = t.relnamespace \
                 JOIN pg_class rt ON rt.oid = con.confrelid \
                 JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = con.conkey[1] \
                 JOIN pg_attribute ra ON ra.attrelid = rt.oid AND ra.attnum = con.confkey[1] \
                 WHERE con.contype = 'f' AND n.nspname = $1 AND t.relname = $2",
                &[&target_schema, &table],
            )
            .await
            .unwrap_or_default();
        let foreign_keys: Vec<ForeignKeyInfo> = fk_rows
            .into_iter()
            .map(|r| ForeignKeyInfo {
                name: r.try_get(0).unwrap_or_default(),
                column: r.try_get(1).unwrap_or_default(),
                ref_table: r.try_get(2).unwrap_or_default(),
                ref_column: r.try_get(3).unwrap_or_default(),
            })
            .collect();

        let stats = client
            .query_opt(
                "SELECT c.reltuples::bigint, pg_total_relation_size(c.oid)::bigint \
                 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
                 WHERE n.nspname = $1 AND c.relname = $2",
                &[&target_schema, &table],
            )
            .await
            .ok()
            .flatten();

        let ddl = synthesize_pg_ddl(
            target_schema,
            table,
            &columns,
            &primary_key,
            &indexes,
            &foreign_keys,
        );

        Ok(TableDetail {
            schema: target_schema.to_string(),
            name: table.to_string(),
            columns,
            primary_key,
            indexes,
            foreign_keys,
            ddl: Some(ddl),
            estimated_rows: stats.as_ref().and_then(|r| r.try_get::<_, Option<i64>>(0).ok().flatten()).filter(|&v| v >= 0),
            size_bytes: stats.as_ref().and_then(|r| r.try_get::<_, Option<i64>>(1).ok().flatten()),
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
        let mut client = self.client.lock().await;
        let timeout_ms = timeout_secs.clamp(1, 120) * 1000;
        let tx = client
            .transaction()
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        let _ = tx
            .batch_execute(&format!("SET LOCAL statement_timeout = {timeout_ms}"))
            .await;
        if read_only || self.read_only_default {
            let _ = tx.batch_execute("SET LOCAL transaction_read_only = on").await;
        }
        let rows = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            tx.query(sql, &[]),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        let _ = tx.rollback().await;
        Ok(rows_to_query_result(
            &rows,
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
        let mut client = self.client.lock().await;
        let timeout_ms = timeout_secs.clamp(1, 120) * 1000;
        let tx = client
            .transaction()
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        let _ = tx
            .batch_execute(&format!("SET LOCAL statement_timeout = {timeout_ms}"))
            .await;
        let affected = tokio::time::timeout(
            Duration::from_secs(timeout_secs.clamp(1, 120)),
            tx.execute(sql, &[]),
        )
        .await
        .map_err(|_| DbError::Timeout(timeout_secs))?
        .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
        tx.commit()
            .await
            .map_err(|e| DbError::QueryFailed(format_pg_err(&e)))?;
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
        let explain_sql = format!("EXPLAIN (FORMAT JSON) {trimmed}");
        let res = self.execute_query(&explain_sql, 50, timeout_secs, true).await?;
        let plan_json = res
            .rows
            .first()
            .and_then(|r| r.first())
            .cloned();
        let plan_text = plan_json
            .as_ref()
            .and_then(|v| serde_json::to_string_pretty(v).ok())
            .unwrap_or_default();
        Ok(ExplainResult {
            sql: explain_sql,
            plan_text,
            plan_json,
            elapsed_ms: res.elapsed_ms,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enc_numeric(weight: i16, sign: u16, dscale: u16, digits: &[u16]) -> Vec<u8> {
        let mut buf = Vec::with_capacity(8 + digits.len() * 2);
        buf.extend_from_slice(&(digits.len() as u16).to_be_bytes());
        buf.extend_from_slice(&weight.to_be_bytes());
        buf.extend_from_slice(&sign.to_be_bytes());
        buf.extend_from_slice(&dscale.to_be_bytes());
        for d in digits {
            buf.extend_from_slice(&d.to_be_bytes());
        }
        buf
    }

    #[test]
    fn decodes_postgres_binary_numeric_variants() {
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(1, 0x0000, 3, &[1, 2345, 6780])).unwrap(), "12345.678");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(-1, 0x4000, 3, &[50])).unwrap(), "-0.005");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(0, 0x0000, 0, &[])).unwrap(), "0");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(0, 0x0000, 0, &[42])).unwrap(), "42");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(0, 0xC000, 0, &[])).unwrap(), "NaN");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(0, 0xD000, 0, &[])).unwrap(), "Infinity");
        assert_eq!(decode_pg_numeric_binary(&enc_numeric(0, 0xF000, 0, &[])).unwrap(), "-Infinity");
    }

    #[test]
    fn synthesizes_postgres_ddl_with_pk_fk_and_indexes() {
        let ddl = synthesize_pg_ddl(
            "public",
            "orders",
            &[
                ColumnInfo { name: "id".into(), data_type: "bigint".into(), nullable: false, default_value: None, is_primary_key: true, comment: None },
                ColumnInfo { name: "user_id".into(), data_type: "bigint".into(), nullable: false, default_value: None, is_primary_key: false, comment: None },
            ],
            &["id".into()],
            &[
                IndexInfo { name: "orders_pkey".into(), columns: vec!["id".into()], unique: true, primary: true, index_type: Some("btree".into()) },
                IndexInfo { name: "idx_orders_user".into(), columns: vec!["user_id".into()], unique: false, primary: false, index_type: Some("btree".into()) },
            ],
            &[ForeignKeyInfo { name: "fk_user".into(), column: "user_id".into(), ref_table: "users".into(), ref_column: "id".into() }],
        );
        assert!(ddl.contains("CREATE TABLE \"public\".\"orders\""));
        assert!(ddl.contains("PRIMARY KEY (\"id\")"));
        assert!(ddl.contains("FOREIGN KEY (\"user_id\") REFERENCES \"users\" (\"id\")"));
        assert!(ddl.contains("CREATE INDEX \"idx_orders_user\""));
        assert!(!ddl.contains("orders_pkey"));
    }
}
