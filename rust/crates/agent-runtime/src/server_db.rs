use std::path::Path;
use std::sync::Arc;

use axum::{
    extract::{Path as AxumPath, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use mateone_db_core::{
    discover_workspace_configs, parse_dsn_or_input, probe_local_services, DbConnectionManager,
    DbConnectionStore, DbConnectionTestResult, DbEngine, DbEnvironment, DbWireFamily,
    UpsertDbConnectionRequest,
};
use mateone_db_guard::{
    analyze_sql, format_sql, lint_sql, mask_query_result_with_indices, AuditFilter,
    DbApprovalStore, DbAuditLedger, SqlAnalysis, SqlFormatResult, SqlGuardPolicy, SqlLintResult,
    SqlRiskClass,
};
use mateone_ops_platform::{CompositeSecretStore, MemorySecretStore, SecretStore};
use mateone_ssh_core::SshConnectionPool;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::server::RuntimeAppState;

pub struct DbOpsRuntime {
    pub store: Arc<DbConnectionStore>,
    pub manager: Arc<DbConnectionManager>,
    pub audit: Option<Arc<DbAuditLedger>>,
    pub approvals: Arc<DbApprovalStore>,
}

impl DbOpsRuntime {
    pub fn open_beside(store_db_path: &Path, ssh_pool: Arc<SshConnectionPool>) -> Self {
        let base_dir = store_db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("db");
        let _ = std::fs::create_dir_all(&base_dir);
        let secrets: Arc<dyn SecretStore> = match CompositeSecretStore::open_default(&base_dir) {
            Ok(s) => Arc::new(s),
            Err(_) => Arc::new(MemorySecretStore::new()),
        };
        let store = Arc::new(DbConnectionStore::open_at(
            base_dir.join("connections.json"),
            secrets,
        ));
        let manager = Arc::new(DbConnectionManager::new(Arc::clone(&store), ssh_pool));
        let audit = DbAuditLedger::open_at(base_dir.join("audit.db"))
            .ok()
            .map(Arc::new);
        let approvals = Arc::new(DbApprovalStore::new());
        Self {
            store,
            manager,
            audit,
            approvals,
        }
    }
}

pub fn db_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/db/connections", get(list_connections).post(upsert_connection))
        .route("/v1/db/connections/test-draft", post(test_draft_connection))
        .route(
            "/v1/db/connections/{id}",
            get(get_connection)
                .put(update_connection)
                .delete(delete_connection),
        )
        .route("/v1/db/connections/{id}/test", post(test_connection))
        .route("/v1/db/parse-dsn", post(parse_dsn_endpoint))
        .route("/v1/db/discover", post(discover_endpoint))
        .route("/v1/db/connections/{id}/schemas", get(list_schemas))
        .route("/v1/db/connections/{id}/tables", get(list_tables))
        .route(
            "/v1/db/connections/{id}/tables/{table}",
            get(describe_table),
        )
        .route("/v1/db/connections/{id}/query", post(query_readonly))
        .route("/v1/db/connections/{id}/explain", post(explain_sql))
        .route("/v1/db/sql/format", post(format_sql_endpoint))
        .route("/v1/db/sql/lint", post(lint_sql_endpoint))
        .route(
            "/v1/db/connections/{id}/execute/propose",
            post(propose_execute),
        )
        .route(
            "/v1/db/connections/{id}/execute/approve",
            post(approve_execute),
        )
        .route("/v1/db/connections/{id}/execute", post(execute_guarded))
        .route("/v1/db/connections/{id}/inspect", post(inspect_basic))
        .route("/v1/db/audit", get(list_audit))
        .route("/v1/db/audit/verify", get(verify_audit_chain))
        .route("/v1/db/audit/export", get(export_audit))
        .route("/v1/db/proposals", get(list_proposals))
}

fn actor_from_headers(headers: &HeaderMap) -> String {
    headers
        .get("x-mateone-actor")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| "human_ui".into())
}

fn env_str(env: DbEnvironment) -> &'static str {
    match env {
        DbEnvironment::Dev => "dev",
        DbEnvironment::Staging => "staging",
        DbEnvironment::Prod => "prod",
    }
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": msg.into() })))
}

fn ok_json<T: serde::Serialize>(status: StatusCode, v: T) -> (StatusCode, Json<Value>) {
    match serde_json::to_value(v) {
        Ok(val) => (status, Json(val)),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParseDsnReq {
    dsn: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoverReq {
    #[serde(default)]
    workspace_root: Option<String>,
    #[serde(default = "default_true")]
    probe_local: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TablesQuery {
    #[serde(default)]
    schema: Option<String>,
    #[serde(default)]
    search: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SchemaQuery {
    #[serde(default)]
    schema: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SqlQueryReq {
    sql: String,
    #[serde(default)]
    max_rows: Option<u32>,
    #[serde(default)]
    mask_sensitive: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProposeExecReq {
    sql: String,
    #[serde(default)]
    rationale: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApproveExecReq {
    proposal_id: String,
    #[serde(default = "default_true")]
    approved: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecuteGuardedReq {
    sql: String,
    #[serde(default)]
    approval_token: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuditQuery {
    #[serde(default)]
    connection_id: Option<String>,
    #[serde(default)]
    actor: Option<String>,
    #[serde(default)]
    classification: Option<String>,
    #[serde(default)]
    decision: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
    #[serde(default)]
    format: Option<String>,
}

fn default_true() -> bool {
    true
}

#[allow(clippy::too_many_arguments)]
fn audit_log(
    state: &RuntimeAppState,
    actor: &str,
    conn_id: &str,
    conn_name: &str,
    engine: &str,
    environment: &str,
    action: &str,
    sql: &str,
    cls: SqlRiskClass,
    decision: &str,
    row_count: Option<u64>,
    masked_count: u64,
    elapsed_ms: u64,
    error: Option<&str>,
) {
    if let Some(ref audit) = state.db_ops.audit {
        audit.record_full(
            actor,
            conn_id,
            conn_name,
            engine,
            environment,
            action,
            sql,
            cls,
            decision,
            row_count,
            masked_count,
            elapsed_ms,
            error,
        );
    }
}

async fn list_connections(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.db_ops.store.list())
}

async fn get_connection(
    State(state): State<RuntimeAppState>,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    match state.db_ops.store.get(&id) {
        Some(c) => ok_json(StatusCode::OK, c),
        None => json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found")),
    }
}

async fn upsert_connection(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    Json(req): Json<UpsertDbConnectionRequest>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let was_prod_unlocked = req
        .id
        .as_deref()
        .and_then(|id| state.db_ops.store.get(id))
        .is_some_and(|c| c.environment == DbEnvironment::Prod && !c.read_only_lock);
    match state.db_ops.store.upsert(req) {
        Ok(saved) => {
            state.db_ops.manager.invalidate(&saved.id).await;
            let decision = if saved.environment == DbEnvironment::Prod
                && !saved.read_only_lock
                && !was_prod_unlocked
            {
                "prod_write_unlocked"
            } else {
                "saved"
            };
            audit_log(
                &state,
                &actor,
                &saved.id,
                &saved.name,
                saved.engine.as_str(),
                env_str(saved.environment),
                "connection_upsert",
                "UPSERT_CONNECTION",
                if decision == "prod_write_unlocked" {
                    SqlRiskClass::HighRisk
                } else {
                    SqlRiskClass::GuardedWrite
                },
                decision,
                None,
                0,
                0,
                None,
            );
            let mem_store = state.memory_store.clone();
            let conn_clone = saved.clone();
            tokio::task::spawn_blocking(move || {
                let _ = crate::server_memory::evolve_db_connection_memory(&mem_store, &conn_clone);
            });
            ok_json(StatusCode::CREATED, saved)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()),
    }
}

async fn update_connection(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(mut req): Json<UpsertDbConnectionRequest>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let was_prod_unlocked = state
        .db_ops
        .store
        .get(&id)
        .is_some_and(|c| c.environment == DbEnvironment::Prod && !c.read_only_lock);
    req.id = Some(id.clone());
    match state.db_ops.store.upsert(req) {
        Ok(saved) => {
            state.db_ops.manager.invalidate(&saved.id).await;
            let decision = if saved.environment == DbEnvironment::Prod
                && !saved.read_only_lock
                && !was_prod_unlocked
            {
                "prod_write_unlocked"
            } else {
                "updated"
            };
            audit_log(
                &state,
                &actor,
                &saved.id,
                &saved.name,
                saved.engine.as_str(),
                env_str(saved.environment),
                "connection_upsert",
                "UPDATE_CONNECTION",
                if decision == "prod_write_unlocked" {
                    SqlRiskClass::HighRisk
                } else {
                    SqlRiskClass::GuardedWrite
                },
                decision,
                None,
                0,
                0,
                None,
            );
            ok_json(StatusCode::OK, saved)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()),
    }
}

async fn delete_connection(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let prev = state.db_ops.store.get(&id);
    state.db_ops.manager.invalidate(&id).await;
    match state.db_ops.store.delete(&id) {
        Ok(true) => {
            if let Some(p) = prev {
                audit_log(
                    &state,
                    &actor,
                    &p.id,
                    &p.name,
                    p.engine.as_str(),
                    env_str(p.environment),
                    "connection_delete",
                    "DELETE_CONNECTION",
                    SqlRiskClass::HighRisk,
                    "deleted",
                    None,
                    0,
                    0,
                    None,
                );
            }
            ok_json(StatusCode::OK, json!({ "deleted": true, "id": id }))
        }
        Ok(false) => json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found")),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn test_connection(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    match state.db_ops.manager.test_connection(&id).await {
        Ok(asset) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "connection_test",
                "PING",
                SqlRiskClass::SafeRead,
                "connected",
                None,
                0,
                asset.last_latency_ms.unwrap_or(0),
                None,
            );
            ok_json(StatusCode::OK, asset)
        }
        Err(e) => {
            if let Some(asset) = state.db_ops.store.get(&id) {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "connection_test",
                    "PING",
                    SqlRiskClass::SafeRead,
                    "error",
                    None,
                    0,
                    0,
                    Some(&e.to_string()),
                );
            }
            json_err(StatusCode::BAD_GATEWAY, e.to_string())
        }
    }
}

async fn test_draft_connection(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    Json(req): Json<UpsertDbConnectionRequest>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let conn_id = req
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("draft");
    let conn_name = {
        let trimmed = req.name.trim();
        if trimmed.is_empty() { "(draft)" } else { trimmed }
    };
    let result: Result<DbConnectionTestResult, _> = state.db_ops.manager.test_draft(&req).await;
    match result {
        Ok(res) => {
            audit_log(
                &state,
                &actor,
                conn_id,
                conn_name,
                req.engine.as_str(),
                env_str(req.environment),
                "connection_test_draft",
                "PING_DRAFT",
                SqlRiskClass::SafeRead,
                "connected",
                None,
                0,
                res.latency_ms,
                None,
            );
            ok_json(StatusCode::OK, res)
        }
        Err(e) => {
            audit_log(
                &state,
                &actor,
                conn_id,
                conn_name,
                req.engine.as_str(),
                env_str(req.environment),
                "connection_test_draft",
                "PING_DRAFT",
                SqlRiskClass::SafeRead,
                "error",
                None,
                0,
                0,
                Some(&e.to_string()),
            );
            json_err(StatusCode::BAD_GATEWAY, e.to_string())
        }
    }
}

async fn parse_dsn_endpoint(Json(req): Json<ParseDsnReq>) -> impl IntoResponse {
    match parse_dsn_or_input(&req.dsn) {
        Ok(mut parsed) => {
            let has_pw = parsed.has_password;
            parsed.has_password = has_pw;
            ok_json(StatusCode::OK, parsed)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()),
    }
}

async fn discover_endpoint(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    Json(req): Json<DiscoverReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let ws_owned = req
        .workspace_root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    let ws_task =
        tokio::task::spawn_blocking(move || discover_workspace_configs(ws_owned.as_deref()));
    let (ws_res, local_items) = if req.probe_local {
        tokio::join!(ws_task, probe_local_services())
    } else {
        (ws_task.await, Vec::new())
    };
    let mut items = ws_res.unwrap_or_default();
    items.extend(local_items);
    audit_log(
        &state,
        &actor,
        "discovery",
        "auto-discover",
        "multi",
        "local",
        "discover",
        req.workspace_root.as_deref().unwrap_or("localhost"),
        SqlRiskClass::SafeRead,
        "ok",
        Some(items.len() as u64),
        0,
        0,
        None,
    );
    ok_json(
        StatusCode::OK,
        json!({ "discovered": items, "count": items.len() }),
    )
}

async fn list_schemas(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    match state.db_ops.manager.get_or_connect(&id).await {
        Ok((asset, drv)) => match drv.list_schemas().await {
            Ok(s) => {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "schema_list",
                    "LIST_SCHEMAS",
                    SqlRiskClass::SafeRead,
                    "ok",
                    Some(s.schemas.len() as u64),
                    0,
                    0,
                    None,
                );
                ok_json(StatusCode::OK, s)
            }
            Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
        },
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn list_tables(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(q): Query<TablesQuery>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    match state.db_ops.manager.get_or_connect(&id).await {
        Ok((asset, drv)) => match drv
            .list_tables(q.schema.as_deref(), q.search.as_deref())
            .await
        {
            Ok(tables) => {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "table_list",
                    &format!("LIST_TABLES schema={}", q.schema.as_deref().unwrap_or("*")),
                    SqlRiskClass::SafeRead,
                    "ok",
                    Some(tables.len() as u64),
                    0,
                    0,
                    None,
                );
                ok_json(StatusCode::OK, tables)
            }
            Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
        },
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn describe_table(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath((id, table)): AxumPath<(String, String)>,
    Query(q): Query<SchemaQuery>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    match state.db_ops.manager.get_or_connect(&id).await {
        Ok((asset, drv)) => match drv.describe_table(q.schema.as_deref(), &table).await {
            Ok(detail) => {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "table_describe",
                    &format!("DESCRIBE {table}"),
                    SqlRiskClass::SafeRead,
                    "ok",
                    Some(detail.columns.len() as u64),
                    0,
                    0,
                    None,
                );
                ok_json(StatusCode::OK, detail)
            }
            Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
        },
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn query_readonly(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<SqlQueryReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    let max_rows = req.max_rows.unwrap_or(asset.max_rows).clamp(1, 5000) as usize;

    let (analysis, sql_to_run) = match asset.engine.wire_family() {
        DbWireFamily::RedisResp => {
            if let Err(err) = mateone_db_core::drivers::redis::validate_redis_read_command(&req.sql)
            {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "query_readonly",
                    &req.sql,
                    SqlRiskClass::HighRisk,
                    "blocked",
                    None,
                    0,
                    0,
                    Some(&err.to_string()),
                );
                return json_err(StatusCode::FORBIDDEN, err.to_string());
            }
            (
                SqlAnalysis {
                    original_sql: req.sql.clone(),
                    rewritten_sql: req.sql.clone(),
                    classification: SqlRiskClass::SafeRead,
                    statement_kind: "REDIS_READ".into(),
                    allowed_direct_read: true,
                    requires_approval: false,
                    limit_injected: false,
                    warnings: Vec::new(),
                    block_reason: None,
                    sensitive_projection_indices: Vec::new(),
                },
                req.sql.clone(),
            )
        }
        DbWireFamily::MongoWire => {
            let parsed: Value = match serde_json::from_str(req.sql.trim()) {
                Ok(v) => v,
                Err(e) => {
                    return json_err(
                        StatusCode::BAD_REQUEST,
                        format!("MongoDB query must be JSON: {e}"),
                    )
                }
            };
            if let Some(pipeline) = parsed.get("pipeline").and_then(Value::as_array) {
                if let Err(err) = mateone_db_core::drivers::mongodb::validate_mongo_pipeline(pipeline)
                {
                    audit_log(
                        &state,
                        &actor,
                        &asset.id,
                        &asset.name,
                        asset.engine.as_str(),
                        env_str(asset.environment),
                        "query_readonly",
                        &req.sql,
                        SqlRiskClass::HighRisk,
                        "blocked",
                        None,
                        0,
                        0,
                        Some(&err.to_string()),
                    );
                    return json_err(StatusCode::FORBIDDEN, err.to_string());
                }
            }
            (
                SqlAnalysis {
                    original_sql: req.sql.clone(),
                    rewritten_sql: req.sql.clone(),
                    classification: SqlRiskClass::SafeRead,
                    statement_kind: "MONGO_READ".into(),
                    allowed_direct_read: true,
                    requires_approval: false,
                    limit_injected: false,
                    warnings: Vec::new(),
                    block_reason: None,
                    sensitive_projection_indices: Vec::new(),
                },
                req.sql.clone(),
            )
        }
        mateone_db_core::DbWireFamily::ElasticsearchHttp => (
            SqlAnalysis {
                original_sql: req.sql.clone(),
                rewritten_sql: req.sql.clone(),
                classification: SqlRiskClass::SafeRead,
                statement_kind: "ES_READ".into(),
                allowed_direct_read: true,
                requires_approval: false,
                limit_injected: false,
                warnings: Vec::new(),
                block_reason: None,
                sensitive_projection_indices: Vec::new(),
            },
            req.sql.clone(),
        ),
        _ => {
            let policy = SqlGuardPolicy {
                read_only_lock: true,
                environment: asset.environment,
                max_rows,
                allow_multi_statement: false,
            };
            let analysis = analyze_sql(&req.sql, asset.engine, &policy);
            if !analysis.allowed_direct_read {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "query_readonly",
                    &req.sql,
                    analysis.classification,
                    "blocked",
                    None,
                    0,
                    0,
                    analysis.block_reason.as_deref(),
                );
                return (
                    StatusCode::FORBIDDEN,
                    Json(json!({
                        "error": analysis.block_reason.clone().unwrap_or_else(|| "SQL rejected by read-only guard".into()),
                        "analysis": analysis,
                    })),
                );
            }
            let target_sql = if analysis.limit_injected {
                analysis.rewritten_sql.clone()
            } else {
                req.sql.clone()
            };
            (analysis, target_sql)
        }
    };

    let (_, drv) = match state.db_ops.manager.get_or_connect(&asset.id).await {
        Ok(pair) => pair,
        Err(e) => return json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    };

    let sql_str = sql_to_run.as_str();
    match drv
        .execute_query(sql_str, max_rows, asset.timeout_secs, true)
        .await
    {
        Ok(mut result) => {
            result.limit_injected = analysis.limit_injected;
            // Monotonic security policy: callers can never weaken masking on Prod
            // or on connections where mask_sensitive_columns is enabled.
            let should_mask = asset.mask_sensitive_columns
                || asset.environment == DbEnvironment::Prod
                || req.mask_sensitive.unwrap_or(true);
            if should_mask {
                mask_query_result_with_indices(
                    &mut result,
                    &analysis.sensitive_projection_indices,
                    true,
                );
            }
            let _ = mateone_db_core::enforce_payload_budget(
                &mut result,
                mateone_db_core::MAX_CELL_CHARS,
                mateone_db_core::MAX_PAYLOAD_BYTES,
            );
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "query_readonly",
                sql_str,
                analysis.classification,
                "executed",
                Some(result.row_count as u64),
                result.masked_columns.len() as u64,
                result.elapsed_ms,
                None,
            );
            ok_json(StatusCode::OK, result)
        }
        Err(e) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "query_readonly",
                sql_str,
                analysis.classification,
                "error",
                None,
                0,
                0,
                Some(&e.to_string()),
            );
            json_err(StatusCode::BAD_REQUEST, e.to_string())
        }
    }
}

async fn explain_sql(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<SqlQueryReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    let explain_classification = match asset.engine.wire_family() {
        DbWireFamily::RedisResp => {
            if let Err(err) = mateone_db_core::drivers::redis::validate_redis_read_command(&req.sql)
            {
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "explain",
                    &req.sql,
                    SqlRiskClass::HighRisk,
                    "blocked",
                    None,
                    0,
                    0,
                    Some(&err.to_string()),
                );
                return json_err(StatusCode::FORBIDDEN, err.to_string());
            }
            SqlRiskClass::SafeRead
        }
        DbWireFamily::MongoWire => {
            if let Ok(parsed) = serde_json::from_str::<Value>(req.sql.trim()) {
                if let Some(pipeline) = parsed.get("pipeline").and_then(Value::as_array) {
                    if let Err(err) =
                        mateone_db_core::drivers::mongodb::validate_mongo_pipeline(pipeline)
                    {
                        audit_log(
                            &state,
                            &actor,
                            &asset.id,
                            &asset.name,
                            asset.engine.as_str(),
                            env_str(asset.environment),
                            "explain",
                            &req.sql,
                            SqlRiskClass::HighRisk,
                            "blocked",
                            None,
                            0,
                            0,
                            Some(&err.to_string()),
                        );
                        return json_err(StatusCode::FORBIDDEN, err.to_string());
                    }
                }
            }
            SqlRiskClass::SafeRead
        }
        DbWireFamily::ElasticsearchHttp => SqlRiskClass::SafeRead,
        _ => {
            let policy = SqlGuardPolicy {
                read_only_lock: true,
                environment: asset.environment,
                max_rows: 100,
                allow_multi_statement: false,
            };
            let analysis = analyze_sql(&req.sql, asset.engine, &policy);
            if analysis.classification == SqlRiskClass::HighRisk {
                let reason = analysis
                    .block_reason
                    .clone()
                    .unwrap_or_else(|| "High-risk SQL is blocked from EXPLAIN".into());
                audit_log(
                    &state,
                    &actor,
                    &asset.id,
                    &asset.name,
                    asset.engine.as_str(),
                    env_str(asset.environment),
                    "explain",
                    &req.sql,
                    analysis.classification,
                    "blocked",
                    None,
                    0,
                    0,
                    Some(&reason),
                );
                return json_err(StatusCode::FORBIDDEN, reason);
            }
            SqlRiskClass::SafeRead
        }
    };
    let _ = explain_classification;
    let (_, drv) = match state.db_ops.manager.get_or_connect(&asset.id).await {
        Ok(pair) => pair,
        Err(e) => return json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    };
    match drv.explain(&req.sql, asset.timeout_secs).await {
        Ok(exp) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "explain",
                &req.sql,
                SqlRiskClass::SafeRead,
                "executed",
                None,
                0,
                exp.elapsed_ms,
                None,
            );
            ok_json(StatusCode::OK, exp)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()),
    }
}

async fn propose_execute(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<ProposeExecReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    let policy = SqlGuardPolicy {
        read_only_lock: asset.read_only_lock,
        environment: asset.environment,
        max_rows: asset.max_rows as usize,
        allow_multi_statement: false,
    };
    let analysis = analyze_sql(&req.sql, asset.engine, &policy);
    let safe_to_explain = matches!(
        analysis.statement_kind.as_str(),
        "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "UPDATE_UNBOUNDED" | "DELETE_UNBOUNDED"
    );
    let explain_preview = if safe_to_explain {
        if let Ok((_, drv)) = state.db_ops.manager.get_or_connect(&asset.id).await {
            drv.explain(&req.sql, asset.timeout_secs)
                .await
                .ok()
                .map(|e| e.plan_text)
        } else {
            None
        }
    } else {
        None
    };
    audit_log(
        &state,
        &actor,
        &asset.id,
        &asset.name,
        asset.engine.as_str(),
        env_str(asset.environment),
        "propose_execute",
        &req.sql,
        analysis.classification,
        "pending_approval",
        None,
        0,
        0,
        None,
    );
    let proposal = state.db_ops.approvals.propose(
        &asset.id,
        &req.sql,
        analysis,
        req.rationale,
        explain_preview,
    );
    ok_json(StatusCode::CREATED, proposal)
}

async fn approve_execute(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<ApproveExecReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    match state.db_ops.approvals.decide(&req.proposal_id, req.approved) {
        Ok(prop) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "approval_decision",
                &prop.sql,
                prop.analysis.classification,
                if req.approved { "approved" } else { "rejected" },
                None,
                0,
                0,
                None,
            );
            ok_json(StatusCode::OK, prop)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e),
    }
}

async fn execute_guarded(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<ExecuteGuardedReq>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    let policy = SqlGuardPolicy {
        read_only_lock: asset.read_only_lock,
        environment: asset.environment,
        max_rows: asset.max_rows as usize,
        allow_multi_statement: false,
    };
    let analysis = analyze_sql(&req.sql, asset.engine, &policy);
    if analysis.classification == SqlRiskClass::SafeRead {
        return json_err(
            StatusCode::BAD_REQUEST,
            "Use /query endpoint for read-only SELECT queries",
        );
    }
    if let Some(token) = req
        .approval_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Err(err) = state
            .db_ops
            .approvals
            .consume_token(token, &asset.id, &req.sql)
        {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "execute_guarded",
                &req.sql,
                analysis.classification,
                "toctou_rejected",
                None,
                0,
                0,
                Some(&err),
            );
            return json_err(StatusCode::FORBIDDEN, err);
        }
    } else if analysis.requires_approval {
        audit_log(
            &state,
            &actor,
            &asset.id,
            &asset.name,
            asset.engine.as_str(),
            env_str(asset.environment),
            "execute_guarded",
            &req.sql,
            analysis.classification,
            "blocked_approval_required",
            None,
            0,
            0,
            analysis.block_reason.as_deref(),
        );
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": analysis.block_reason.clone().unwrap_or_else(|| "Approval token required".into()),
                "requiresApproval": true,
                "analysis": analysis,
            })),
        );
    }

    let (_, drv) = match state.db_ops.manager.get_or_connect(&asset.id).await {
        Ok(pair) => pair,
        Err(e) => return json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    };

    match drv.execute_statement(&req.sql, asset.timeout_secs).await {
        Ok(res) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "execute_guarded",
                &req.sql,
                analysis.classification,
                "executed",
                res.affected_rows,
                0,
                res.elapsed_ms,
                None,
            );
            ok_json(StatusCode::OK, res)
        }
        Err(e) => {
            audit_log(
                &state,
                &actor,
                &asset.id,
                &asset.name,
                asset.engine.as_str(),
                env_str(asset.environment),
                "execute_guarded",
                &req.sql,
                analysis.classification,
                "error",
                None,
                0,
                0,
                Some(&e.to_string()),
            );
            json_err(StatusCode::BAD_REQUEST, e.to_string())
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SqlFormatReq {
    sql: String,
    #[serde(default)]
    engine: Option<DbEngine>,
    #[serde(default)]
    compact: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SqlLintReq {
    sql: String,
    #[serde(default)]
    engine: Option<DbEngine>,
    #[serde(default)]
    connection_id: Option<String>,
}

async fn format_sql_endpoint(Json(req): Json<SqlFormatReq>) -> impl IntoResponse {
    let engine = req.engine.unwrap_or(DbEngine::Postgresql);
    let result: Result<SqlFormatResult, String> = format_sql(&req.sql, engine, req.compact);
    match result {
        Ok(res) => ok_json(StatusCode::OK, res),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn lint_sql_endpoint(
    State(state): State<RuntimeAppState>,
    Json(req): Json<SqlLintReq>,
) -> impl IntoResponse {
    let (engine, policy) = if let Some(conn) = req
        .connection_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|id| state.db_ops.store.get(id))
    {
        (
            conn.engine,
            SqlGuardPolicy {
                read_only_lock: conn.read_only_lock,
                environment: conn.environment,
                max_rows: conn.max_rows as usize,
                allow_multi_statement: false,
            },
        )
    } else {
        (
            req.engine.unwrap_or(DbEngine::Postgresql),
            SqlGuardPolicy::default(),
        )
    };
    let res: SqlLintResult = lint_sql(&req.sql, engine, &policy);
    ok_json(StatusCode::OK, res)
}

async fn inspect_basic(
    State(state): State<RuntimeAppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    let actor = actor_from_headers(&headers);
    let Some(asset) = state.db_ops.store.get(&id) else {
        return json_err(StatusCode::NOT_FOUND, format!("connection '{id}' not found"));
    };
    let (_, drv) = match state.db_ops.manager.get_or_connect(&asset.id).await {
        Ok(pair) => pair,
        Err(e) => return json_err(StatusCode::BAD_GATEWAY, e.to_string()),
    };
    let report = mateone_db_inspector::inspect_connection(&asset, drv.as_ref()).await;
    audit_log(
        &state,
        &actor,
        &asset.id,
        &asset.name,
        asset.engine.as_str(),
        env_str(asset.environment),
        "health_inspect",
        "INSPECT_DATABASE",
        SqlRiskClass::SafeRead,
        &format!("score:{}", report.health_score),
        Some(report.findings.len() as u64),
        0,
        report.elapsed_ms,
        None,
    );
    ok_json(StatusCode::OK, report)
}

async fn list_audit(
    State(state): State<RuntimeAppState>,
    Query(q): Query<AuditQuery>,
) -> impl IntoResponse {
    let entries = state
        .db_ops
        .audit
        .as_ref()
        .map(|a| {
            a.list_filtered(&AuditFilter {
                connection_id: q.connection_id.as_deref(),
                actor: q.actor.as_deref(),
                classification: q.classification.as_deref(),
                decision: q.decision.as_deref(),
                limit: q.limit.unwrap_or(150),
            })
        })
        .unwrap_or_default();
    Json(entries)
}

async fn verify_audit_chain(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.db_ops.audit.as_ref() {
        Some(audit) => ok_json(StatusCode::OK, audit.verify_chain()),
        None => json_err(StatusCode::SERVICE_UNAVAILABLE, "audit ledger unavailable"),
    }
}

async fn export_audit(
    State(state): State<RuntimeAppState>,
    Query(q): Query<AuditQuery>,
) -> impl IntoResponse {
    let Some(audit) = state.db_ops.audit.as_ref() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
            "audit ledger unavailable".to_string(),
        );
    };
    let limit = q.limit.unwrap_or(500);
    if q.format
        .as_deref()
        .is_some_and(|f| f.eq_ignore_ascii_case("csv"))
    {
        (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/csv; charset=utf-8")],
            audit.export_csv(q.connection_id.as_deref(), limit),
        )
    } else {
        (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "application/x-ndjson; charset=utf-8")],
            audit.export_ndjson(q.connection_id.as_deref(), limit),
        )
    }
}

async fn list_proposals(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.db_ops.approvals.list())
}
