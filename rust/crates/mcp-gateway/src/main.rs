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
        .unwrap_or_else(|_| "127.0.0.1:4193".to_string())
        .parse()
        .expect("invalid MATEONE_MCP_ADDR");

    let app = build_router(McpGatewayState::new());
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind mateone-mcp-gateway");
    tracing::info!("mateone-mcp-gateway listening on {}", addr);
    axum::serve(listener, app).await.expect("serve mcp gateway");
}
