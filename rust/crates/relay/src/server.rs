use std::sync::Arc;

use axum::{
    body::Body,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{header, HeaderValue, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use futures::{SinkExt, StreamExt};
use mateone_core::http_security::{
    check_local_request_headers, configured_local_token, extra_allowed_origins_from_env,
    is_allowed_local_origin_env,
};
use mateone_core::protocol::agent_net::AgentNetPeer;
use mateone_core::protocol::device_link::{Envelope, NotifyPayload, RelayErrorCode};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

use crate::agent_net::AgentNetMesh;
use crate::notify::NotificationDispatcher;
use crate::registry::{ConnectedDevice, DeviceRegistry};
use crate::remote_desktop::{RemoteDesktopRelay, SignalingMessage};
use crate::scopes::{ProviderShareBinding, ScopeRoutingTable, SharedTaskBinding};
use crate::ssh::SshHostPool;
use crate::ws_relay::RelayRouter;

#[derive(Clone)]
pub struct RelayAppState {
    pub registry: Arc<DeviceRegistry>,
    pub scopes: Arc<ScopeRoutingTable>,
    pub remote_desktop: Arc<RemoteDesktopRelay>,
    pub ssh_pool: Arc<SshHostPool>,
    pub agent_net: Arc<AgentNetMesh>,
    pub notifications: Arc<NotificationDispatcher>,
    pub router: Arc<RelayRouter>,
}

impl RelayAppState {
    pub fn new() -> Self {
        let registry = Arc::new(DeviceRegistry::new());
        let scopes = Arc::new(ScopeRoutingTable::new());
        let remote_desktop = Arc::new(RemoteDesktopRelay::new());
        let ssh_pool = Arc::new(SshHostPool::new());
        let agent_net = Arc::new(AgentNetMesh::new());
        let notifications = Arc::new(NotificationDispatcher::new());
        let router = Arc::new(RelayRouter::with_scopes(
            Arc::clone(&registry),
            Arc::clone(&scopes),
        ));
        Self {
            registry,
            scopes,
            remote_desktop,
            ssh_pool,
            agent_net,
            notifications,
            router,
        }
    }
}

impl Default for RelayAppState {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Deserialize)]
pub struct WsConnectQuery {
    pub device_id: String,
    #[serde(default = "default_user")]
    pub user_id: String,
}

fn default_user() -> String {
    "local".into()
}

#[derive(Debug, Deserialize)]
pub struct IssuePairingRequest {
    pub user_id: String,
    pub host_device_id: String,
    #[serde(default = "default_ttl")]
    pub ttl_ms: i64,
}

fn default_ttl() -> i64 {
    300_000
}

#[derive(Debug, Deserialize)]
pub struct OpenRdSessionRequest {
    pub host_device_id: String,
    pub viewer_device_id: String,
}

#[derive(Debug, Deserialize)]
pub struct SignalRdRequest {
    pub sender_device_id: String,
    pub message: SignalingMessage,
}

#[derive(Debug, Deserialize)]
pub struct ParseSshConfigRequest {
    pub config: String,
}

#[derive(Debug, Deserialize)]
pub struct OpenTunnelRequest {
    pub host_device_id: String,
    pub guest_device_id: String,
    #[serde(default = "default_encrypted")]
    pub encrypted: bool,
}

fn default_encrypted() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub struct HeartbeatRequest {
    pub node_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotifyRespondRequest {
    #[serde(default)]
    pub selected_option: Option<String>,
    #[serde(default)]
    pub reply_text: Option<String>,
}

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
}

pub fn build_router(state: RelayAppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/ws/device-link", get(ws_device_link))
        .route("/v1/relay/devices", post(upsert_device))
        .route("/v1/relay/presence/{user_id}", get(get_presence))
        .route("/v1/relay/pairing", post(issue_pairing))
        .route("/v1/relay/shared-tasks", get(list_shared_tasks).post(upsert_shared_task))
        .route("/v1/relay/provider-shares", get(list_provider_shares).post(upsert_provider_share))
        .route("/v1/remote-desktop/sessions", get(list_rd_sessions).post(open_rd_session))
        .route("/v1/remote-desktop/sessions/{id}/signal", post(signal_rd_session))
        .route("/v1/ssh/parse-config", post(parse_ssh_config_endpoint))
        .route("/v1/ssh/hosts", get(list_ssh_hosts))
        .route("/v1/agent-net/peers", get(list_agent_net_peers).post(upsert_agent_net_peer))
        .route("/v1/agent-net/tunnels", get(list_agent_net_tunnels).post(open_agent_net_tunnel))
        .route("/v1/heartbeat", post(record_heartbeat))
        .route("/v1/notify/dispatch", post(dispatch_notification))
        .route("/v1/notify/pending", get(list_pending_notifications))
        .route("/v1/notify/{request_id}/respond", post(respond_notification))
        .layer(axum::middleware::from_fn(enforce_local_http_security))
        .layer(
            CorsLayer::new()
                .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
                    origin
                        .to_str()
                        .map(is_allowed_local_origin_env)
                        .unwrap_or(false)
                }))
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state)
}

async fn enforce_local_http_security(req: Request<Body>, next: Next) -> Response {
    let headers = req.headers();
    let extra = extra_allowed_origins_from_env();
    let token = configured_local_token();
    let verdict = check_local_request_headers(
        req.method().as_str(),
        req.uri().path(),
        headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()),
        headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok()),
        headers.get("x-mateone-token").and_then(|v| v.to_str().ok()),
        &extra,
        token.as_deref(),
    );
    if let Some((code, msg)) = verdict.into_http_error() {
        return (
            StatusCode::from_u16(code).unwrap_or(StatusCode::FORBIDDEN),
            msg,
        )
            .into_response();
    }
    next.run(req).await
}

async fn health() -> impl IntoResponse {
    Json(HealthResponse {
        status: "ok",
        service: "mateone-relay",
    })
}

async fn upsert_device(
    State(state): State<RelayAppState>,
    Json(device): Json<ConnectedDevice>,
) -> impl IntoResponse {
    Json(state.registry.upsert_device(device))
}

async fn get_presence(
    State(state): State<RelayAppState>,
    axum::extract::Path(user_id): axum::extract::Path<String>,
) -> impl IntoResponse {
    Json(state.registry.presence_for_user(&user_id))
}

async fn issue_pairing(
    State(state): State<RelayAppState>,
    Json(req): Json<IssuePairingRequest>,
) -> impl IntoResponse {
    Json(
        state
            .registry
            .issue_pairing_token(&req.user_id, &req.host_device_id, req.ttl_ms),
    )
}

async fn list_shared_tasks(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.scopes.list_shared_tasks())
}

async fn upsert_shared_task(
    State(state): State<RelayAppState>,
    Json(binding): Json<SharedTaskBinding>,
) -> impl IntoResponse {
    state.scopes.upsert_shared_task(binding.clone());
    Json(binding)
}

async fn list_provider_shares(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.scopes.list_provider_shares())
}

async fn upsert_provider_share(
    State(state): State<RelayAppState>,
    Json(binding): Json<ProviderShareBinding>,
) -> impl IntoResponse {
    state.scopes.upsert_provider_share(binding.clone());
    Json(binding)
}

async fn list_rd_sessions(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.remote_desktop.list_sessions())
}

async fn open_rd_session(
    State(state): State<RelayAppState>,
    Json(req): Json<OpenRdSessionRequest>,
) -> impl IntoResponse {
    match state
        .remote_desktop
        .open_session(&state.registry, &req.host_device_id, &req.viewer_device_id)
    {
        Ok(sess) => (axum::http::StatusCode::CREATED, Json(serde_json::to_value(sess).unwrap())),
        Err(code) => (
            axum::http::StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": code })),
        ),
    }
}

async fn signal_rd_session(
    State(state): State<RelayAppState>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(req): Json<SignalRdRequest>,
) -> impl IntoResponse {
    match state
        .remote_desktop
        .relay_signal(&state.registry, &id, &req.sender_device_id, &req.message)
    {
        Ok(dst) => (
            axum::http::StatusCode::OK,
            Json(serde_json::json!({ "routed_to": dst })),
        ),
        Err(code) => (
            axum::http::StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": code })),
        ),
    }
}

async fn parse_ssh_config_endpoint(
    State(state): State<RelayAppState>,
    Json(req): Json<ParseSshConfigRequest>,
) -> impl IntoResponse {
    Json(state.ssh_pool.import_config(&req.config))
}

async fn list_ssh_hosts(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.ssh_pool.list_hosts())
}

async fn list_agent_net_peers(State(state): State<RelayAppState>) -> impl IntoResponse {
    let now = chrono::Utc::now().timestamp_millis();
    Json(state.agent_net.list_peers(120_000, now))
}

async fn upsert_agent_net_peer(
    State(state): State<RelayAppState>,
    Json(peer): Json<AgentNetPeer>,
) -> impl IntoResponse {
    Json(state.agent_net.upsert_peer(peer, None))
}

async fn list_agent_net_tunnels(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.agent_net.list_tunnels())
}

async fn open_agent_net_tunnel(
    State(state): State<RelayAppState>,
    Json(req): Json<OpenTunnelRequest>,
) -> impl IntoResponse {
    Json(
        state
            .agent_net
            .open_tunnel(&req.host_device_id, &req.guest_device_id, req.encrypted),
    )
}

async fn record_heartbeat(
    State(state): State<RelayAppState>,
    Json(req): Json<HeartbeatRequest>,
) -> impl IntoResponse {
    let _ = state.agent_net.record_heartbeat(&req.node_id, None);
    Json(state.agent_net.online_summary(120_000))
}

async fn dispatch_notification(
    State(state): State<RelayAppState>,
    Json(payload): Json<NotifyPayload>,
) -> impl IntoResponse {
    match state.notifications.dispatch(payload) {
        Ok(rec) => (axum::http::StatusCode::CREATED, Json(serde_json::to_value(rec).unwrap())),
        Err(code) => (
            axum::http::StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": code })),
        ),
    }
}

async fn list_pending_notifications(State(state): State<RelayAppState>) -> impl IntoResponse {
    Json(state.notifications.list_pending())
}

async fn respond_notification(
    State(state): State<RelayAppState>,
    axum::extract::Path(request_id): axum::extract::Path<String>,
    Json(req): Json<NotifyRespondRequest>,
) -> impl IntoResponse {
    match state
        .notifications
        .respond_action(&request_id, req.selected_option, req.reply_text)
    {
        Ok(rec) => (axum::http::StatusCode::OK, Json(serde_json::to_value(rec).unwrap())),
        Err(code) => (
            axum::http::StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": code })),
        ),
    }
}

async fn ws_device_link(
    ws: WebSocketUpgrade,
    Query(query): Query<WsConnectQuery>,
    State(state): State<RelayAppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, query, state))
}

async fn handle_socket(socket: WebSocket, query: WsConnectQuery, state: RelayAppState) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Envelope>();
    state.router.register_outbox(&query.device_id, out_tx.clone());

    let writer = tokio::spawn(async move {
        while let Some(env) = out_rx.recv().await {
            if let Ok(json) = serde_json::to_string(&env) {
                if ws_tx.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    while let Some(Ok(msg)) = ws_rx.next().await {
        match msg {
            Message::Text(text) => {
                let raw_len = text.len();
                match serde_json::from_str::<Envelope>(&text) {
                    Ok(env) => {
                        let res = state.router.handle_envelope(
                            raw_len,
                            &query.device_id,
                            &query.user_id,
                            env,
                        );
                        if let Some(reply) = res.direct_reply {
                            let _ = out_tx.send(reply);
                        }
                        if let Some((user_id, bc)) = res.broadcast_user_id {
                            for peer in state.registry.presence_for_user(&user_id) {
                                if peer.device_id != query.device_id && peer.online {
                                    let _ = state.router.push_to_device(&peer.device_id, &bc);
                                }
                            }
                        }
                    }
                    Err(_) => {
                        let _ = out_tx.send(RelayRouter::build_error_envelope(
                            None,
                            Some(query.device_id.clone()),
                            RelayErrorCode::BadRequest,
                            "malformed envelope JSON",
                        ));
                    }
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    state.router.unregister_outbox(&query.device_id);
    writer.abort();
}
