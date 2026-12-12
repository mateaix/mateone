use mateone_llm_bridge::server::{build_router, BridgeState};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse().expect("valid directive")))
        .init();

    let addr = std::env::var("MATEONE_BRIDGE_ADDR").unwrap_or_else(|_| "127.0.0.1:8081".to_string());
    let listener = TcpListener::bind(&addr).await.expect("bind bridge listener");
    tracing::info!("mateone-llm-bridge listening on http://{addr}");
    axum::serve(listener, build_router(BridgeState::default()))
        .await
        .expect("serve bridge");
}
