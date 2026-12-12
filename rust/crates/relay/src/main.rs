use std::net::SocketAddr;

use mateone_relay::server::{build_router, RelayAppState};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    let port: u16 = std::env::var("MATEONE_RELAY_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8083);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let app = build_router(RelayAppState::new());
    tracing::info!("mateone-relay listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind relay port");
    axum::serve(listener, app).await.expect("serve relay");
}
