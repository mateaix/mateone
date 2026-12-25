use std::net::SocketAddr;

use mateone_mcp_gateway::server::{build_router, McpGatewayState};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "info".to_string()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let addr: SocketAddr = std::env::var("MATEONE_MCP_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8084".to_string())
        .parse()
        .expect("invalid MATEONE_MCP_ADDR");

    let state = McpGatewayState::new();
    let ext_for_hydrate = state.external.clone();
    tokio::spawn(async move {
        ext_for_hydrate.hydrate_from_local_workspace_file().await;
    });
    let app = build_router(state);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind mateone-mcp-gateway");
    tracing::info!("mateone-mcp-gateway listening on {}", addr);
    axum::serve(listener, app).await.expect("serve mcp gateway");
}
