use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, QueryResult,
    SchemaOverview, TableDetail, TableSummary,
};

pub struct ElasticsearchDriver {
    http: Client,
    base_url: String,
    default_index: String,
    username: String,
    password: Option<String>,
}

impl ElasticsearchDriver {
    pub fn new(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
        timeout_secs: u64,
    ) -> Result<Self, DbError> {
        let scheme = match ssl_mode {
            DbSslMode::Require | DbSslMode::VerifyFull => "https",
            _ => {
                if port == 443 || port == 9243 {
                    "https"
                } else {
                    "http"
                }
            }
        };
        let clean_host = host.trim().trim_end_matches('/');
        let base_url = if port > 0 {
            format!("{scheme}://{clean_host}:{port}")
        } else {
            format!("{scheme}://{clean_host}")
        };
        let accept_invalid = matches!(ssl_mode, DbSslMode::Prefer);
        let http = Client::builder()
            .timeout(Duration::from_secs(timeout_secs.clamp(2, 120)))
            .danger_accept_invalid_certs(accept_invalid)
            .build()
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        Ok(Self {
            http,
            base_url,
            default_index: database.trim().to_string(),
            username: username.trim().to_string(),
            password: password.map(ToString::to_string),
        })
    }

    fn apply_auth(&self, req: RequestBuilder) -> RequestBuilder {
        match (self.username.as_str(), self.password.as_deref()) {
            (u, Some(pw)) if !u.is_empty() && !pw.is_empty() => req.basic_auth(u, Some(pw)),
            (u, None) if !u.is_empty() => req.basic_auth(u, Some("")),
            ("", Some(pw)) if !pw.is_empty() => {
                if pw.starts_with("ApiKey ") || pw.starts_with("Bearer ") {
                    req.header("Authorization", pw)
                } else {
                    req.header("Authorization", format!("ApiKey {pw}"))
                }
            }
            _ => req,
        }
    }

    async fn get_json(&self, path: &str) -> Result<Value, DbError> {
        let url = format!("{}{path}", self.base_url);
        let resp = self
            .apply_auth(self.http.get(&url))
            .send()
            .await
            .map_err(|e| DbError::ConnectionFailed(format!("elasticsearch request failed: {e}")))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            let preview: String = text.chars().take(400).collect();
            return Err(DbError::QueryFailed(format!(
                "Elasticsearch HTTP {}: {preview}",
                status.as_u16()
            )));
        }
        serde_json::from_str(&text)
            .map_err(|e| DbError::QueryFailed(format!("invalid Elasticsearch JSON: {e}")))
    }

    async fn post_json(&self, path: &str, body: &Value) -> Result<Value, DbError> {
        let url = format!("{}{path}", self.base_url);
        let resp = self
            .apply_auth(self.http.post(&url).json(body))
            .send()
            .await
            .map_err(|e| DbError::ConnectionFailed(format!("elasticsearch request failed: {e}")))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            let preview: String = text.chars().take(400).collect();
            return Err(DbError::QueryFailed(format!(
                "Elasticsearch HTTP {}: {preview}",
                status.as_u16()
            )));
        }
        serde_json::from_str(&text)
            .map_err(|e| DbError::QueryFailed(format!("invalid Elasticsearch JSON: {e}")))
    }
}

pub fn validate_es_index_name(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim().trim_matches('/');
    if trimmed.is_empty() {
        return Err(DbError::QueryFailed("Elasticsearch index name is required".into()));
    }
    if trimmed.contains("..") || trimmed.contains('?') || trimmed.contains('#') || trimmed.contains(' ') {
        return Err(DbError::ReadOnlyRejected(format!(
            "invalid Elasticsearch index selector: '{trimmed}'"
        )));
    }
    Ok(trimmed.to_string())
}

pub fn flatten_es_mapping_properties(
    props: &Value,
    prefix: &str,
    depth: usize,
    out: &mut Vec<ColumnInfo>,
) {
    if depth > 3 {
        return;
    }
    let Some(map) = props.as_object() else {
        return;
    };
    for (field, spec) in map {
        let full = if prefix.is_empty() {
            field.clone()
        } else {
            format!("{prefix}.{field}")
        };
        let dtype = spec
            .get("type")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .unwrap_or_else(|| {
                if spec.get("properties").is_some() {
                    "object".into()
                } else {
                    "unknown".into()
                }
            });
        out.push(ColumnInfo {
            name: full.clone(),
            data_type: dtype,
            nullable: true,
            default_value: None,
            is_primary_key: false,
            comment: None,
        });
        if let Some(sub) = spec.get("properties") {
            flatten_es_mapping_properties(sub, &full, depth + 1, out);
        }
    }
}

pub fn es_hits_to_query_result(
    resp: &Value,
    max_rows: usize,
    elapsed_ms: u64,
    executed_sql: String,
) -> QueryResult {
    let hits = resp
        .get("hits")
        .and_then(|h| h.get("hits"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let truncated = hits.len() > max_rows;
    let take_hits: Vec<Value> = hits.into_iter().take(max_rows.clamp(1, 5000)).collect();

    let mut source_keys = BTreeSet::new();
    for hit in &take_hits {
        if let Some(src) = hit.get("_source").and_then(Value::as_object) {
            for k in src.keys() {
                source_keys.insert(k.clone());
            }
        }
    }

    let mut columns = vec!["_id".to_string(), "_score".to_string()];
    let mut column_types = vec!["ID".to_string(), "FLOAT".to_string()];
    for k in &source_keys {
        columns.push(k.clone());
        column_types.push("FIELD".to_string());
    }

    let mut rows = Vec::with_capacity(take_hits.len());
    for hit in take_hits {
        let mut row = Vec::with_capacity(columns.len());
        row.push(hit.get("_id").cloned().unwrap_or(Value::Null));
        row.push(hit.get("_score").cloned().unwrap_or(Value::Null));
        let src = hit.get("_source").and_then(Value::as_object);
        for k in &source_keys {
            row.push(src.and_then(|m| m.get(k)).cloned().unwrap_or(Value::Null));
        }
        rows.push(row);
    }

    let row_count = rows.len();
    QueryResult {
        columns,
        column_types,
        rows,
        row_count,
        affected_rows: None,
        elapsed_ms,
        truncated,
        limit_injected: false,
        masked_columns: Vec::new(),
        executed_sql,
    }
}

#[async_trait]
impl DbDriver for ElasticsearchDriver {
    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        let _ = self.get_json("/").await?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let info = self.get_json("/").await?;
        let ver_obj = info.get("version");
        let version = ver_obj
            .and_then(|v| v.get("number"))
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string();
        let dist = ver_obj
            .and_then(|v| v.get("distribution"))
            .and_then(Value::as_str)
            .unwrap_or("elasticsearch");
        let variant = if dist.eq_ignore_ascii_case("opensearch") {
            "OpenSearch".into()
        } else {
            "Elasticsearch".into()
        };
        Ok(DbFingerprint {
            server_version: version,
            variant,
            charset: Some("UTF-8".into()),
            timezone: Some("UTC".into()),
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
        Ok(SchemaOverview {
            schemas: vec!["_all".into()],
            default_schema: Some("_all".into()),
        })
    }

    async fn list_tables(
        &self,
        _schema: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<TableSummary>, DbError> {
        let raw = self.get_json("/_cat/indices?format=json&bytes=b").await?;
        let arr = raw.as_array().cloned().unwrap_or_default();
        let needle = search
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut out = Vec::new();
        for item in arr {
            let name = item
                .get("index")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if name.is_empty() {
                continue;
            }
            if needle.is_none() && name.starts_with('.') {
                continue;
            }
            if let Some(ref nd) = needle {
                if !name.to_ascii_lowercase().contains(nd) {
                    continue;
                }
            }
            let docs = item
                .get("docs.count")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok()).or_else(|| v.as_i64()));
            let size = item
                .get("store.size")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok()).or_else(|| v.as_i64()));
            let health = item.get("health").and_then(Value::as_str).unwrap_or("");
            let status = item.get("status").and_then(Value::as_str).unwrap_or("");
            let comment = if !health.is_empty() || !status.is_empty() {
                Some(format!("{health} · {status}").trim().to_string())
            } else {
                None
            };
            out.push(TableSummary {
                schema: "_all".into(),
                name,
                table_type: "INDEX".into(),
                estimated_rows: docs,
                size_bytes: size,
                comment,
            });
        }
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out.truncate(500);
        Ok(out)
    }

    async fn describe_table(
        &self,
        _schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let idx = validate_es_index_name(table)?;
        let mapping = self.get_json(&format!("/{idx}/_mapping")).await?;
        let props = mapping
            .get(&idx)
            .and_then(|v| v.get("mappings"))
            .and_then(|v| v.get("properties"))
            .or_else(|| {
                mapping
                    .as_object()
                    .and_then(|m| m.values().next())
                    .and_then(|v| v.get("mappings"))
                    .and_then(|v| v.get("properties"))
            });
        let mut columns = vec![ColumnInfo {
            name: "_id".into(),
            data_type: "keyword".into(),
            nullable: false,
            default_value: None,
            is_primary_key: true,
            comment: Some("Document ID".into()),
        }];
        if let Some(p) = props {
            flatten_es_mapping_properties(p, "", 0, &mut columns);
        }
        let ddl = serde_json::to_string_pretty(&mapping).ok();
        Ok(TableDetail {
            schema: "_all".into(),
            name: idx,
            columns,
            primary_key: vec!["_id".into()],
            indexes: Vec::new(),
            foreign_keys: Vec::new(),
            ddl,
            estimated_rows: None,
            size_bytes: None,
        })
    }

    async fn execute_query(
        &self,
        sql: &str,
        max_rows: usize,
        _timeout_secs: u64,
        _read_only: bool,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let req: Value = serde_json::from_str(sql.trim()).map_err(|e| {
            DbError::QueryFailed(format!(
                "Elasticsearch query must be JSON DSL (e.g. {{\"index\":\"logs\",\"query\":{{\"match_all\":{{}}}},\"size\":50}}): {e}"
            ))
        })?;
        let index_raw = req
            .get("index")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                if self.default_index.is_empty() {
                    None
                } else {
                    Some(self.default_index.as_str())
                }
            })
            .ok_or_else(|| DbError::QueryFailed("missing 'index' field".into()))?;
        let idx = validate_es_index_name(index_raw)?;
        let size = req
            .get("size")
            .and_then(Value::as_u64)
            .unwrap_or(50)
            .min(max_rows.clamp(1, 5000) as u64);
        let from = req.get("from").and_then(Value::as_u64).unwrap_or(0);
        let mut dsl = json!({
            "query": req.get("query").cloned().unwrap_or_else(|| json!({ "match_all": {} })),
            "size": size,
            "from": from,
        });
        if let Some(sort) = req.get("sort") {
            dsl["sort"] = sort.clone();
        }
        if let Some(source) = req.get("_source") {
            dsl["_source"] = source.clone();
        }
        let resp = self.post_json(&format!("/{idx}/_search"), &dsl).await?;
        Ok(es_hits_to_query_result(
            &resp,
            max_rows,
            start.elapsed().as_millis() as u64,
            sql.to_string(),
        ))
    }

    async fn execute_statement(
        &self,
        _sql: &str,
        _timeout_secs: u64,
    ) -> Result<QueryResult, DbError> {
        Err(DbError::ReadOnlyRejected(
            "Elasticsearch driver supports read-only _search queries".into(),
        ))
    }

    async fn explain(&self, _sql: &str, _timeout_secs: u64) -> Result<ExplainResult, DbError> {
        Err(DbError::QueryFailed(
            "EXPLAIN is not yet supported on Elasticsearch HTTP driver".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flattens_nested_es_mappings_and_maps_search_hits() {
        let mapping = json!({
            "user": {
                "properties": {
                    "email": { "type": "keyword" },
                    "profile": {
                        "properties": {
                            "age": { "type": "integer" }
                        }
                    }
                }
            },
            "status": { "type": "short" }
        });
        let mut cols = Vec::new();
        flatten_es_mapping_properties(&mapping, "", 0, &mut cols);
        let names: Vec<&str> = cols.iter().map(|c| c.name.as_str()).collect();
        assert!(names.contains(&"user"));
        assert!(names.contains(&"user.email"));
        assert!(names.contains(&"user.profile.age"));
        assert!(names.contains(&"status"));

        let resp = json!({
            "hits": {
                "hits": [
                    { "_id": "doc-1", "_score": 1.25, "_source": { "msg": "ok", "code": 200 } },
                    { "_id": "doc-2", "_score": 0.9, "_source": { "msg": "err", "latency": 42 } }
                ]
            }
        });
        let qr = es_hits_to_query_result(&resp, 50, 7, "{}".into());
        assert_eq!(qr.row_count, 2);
        assert_eq!(qr.columns, vec!["_id", "_score", "code", "latency", "msg"]);
        assert_eq!(qr.rows[0][0], json!("doc-1"));
        assert_eq!(qr.rows[1][3], json!(42));
    }

    #[test]
    fn rejects_invalid_es_index_selectors() {
        assert!(validate_es_index_name("../_all").is_err());
        assert!(validate_es_index_name("logs?pretty=1").is_err());
        assert_eq!(validate_es_index_name("app-logs-2026").unwrap(), "app-logs-2026");
    }
}
