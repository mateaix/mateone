use std::net::SocketAddr;

use mateone_agent_runtime::server::{build_router as build_runtime_router, RuntimeAppState};
use mateone_cli::{parse_args, run_headless, run_probe, CliCommand};
use mateone_llm_bridge::server::{build_router as build_bridge_router, BridgeState};
use mateone_mcp_gateway::server::{build_router as build_mcp_router, McpGatewayState};
use mateone_relay::server::{build_router as build_relay_router, RelayAppState};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

async fn serve_router(addr: SocketAddr, router: axum::Router, label: &'static str) -> std::io::Result<()> {
    let listener = TcpListener::bind(addr).await?;
    tracing::info!("{label} listening on http://{addr}");
    axum::serve(listener, router).await
}

fn print_help() {
    println!(
        "mateone-cli v{} — Unified Rust multi-mode daemon & CLI\n\n\
         USAGE:\n  \
           mateone probe\n  \
           mateone headless <prompt>\n  \
           mateone bridge [--port 4900]\n  \
           mateone runtime [--port 4901]\n  \
           mateone relay [--port 4902]\n  \
           mateone mcp [--port 4903]\n  \
           mateone daemon [--bridge-port 4900] [--runtime-port 4901] [--relay-port 4902] [--mcp-port 4903]\n  \
           mateone version",
        env!("CARGO_PKG_VERSION")
    );
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = match parse_args(args) {
        Ok(cmd) => cmd,
        Err(err) => {
            eprintln!("error: {err}");
            print_help();
            std::process::exit(2);
        }
    };

    match cmd {
        CliCommand::Help => print_help(),
        CliCommand::Version => println!("mateone-cli {}", env!("CARGO_PKG_VERSION")),
        CliCommand::Probe => println!("{}", serde_json::to_string_pretty(&run_probe()).unwrap()),
        CliCommand::Headless { prompt } => {
            println!("{}", serde_json::to_string_pretty(&run_headless(&prompt)).unwrap())
        }
        CliCommand::Bridge { port } => {
            init_tracing();
            serve_router(
                SocketAddr::from(([127, 0, 0, 1], port)),
                build_bridge_router(BridgeState::default()),
                "mateone-llm-bridge",
            )
            .await
            .expect("serve bridge");
        }
        CliCommand::Runtime { port } => {
            init_tracing();
            serve_router(
                SocketAddr::from(([127, 0, 0, 1], port)),
                build_runtime_router(RuntimeAppState::new()),
                "mateone-agent-runtime",
            )
            .await
            .expect("serve runtime");
        }
        CliCommand::Relay { port } => {
            init_tracing();
            serve_router(
                SocketAddr::from(([127, 0, 0, 1], port)),
                build_relay_router(RelayAppState::new()),
                "mateone-relay",
            )
            .await
            .expect("serve relay");
        }
        CliCommand::Mcp { port } => {
            init_tracing();
            serve_router(
                SocketAddr::from(([127, 0, 0, 1], port)),
                build_mcp_router(McpGatewayState::new()),
                "mateone-mcp-gateway",
            )
            .await
            .expect("serve mcp");
        }
        CliCommand::Daemon {
            bridge_port,
            runtime_port,
            relay_port,
            mcp_port,
        } => {
            init_tracing();
            let bridge = serve_router(
                SocketAddr::from(([127, 0, 0, 1], bridge_port)),
                build_bridge_router(BridgeState::default()),
                "mateone-llm-bridge",
            );
            let runtime = serve_router(
                SocketAddr::from(([127, 0, 0, 1], runtime_port)),
                build_runtime_router(RuntimeAppState::new()),
                "mateone-agent-runtime",
            );
            let relay = serve_router(
                SocketAddr::from(([127, 0, 0, 1], relay_port)),
                build_relay_router(RelayAppState::new()),
                "mateone-relay",
            );
            let mcp = serve_router(
                SocketAddr::from(([127, 0, 0, 1], mcp_port)),
                build_mcp_router(McpGatewayState::new()),
                "mateone-mcp-gateway",
            );
            tokio::try_join!(bridge, runtime, relay, mcp).expect("daemon listener failed");
        }
    }
}

fn init_tracing() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
}
