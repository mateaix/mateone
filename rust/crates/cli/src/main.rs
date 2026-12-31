use std::net::SocketAddr;

use mateone_agent_runtime::local_scheduler::LocalSchedulerStore;
use mateone_agent_runtime::server::{build_router as build_runtime_router, RuntimeAppState};
use mateone_cli::web_server::{build_web_router, resolve_web_dist_dir, WebRuntimePorts};
use mateone_cli::{parse_args, run_headless, run_probe, CliCommand};
use mateone_llm_bridge::server::{build_router as build_bridge_router, BridgeState};
use mateone_mcp_gateway::server::{build_router as build_mcp_router, McpGatewayState};
use mateone_relay::server::{build_router as build_relay_router, RelayAppState};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {}
        _ = terminate => {}
    }
}

async fn serve_router(
    addr: SocketAddr,
    router: axum::Router,
    label: &'static str,
    mut shutdown_rx: tokio::sync::watch::Receiver<bool>,
) -> std::io::Result<()> {
    let listener = TcpListener::bind(addr).await?;
    tracing::info!("{label} listening on http://{addr}");
    axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            while !*shutdown_rx.borrow() {
                if shutdown_rx.changed().await.is_err() {
                    break;
                }
            }
        })
        .await
}

fn bind_addr(host: &str, port: u16) -> SocketAddr {
    let ip: std::net::IpAddr = host
        .parse()
        .unwrap_or_else(|err| panic!("invalid bind IP '{host}': {err}"));
    SocketAddr::new(ip, port)
}

fn print_help() {
    println!(
        "mateone-cli v{} — Unified Rust multi-mode daemon & CLI\n\n\
         USAGE:\n  \
           mateone probe\n  \
           mateone headless <prompt>\n  \
           mateone bridge [--host 127.0.0.1] [--port 8081]\n  \
           mateone runtime [--host 127.0.0.1] [--port 8082]\n  \
           mateone relay [--host 127.0.0.1] [--port 8083]\n  \
           mateone mcp [--host 127.0.0.1] [--port 8084]\n  \
           mateone daemon [--host 127.0.0.1] [--bridge-port 8081] [--runtime-port 8082] [--relay-port 8083] [--mcp-port 8084]\n  \
           mateone start [--host 127.0.0.1] [--web-port 5173] [--web-dir <path>] [--open]\n  \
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
        CliCommand::Bridge { host, port } => {
            init_tracing();
            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            tokio::spawn(async move {
                shutdown_signal().await;
                let _ = shutdown_tx.send(true);
            });
            serve_router(
                bind_addr(&host, port),
                build_bridge_router(BridgeState::default()),
                "mateone-llm-bridge",
                shutdown_rx,
            )
            .await
            .expect("serve bridge");
        }
        CliCommand::Runtime { host, port } => {
            init_tracing();
            let runtime_state = RuntimeAppState::new();
            runtime_state.active_cli_turns.spawn_pool_reaper();
            mateone_agent_runtime::server_remote::spawn_gateway_autostart_if_enabled(
                runtime_state.clone(),
            );
            let shutdown_turns = runtime_state.active_cli_turns.clone();
            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            let _scheduler_handle =
                LocalSchedulerStore::spawn_background_loop(runtime_state.clone(), shutdown_rx.clone());
            tokio::spawn(async move {
                shutdown_signal().await;
                let killed = shutdown_turns.shutdown_all().await;
                tracing::info!("shutdown cleaned {killed} pooled CLI processes");
                let _ = shutdown_tx.send(true);
            });
            serve_router(
                bind_addr(&host, port),
                build_runtime_router(runtime_state.clone()),
                "mateone-agent-runtime",
                shutdown_rx,
            )
            .await
            .expect("serve runtime");
            let _ = runtime_state.active_cli_turns.shutdown_all().await;
        }
        CliCommand::Relay { host, port } => {
            init_tracing();
            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            tokio::spawn(async move {
                shutdown_signal().await;
                let _ = shutdown_tx.send(true);
            });
            serve_router(
                bind_addr(&host, port),
                build_relay_router(RelayAppState::new()),
                "mateone-relay",
                shutdown_rx,
            )
            .await
            .expect("serve relay");
        }
        CliCommand::Mcp { host, port } => {
            init_tracing();
            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            tokio::spawn(async move {
                shutdown_signal().await;
                let _ = shutdown_tx.send(true);
            });
            let mcp_state = McpGatewayState::new();
            let ext_for_hydrate = mcp_state.external.clone();
            tokio::spawn(async move {
                ext_for_hydrate.hydrate_from_local_workspace_file().await;
            });
            serve_router(
                bind_addr(&host, port),
                build_mcp_router(mcp_state),
                "mateone-mcp-gateway",
                shutdown_rx,
            )
            .await
            .expect("serve mcp");
        }
        CliCommand::Daemon {
            host,
            bridge_port,
            runtime_port,
            relay_port,
            mcp_port,
        } => {
            init_tracing();
            let runtime_state = RuntimeAppState::new();
            runtime_state.active_cli_turns.spawn_pool_reaper();
            mateone_agent_runtime::server_remote::spawn_gateway_autostart_if_enabled(
                runtime_state.clone(),
            );

            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            let _scheduler_handle =
                LocalSchedulerStore::spawn_background_loop(runtime_state.clone(), shutdown_rx.clone());
            let shutdown_turns = runtime_state.active_cli_turns.clone();
            tokio::spawn(async move {
                shutdown_signal().await;
                let killed = shutdown_turns.shutdown_all().await;
                tracing::info!("daemon shutdown cleaned {killed} pooled CLI processes");
                let _ = shutdown_tx.send(true);
            });

            let bridge = serve_router(
                bind_addr(&host, bridge_port),
                build_bridge_router(BridgeState::default()),
                "mateone-llm-bridge",
                shutdown_rx.clone(),
            );
            let runtime = serve_router(
                bind_addr(&host, runtime_port),
                build_runtime_router(runtime_state.clone()),
                "mateone-agent-runtime",
                shutdown_rx.clone(),
            );
            let relay = serve_router(
                bind_addr(&host, relay_port),
                build_relay_router(RelayAppState::new()),
                "mateone-relay",
                shutdown_rx.clone(),
            );
            let mcp_state =
                McpGatewayState::with_runtime_base_url(format!("http://127.0.0.1:{runtime_port}"));
            let ext_for_hydrate = mcp_state.external.clone();
            tokio::spawn(async move {
                ext_for_hydrate.hydrate_from_local_workspace_file().await;
            });
            let mcp = serve_router(
                bind_addr(&host, mcp_port),
                build_mcp_router(mcp_state),
                "mateone-mcp-gateway",
                shutdown_rx,
            );
            tokio::try_join!(bridge, runtime, relay, mcp).expect("daemon listener failed");
            let _ = runtime_state.active_cli_turns.shutdown_all().await;
        }
        CliCommand::Start {
            host,
            bridge_port,
            runtime_port,
            relay_port,
            mcp_port,
            web_port,
            web_dir,
            open_browser,
        } => {
            init_tracing();
            let runtime_state = RuntimeAppState::new();
            runtime_state.active_cli_turns.spawn_pool_reaper();
            mateone_agent_runtime::server_remote::spawn_gateway_autostart_if_enabled(
                runtime_state.clone(),
            );

            let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
            let _scheduler_handle =
                LocalSchedulerStore::spawn_background_loop(runtime_state.clone(), shutdown_rx.clone());
            let shutdown_turns = runtime_state.active_cli_turns.clone();
            tokio::spawn(async move {
                shutdown_signal().await;
                let killed = shutdown_turns.shutdown_all().await;
                tracing::info!("start shutdown cleaned {killed} pooled CLI processes");
                let _ = shutdown_tx.send(true);
            });

            let resolved_web_dir = resolve_web_dist_dir(web_dir.as_deref());
            let display_host = if host == "0.0.0.0" || host == "::" {
                "127.0.0.1"
            } else {
                host.as_str()
            };
            let local_url = format!("http://{display_host}:{web_port}/chat?mode=local");
            println!("\n  MateOne Personal Mode ready (Zero-Java Rust Stack)");
            println!("  Web UI:      {local_url}");
            match &resolved_web_dir {
                Some(dir) => println!("  Bundle dir:  {}", dir.display()),
                None => println!(
                    "  Bundle dir:  not found (run `npm --prefix apps/web run build` or pass --web-dir <path>)"
                ),
            }
            println!(
                "  Rust APIs:   bridge :{bridge_port} · runtime :{runtime_port} · relay :{relay_port} · mcp :{mcp_port}\n"
            );

            if open_browser {
                let open_url = local_url.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
                    open_url_in_browser(&open_url);
                });
            }

            let bridge = serve_router(
                bind_addr(&host, bridge_port),
                build_bridge_router(BridgeState::default()),
                "mateone-llm-bridge",
                shutdown_rx.clone(),
            );
            let runtime = serve_router(
                bind_addr(&host, runtime_port),
                build_runtime_router(runtime_state.clone()),
                "mateone-agent-runtime",
                shutdown_rx.clone(),
            );
            let relay = serve_router(
                bind_addr(&host, relay_port),
                build_relay_router(RelayAppState::new()),
                "mateone-relay",
                shutdown_rx.clone(),
            );
            let mcp_state =
                McpGatewayState::with_runtime_base_url(format!("http://127.0.0.1:{runtime_port}"));
            let ext_for_hydrate = mcp_state.external.clone();
            tokio::spawn(async move {
                ext_for_hydrate.hydrate_from_local_workspace_file().await;
            });
            let mcp = serve_router(
                bind_addr(&host, mcp_port),
                build_mcp_router(mcp_state),
                "mateone-mcp-gateway",
                shutdown_rx.clone(),
            );
            let web = serve_router(
                bind_addr(&host, web_port),
                build_web_router(
                    resolved_web_dir,
                    WebRuntimePorts {
                        bridge_port,
                        runtime_port,
                        relay_port,
                        mcp_port,
                    },
                ),
                "mateone-web-static",
                shutdown_rx,
            );
            tokio::try_join!(bridge, runtime, relay, mcp, web).expect("start listener failed");
            let _ = runtime_state.active_cli_turns.shutdown_all().await;
        }
    }
}

fn open_url_in_browser(url: &str) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();
}

fn init_tracing() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
}
