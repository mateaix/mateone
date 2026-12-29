use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chrono::Utc;
use mateone_ops_platform::{detect_platform_profile, CompositeSecretStore, MemorySecretStore, PlatformProfile, SecretStore};
use mateone_ssh_agent_tools::{
    collect_host_metrics, manage_remote_service, probe_containers_and_deploy, tail_remote_logs,
    validate_service_name, AdversarialReviewEngine, BatchHostResult, BatchOpsRunner,
    CommandRiskGuard, DeploymentProbeResult, ExecOutput, HostMetrics, PoolCommandExecutor,
    ProposalRequest, ReviewDecision, ReviewProposal, ServiceAction, TailLogsRequest,
};
use mateone_ssh_audit::{
    export_asciicast_v2, list_recordings, load_recording, AsyncRecordingSink, AuditLedger,
    AuditQueryFilter, CommandAuditEntry, InteractiveCommandDetector, RecordingPlayback,
    SessionRecordingMeta,
};
use mateone_ssh_core::{
    create_local_dir, generate_local_ssh_key, list_local_dir, list_local_ssh_keys,
    push_and_exec_script, sftp_download_to_local_dir, sftp_list_dir, sftp_mkdir, sftp_read_bytes,
    sftp_read_text, sftp_remove, sftp_rename, sftp_upload_local_file, sftp_write_bytes,
    sftp_write_text_with_mode, HostAssetStore, HostKeyRecord, HostKeyStore, LocalFsListing,
    LocalSshKeyInfo, LocalSshKeysSnapshot, PtySessionManager, PtySessionMeta, PtyStreamBatch,
    RemoteFileContent, RemoteFileEntry, ScriptExecResult, SftpTransferResult, SshConfigSyncResult,
    SshConnectionPool, SshHostAsset, SshTestResult, UpsertHostRequest, DEFAULT_MICRO_BATCH_MS,
};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, State};

pub struct SshDesktopState {
    pub assets: Arc<HostAssetStore>,
    pub pool: Arc<SshConnectionPool>,
    pub ptys: Arc<PtySessionManager>,
    pub audit: Option<Arc<AuditLedger>>,
    pub reviews: Arc<AdversarialReviewEngine>,
    pub recordings_dir: PathBuf,
    pub pty_detectors: Arc<Mutex<HashMap<String, (String, InteractiveCommandDetector)>>>,
}

impl SshDesktopState {
    pub fn open_default() -> Self {
        let base_dir = std::env::var_os("MATEONE_DATA_DIR")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("HOME")
                    .or_else(|| std::env::var_os("USERPROFILE"))
                    .map(|h| PathBuf::from(h).join(".mateone"))
            })
            .unwrap_or_else(|| std::env::temp_dir().join("mateone"));
        let ssh_dir = base_dir.join("ssh");
        let _ = std::fs::create_dir_all(&ssh_dir);

        let secrets: Arc<dyn SecretStore> = match CompositeSecretStore::open_default(&ssh_dir) {
            Ok(s) => Arc::new(s),
            Err(_) => Arc::new(MemorySecretStore::new()),
        };
        let assets = Arc::new(HostAssetStore::open_at(ssh_dir.join("hosts.json"), secrets));
        let host_keys = Arc::new(HostKeyStore::open_at(ssh_dir.join("known-hosts.json")));
        let pool = Arc::new(SshConnectionPool::new(Arc::clone(&assets), host_keys));
        let ptys = Arc::new(PtySessionManager::new(DEFAULT_MICRO_BATCH_MS));
        let audit = AuditLedger::open_at(ssh_dir.join("audit.db")).ok().map(Arc::new);
        let reviews = Arc::new(AdversarialReviewEngine::open_at(
            ssh_dir.join("reviews.json"),
            false,
        ));
        let recordings_dir = ssh_dir.join("recordings");
        let _ = std::fs::create_dir_all(&recordings_dir);

        Self {
            assets,
            pool,
            ptys,
            audit,
            reviews,
            recordings_dir,
            pty_detectors: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn record_audit_best_effort(
        &self,
        session_id: &str,
        host_id: &str,
        command: &str,
        risk_level: &str,
        review_id: Option<&str>,
        review_decision: Option<&str>,
        exit_code: Option<i32>,
        duration_ms: u64,
        stdout_preview: &str,
    ) {
        let Some(ref ledger) = self.audit else {
            return;
        };
        let host_name = self
            .assets
            .get(host_id)
            .ok()
            .flatten()
            .map(|h| h.name)
            .unwrap_or_else(|| host_id.to_string());
        let now = Utc::now().timestamp_millis();
        let _ = ledger.record(CommandAuditEntry {
            id: String::new(),
            session_id: session_id.to_string(),
            host_id: host_id.to_string(),
            host_name,
            actor: "desktop".to_string(),
            command: command.to_string(),
            risk_level: risk_level.to_string(),
            review_id: review_id.map(ToString::to_string),
            review_decision: review_decision.map(ToString::to_string),
            exit_code,
            duration_ms,
            stdout_preview: stdout_preview.to_string(),
            started_at_ms: now.saturating_sub(duration_ms as i64),
            finished_at_ms: Some(now),
        });
    }
}

#[tauri::command]
pub fn ssh_platform_profile() -> PlatformProfile {
    detect_platform_profile()
}

#[tauri::command]
pub fn ssh_list_hosts(state: State<'_, SshDesktopState>) -> Result<Vec<SshHostAsset>, String> {
    state.assets.list().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_upsert_host(
    state: State<'_, SshDesktopState>,
    req: UpsertHostRequest,
) -> Result<SshHostAsset, String> {
    state.assets.upsert(req).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_delete_host(
    state: State<'_, SshDesktopState>,
    host_id: String,
) -> Result<bool, String> {
    state.pool.disconnect(&host_id).await;
    state.assets.delete(&host_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_import_ssh_config(
    state: State<'_, SshDesktopState>,
    config_text: String,
) -> Result<Vec<SshHostAsset>, String> {
    state
        .assets
        .import_ssh_config(&config_text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_sync_local_config(
    state: State<'_, SshDesktopState>,
) -> Result<SshConfigSyncResult, String> {
    state
        .assets
        .sync_local_ssh_config()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_list_local_keys() -> Result<LocalSshKeysSnapshot, String> {
    Ok(list_local_ssh_keys().await)
}

#[tauri::command]
pub fn ssh_generate_local_key(
    name: Option<String>,
    passphrase: Option<String>,
) -> Result<LocalSshKeyInfo, String> {
    generate_local_ssh_key(name.as_deref(), passphrase.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_test_draft_host(
    state: State<'_, SshDesktopState>,
    req: UpsertHostRequest,
) -> Result<SshTestResult, String> {
    state.pool.test_draft(&req).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_connect_host(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    host_id: String,
) -> Result<SshHostAsset, String> {
    let res = state.pool.connect(&host_id).await;
    match res {
        Ok(host) => {
            let _ = app.emit("ssh:host-status", &host);
            Ok(host)
        }
        Err(err) => {
            if let Ok(Some(h)) = state.assets.get(&host_id) {
                let _ = app.emit("ssh:host-status", &h);
            }
            Err(err.to_string())
        }
    }
}

#[tauri::command]
pub async fn ssh_disconnect_host(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    host_id: String,
) -> Result<(), String> {
    state.pool.disconnect(&host_id).await;
    if let Ok(Some(h)) = state.assets.get(&host_id) {
        let _ = app.emit("ssh:host-status", &h);
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_pty_open(
    state: State<'_, SshDesktopState>,
    host_id: String,
    cols: u16,
    rows: u16,
    term_type: Option<String>,
    loopback: Option<bool>,
    on_event: Channel<PtyStreamBatch>,
) -> Result<PtySessionMeta, String> {
    let cols = cols.clamp(10, 500);
    let rows = rows.clamp(4, 200);
    let term = term_type.as_deref().unwrap_or("xterm-256color");
    let (meta, mut rx) = if loopback.unwrap_or(false) {
        state.ptys.open_loopback_session(&host_id, cols, rows).await
    } else {
        state
            .ptys
            .open_ssh_pty(&state.pool, &host_id, cols, rows, term)
            .await
            .map_err(|e| e.to_string())?
    };

    let host_name = state
        .assets
        .get(&host_id)
        .ok()
        .flatten()
        .map(|h| h.name)
        .unwrap_or_else(|| host_id.clone());
    let recorder = AsyncRecordingSink::start(
        &state.recordings_dir,
        &meta.session_id,
        &host_id,
        &host_name,
        meta.cols,
        meta.rows,
    )
    .ok();

    let detectors_ref = Arc::clone(&state.pty_detectors);
    let sid_key = meta.session_id.clone();
    if let Ok(mut map) = detectors_ref.lock() {
        map.insert(sid_key.clone(), (host_id.clone(), InteractiveCommandDetector::default()));
    }

    tokio::spawn(async move {
        while let Some(batch) = rx.recv().await {
            if let Ok(bytes) = B64.decode(batch.data_base64.as_bytes()) {
                if let Some(ref rec) = recorder {
                    rec.try_record_data(&batch.stream, bytes.clone());
                }
                let text_chunk = String::from_utf8_lossy(&bytes);
                if let Ok(mut map) = detectors_ref.lock() {
                    if let Some((_, det)) = map.get_mut(&sid_key) {
                        det.observe_output(&text_chunk);
                    }
                }
            }
            if on_event.send(batch).is_err() {
                break;
            }
        }
        if let Ok(mut map) = detectors_ref.lock() {
            map.remove(&sid_key);
        }
        if let Some(rec) = recorder {
            let _ = tokio::task::spawn_blocking(move || {
                rec.finalize_wait(std::time::Duration::from_secs(2));
            })
            .await;
        }
    });

    Ok(meta)
}

#[tauri::command]
pub async fn ssh_pty_write(
    state: State<'_, SshDesktopState>,
    session_id: String,
    data_base64: String,
) -> Result<(), String> {
    let bytes = B64
        .decode(data_base64.as_bytes())
        .map_err(|e| format!("invalid base64: {e}"))?;
    let detected = {
        let text_in = String::from_utf8_lossy(&bytes);
        state
            .pty_detectors
            .lock()
            .ok()
            .and_then(|mut map| {
                map.get_mut(&session_id)
                    .map(|(hid, det)| (hid.clone(), det.feed_input(&text_in)))
            })
    };
    if let Some((hid, cmds)) = detected {
        for cmd in cmds {
            let report = CommandRiskGuard::new(false).analyze(&cmd);
            state.record_audit_best_effort(
                &session_id,
                &hid,
                &cmd,
                report.risk_level.as_str(),
                None,
                None,
                None,
                0,
                "",
            );
        }
    }
    state
        .ptys
        .write(&session_id, bytes)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_pty_resize(
    state: State<'_, SshDesktopState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state
        .ptys
        .resize(&session_id, cols.clamp(10, 500), rows.clamp(4, 200))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_pty_close(
    state: State<'_, SshDesktopState>,
    session_id: String,
) -> Result<bool, String> {
    if let Ok(mut map) = state.pty_detectors.lock() {
        map.remove(&session_id);
    }
    Ok(state.ptys.close(&session_id).await)
}

#[tauri::command]
pub async fn ssh_sftp_list(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
) -> Result<Vec<RemoteFileEntry>, String> {
    sftp_list_dir(&state.pool, &host_id, &path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_read(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
) -> Result<RemoteFileContent, String> {
    sftp_read_text(&state.pool, &host_id, &path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_write(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
    content: String,
    normalize_lf: Option<bool>,
    executable: Option<bool>,
) -> Result<u64, String> {
    sftp_write_text_with_mode(
        &state.pool,
        &host_id,
        &path,
        &content,
        normalize_lf.unwrap_or(true),
        executable.unwrap_or(false),
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_local_fs_list(path: Option<String>) -> Result<LocalFsListing, String> {
    tokio::task::spawn_blocking(move || list_local_dir(path.as_deref()))
        .await
        .map_err(|e| format!("list local dir task failed: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_local_fs_mkdir(parent_dir: String, name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || create_local_dir(&parent_dir, &name))
        .await
        .map_err(|e| format!("create local dir task failed: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_upload_local(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    host_id: String,
    local_path: String,
    remote_dir: String,
    remote_name: Option<String>,
    transfer_id: Option<String>,
) -> Result<SftpTransferResult, String> {
    let tid = transfer_id
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("up_{}", Utc::now().timestamp_micros()));
    let app_clone = app.clone();
    let res = sftp_upload_local_file(
        &state.pool,
        &host_id,
        std::path::Path::new(&local_path),
        &remote_dir,
        remote_name.as_deref(),
        &tid,
        move |ev| {
            let _ = app_clone.emit("ssh:sftp-progress", &ev);
        },
    )
    .await
    .map_err(|e| e.to_string())?;
    state.record_audit_best_effort(
        "sftp",
        &host_id,
        &format!("sftp_upload {} -> {}", res.local_path, res.remote_path),
        "safe",
        None,
        None,
        Some(0),
        0,
        &format!("{} bytes sha256={}", res.bytes, res.sha256),
    );
    Ok(res)
}

#[tauri::command]
pub async fn ssh_sftp_download_local(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    host_id: String,
    remote_path: String,
    local_dir: String,
    transfer_id: Option<String>,
) -> Result<SftpTransferResult, String> {
    let tid = transfer_id
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("dl_{}", Utc::now().timestamp_micros()));
    let app_clone = app.clone();
    let res = sftp_download_to_local_dir(
        &state.pool,
        &host_id,
        &remote_path,
        std::path::Path::new(&local_dir),
        &tid,
        move |ev| {
            let _ = app_clone.emit("ssh:sftp-progress", &ev);
        },
    )
    .await
    .map_err(|e| e.to_string())?;
    state.record_audit_best_effort(
        "sftp",
        &host_id,
        &format!("sftp_download {} -> {}", res.remote_path, res.local_path),
        "safe",
        None,
        None,
        Some(0),
        0,
        &format!("{} bytes sha256={}", res.bytes, res.sha256),
    );
    Ok(res)
}

#[tauri::command]
pub async fn ssh_sftp_mkdir(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
) -> Result<String, String> {
    sftp_mkdir(&state.pool, &host_id, &path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_list_host_keys(state: State<'_, SshDesktopState>) -> Result<Vec<HostKeyRecord>, String> {
    state.pool.host_keys().list().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_remove_host_key(
    state: State<'_, SshDesktopState>,
    hostname: String,
    port: u16,
) -> Result<bool, String> {
    state
        .pool
        .host_keys()
        .remove(&hostname, port)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_rename(
    state: State<'_, SshDesktopState>,
    host_id: String,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    sftp_rename(&state.pool, &host_id, &old_path, &new_path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_upload(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
    data_base64: String,
) -> Result<u64, String> {
    let bytes = B64
        .decode(data_base64.as_bytes())
        .map_err(|e| format!("invalid base64: {e}"))?;
    sftp_write_bytes(&state.pool, &host_id, &path, &bytes)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_sftp_download(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
) -> Result<String, String> {
    let bytes = sftp_read_bytes(&state.pool, &host_id, &path)
        .await
        .map_err(|e| e.to_string())?;
    Ok(B64.encode(&bytes))
}

#[tauri::command]
pub async fn ssh_sftp_remove(
    state: State<'_, SshDesktopState>,
    host_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    sftp_remove(&state.pool, &host_id, &path, is_dir)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_push_exec_script(
    state: State<'_, SshDesktopState>,
    host_id: String,
    script_content: String,
    interpreter: Option<String>,
    args: Option<Vec<String>>,
    timeout_secs: Option<u64>,
    review_id: Option<String>,
) -> Result<ScriptExecResult, String> {
    state
        .reviews
        .verify_execution_clearance(&script_content, review_id.as_deref())
        .map_err(|e| e.to_string())?;
    let res = push_and_exec_script(
        &state.pool,
        &host_id,
        &script_content,
        interpreter.as_deref(),
        args.as_deref().unwrap_or(&[]),
        timeout_secs.unwrap_or(60),
    )
    .await
    .map_err(|e| e.to_string())?;
    if let Some(ref rid) = review_id {
        let _ = state.reviews.mark_executed(rid);
    }
    state.record_audit_best_effort(
        "script",
        &host_id,
        &script_content,
        "reviewed",
        review_id.as_deref(),
        Some("executed"),
        Some(res.exit_code),
        res.duration_ms,
        &res.stdout,
    );
    Ok(res)
}

#[tauri::command]
pub async fn ssh_collect_metrics(
    state: State<'_, SshDesktopState>,
    host_id: String,
) -> Result<HostMetrics, String> {
    let exec = PoolCommandExecutor::new(Arc::clone(&state.pool));
    collect_host_metrics(&exec, &host_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_tail_logs(
    state: State<'_, SshDesktopState>,
    req: TailLogsRequest,
) -> Result<String, String> {
    let exec = PoolCommandExecutor::new(Arc::clone(&state.pool));
    tail_remote_logs(&exec, &req)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_manage_service(
    state: State<'_, SshDesktopState>,
    host_id: String,
    service_name: String,
    action: ServiceAction,
    review_id: Option<String>,
) -> Result<ExecOutput, String> {
    let clean_name = validate_service_name(&service_name).map_err(|e| e.to_string())?;
    let canonical_cmd = format!("systemctl {} {clean_name}", action.as_str());
    if action != ServiceAction::Status {
        let rid = review_id
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| {
                format!("adversarial review required for mutating service action: {canonical_cmd}")
            })?;
        state
            .reviews
            .verify_execution_clearance(&canonical_cmd, Some(rid))
            .map_err(|e| e.to_string())?;
    }
    let exec = PoolCommandExecutor::new(Arc::clone(&state.pool));
    let res = manage_remote_service(&exec, &host_id, &clean_name, action)
        .await
        .map_err(|e| e.to_string())?;
    if action != ServiceAction::Status {
        if let Some(ref rid) = review_id {
            let _ = state.reviews.mark_executed(rid);
        }
    }
    state.record_audit_best_effort(
        "service",
        &host_id,
        &canonical_cmd,
        if action == ServiceAction::Status { "safe" } else { "reviewed" },
        review_id.as_deref(),
        if action == ServiceAction::Status { None } else { Some("executed") },
        Some(res.exit_code),
        res.duration_ms,
        &res.stdout,
    );
    Ok(res)
}

#[tauri::command]
pub async fn ssh_probe_containers(
    state: State<'_, SshDesktopState>,
    host_id: String,
) -> Result<DeploymentProbeResult, String> {
    let exec = PoolCommandExecutor::new(Arc::clone(&state.pool));
    probe_containers_and_deploy(&exec, &host_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ssh_batch_exec(
    state: State<'_, SshDesktopState>,
    host_ids: Vec<String>,
    command: String,
    timeout_secs: Option<u64>,
    review_id: Option<String>,
) -> Result<Vec<BatchHostResult>, String> {
    state
        .reviews
        .verify_execution_clearance(&command, review_id.as_deref())
        .map_err(|e| e.to_string())?;
    let started = Instant::now();
    let exec = Arc::new(PoolCommandExecutor::new(Arc::clone(&state.pool)));
    let runner = BatchOpsRunner::new(exec, 6);
    let results = runner
        .run_command(&host_ids, &command, timeout_secs.unwrap_or(30), 32 * 1024)
        .await;
    if let Some(ref rid) = review_id {
        let _ = state.reviews.mark_executed(rid);
    }
    let elapsed = started.elapsed().as_millis() as u64;
    for r in &results {
        state.record_audit_best_effort(
            "batch",
            &r.host_id,
            &command,
            "reviewed",
            review_id.as_deref(),
            Some("executed"),
            Some(r.exit_code),
            elapsed,
            &r.stdout,
        );
    }
    Ok(results)
}

#[tauri::command]
pub fn ssh_review_propose(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    req: ProposalRequest,
) -> Result<ReviewProposal, String> {
    let proposal = state.reviews.propose(req).map_err(|e| e.to_string())?;
    let _ = app.emit("ssh:review-pending", &proposal);
    Ok(proposal)
}

#[tauri::command]
pub fn ssh_review_list(state: State<'_, SshDesktopState>) -> Result<Vec<ReviewProposal>, String> {
    state.reviews.list().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_review_decide(
    app: AppHandle,
    state: State<'_, SshDesktopState>,
    review_id: String,
    decision: ReviewDecision,
) -> Result<ReviewProposal, String> {
    let updated = state
        .reviews
        .decide(&review_id, decision)
        .map_err(|e| e.to_string())?;
    let _ = app.emit("ssh:review-resolved", &updated);
    Ok(updated)
}

#[tauri::command]
pub fn ssh_audit_query(
    state: State<'_, SshDesktopState>,
    filter: Option<AuditQueryFilter>,
) -> Result<Vec<CommandAuditEntry>, String> {
    let Some(ref ledger) = state.audit else {
        return Ok(Vec::new());
    };
    ledger
        .query(&filter.unwrap_or_default())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_recordings_list(state: State<'_, SshDesktopState>) -> Vec<SessionRecordingMeta> {
    list_recordings(&state.recordings_dir)
}

#[tauri::command]
pub fn ssh_recording_load(
    state: State<'_, SshDesktopState>,
    recording_id: String,
) -> Result<RecordingPlayback, String> {
    load_recording(&state.recordings_dir, &recording_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ssh_recording_export_cast(
    state: State<'_, SshDesktopState>,
    recording_id: String,
) -> Result<String, String> {
    let pb = load_recording(&state.recordings_dir, &recording_id).map_err(|e| e.to_string())?;
    export_asciicast_v2(&pb).map_err(|e| e.to_string())
}
