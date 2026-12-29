use std::collections::BTreeMap;
use std::time::Instant;

use async_trait::async_trait;
use futures::TryStreamExt;
use mongodb::bson::{doc, Document};
use mongodb::Client;
use serde_json::{json, Value};

use crate::driver::DbDriver;
use crate::error::DbError;
use crate::model::{
    ColumnInfo, DbCapabilities, DbFingerprint, DbSslMode, ExplainResult, IndexInfo, QueryResult,
    SchemaOverview, TableDetail, TableSummary,
};

pub struct MongoDriver {
    client: Client,
    database: String,
}

impl MongoDriver {
    pub async fn connect(
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        ssl_mode: DbSslMode,
    ) -> Result<Self, DbError> {
        let auth = match (username.trim(), password) {
            (u, Some(pw)) if !u.is_empty() && !pw.is_empty() => format!("{u}:{pw}@"),
            _ => String::new(),
        };
        let tls_param = match ssl_mode {
            DbSslMode::Require | DbSslMode::VerifyFull => "?tls=true",
            _ => "",
        };
        let db = if database.trim().is_empty() {
            "admin"
        } else {
            database.trim()
        };
        let uri = format!("mongodb://{auth}{host}:{port}/{db}{tls_param}");
        let client = Client::with_uri_str(&uri)
            .await
            .map_err(|e| DbError::ConnectionFailed(format!("mongodb connect failed: {e}")))?;
        Ok(Self {
            client,
            database: db.to_string(),
        })
    }

    pub async fn run_command_json(&self, db_name: Option<&str>, cmd: Document) -> Result<Value, DbError> {
        let db = self.client.database(db_name.unwrap_or(&self.database));
        let doc = db
            .run_command(cmd)
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(serde_json::to_value(doc).unwrap_or(Value::Null))
    }
}

pub fn validate_mongo_pipeline(pipeline: &[Value]) -> Result<(), DbError> {
    for stage in pipeline {
        if let Some(obj) = stage.as_object() {
            for key in obj.keys() {
                if matches!(key.as_str(), "$out" | "$merge") {
                    return Err(DbError::ReadOnlyRejected(format!(
                        "MongoDB aggregation stage '{key}' mutates collections and is blocked in read-only mode"
                    )));
                }
            }
        }
    }
    Ok(())
}

#[async_trait]
impl DbDriver for MongoDriver {
    async fn ping(&self) -> Result<u64, DbError> {
        let start = Instant::now();
        self.client
            .database(&self.database)
            .run_command(doc! { "ping": 1 })
            .await
            .map_err(|e| DbError::ConnectionFailed(e.to_string()))?;
        Ok(start.elapsed().as_millis() as u64)
    }

    async fn fingerprint(&self) -> Result<DbFingerprint, DbError> {
        let build = self
            .client
            .database(&self.database)
            .run_command(doc! { "buildInfo": 1 })
            .await
            .unwrap_or_default();
        let ver = build
            .get_str("version")
            .unwrap_or("unknown")
            .to_string();
        Ok(DbFingerprint {
            server_version: ver,
            variant: "MongoDB".into(),
            charset: Some("UTF-8".into()),
            timezone: Some("UTC".into()),
            is_read_only_replica: false,
            capabilities: DbCapabilities {
                has_pg_stat_statements: false,
                has_performance_schema: false,
                has_sys_schema: false,
                can_explain: true,
                is_superuser_or_admin: false,
            },
        })
    }

    async fn list_schemas(&self) -> Result<SchemaOverview, DbError> {
        let dbs = self
            .client
            .list_database_names()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        Ok(SchemaOverview {
            default_schema: Some(self.database.clone()),
            schemas: dbs,
        })
    }

    async fn list_tables(
        &self,
        schema: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<TableSummary>, DbError> {
        let db_name = schema.unwrap_or(&self.database);
        let cols = self
            .client
            .database(db_name)
            .list_collection_names()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let needle = search.map(|s| s.trim().to_ascii_lowercase());
        let db = self.client.database(db_name);
        let filtered: Vec<String> = cols
            .into_iter()
            .filter(|n| {
                needle
                    .as_ref()
                    .is_none_or(|nd| n.to_ascii_lowercase().contains(nd))
            })
            .collect();
        let mut out = Vec::with_capacity(filtered.len());
        for (i, name) in filtered.into_iter().enumerate() {
            let estimated_rows = if i < 30 {
                db.collection::<Document>(&name)
                    .estimated_document_count()
                    .await
                    .ok()
                    .map(|c| c as i64)
            } else {
                None
            };
            out.push(TableSummary {
                schema: db_name.to_string(),
                name,
                table_type: "COLLECTION".into(),
                estimated_rows,
                size_bytes: None,
                comment: None,
            });
        }
        Ok(out)
    }

    async fn describe_table(
        &self,
        schema: Option<&str>,
        table: &str,
    ) -> Result<TableDetail, DbError> {
        let db_name = schema.unwrap_or(&self.database);
        let coll = self.client.database(db_name).collection::<Document>(table);
        let mut cursor = coll
            .find(doc! {})
            .limit(20)
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?;
        let mut fields: BTreeMap<String, String> = BTreeMap::new();
        while let Some(d) = cursor
            .try_next()
            .await
            .map_err(|e| DbError::QueryFailed(e.to_string()))?
        {
            for (k, v) in d {
                let kind = format!("{:?}", v.element_type());
                fields.entry(k).or_insert(kind);
            }
        }
        let columns = fields
            .into_iter()
            .map(|(name, data_type)| ColumnInfo {
                is_primary_key: name == "_id",
                name,
                data_type,
                nullable: true,
                default_value: None,
                comment: Some("Sampled from first 20 docs".into()),
            })
            .collect();
        let estimated_rows = coll.estimated_document_count().await.ok().map(|c| c as i64);
        let mut indexes = Vec::new();
        if let Ok(mut idx_cur) = coll.list_indexes().await {
            while let Ok(Some(idx)) = idx_cur.try_next().await {
                let name = idx
                    .options
                    .as_ref()
                    .and_then(|o| o.name.clone())
                    .unwrap_or_else(|| "index".into());
                let unique = idx
                    .options
                    .as_ref()
                    .and_then(|o| o.unique)
                    .unwrap_or(false);
                let cols: Vec<String> = idx.keys.keys().cloned().collect();
                indexes.push(IndexInfo {
                    primary: name == "_id_",
                    name,
                    columns: cols,
                    unique,
                    index_type: Some("btree".into()),
                });
            }
        }
        Ok(TableDetail {
            schema: db_name.to_string(),
            name: table.to_string(),
            columns,
            primary_key: vec!["_id".into()],
            indexes,
            foreign_keys: Vec::new(),
            ddl: None,
            estimated_rows,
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
        let req: Value = serde_json::from_str(sql.trim())
            .map_err(|e| DbError::QueryFailed(format!("Mongo query must be JSON (e.g. {{\"collection\":\"users\",\"filter\":{{}},\"limit\":50}}): {e}")))?;
        let collection = req
            .get("collection")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| DbError::QueryFailed("missing 'collection' field".into()))?;
        let limit = req
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(max_rows as u64)
            .min(max_rows as u64) as i64;

        let coll = self
            .client
            .database(&self.database)
            .collection::<Document>(collection);

        let docs: Vec<Document> = if let Some(pipeline_val) = req.get("pipeline").and_then(Value::as_array) {
            validate_mongo_pipeline(pipeline_val)?;
            let pipeline_docs: Vec<Document> = pipeline_val
                .iter()
                .filter_map(|v| serde_json::from_value::<Document>(v.clone()).ok())
                .collect();
            let mut cursor = coll
                .aggregate(pipeline_docs)
                .await
                .map_err(|e| DbError::QueryFailed(e.to_string()))?;
            let mut out = Vec::new();
            while let Some(d) = cursor.try_next().await.map_err(|e| DbError::QueryFailed(e.to_string()))? {
                if out.len() as i64 >= limit {
                    break;
                }
                out.push(d);
            }
            out
        } else {
            let filter: Document = req
                .get("filter")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            let mut cursor = coll
                .find(filter)
                .limit(limit)
                .await
                .map_err(|e| DbError::QueryFailed(e.to_string()))?;
            let mut out = Vec::new();
            while let Some(d) = cursor.try_next().await.map_err(|e| DbError::QueryFailed(e.to_string()))? {
                out.push(d);
            }
            out
        };

        let rows: Vec<Vec<Value>> = docs
            .into_iter()
            .map(|d| vec![serde_json::to_value(d).unwrap_or(json!({}))])
            .collect();
        let row_count = rows.len();
        Ok(QueryResult {
            columns: vec!["document".into()],
            column_types: vec!["JSON".into()],
            rows,
            row_count,
            affected_rows: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
            truncated: row_count as i64 >= limit,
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
            "MongoDB mutations are disabled through SQL execute endpoint".into(),
        ))
    }

    async fn explain(&self, sql: &str, _timeout_secs: u64) -> Result<ExplainResult, DbError> {
        Ok(ExplainResult {
            sql: sql.to_string(),
            plan_text: "Use MongoDB find/aggregate JSON queries with indexed filter fields and avoid $out/$merge in read-only mode.".into(),
            plan_json: None,
            elapsed_ms: 0,
        })
    }
}
