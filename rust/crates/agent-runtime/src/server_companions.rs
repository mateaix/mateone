use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, put},
    Json, Router,
};
use serde::Deserialize;

use crate::local_store::{
    AddLocalBotGroupMemberReq, CreateLocalBotGroupPlanReq, CreateLocalBotGroupReq,
    PostLocalBotGroupMessageReq, UpdateLocalBotGroupStepStatusReq,
};
use crate::server::RuntimeAppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupMessagesQuery {
    #[serde(default)]
    pub thread_root_id: Option<String>,
}

pub fn companion_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route(
            "/v1/local-store/bot-groups",
            get(list_groups).post(create_group),
        )
        .route("/v1/local-store/bot-groups/{id}", delete(delete_group))
        .route(
            "/v1/local-store/bot-groups/{id}/members",
            get(list_members).post(add_member),
        )
        .route(
            "/v1/local-store/bot-groups/{id}/members/{bot_id}",
            delete(remove_member),
        )
        .route(
            "/v1/local-store/bot-groups/{id}/messages",
            get(list_messages).post(post_message),
        )
        .route(
            "/v1/local-store/bot-groups/{id}/plans",
            get(list_plans).post(create_plan),
        )
        .route(
            "/v1/local-store/bot-groups/{id}/plans/{plan_id}/steps/{step_id}",
            put(update_step_status),
        )
}

fn err_resp(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

async fn list_groups(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.local_store.list_bot_groups())
}

async fn create_group(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateLocalBotGroupReq>,
) -> impl IntoResponse {
    match state.local_store.create_bot_group(req) {
        Ok(g) => (StatusCode::CREATED, Json(serde_json::to_value(g).unwrap())),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn delete_group(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.delete_bot_group(&id) {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "deleted": deleted }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn list_members(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.list_bot_group_members(&id) {
        Some(members) => (StatusCode::OK, Json(serde_json::to_value(members).unwrap())),
        None => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
    }
}

async fn add_member(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<AddLocalBotGroupMemberReq>,
) -> impl IntoResponse {
    match state.local_store.add_bot_group_member(&id, req) {
        Ok(Some(member)) => (StatusCode::CREATED, Json(serde_json::to_value(member).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn remove_member(
    State(state): State<RuntimeAppState>,
    Path((id, bot_id)): Path<(String, String)>,
) -> impl IntoResponse {
    match state.local_store.remove_bot_group_member(&id, &bot_id) {
        Ok(removed) => (StatusCode::OK, Json(serde_json::json!({ "deleted": removed }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn list_messages(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Query(query): Query<GroupMessagesQuery>,
) -> impl IntoResponse {
    match state
        .local_store
        .list_bot_group_messages(&id, query.thread_root_id.as_deref())
    {
        Some(msgs) => (StatusCode::OK, Json(serde_json::to_value(msgs).unwrap())),
        None => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
    }
}

async fn post_message(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PostLocalBotGroupMessageReq>,
) -> impl IntoResponse {
    match state.local_store.post_bot_group_message(&id, req) {
        Ok(Some(msg)) => (StatusCode::CREATED, Json(serde_json::to_value(msg).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn list_plans(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.local_store.list_bot_group_plans(&id) {
        Some(plans) => (StatusCode::OK, Json(serde_json::to_value(plans).unwrap())),
        None => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
    }
}

async fn create_plan(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<CreateLocalBotGroupPlanReq>,
) -> impl IntoResponse {
    match state.local_store.create_bot_group_plan(&id, req) {
        Ok(Some(plan)) => (StatusCode::CREATED, Json(serde_json::to_value(plan).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "bot group not found"),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}

async fn update_step_status(
    State(state): State<RuntimeAppState>,
    Path((id, plan_id, step_id)): Path<(String, String, String)>,
    Json(req): Json<UpdateLocalBotGroupStepStatusReq>,
) -> impl IntoResponse {
    match state
        .local_store
        .update_bot_group_plan_step_status(&id, &plan_id, &step_id, &req.status)
    {
        Ok(Some(step)) => (StatusCode::OK, Json(serde_json::to_value(step).unwrap())),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "bot group plan step not found"),
        Err(e) => err_resp(StatusCode::BAD_REQUEST, e),
    }
}
