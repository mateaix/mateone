use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, patch, post, put},
    Json, Router,
};

use crate::local_scheduler::{
    CreateScheduleReq, PatchScheduleStatusReq, TriggerScheduleReq, UpdateScheduleReq,
    ValidateCapabilitiesReq,
};
use crate::server::RuntimeAppState;

pub fn schedule_routes() -> Router<RuntimeAppState> {
    Router::new()
        .route(
            "/v1/local-store/schedules",
            get(list_schedules).post(create_schedule),
        )
        .route(
            "/v1/local-store/schedules/{id}",
            put(update_schedule).delete(delete_schedule),
        )
        .route(
            "/v1/local-store/schedules/{id}/status",
            patch(patch_schedule_status),
        )
        .route(
            "/v1/local-store/schedules/{id}/trigger",
            post(trigger_schedule),
        )
        .route(
            "/v1/local-store/schedules/{id}/runs",
            get(list_schedule_runs),
        )
        .route(
            "/v1/local-store/schedules/{id}/validate-capabilities",
            post(validate_schedule_capabilities),
        )
}

fn err_resp(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

async fn list_schedules(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.scheduler.list_schedules())
}

async fn create_schedule(
    State(state): State<RuntimeAppState>,
    Json(req): Json<CreateScheduleReq>,
) -> impl IntoResponse {
    match state.scheduler.create_schedule(req) {
        Ok(created) => (
            StatusCode::CREATED,
            Json(serde_json::to_value(created).unwrap_or_default()),
        )
            .into_response(),
        Err(err) => err_resp(StatusCode::BAD_REQUEST, err).into_response(),
    }
}

async fn update_schedule(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateScheduleReq>,
) -> impl IntoResponse {
    match state.scheduler.update_schedule(&id, req) {
        Ok(Some(updated)) => Json(updated).into_response(),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "Schedule not found").into_response(),
        Err(err) => err_resp(StatusCode::BAD_REQUEST, err).into_response(),
    }
}

async fn patch_schedule_status(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    Json(req): Json<PatchScheduleStatusReq>,
) -> impl IntoResponse {
    match state.scheduler.patch_status(&id, &req.status) {
        Ok(Some(updated)) => Json(updated).into_response(),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "Schedule not found").into_response(),
        Err(err) => err_resp(StatusCode::BAD_REQUEST, err).into_response(),
    }
}

async fn delete_schedule(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if state.scheduler.delete_schedule(&id) {
        Json(serde_json::json!({ "deleted": true })).into_response()
    } else {
        err_resp(StatusCode::NOT_FOUND, "Schedule not found").into_response()
    }
}

async fn list_schedule_runs(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    Json(state.scheduler.list_runs(&id))
}

async fn trigger_schedule(
    State(state): State<RuntimeAppState>,
    Path(id): Path<String>,
    body: Option<Json<TriggerScheduleReq>>,
) -> impl IntoResponse {
    let req = body.map(|Json(v)| v).unwrap_or_default();
    match state
        .scheduler
        .trigger_schedule(&state.registry, &id, req)
        .await
    {
        Ok(Some(run)) => Json(run).into_response(),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, "Schedule not found").into_response(),
        Err(err) => err_resp(StatusCode::CONFLICT, err).into_response(),
    }
}

async fn validate_schedule_capabilities(
    State(state): State<RuntimeAppState>,
    Path(_id): Path<String>,
    Json(req): Json<ValidateCapabilitiesReq>,
) -> impl IntoResponse {
    Json(state.scheduler.validate_capabilities(req))
}
