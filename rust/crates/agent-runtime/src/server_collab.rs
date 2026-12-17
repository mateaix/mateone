use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::collab_hub::{BotGroupGovernance, CollabSettings};
use crate::local_store::{AppendLocalMessageReq, CreateLocalSessionReq};
use crate::server::RuntimeAppState;

pub fn collab_routes() -> Router<RuntimeAppState> {
    Router::new()
        // P0 Per-companion isolated memory & SOUL.md folder
        .route(
            "/v1/companions/{id}/memories",
            get(list_companion_memories).post(upsert_companion_memory),
        )
        .route(
            "/v1/companions/{id}/memories/{mid}",
            delete(delete_companion_memory),
        )
        .route("/v1/companions/{id}/folder/sync", post(sync_companion_folder))
        // P1 Companion At-a-Glance
        .route("/v1/companions/{id}/glance", get(get_companion_glance).put(update_companion_glance))
        .route("/v1/companions/{id}/todos", post(add_companion_todo))
        .route("/v1/companions/{id}/todos/scan", post(scan_companion_todos))
        .route(
            "/v1/companions/{id}/todos/{tid}",
            post(toggle_companion_todo).delete(delete_companion_todo),
        )
        .route("/v1/companions/{id}/outputs", post(add_companion_output))
        // P2 Companion dedicated IM bindings
        .route(
            "/v1/companions/{id}/im-bindings",
            get(list_companion_im).post(upsert_companion_im),
        )
        .route(
            "/v1/companions/{id}/im-bindings/{bid}",
            delete(delete_companion_im),
        )
        .route(
            "/v1/companions/{id}/im-bindings/{bid}/reset",
            post(reset_companion_im),
        )
        // P0/P1 Session Sub-Threads & Side-Chat Promotion
        .route(
            "/v1/sessions/{id}/threads",
            get(list_session_threads).post(create_session_thread),
        )
        .route(
            "/v1/sessions/{id}/threads/{tid}/messages",
            post(append_thread_message),
        )
        .route(
            "/v1/sessions/{id}/threads/{tid}/promote",
            post(promote_thread_to_session),
        )
        // P1/P2 In-Session Collaboration Policy, Hosts, Worker Chat, Subagent Transcript & Rewind Fence
        .route(
            "/v1/collab/settings",
            get(get_collab_settings).put(update_collab_settings),
        )
        .route("/v1/collab/hosts", get(list_collab_hosts).post(upsert_collab_host))
        .route("/v1/collab/hosts/{hid}", delete(delete_collab_host))
        .route("/v1/collab/sessions/{id}", get(get_session_collab))
        .route("/v1/collab/sessions/{id}/team", put(set_session_collab_team))
        .route("/v1/collab/sessions/{id}/worker-chat", post(append_worker_chat))
        .route(
            "/v1/collab/sessions/{id}/transcripts",
            post(record_subagent_transcript),
        )
        .route(
            "/v1/collab/sessions/{id}/rewind-fence",
            post(trip_rewind_fence),
        )
        // P1 Group Governance
        .route(
            "/v1/bot-groups/{id}/governance",
            get(get_group_governance).put(update_group_governance),
        )
        .route(
            "/v1/bot-groups/{id}/governance/turn",
            post(record_group_turn),
        )
        .route(
            "/v1/bot-groups/{id}/governance/continue",
            post(continue_group_round),
        )
        // P2 Zero-Leak Input Handoff
        .route("/v1/input-handoff", get(list_input_handoffs).post(create_input_handoff))
        .route("/v1/input-handoff/{id}/submit", post(submit_input_handoff))
        .route("/v1/input-handoff/{id}/cancel", post(cancel_input_handoff))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MemoryQuery {
    category: Option<String>,
    q: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertMemoryReq {
    id: Option<String>,
    category: String,
    content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncFolderReq {
    bot_name: String,
    role_prompt: Option<String>,
    system_instructions: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateGlanceReq {
    host_device_label: Option<String>,
    daily_todo_check_enabled: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddTodoReq {
    title: String,
    due_at: Option<String>,
    source: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleTodoReq {
    done: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanTodosReq {
    hints: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddOutputReq {
    title: String,
    path_or_url: String,
    kind: Option<String>,
    session_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertCompanionImReq {
    platform: String,
    bot_name: String,
    owner_id: String,
    owner_only_dm: Option<bool>,
    group_reply_policy: Option<String>,
    credential: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateThreadReq {
    root_message_id: String,
    title: Option<String>,
    seed_text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppendThreadMsgReq {
    role: Option<String>,
    sender_name: Option<String>,
    content_text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddHostReq {
    label: String,
    kind: String,
    address: String,
    workspace_root: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetSessionTeamReq {
    team_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerChatReq {
    worker_id: String,
    sender: String,
    content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordTranscriptReq {
    worker_id: String,
    worker_name: String,
    title: String,
    content: String,
    tool_summary: Option<String>,
    observed_epoch: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RewindFenceReq {
    before_seq: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordGroupTurnReq {
    is_new_pass: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateInputHandoffReq {
    session_id: Option<String>,
    bot_id: Option<String>,
    kind: String,
    target_label: String,
    prompt: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubmitInputHandoffReq {
    secret: String,
}

async fn list_companion_memories(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Query(q): Query<MemoryQuery>,
) -> impl IntoResponse {
    Json(
        state
            .collab_hub
            .list_companion_memories(&id, q.category.as_deref(), q.q.as_deref()),
    )
}

async fn upsert_companion_memory(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpsertMemoryReq>,
) -> impl IntoResponse {
    match state
        .collab_hub
        .upsert_companion_memory(&id, req.id.as_deref(), &req.category, &req.content)
    {
        Ok(item) => (StatusCode::OK, Json(json!(item))).into_response(),
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn delete_companion_memory(
    State(state): State<RuntimeAppState>,
    Path((id, mid)): Path<(String, String)>,
) -> impl IntoResponse {
    Json(json!({ "deleted": state.collab_hub.delete_companion_memory(&id, &mid) }))
}

async fn sync_companion_folder(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<SyncFolderReq>,
) -> impl IntoResponse {
    match state.collab_hub.sync_companion_folder(
        &id,
        &req.bot_name,
        req.role_prompt.as_deref(),
        req.system_instructions.as_deref(),
    ) {
        Ok(res) => (StatusCode::OK, Json(json!(res))).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": err }))).into_response(),
    }
}

async fn get_companion_glance(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.get_glance(&id))
}

async fn update_companion_glance(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateGlanceReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.update_glance_host_and_schedule(
        &id,
        req.host_device_label.as_deref(),
        req.daily_todo_check_enabled,
    ))
}

async fn add_companion_todo(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<AddTodoReq>,
) -> impl IntoResponse {
    match state.collab_hub.add_todo(
        &id,
        &req.title,
        req.due_at.as_deref(),
        req.source.as_deref().unwrap_or("manual"),
    ) {
        Some(t) => (StatusCode::CREATED, Json(json!(t))).into_response(),
        None => (StatusCode::BAD_REQUEST, Json(json!({ "error": "empty_title" }))).into_response(),
    }
}

async fn toggle_companion_todo(
    State(state): State<RuntimeAppState>,
    Path((id, tid)): Path<(String, String)>,
    Json(req): Json<ToggleTodoReq>,
) -> impl IntoResponse {
    match state.collab_hub.toggle_todo(&id, &tid, req.done) {
        Some(g) => (StatusCode::OK, Json(json!(g))).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "todo_not_found" }))).into_response(),
    }
}

async fn delete_companion_todo(
    State(state): State<RuntimeAppState>,
    Path((id, tid)): Path<(String, String)>,
) -> impl IntoResponse {
    Json(state.collab_hub.delete_todo(&id, &tid))
}

async fn scan_companion_todos(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<ScanTodosReq>,
) -> impl IntoResponse {
    let hints = req.hints.unwrap_or_else(|| {
        state
            .local_store
            .list_sessions(false)
            .into_iter()
            .take(5)
            .map(|s| format!("Follow up on session: {}", s.session.title))
            .collect()
    });
    Json(state.collab_hub.scan_todos(&id, &hints))
}

async fn add_companion_output(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<AddOutputReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.record_output(
        &id,
        &req.title,
        &req.path_or_url,
        req.kind.as_deref().unwrap_or("file"),
        req.session_id.as_deref(),
    ))
}

async fn list_companion_im(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.list_companion_im(&id))
}

async fn upsert_companion_im(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpsertCompanionImReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.upsert_companion_im(
        &id,
        &req.platform,
        &req.bot_name,
        &req.owner_id,
        req.owner_only_dm.unwrap_or(true),
        req.group_reply_policy.as_deref().unwrap_or("mentions_only"),
        req.credential.as_deref().unwrap_or(""),
    ))
}

async fn reset_companion_im(
    State(state): State<RuntimeAppState>,
    Path((id, bid)): Path<(String, String)>,
) -> impl IntoResponse {
    match state.collab_hub.reset_companion_im_context(&id, &bid) {
        Some(b) => (StatusCode::OK, Json(json!(b))).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "binding_not_found" }))).into_response(),
    }
}

async fn delete_companion_im(
    State(state): State<RuntimeAppState>,
    Path((id, bid)): Path<(String, String)>,
) -> impl IntoResponse {
    Json(json!({ "deleted": state.collab_hub.delete_companion_im(&id, &bid) }))
}

async fn list_session_threads(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.list_session_threads(&id))
}

async fn create_session_thread(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<CreateThreadReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.create_or_open_thread(
        &id,
        &req.root_message_id,
        req.title.as_deref(),
        req.seed_text.as_deref(),
    ))
}

async fn append_thread_message(
    State(state): State<RuntimeAppState>,
    Path((id, tid)): Path<(String, String)>,
    Json(req): Json<AppendThreadMsgReq>,
) -> impl IntoResponse {
    match state.collab_hub.append_thread_message(
        &id,
        &tid,
        req.role.as_deref().unwrap_or("user"),
        req.sender_name.as_deref(),
        &req.content_text,
    ) {
        Some(t) => (StatusCode::OK, Json(json!(t))).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "thread_not_found" }))).into_response(),
    }
}

async fn promote_thread_to_session(
    State(state): State<RuntimeAppState>,
    Path((id, tid)): Path<(String, String)>,
) -> impl IntoResponse {
    let Some(thr) = state.collab_hub.get_thread(&id, &tid) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "thread_not_found" }))).into_response();
    };
    if let Some(existing_sid) = thr.promoted_session_id {
        return Json(json!({ "sessionId": existing_sid, "threadId": thr.id })).into_response();
    }
    let parent = state.local_store.get_session_detail(&id);
    let harness = parent
        .as_ref()
        .map(|p| p.session.session.harness_kind.clone())
        .unwrap_or_else(|| "codex".to_string());
    let work_dir = parent
        .as_ref()
        .map(|p| p.session.session.working_dir.clone())
        .unwrap_or_else(|| ".".to_string());
    let created = match state.local_store.create_session(CreateLocalSessionReq {
        title: Some(format!("{} (Thread)", thr.title)),
        harness_kind: Some(harness),
        provider_id: parent.as_ref().and_then(|p| p.session.session.provider_id.clone()),
        model_id: parent.as_ref().and_then(|p| p.session.session.model_id.clone()),
        working_dir: Some(work_dir),
        source: Some("thread-promote".to_string()),
        im_inbox_bound: Some(false),
    }) {
        Ok(s) => s,
        Err(err) => {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": err })))
                .into_response();
        }
    };
    for msg in &thr.messages {
        let _ = state.local_store.append_message(
            &created.session.id,
            AppendLocalMessageReq {
                role: msg.role.clone(),
                harness_kind: None,
                sender_name: msg.sender_name.clone(),
                content_text: msg.content_text.clone(),
                tool_calls_json: None,
                usage_json: None,
            },
        );
    }
    let _ = state
        .collab_hub
        .mark_thread_promoted(&id, &tid, &created.session.id);
    Json(json!({ "sessionId": created.session.id, "threadId": thr.id })).into_response()
}

async fn get_collab_settings(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.collab_hub.get_collab_settings())
}

async fn update_collab_settings(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CollabSettings>,
) -> impl IntoResponse {
    Json(state.collab_hub.update_collab_settings(req))
}

async fn list_collab_hosts(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.collab_hub.list_hosts())
}

async fn upsert_collab_host(
    State(state): State<RuntimeAppState>,
    Json(req): Json<AddHostReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.upsert_host(
        &req.label,
        &req.kind,
        &req.address,
        req.workspace_root.as_deref().unwrap_or("."),
    ))
}

async fn delete_collab_host(
    State(state): State<RuntimeAppState>,
    Path(hid): Path<String>,
) -> impl IntoResponse {
    Json(json!({ "deleted": state.collab_hub.delete_host(&hid) }))
}

async fn get_session_collab(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.get_session_collab(&id))
}

async fn set_session_collab_team(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<SetSessionTeamReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.set_session_team(&id, req.team_id.as_deref()))
}

async fn append_worker_chat(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<WorkerChatReq>,
) -> impl IntoResponse {
    Json(
        state
            .collab_hub
            .append_worker_chat(&id, &req.worker_id, &req.sender, &req.content),
    )
}

async fn record_subagent_transcript(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RecordTranscriptReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.record_subagent_transcript(
        &id,
        &req.worker_id,
        &req.worker_name,
        &req.title,
        &req.content,
        req.tool_summary.as_deref(),
        req.observed_epoch,
    ))
}

async fn trip_rewind_fence(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RewindFenceReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.trip_rewind_fence(&id, req.before_seq))
}

async fn get_group_governance(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.get_group_governance(&id))
}

async fn update_group_governance(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<BotGroupGovernance>,
) -> impl IntoResponse {
    Json(state.collab_hub.update_group_governance(&id, req))
}

async fn record_group_turn(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<RecordGroupTurnReq>,
) -> impl IntoResponse {
    Json(
        state
            .collab_hub
            .record_group_turn(&id, req.is_new_pass.unwrap_or(true)),
    )
}

async fn continue_group_round(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.collab_hub.continue_group_round(&id))
}

async fn list_input_handoffs(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.collab_hub.list_input_handoffs())
}

async fn create_input_handoff(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateInputHandoffReq>,
) -> impl IntoResponse {
    Json(state.collab_hub.create_input_handoff(
        req.session_id.as_deref(),
        req.bot_id.as_deref(),
        &req.kind,
        &req.target_label,
        &req.prompt,
    ))
}

async fn submit_input_handoff(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<SubmitInputHandoffReq>,
) -> impl IntoResponse {
    match state.collab_hub.submit_input_handoff(&id, &req.secret) {
        Some(item) => (StatusCode::OK, Json(json!(item))).into_response(),
        None => (StatusCode::BAD_REQUEST, Json(json!({ "error": "invalid_or_missing" }))).into_response(),
    }
}

async fn cancel_input_handoff(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.collab_hub.cancel_input_handoff(&id) {
        Some(item) => (StatusCode::OK, Json(json!(item))).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": "handoff_not_found" }))).into_response(),
    }
}
