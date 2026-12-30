use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path as AxumPath, Query, State,
    },
    http::StatusCode,
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse,
    },
    routing::{delete, get, post},
    Json, Router,
};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chrono::Utc;
use futures::{stream::Stream, SinkExt, StreamExt};
use mateone_ops_platform::{detect_platform_profile, CompositeSecretStore, MemorySecretStore, SecretStore};
use mateone_ssh_agent_tools::{
    collect_host_metrics, manage_remote_service, probe_containers_and_deploy, tail_remote_logs,
    validate_service_name, AdversarialReviewEngine, BatchOpsRunner, CommandRiskGuard,
    PoolCommandExecutor, ProposalRequest, ReviewDecision, ServiceAction, TailLogsRequest,
};
use mateone_ssh_audit::{
    export_asciicast_v2, list_recordings, load_recording, AsyncRecordingSink, AuditLedger,
    AuditQueryFilter, CommandAuditEntry, InteractiveCommandDetector,
};
use mateone_ssh_core::{
    create_local_dir, generate_local_ssh_key, list_local_dir, list_local_ssh_keys,
    push_and_exec_script, sftp_download_to_local_dir, sftp_list_dir, sftp_mkdir, sftp_read_bytes,
    sftp_read_text, sftp_remove, sftp_rename, sftp_upload_local_file, sftp_write_bytes,
    sftp_write_text_with_mode, HostAssetStore, HostConnectionStatus, HostKeyStore,
    PtySessionManager, SshConnectionPool, SshTestResult, UpsertHostRequest, DEFAULT_MICRO_BATCH_MS,
};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

use crate::server::RuntimeAppState;
use crate::ssh_tool_registry::registered_ssh_ops_tools;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshRuntimeEvent {
    pub event: String,
    pub payload: serde_json::Value,
    pub timestamp_ms: i64,
}

pub struct SshOpsRuntime {
    pub assets: Arc<HostAssetStore>,
    pub pool: Arc<SshConnectionPool>,
    pub ptys: Arc<PtySessionManager>,
    pub audit: Option<Arc<AuditLedger>>,
    pub reviews: Arc<AdversarialReviewEngine>,
    pub recordings_dir: PathBuf,
    pub events_tx: broadcast::Sender<SshRuntimeEvent>,
}

impl SshOpsRuntime {
    pub fn open_beside(store_db_path: &Path) -> Self {
        let base_dir = store_db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("ssh");
        let _ = std::fs::create_dir_all(&base_dir);
        let secrets: Arc<dyn SecretStore> = match CompositeSecretStore::open_default(&base_dir) {
            Ok(s) => Arc::new(s),
            Err(_) => Arc::new(MemorySecretStore::new()),
        };
        let assets = Arc::new(HostAssetStore::open_at(base_dir.join("hosts.json"), secrets));
        let host_keys = Arc::new(HostKeyStore::open_at(base_dir.join("known-hosts.json")));
        let pool = Arc::new(SshConnectionPool::new(Arc::clone(&assets), host_keys));
        let ptys = Arc::new(PtySessionManager::new(DEFAULT_MICRO_BATCH_MS));
        let audit = AuditLedger::open_at(base_dir.join("audit.db")).ok().map(Arc::new);
        let reviews = Arc::new(AdversarialReviewEngine::open_at(
            base_dir.join("reviews.json"),
            false,
        ));
        let recordings_dir = base_dir.join("recordings");
        let _ = std::fs::create_dir_all(&recordings_dir);
        let (events_tx, _) = broadcast::channel(128);
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            if let Ok(hosts) = assets.list() {
                let pool_ref = Arc::clone(&pool);
                let tx_ref = events_tx.clone();
                let auto_ids: Vec<String> = hosts
                    .into_iter()
                    .filter(|h| h.auto_connect)
                    .map(|h| h.id)
                    .collect();
                if !auto_ids.is_empty() {
                    handle.spawn(async move {
                        for hid in auto_ids {
                            if let Ok(host) = pool_ref.connect(&hid).await {
                                let _ = tx_ref.send(SshRuntimeEvent {
                                    event: "ssh:host-status".to_string(),
                                    payload: serde_json::to_value(&host).unwrap_or_default(),
                                    timestamp_ms: Utc::now().timestamp_millis(),
                                });
                            }
                        }
                    });
                }
            }
        }
        Self {
            assets,
            pool,
            ptys,
            audit,
            reviews,
            recordings_dir,
            events_tx,
        }
    }

    pub fn emit(&self, event: &str, payload: serde_json::Value) {
        let _ = self.events_tx.send(SshRuntimeEvent {
            event: event.to_string(),
            payload,
            timestamp_ms: Utc::now().timestamp_millis(),
        });
    }

    fn record_audit(&self, entry: CommandAuditEntry) {
        if let Some(ref ledger) = self.audit {
            let _ = ledger.record(entry);
        }
    }
}

pub fn ssh_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route("/v1/ssh/profile", get(get_profile))
        .route("/v1/ssh/tools", get(list_tools))
        .route("/v1/ssh/events", get(ssh_events_sse))
        .route("/v1/ssh/hosts", get(list_hosts).post(upsert_host))
        .route("/v1/ssh/hosts/test-draft", post(test_draft_host))
        .route("/v1/ssh/hosts/import", post(import_ssh_config))
        .route("/v1/ssh/hosts/sync-local", post(sync_local_ssh_config_handler))
        .route("/v1/ssh/hosts/{id}", delete(delete_host))
        .route("/v1/ssh/hosts/{id}/connect", post(connect_host))
        .route("/v1/ssh/hosts/{id}/disconnect", post(disconnect_host))
        .route("/v1/ssh/keys", get(list_local_keys_handler))
        .route("/v1/ssh/keys/generate", post(generate_local_key_handler))
        .route("/v1/ssh/host-keys", get(list_host_keys_handler).delete(remove_host_key_handler))
        .route("/v1/ssh/pty/open", post(pty_open_http))
        .route("/v1/ssh/pty/{session_id}/ws", get(pty_ws))
        .route("/v1/ssh/pty/{session_id}/close", post(pty_close_http))
        .route("/v1/ssh/sftp/list", post(sftp_list_handler))
        .route("/v1/ssh/sftp/read", post(sftp_read_handler))
        .route("/v1/ssh/sftp/write", post(sftp_write_handler))
        .route("/v1/ssh/sftp/mkdir", post(sftp_mkdir_handler))
        .route("/v1/ssh/sftp/remove", post(sftp_remove_handler))
        .route("/v1/ssh/sftp/rename", post(sftp_rename_handler))
        .route("/v1/ssh/sftp/upload", post(sftp_upload_handler))
        .route("/v1/ssh/sftp/download", post(sftp_download_handler))
        .route("/v1/ssh/sftp/upload-local", post(sftp_upload_local_handler))
        .route("/v1/ssh/sftp/download-local", post(sftp_download_local_handler))
        .route("/v1/ssh/local-fs/list", post(local_fs_list_handler))
        .route("/v1/ssh/local-fs/mkdir", post(local_fs_mkdir_handler))
        .route("/v1/ssh/scripts/exec", post(script_exec_handler))
        .route("/v1/ssh/ops/metrics", post(metrics_handler))
        .route("/v1/ssh/ops/logs", post(logs_handler))
        .route("/v1/ssh/ops/service", post(service_handler))
        .route("/v1/ssh/ops/containers", post(containers_handler))
        .route("/v1/ssh/ops/batch", post(batch_exec_handler))
        .route("/v1/ssh/reviews", get(list_reviews).post(propose_review))
        .route("/v1/ssh/reviews/{id}/decide", post(decide_review))
        .route("/v1/ssh/audit", get(query_audit))
        .route("/v1/ssh/audit/export", get(export_audit))
        .route("/v1/ssh/recordings", get(list_recordings_handler))
        .route("/v1/ssh/recordings/{id}", get(load_recording_handler))
        .route("/v1/ssh/recordings/{id}/cast", get(export_cast_handler))
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

async fn get_profile() -> impl IntoResponse {
    Json(detect_platform_profile())
}

async fn list_tools() -> impl IntoResponse {
    Json(registered_ssh_ops_tools())
}

async fn ssh_events_sse(
    State(state): State<RuntimeAppState>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.ssh_ops.events_tx.subscribe();
    let stream = futures::stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    let data = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
                    return Some((Ok(Event::default().event(ev.event).data(data)), rx));
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

async fn list_hosts(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.ssh_ops.assets.list() {
        Ok(mut items) => {
            for item in &mut items {
                if item.status == HostConnectionStatus::Connected
                    && !state.ssh_ops.pool.is_connected(&item.id).await
                {
                    item.status = HostConnectionStatus::Disconnected;
                }
            }
            Json(items).into_response()
        }
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn test_draft_host(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertHostRequest>,
) -> impl IntoResponse {
    let result: Result<SshTestResult, _> = state.ssh_ops.pool.test_draft(&req).await;
    match result {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
    }
}

async fn upsert_host(
    State(state): State<RuntimeAppState>,
    Json(req): Json<UpsertHostRequest>,
) -> impl IntoResponse {
    match state.ssh_ops.assets.upsert(req) {
        Ok(host) => {
            let mem_store = state.memory_store.clone();
            let host_clone = host.clone();
            tokio::task::spawn_blocking(move || {
                let _ = crate::server_memory::evolve_ssh_host_memory(&mem_store, &host_clone);
            });
            (StatusCode::OK, Json(host)).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportConfigReq {
    config_text: String,
}

async fn import_ssh_config(
    State(state): State<RuntimeAppState>,
    Json(req): Json<ImportConfigReq>,
) -> impl IntoResponse {
    match state.ssh_ops.assets.import_ssh_config(&req.config_text) {
        Ok(items) => Json(items).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn sync_local_ssh_config_handler(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    match state.ssh_ops.assets.sync_local_ssh_config() {
        Ok(res) => Json(res).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GenerateKeyReq {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    passphrase: Option<String>,
}

async fn list_local_keys_handler() -> impl IntoResponse {
    Json(list_local_ssh_keys().await)
}

async fn generate_local_key_handler(Json(req): Json<GenerateKeyReq>) -> impl IntoResponse {
    match generate_local_ssh_key(req.name.as_deref(), req.passphrase.as_deref()) {
        Ok(info) => (StatusCode::CREATED, Json(info)).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn delete_host(
    State(state): State<RuntimeAppState>,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    state.ssh_ops.pool.disconnect(&id).await;
    match state.ssh_ops.assets.delete(&id) {
        Ok(deleted) => Json(serde_json::json!({ "deleted": deleted })).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn connect_host(
    State(state): State<RuntimeAppState>,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    match state.ssh_ops.pool.connect(&id).await {
        Ok(host) => {
            state.ssh_ops.emit("ssh:host-status", serde_json::to_value(&host).unwrap_or_default());
            Json(host).into_response()
        }
        Err(e) => {
            if let Ok(Some(h)) = state.ssh_ops.assets.get(&id) {
                state.ssh_ops.emit("ssh:host-status", serde_json::to_value(&h).unwrap_or_default());
            }
            json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response()
        }
    }
}

async fn disconnect_host(
    State(state): State<RuntimeAppState>,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    state.ssh_ops.pool.disconnect(&id).await;
    if let Ok(Some(h)) = state.ssh_ops.assets.get(&id) {
        state.ssh_ops.emit("ssh:host-status", serde_json::to_value(&h).unwrap_or_default());
    }
    Json(serde_json::json!({ "disconnected": true }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PtyOpenReq {
    host_id: String,
    #[serde(default = "default_cols")]
    cols: u16,
    #[serde(default = "default_rows")]
    rows: u16,
    #[serde(default)]
    loopback: bool,
}
fn default_cols() -> u16 { 100 }
fn default_rows() -> u16 { 30 }

async fn pty_open_http(
    State(state): State<RuntimeAppState>,
    Json(req): Json<PtyOpenReq>,
) -> impl IntoResponse {
    if req.loopback || !state.ssh_ops.pool.is_connected(&req.host_id).await {
        let (meta, _) = state.ssh_ops.ptys.open_loopback_session(&req.host_id, req.cols, req.rows).await;
        return (StatusCode::OK, Json(meta)).into_response();
    }
    match state.ssh_ops.ptys.open_ssh_pty(&state.ssh_ops.pool, &req.host_id, req.cols, req.rows, "xterm-256color").await {
        Ok((meta, _)) => (StatusCode::OK, Json(meta)).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
    }
}

async fn pty_close_http(
    State(state): State<RuntimeAppState>,
    AxumPath(session_id): AxumPath<String>,
) -> impl IntoResponse {
    let closed = state.ssh_ops.ptys.close(&session_id).await;
    Json(serde_json::json!({ "closed": closed }))
}

#[derive(Debug, Deserialize, Default)]
pub(crate) struct PtyWsQuery {
    host_id: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    loopback: Option<bool>,
}

pub(crate) async fn pty_ws(
    State(state): State<RuntimeAppState>,
    ws: WebSocketUpgrade,
    AxumPath(session_id): AxumPath<String>,
    Query(q): Query<PtyWsQuery>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_pty_ws(state, socket, session_id, q))
}

async fn handle_pty_ws(
    state: RuntimeAppState,
    socket: WebSocket,
    _session_id: String,
    q: PtyWsQuery,
) {
    let host_id = q.host_id.unwrap_or_else(|| "local-preview".to_string());
    let cols = q.cols.unwrap_or(100).clamp(10, 500);
    let rows = q.rows.unwrap_or(30).clamp(4, 200);
    let use_loopback = q.loopback.unwrap_or(false) || !state.ssh_ops.pool.is_connected(&host_id).await;
    let (meta, mut rx) = if use_loopback {
        state.ssh_ops.ptys.open_loopback_session(&host_id, cols, rows).await
    } else {
        match state.ssh_ops.ptys.open_ssh_pty(&state.ssh_ops.pool, &host_id, cols, rows, "xterm-256color").await {
            Ok(pair) => pair,
            Err(_) => state.ssh_ops.ptys.open_loopback_session(&host_id, cols, rows).await,
        }
    };

    let host_name = state.ssh_ops.assets.get(&host_id).ok().flatten().map(|h| h.name).unwrap_or_else(|| host_id.clone());
    let recorder = AsyncRecordingSink::start(&state.ssh_ops.recordings_dir, &meta.session_id, &host_id, &host_name, meta.cols, meta.rows).ok();
    let send_recorder = recorder.clone();
    let detector = Arc::new(std::sync::Mutex::new(InteractiveCommandDetector::default()));
    let send_detector = Arc::clone(&detector);
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = tokio::sync::mpsc::channel::<Message>(128);
    let ptys = Arc::clone(&state.ssh_ops.ptys);
    let sid = meta.session_id.clone();

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if ws_tx.send(msg).await.is_err() {
                break;
            }
        }
    });

    let batch_out_tx = out_tx.clone();
    let send_task = tokio::spawn(async move {
        while let Some(batch) = rx.recv().await {
            if let Ok(bytes) = B64.decode(batch.data_base64.as_bytes()) {
                if let Some(ref rec) = send_recorder {
                    rec.try_record_data(&batch.stream, bytes.clone());
                }
                let text_chunk = String::from_utf8_lossy(&bytes);
                if let Ok(mut det) = send_detector.lock() {
                    det.observe_output(&text_chunk);
                }
            }
            if let Ok(text) = serde_json::to_string(&batch) {
                if batch_out_tx.send(Message::Text(text.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    while let Some(Ok(msg)) = ws_rx.next().await {
        match msg {
            Message::Text(txt) => {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) {
                    match val.get("type").and_then(serde_json::Value::as_str) {
                        Some("ping") => {
                            let _ = out_tx.try_send(Message::Text(r#"{"type":"pong"}"#.into()));
                        }
                        Some("resize") => {
                            let c = (val.get("cols").and_then(serde_json::Value::as_u64).unwrap_or(100) as u16).clamp(10, 500);
                            let r = (val.get("rows").and_then(serde_json::Value::as_u64).unwrap_or(30) as u16).clamp(4, 200);
                            let _ = ptys.resize(&sid, c, r).await;
                            if let Some(ref rec) = recorder {
                                rec.try_record_resize(c, r);
                            }
                        }
                        Some("input") => {
                            if let Some(b64) = val.get("dataBase64").and_then(serde_json::Value::as_str) {
                                if let Ok(bytes) = B64.decode(b64.as_bytes()) {
                                    let detected_cmds = {
                                        let text_in = String::from_utf8_lossy(&bytes);
                                        detector
                                            .lock()
                                            .map(|mut det| det.feed_input(&text_in))
                                            .unwrap_or_default()
                                    };
                                    for cmd in detected_cmds {
                                        let report = CommandRiskGuard::new(false).analyze(&cmd);
                                        let now = Utc::now().timestamp_millis();
                                        state.ssh_ops.record_audit(CommandAuditEntry {
                                            id: String::new(),
                                            session_id: sid.clone(),
                                            host_id: host_id.clone(),
                                            host_name: host_name.clone(),
                                            actor: "pty".into(),
                                            command: cmd,
                                            risk_level: report.risk_level.as_str().to_string(),
                                            review_id: None,
                                            review_decision: None,
                                            exit_code: None,
                                            duration_ms: 0,
                                            stdout_preview: String::new(),
                                            started_at_ms: now,
                                            finished_at_ms: Some(now),
                                        });
                                    }
                                    let _ = ptys.write(&sid, bytes).await;
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    let _ = ptys.close(&sid).await;
    drop(out_tx);
    send_task.abort();
    writer_task.abort();
    if let Some(rec) = recorder {
        let _ = tokio::task::spawn_blocking(move || {
            rec.finalize_wait(std::time::Duration::from_secs(2));
        })
        .await;
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpPathReq { host_id: String, path: String }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpWriteReq {
    host_id: String,
    path: String,
    content: String,
    #[serde(default)]
    normalize_lf: Option<bool>,
    #[serde(default)]
    executable: bool,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpRemoveReq { host_id: String, path: String, #[serde(default)] is_dir: bool }

async fn sftp_list_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpPathReq>) -> impl IntoResponse {
    match sftp_list_dir(&s.ssh_ops.pool, &req.host_id, &req.path).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn sftp_read_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpPathReq>) -> impl IntoResponse {
    match sftp_read_text(&s.ssh_ops.pool, &req.host_id, &req.path).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn sftp_write_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpWriteReq>) -> impl IntoResponse {
    match sftp_write_text_with_mode(
        &s.ssh_ops.pool,
        &req.host_id,
        &req.path,
        &req.content,
        req.normalize_lf.unwrap_or(true),
        req.executable,
    )
    .await
    {
        Ok(bytes) => Json(serde_json::json!({ "bytesWritten": bytes })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn sftp_mkdir_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpPathReq>) -> impl IntoResponse {
    match sftp_mkdir(&s.ssh_ops.pool, &req.host_id, &req.path).await {
        Ok(path) => Json(serde_json::json!({ "path": path })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoveHostKeyReq { hostname: String, port: u16 }

async fn list_host_keys_handler(State(s): State<RuntimeAppState>) -> impl IntoResponse {
    match s.ssh_ops.pool.host_keys().list() {
        Ok(items) => Json(items).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn remove_host_key_handler(
    State(s): State<RuntimeAppState>,
    Json(req): Json<RemoveHostKeyReq>,
) -> impl IntoResponse {
    match s.ssh_ops.pool.host_keys().remove(&req.hostname, req.port) {
        Ok(removed) => Json(serde_json::json!({ "removed": removed })).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn sftp_remove_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpRemoveReq>) -> impl IntoResponse {
    match sftp_remove(&s.ssh_ops.pool, &req.host_id, &req.path, req.is_dir).await {
        Ok(()) => Json(serde_json::json!({ "removed": true })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpRenameReq { host_id: String, old_path: String, new_path: String }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpUploadReq { host_id: String, path: String, data_base64: String }

async fn sftp_rename_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpRenameReq>) -> impl IntoResponse {
    match sftp_rename(&s.ssh_ops.pool, &req.host_id, &req.old_path, &req.new_path).await {
        Ok(()) => Json(serde_json::json!({ "renamed": true })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn sftp_upload_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpUploadReq>) -> impl IntoResponse {
    let bytes = match B64.decode(req.data_base64.as_bytes()) {
        Ok(b) => b,
        Err(e) => return json_err(StatusCode::BAD_REQUEST, format!("invalid base64: {e}")).into_response(),
    };
    match sftp_write_bytes(&s.ssh_ops.pool, &req.host_id, &req.path, &bytes).await {
        Ok(n) => Json(serde_json::json!({ "bytesWritten": n })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn sftp_download_handler(State(s): State<RuntimeAppState>, Json(req): Json<SftpPathReq>) -> impl IntoResponse {
    match sftp_read_bytes(&s.ssh_ops.pool, &req.host_id, &req.path).await {
        Ok(bytes) => Json(serde_json::json!({
            "path": req.path,
            "sizeBytes": bytes.len(),
            "dataBase64": B64.encode(&bytes),
        }))
        .into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LocalFsListReq {
    #[serde(default)]
    path: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalFsMkdirReq {
    parent_dir: String,
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpUploadLocalReq {
    host_id: String,
    local_path: String,
    remote_dir: String,
    #[serde(default)]
    remote_name: Option<String>,
    #[serde(default)]
    transfer_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SftpDownloadLocalReq {
    host_id: String,
    remote_path: String,
    local_dir: String,
    #[serde(default)]
    transfer_id: Option<String>,
}

async fn local_fs_list_handler(Json(req): Json<LocalFsListReq>) -> impl IntoResponse {
    match tokio::task::spawn_blocking(move || list_local_dir(req.path.as_deref())).await {
        Ok(Ok(listing)) => Json(listing).into_response(),
        Ok(Err(e)) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn local_fs_mkdir_handler(Json(req): Json<LocalFsMkdirReq>) -> impl IntoResponse {
    match tokio::task::spawn_blocking(move || create_local_dir(&req.parent_dir, &req.name)).await {
        Ok(Ok(path)) => Json(serde_json::json!({ "path": path })).into_response(),
        Ok(Err(e)) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn sftp_upload_local_handler(
    State(s): State<RuntimeAppState>,
    Json(req): Json<SftpUploadLocalReq>,
) -> impl IntoResponse {
    let tid = req
        .transfer_id
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("up_{}", uuid::Uuid::new_v4().simple()));
    let tx_ops = s.ssh_ops.events_tx.clone();
    let res = sftp_upload_local_file(
        &s.ssh_ops.pool,
        &req.host_id,
        Path::new(&req.local_path),
        &req.remote_dir,
        req.remote_name.as_deref(),
        &tid,
        move |ev| {
            let _ = tx_ops.send(SshRuntimeEvent {
                event: "ssh:sftp-progress".to_string(),
                payload: serde_json::to_value(&ev).unwrap_or_default(),
                timestamp_ms: Utc::now().timestamp_millis(),
            });
        },
    )
    .await;
    match res {
        Ok(result) => {
            let now = Utc::now().timestamp_millis();
            let host_name = s
                .ssh_ops
                .assets
                .get(&req.host_id)
                .ok()
                .flatten()
                .map(|h| h.name)
                .unwrap_or_else(|| req.host_id.clone());
            s.ssh_ops.record_audit(CommandAuditEntry {
                id: String::new(),
                session_id: "sftp".into(),
                host_id: req.host_id,
                host_name,
                actor: "operator".into(),
                command: format!("sftp_upload {} -> {}", result.local_path, result.remote_path),
                risk_level: "safe".into(),
                review_id: None,
                review_decision: None,
                exit_code: Some(0),
                duration_ms: 0,
                stdout_preview: format!("{} bytes sha256={}", result.bytes, result.sha256),
                started_at_ms: now,
                finished_at_ms: Some(now),
            });
            Json(result).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn sftp_download_local_handler(
    State(s): State<RuntimeAppState>,
    Json(req): Json<SftpDownloadLocalReq>,
) -> impl IntoResponse {
    let tid = req
        .transfer_id
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("dl_{}", uuid::Uuid::new_v4().simple()));
    let tx_ops = s.ssh_ops.events_tx.clone();
    let res = sftp_download_to_local_dir(
        &s.ssh_ops.pool,
        &req.host_id,
        &req.remote_path,
        Path::new(&req.local_dir),
        &tid,
        move |ev| {
            let _ = tx_ops.send(SshRuntimeEvent {
                event: "ssh:sftp-progress".to_string(),
                payload: serde_json::to_value(&ev).unwrap_or_default(),
                timestamp_ms: Utc::now().timestamp_millis(),
            });
        },
    )
    .await;
    match res {
        Ok(result) => {
            let now = Utc::now().timestamp_millis();
            let host_name = s
                .ssh_ops
                .assets
                .get(&req.host_id)
                .ok()
                .flatten()
                .map(|h| h.name)
                .unwrap_or_else(|| req.host_id.clone());
            s.ssh_ops.record_audit(CommandAuditEntry {
                id: String::new(),
                session_id: "sftp".into(),
                host_id: req.host_id,
                host_name,
                actor: "operator".into(),
                command: format!("sftp_download {} -> {}", result.remote_path, result.local_path),
                risk_level: "safe".into(),
                review_id: None,
                review_decision: None,
                exit_code: Some(0),
                duration_ms: 0,
                stdout_preview: format!("{} bytes sha256={}", result.bytes, result.sha256),
                started_at_ms: now,
                finished_at_ms: Some(now),
            });
            Json(result).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScriptExecReq {
    host_id: String,
    script_content: String,
    #[serde(default)]
    interpreter: Option<String>,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    timeout_secs: Option<u64>,
    #[serde(default)]
    review_id: Option<String>,
}

async fn script_exec_handler(State(s): State<RuntimeAppState>, Json(req): Json<ScriptExecReq>) -> impl IntoResponse {
    if let Err(e) = s.ssh_ops.reviews.verify_execution_clearance(&req.script_content, req.review_id.as_deref()) {
        return json_err(StatusCode::FORBIDDEN, e.to_string()).into_response();
    }
    match push_and_exec_script(&s.ssh_ops.pool, &req.host_id, &req.script_content, req.interpreter.as_deref(), &req.args, req.timeout_secs.unwrap_or(60)).await {
        Ok(res) => {
            if let Some(ref rid) = req.review_id {
                let _ = s.ssh_ops.reviews.mark_executed(rid);
            }
            let now = Utc::now().timestamp_millis();
            let host_name = s.ssh_ops.assets.get(&req.host_id).ok().flatten().map(|h| h.name).unwrap_or_else(|| req.host_id.clone());
            s.ssh_ops.record_audit(CommandAuditEntry {
                id: String::new(),
                session_id: "script".into(),
                host_id: req.host_id,
                host_name,
                actor: "api".into(),
                command: req.script_content,
                risk_level: "reviewed".into(),
                review_id: req.review_id,
                review_decision: Some("executed".into()),
                exit_code: Some(res.exit_code),
                duration_ms: res.duration_ms,
                stdout_preview: res.stdout.clone(),
                started_at_ms: now.saturating_sub(res.duration_ms as i64),
                finished_at_ms: Some(now),
            });
            Json(res).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostOnlyReq { host_id: String }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServiceReq {
    host_id: String,
    service_name: String,
    action: ServiceAction,
    #[serde(default)]
    review_id: Option<String>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchExecReq {
    host_ids: Vec<String>,
    command: String,
    #[serde(default)]
    timeout_secs: Option<u64>,
    #[serde(default)]
    review_id: Option<String>,
}

async fn metrics_handler(State(s): State<RuntimeAppState>, Json(req): Json<HostOnlyReq>) -> impl IntoResponse {
    let exec = PoolCommandExecutor::new(Arc::clone(&s.ssh_ops.pool));
    match collect_host_metrics(&exec, &req.host_id).await {
        Ok(m) => Json(m).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
    }
}
async fn logs_handler(State(s): State<RuntimeAppState>, Json(req): Json<TailLogsRequest>) -> impl IntoResponse {
    let exec = PoolCommandExecutor::new(Arc::clone(&s.ssh_ops.pool));
    match tail_remote_logs(&exec, &req).await {
        Ok(text) => Json(serde_json::json!({ "logs": text })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn service_handler(State(s): State<RuntimeAppState>, Json(req): Json<ServiceReq>) -> impl IntoResponse {
    let clean_name = match validate_service_name(&req.service_name) {
        Ok(v) => v,
        Err(e) => return json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    };
    let canonical_cmd = format!("systemctl {} {clean_name}", req.action.as_str());
    if req.action != ServiceAction::Status {
        let Some(ref rid) = req.review_id.as_deref().map(str::trim).filter(|v| !v.is_empty()).map(ToString::to_string) else {
            return json_err(
                StatusCode::FORBIDDEN,
                format!("adversarial review required for mutating service action: {canonical_cmd}"),
            )
            .into_response();
        };
        if let Err(e) = s.ssh_ops.reviews.verify_execution_clearance(&canonical_cmd, Some(rid)) {
            return json_err(StatusCode::FORBIDDEN, e.to_string()).into_response();
        }
    }
    let exec = PoolCommandExecutor::new(Arc::clone(&s.ssh_ops.pool));
    match manage_remote_service(&exec, &req.host_id, &clean_name, req.action).await {
        Ok(out) => {
            if req.action != ServiceAction::Status {
                if let Some(ref rid) = req.review_id {
                    let _ = s.ssh_ops.reviews.mark_executed(rid);
                }
            }
            let now = Utc::now().timestamp_millis();
            let host_name = s
                .ssh_ops
                .assets
                .get(&req.host_id)
                .ok()
                .flatten()
                .map(|h| h.name)
                .unwrap_or_else(|| req.host_id.clone());
            s.ssh_ops.record_audit(CommandAuditEntry {
                id: String::new(),
                session_id: "service".into(),
                host_id: req.host_id,
                host_name,
                actor: "api".into(),
                command: canonical_cmd,
                risk_level: if req.action == ServiceAction::Status {
                    "safe".into()
                } else {
                    "reviewed".into()
                },
                review_id: req.review_id,
                review_decision: if req.action == ServiceAction::Status {
                    None
                } else {
                    Some("executed".into())
                },
                exit_code: Some(out.exit_code),
                duration_ms: out.duration_ms,
                stdout_preview: out.stdout.clone(),
                started_at_ms: now.saturating_sub(out.duration_ms as i64),
                finished_at_ms: Some(now),
            });
            Json(out).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn containers_handler(State(s): State<RuntimeAppState>, Json(req): Json<HostOnlyReq>) -> impl IntoResponse {
    let exec = PoolCommandExecutor::new(Arc::clone(&s.ssh_ops.pool));
    match probe_containers_and_deploy(&exec, &req.host_id).await {
        Ok(res) => Json(res).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
    }
}
async fn batch_exec_handler(State(s): State<RuntimeAppState>, Json(req): Json<BatchExecReq>) -> impl IntoResponse {
    if let Err(e) = s.ssh_ops.reviews.verify_execution_clearance(&req.command, req.review_id.as_deref()) {
        return json_err(StatusCode::FORBIDDEN, e.to_string()).into_response();
    }
    let started = Instant::now();
    let exec = Arc::new(PoolCommandExecutor::new(Arc::clone(&s.ssh_ops.pool)));
    let runner = BatchOpsRunner::new(exec, 6);
    let results = runner.run_command(&req.host_ids, &req.command, req.timeout_secs.unwrap_or(30), 32 * 1024).await;
    if let Some(ref rid) = req.review_id {
        let _ = s.ssh_ops.reviews.mark_executed(rid);
    }
    let elapsed = started.elapsed().as_millis() as u64;
    let now = Utc::now().timestamp_millis();
    for r in &results {
        let host_name = s.ssh_ops.assets.get(&r.host_id).ok().flatten().map(|h| h.name).unwrap_or_else(|| r.host_id.clone());
        s.ssh_ops.record_audit(CommandAuditEntry {
            id: String::new(),
            session_id: "batch".into(),
            host_id: r.host_id.clone(),
            host_name,
            actor: "api".into(),
            command: req.command.clone(),
            risk_level: "reviewed".into(),
            review_id: req.review_id.clone(),
            review_decision: Some("executed".into()),
            exit_code: Some(r.exit_code),
            duration_ms: elapsed,
            stdout_preview: r.stdout.clone(),
            started_at_ms: now.saturating_sub(elapsed as i64),
            finished_at_ms: Some(now),
        });
    }
    Json(results).into_response()
}

async fn list_reviews(State(s): State<RuntimeAppState>) -> impl IntoResponse {
    match s.ssh_ops.reviews.list() {
        Ok(items) => Json(items).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}
async fn propose_review(State(s): State<RuntimeAppState>, Json(req): Json<ProposalRequest>) -> impl IntoResponse {
    match s.ssh_ops.reviews.propose(req) {
        Ok(p) => {
            s.ssh_ops.emit("ssh:review-pending", serde_json::to_value(&p).unwrap_or_default());
            (StatusCode::CREATED, Json(p)).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}
async fn decide_review(
    State(s): State<RuntimeAppState>,
    AxumPath(id): AxumPath<String>,
    Json(decision): Json<ReviewDecision>,
) -> impl IntoResponse {
    match s.ssh_ops.reviews.decide(&id, decision) {
        Ok(p) => {
            s.ssh_ops.emit("ssh:review-resolved", serde_json::to_value(&p).unwrap_or_default());
            Json(p).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e.to_string()).into_response(),
    }
}

async fn query_audit(State(s): State<RuntimeAppState>, Query(f): Query<AuditQueryFilter>) -> impl IntoResponse {
    let Some(ref ledger) = s.ssh_ops.audit else {
        return Json(Vec::<CommandAuditEntry>::new()).into_response();
    };
    match ledger.query(&f) {
        Ok(rows) => Json(rows).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

#[derive(Debug, Deserialize, Default)]
struct AuditExportQuery {
    format: Option<String>,
    host_id: Option<String>,
    risk_level: Option<String>,
    search: Option<String>,
}

async fn export_audit(State(s): State<RuntimeAppState>, Query(q): Query<AuditExportQuery>) -> impl IntoResponse {
    let Some(ref ledger) = s.ssh_ops.audit else {
        return json_err(StatusCode::NOT_FOUND, "audit store unavailable").into_response();
    };
    let filter = AuditQueryFilter {
        host_id: q.host_id,
        risk_level: q.risk_level,
        search: q.search,
        since_ms: None,
        limit: Some(1000),
    };
    if q.format.as_deref() == Some("csv") {
        match ledger.export_csv(&filter) {
            Ok(csv) => (StatusCode::OK, [("content-type", "text/csv; charset=utf-8")], csv).into_response(),
            Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
        }
    } else {
        match ledger.export_json(&filter) {
            Ok(json) => (StatusCode::OK, [("content-type", "application/json")], json).into_response(),
            Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
        }
    }
}

async fn list_recordings_handler(State(s): State<RuntimeAppState>) -> impl IntoResponse {
    Json(list_recordings(&s.ssh_ops.recordings_dir))
}
async fn load_recording_handler(State(s): State<RuntimeAppState>, AxumPath(id): AxumPath<String>) -> impl IntoResponse {
    match load_recording(&s.ssh_ops.recordings_dir, &id) {
        Ok(pb) => Json(pb).into_response(),
        Err(e) => json_err(StatusCode::NOT_FOUND, e.to_string()).into_response(),
    }
}
async fn export_cast_handler(State(s): State<RuntimeAppState>, AxumPath(id): AxumPath<String>) -> impl IntoResponse {
    match load_recording(&s.ssh_ops.recordings_dir, &id).and_then(|pb| export_asciicast_v2(&pb)) {
        Ok(cast) => (StatusCode::OK, [("content-type", "application/x-asciicast")], cast).into_response(),
        Err(e) => json_err(StatusCode::NOT_FOUND, e.to_string()).into_response(),
    }
}
