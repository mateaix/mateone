use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;

use crate::local_store::UpsertLocalMemoryReq;
use crate::memory_sqlite::{
    CreateMemoryInput, EvolveEntityInput, HybridRetrieveInput, LinkMemoryInput,
    MemoryFeedbackInput, MemoryOpError, ResolveEvolutionInput, UpdateMemoryInput,
};
use crate::server::RuntimeAppState;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryListQuery {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryScopeQuery {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryIndexQuery {
    #[serde(default)]
    pub scope_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEdgesQuery {
    #[serde(default)]
    pub memory_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportMarkdownReq {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    pub markdown: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveScopeReq {
    pub path: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromoteOrgReq {
    #[serde(default)]
    pub scope_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOrgReq {
    #[serde(default)]
    pub items: Vec<CreateMemoryInput>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncReq {
    #[serde(default)]
    pub include_entities: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultGraphQuery {
    #[serde(default)]
    pub seed_id: Option<String>,
}

pub fn memory_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/memory", get(list_memories).post(create_memory))
        .route("/v1/memory/search", get(search_memories))
        .route("/v1/memory/retrieve", post(hybrid_retrieve))
        .route("/v1/memory/evolve", post(evolve_entity))
        .route("/v1/memory/vault/sync", post(vault_sync))
        .route("/v1/memory/vault/graph", get(vault_graph))
        .route("/v1/memory/consolidate", post(consolidate_memories))
        .route("/v1/memory/export", get(export_markdown))
        .route("/v1/memory/import", post(import_markdown))
        .route("/v1/memory/sync-org", post(sync_org_memories))
        .route("/v1/memory/stats", get(memory_stats))
        .route("/v1/memory/scopes", get(memory_scopes))
        .route("/v1/memory/index", get(memory_index_snapshot))
        .route("/v1/memory/edges", get(list_edges).post(create_edge))
        .route("/v1/memory/edges/{id}", delete(delete_edge))
        .route("/v1/memory/resolve-scope", post(resolve_scope))
        .route("/v1/memory/{id}/promote", post(promote_memory))
        .route("/v1/memory/{id}/feedback", post(record_feedback))
        .route("/v1/memory/{id}/resolve-evolution", post(resolve_evolution))
        .route(
            "/v1/memory/{id}",
            get(get_memory).put(update_memory).delete(delete_memory),
        )
        .route(
            "/v1/local-store/memories",
            get(legacy_list_memories).post(legacy_create_memory),
        )
        .route("/v1/local-store/memories/{id}", delete(legacy_delete_memory))
}

fn map_mem_err(err: MemoryOpError) -> (StatusCode, Json<serde_json::Value>) {
    match err {
        MemoryOpError::BadRequest(msg) => {
            (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": msg })))
        }
        MemoryOpError::NotFound(msg) => {
            (StatusCode::NOT_FOUND, Json(serde_json::json!({ "error": msg })))
        }
        MemoryOpError::Conflict(current) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({
                "error": "conflict",
                "message": "Memory entry was modified elsewhere; review latest version.",
                "current": current,
            })),
        ),
        MemoryOpError::Internal(msg) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": msg })),
        ),
    }
}

async fn list_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryListQuery>,
) -> impl IntoResponse {
    match state.memory_store.list_memories(
        q.scope.as_deref(),
        q.scope_id.as_deref(),
        q.category.as_deref(),
        q.limit,
    ) {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn create_memory(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.create_memory(req) {
        Ok(res) => (StatusCode::CREATED, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn get_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.get_memory(&id) {
        Ok(Some(entry)) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Ok(None) => map_mem_err(MemoryOpError::NotFound(format!("memory not found: {id}"))),
        Err(e) => map_mem_err(e),
    }
}

async fn update_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.update_memory(&id, req) {
        Ok(entry) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn delete_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.delete_memory(&id) {
        Ok(deleted) => (
            StatusCode::OK,
            Json(serde_json::json!({ "deleted": deleted, "id": id })),
        ),
        Err(e) => map_mem_err(e),
    }
}

async fn search_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemorySearchQuery>,
) -> impl IntoResponse {
    match state.memory_store.search_memories(
        &q.q,
        q.scope.as_deref(),
        q.scope_id.as_deref(),
        q.limit.unwrap_or(10),
    ) {
        Ok(hits) => (StatusCode::OK, Json(serde_json::to_value(hits).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn consolidate_memories(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryScopeQuery>,
) -> impl IntoResponse {
    match state
        .memory_store
        .consolidate_memories(q.scope.as_deref(), q.scope_id.as_deref())
    {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn export_markdown(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryScopeQuery>,
) -> impl IntoResponse {
    match state.memory_store.export_markdown(q.scope.as_deref()) {
        Ok(md) => (StatusCode::OK, Json(serde_json::to_value(md).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn import_markdown(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ImportMarkdownReq>,
) -> impl IntoResponse {
    match state.memory_store.import_markdown(
        req.scope.as_deref(),
        req.scope_id.as_deref(),
        &req.markdown,
    ) {
        Ok(entries) => (StatusCode::OK, Json(serde_json::to_value(entries).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_stats(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.memory_store.stats() {
        Ok(stats) => (StatusCode::OK, Json(serde_json::to_value(stats).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_scopes(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.memory_store.list_scopes() {
        Ok(scopes) => (StatusCode::OK, Json(serde_json::to_value(scopes).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn memory_index_snapshot(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryIndexQuery>,
) -> impl IntoResponse {
    match state.memory_store.build_index_snapshot(q.scope_id.as_deref()) {
        Ok(snap) => (StatusCode::OK, Json(serde_json::to_value(snap).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn list_edges(
    State(state): State<RuntimeAppState>,
    Query(q): Query<MemoryEdgesQuery>,
) -> impl IntoResponse {
    match state.memory_store.list_edges(q.memory_id.as_deref()) {
        Ok(edges) => (StatusCode::OK, Json(serde_json::to_value(edges).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn create_edge(
    State(state): State<RuntimeAppState>,
    Json(req): Json<LinkMemoryInput>,
) -> impl IntoResponse {
    match state.memory_store.create_edge(req) {
        Ok(edge) => (StatusCode::CREATED, Json(serde_json::to_value(edge).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn delete_edge(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.memory_store.delete_edge(&id) {
        Ok(deleted) => (
            StatusCode::OK,
            Json(serde_json::json!({ "deleted": deleted, "id": id })),
        ),
        Err(e) => map_mem_err(e),
    }
}

async fn resolve_scope(Json(req): Json<ResolveScopeReq>) -> impl IntoResponse {
    let resolved = crate::memory_sqlite::resolve_project_scope(&req.path);
    (StatusCode::OK, Json(serde_json::to_value(resolved).unwrap()))
}

async fn promote_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    body: Option<Json<PromoteOrgReq>>,
) -> impl IntoResponse {
    let scope_id = body.and_then(|Json(r)| r.scope_id);
    match state
        .memory_store
        .promote_to_organization(&id, scope_id.as_deref())
    {
        Ok(entry) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn sync_org_memories(
    State(state): State<RuntimeAppState>,
    Json(req): Json<SyncOrgReq>,
) -> impl IntoResponse {
    match state.memory_store.sync_organization_memories(&req.items) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn legacy_list_memories(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.memory_store.list_memories(None, None, None, None) {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())).into_response(),
        Err(_) => Json(state.local_store.list_memories()).into_response(),
    }
}

async fn legacy_create_memory(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertLocalMemoryReq>,
) -> impl IntoResponse {
    let input = CreateMemoryInput {
        scope: req.scope,
        title: req.title,
        content: req.content,
        tags: Some(req.tags),
        ..Default::default()
    };
    match state.memory_store.create_memory(input) {
        Ok(res) => (StatusCode::CREATED, Json(serde_json::to_value(res.entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn legacy_delete_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let _ = state.local_store.delete_memory(&id);
    match state.memory_store.delete_memory(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => map_mem_err(e),
    }
}

async fn vault_sync(
    State(state): State<RuntimeAppState>,
    body: Option<Json<VaultSyncReq>>,
) -> impl IntoResponse {
    let include_entities = body.map(|Json(r)| r.include_entities).unwrap_or(false);
    let mut ssh_synced = 0usize;
    let mut db_synced = 0usize;
    let mut auto_evolved = 0usize;
    let mut dlp_redactions = 0usize;

    if include_entities {
        // Sync non-secret SSH host metadata as entity archives (zero passwords/keys!)
        if let Ok(hosts) = state.ssh_ops.assets.list() {
            for h in hosts {
                let mut tags = h.tags.clone();
                for t in ["ssh", "entity"] {
                    if !tags.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                        tags.push(t.to_string());
                    }
                }
                let mut linked = Vec::new();
                if let Some(ref jump_id) = h.jump_host_id {
                    linked.push(format!("ssh:{jump_id}"));
                }
                let mut updates = std::collections::BTreeMap::new();
                updates.insert("host".to_string(), h.hostname.clone());
                updates.insert("port".to_string(), h.port.to_string());
                updates.insert("group".to_string(), h.group.clone());
                let content = format!(
                    "## 基础连接档案（凭据仅存系统 Keychain）\n- 主机地址：`{}`\n- 端口：`{}`\n- 用户名：`{}`\n- 分组：`{}`\n- 认证方式：`{:?}`\n- StrictHostKey：`{}`",
                    h.hostname, h.port, h.username, h.group, h.auth_method, h.strict_host_key
                );
                if let Ok(res) = state.memory_store.evolve_entity_memory(EvolveEntityInput {
                    entity_type: "ssh_host".to_string(),
                    entity_ref: format!("ssh:{}", h.id),
                    title: format!("{}（SSH 主机）", h.name),
                    summary: Some(format!(
                        "{}@{}:{} · 分组 {}（仅元数据，无明文凭据）",
                        h.username, h.hostname, h.port, h.group
                    )),
                    content,
                    tags,
                    scope: Some("project".to_string()),
                    risk_level: Some("low".to_string()),
                    low_risk_updates: updates,
                    linked_entities: linked,
                    ..Default::default()
                }) {
                    ssh_synced += 1;
                    dlp_redactions += res.dlp_redactions;
                    if res.action == "auto_evolved" {
                        auto_evolved += 1;
                    }
                }
            }
        }

        // Sync non-secret Database connection metadata as entity archives (zero passwords!)
        for c in state.db_ops.store.list() {
            let mut tags = c.tags.clone();
            for t in ["database", "entity", &format!("{:?}", c.engine).to_lowercase()] {
                if !tags.iter().any(|x| x.eq_ignore_ascii_case(t)) {
                    tags.push(t.to_string());
                }
            }
            let mut linked = Vec::new();
            if let Some(ref ssh_id) = c.ssh_host_id {
                linked.push(format!("ssh:{ssh_id}"));
            }
            let mut updates = std::collections::BTreeMap::new();
            updates.insert("engine".to_string(), format!("{:?}", c.engine));
            updates.insert("environment".to_string(), format!("{:?}", c.environment));
            updates.insert("read_only_lock".to_string(), c.read_only_lock.to_string());
            if let Some(ref ver) = c.detected_version {
                updates.insert("version".to_string(), ver.clone());
            }
            let endpoint = c
                .file_path
                .clone()
                .unwrap_or_else(|| format!("{}:{}/{}", c.host, c.port, c.database));
            let content = format!(
                "## 数据源档案（凭据仅存加密 Vault）\n- 引擎：`{:?}`{}\n- 环境：`{:?}`\n- 地址/库：`{}`\n- 只读锁：`{}`\n- 敏感列脱敏：`{}`\n- 单次最大行数：`{}`",
                c.engine,
                c.detected_version
                    .as_deref()
                    .map(|v| format!(" ({v})"))
                    .unwrap_or_default(),
                c.environment,
                endpoint,
                c.read_only_lock,
                c.mask_sensitive_columns,
                c.max_rows
            );
            if let Ok(res) = state.memory_store.evolve_entity_memory(EvolveEntityInput {
                entity_type: "database".to_string(),
                entity_ref: format!("db:{}", c.id),
                title: format!("{}（数据库）", c.name),
                summary: Some(format!(
                    "{:?} · {:?} · {} · 只读锁={}",
                    c.engine, c.environment, endpoint, c.read_only_lock
                )),
                content,
                tags,
                scope: Some("project".to_string()),
                risk_level: Some("low".to_string()),
                low_risk_updates: updates,
                linked_entities: linked,
                ..Default::default()
            }) {
                db_synced += 1;
                dlp_redactions += res.dlp_redactions;
                if res.action == "auto_evolved" {
                    auto_evolved += 1;
                }
            }
        }
    }

    let store = state.memory_store.clone();
    match tokio::task::spawn_blocking(move || store.sync_vault()).await {
        Ok(Ok(mut report)) => {
            report.ssh_entities_synced = ssh_synced;
            report.db_entities_synced = db_synced;
            report.auto_evolved = auto_evolved;
            report.dlp_redactions += dlp_redactions;
            (StatusCode::OK, Json(serde_json::to_value(report).unwrap()))
        }
        Ok(Err(e)) => map_mem_err(e),
        Err(e) => map_mem_err(MemoryOpError::Internal(format!("vault_sync join: {e}"))),
    }
}

async fn vault_graph(
    State(state): State<RuntimeAppState>,
    Query(q): Query<VaultGraphQuery>,
) -> impl IntoResponse {
    let store = state.memory_store.clone();
    let seed = q.seed_id;
    match tokio::task::spawn_blocking(move || store.get_vault_graph(seed.as_deref())).await {
        Ok(Ok(graph)) => (StatusCode::OK, Json(serde_json::to_value(graph).unwrap())),
        Ok(Err(e)) => map_mem_err(e),
        Err(e) => map_mem_err(MemoryOpError::Internal(format!("vault_graph join: {e}"))),
    }
}

async fn hybrid_retrieve(
    State(state): State<RuntimeAppState>,
    Json(req): Json<HybridRetrieveInput>,
) -> impl IntoResponse {
    let store = state.memory_store.clone();
    match tokio::task::spawn_blocking(move || store.hybrid_retrieve(req)).await {
        Ok(Ok(res)) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Ok(Err(e)) => map_mem_err(e),
        Err(e) => map_mem_err(MemoryOpError::Internal(format!("hybrid_retrieve join: {e}"))),
    }
}

async fn record_feedback(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<MemoryFeedbackInput>,
) -> impl IntoResponse {
    match state.memory_store.record_feedback(&id, &req.outcome) {
        Ok(entry) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn evolve_entity(
    State(state): State<RuntimeAppState>,
    Json(req): Json<EvolveEntityInput>,
) -> impl IntoResponse {
    match state.memory_store.evolve_entity_memory(req) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())),
        Err(e) => map_mem_err(e),
    }
}

async fn resolve_evolution(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<ResolveEvolutionInput>,
) -> impl IntoResponse {
    match state.memory_store.resolve_evolution(&id, &req.action) {
        Ok(entry) => (StatusCode::OK, Json(serde_json::to_value(entry).unwrap())),
        Err(e) => map_mem_err(e),
    }
}
