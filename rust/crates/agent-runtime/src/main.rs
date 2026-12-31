use std::net::SocketAddr;

use mateone_agent_runtime::local_scheduler::LocalSchedulerStore;
use mateone_agent_runtime::server::{build_router, RuntimeAppState};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    let port: u16 = std::env::var("MATEONE_AGENT_RUNTIME_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8082);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let state = RuntimeAppState::new();
    let (_shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    let _scheduler_handle =
        LocalSchedulerStore::spawn_background_loop(state.clone(), shutdown_rx);
    let app = build_router(state);
    tracing::info!("mateone-agent-runtime listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind agent-runtime port");
    axum::serve(listener, app)
        .await
        .expect("serve agent-runtime");
}
