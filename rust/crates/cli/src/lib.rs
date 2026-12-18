pub mod web_server;

use std::path::PathBuf;

use mateone_agent_runtime::harness::{HarnessKind, TurnRequest};
use mateone_agent_runtime::registry::SessionRegistry;
use mateone_core::platform::PlatformAdapter;
use serde_json::{json, Value};

pub const DEFAULT_BIND_HOST: &str = "127.0.0.1";
pub const DEFAULT_BRIDGE_PORT: u16 = 8081;
pub const DEFAULT_RUNTIME_PORT: u16 = 8082;
pub const DEFAULT_RELAY_PORT: u16 = 8083;
pub const DEFAULT_MCP_PORT: u16 = 8084;
pub const DEFAULT_WEB_PORT: u16 = 5173;

fn default_port_from_env_with<F>(var: &str, fallback: u16, lookup: F) -> u16
where
    F: Fn(&str) -> Option<String>,
{
    lookup(var)
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|p| *p > 0)
        .unwrap_or(fallback)
}

fn default_port_from_env(var: &str, fallback: u16) -> u16 {
    default_port_from_env_with(var, fallback, |k| std::env::var(k).ok())
}

fn default_bind_host() -> String {
    std::env::var("MATEONE_BIND_HOST")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_BIND_HOST.to_string())
}

fn validate_bind_host(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    trimmed
        .parse::<std::net::IpAddr>()
        .map(|ip| ip.to_string())
        .map_err(|_| format!("Invalid IP address for --host / MATEONE_BIND_HOST: {trimmed}"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliCommand {
    Probe,
    Bridge {
        host: String,
        port: u16,
    },
    Runtime {
        host: String,
        port: u16,
    },
    Relay {
        host: String,
        port: u16,
    },
    Mcp {
        host: String,
        port: u16,
    },
    Daemon {
        host: String,
        bridge_port: u16,
        runtime_port: u16,
        relay_port: u16,
        mcp_port: u16,
    },
    Start {
        host: String,
        bridge_port: u16,
        runtime_port: u16,
        relay_port: u16,
        mcp_port: u16,
        web_port: u16,
        web_dir: Option<PathBuf>,
        open_browser: bool,
    },
    Headless {
        prompt: String,
    },
    Version,
    Help,
}

pub fn host_platform_adapter() -> Box<dyn PlatformAdapter> {
    #[cfg(target_os = "macos")]
    {
        Box::new(mateone_macos::MacOsPlatformAdapter::new())
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(mateone_linux::LinuxPlatformAdapter::new())
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(mateone_windows::WindowsPlatformAdapter::new())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        Box::new(mateone_core::platform::StubPlatformAdapter::new(
            mateone_core::platform::PlatformKind::Linux,
        ))
    }
}

pub fn parse_args<I>(args: I) -> Result<CliCommand, String>
where
    I: IntoIterator<Item = String>,
{
    let items: Vec<String> = args.into_iter().collect();
    if items.is_empty() {
        return Ok(CliCommand::Help);
    }

    let parse_port = |flag: &str, idx: usize| -> Result<u16, String> {
        let val = items
            .get(idx + 1)
            .ok_or_else(|| format!("Missing value for {flag}"))?;
        val.parse::<u16>()
            .map_err(|_| format!("Invalid port for {flag}: {val}"))
    };
    let parse_host = |flag: &str, idx: usize| -> Result<String, String> {
        let val = items
            .get(idx + 1)
            .ok_or_else(|| format!("Missing value for {flag}"))?;
        validate_bind_host(val)
    };

    match items[0].as_str() {
        "probe" => Ok(CliCommand::Probe),
        "version" | "--version" | "-V" => Ok(CliCommand::Version),
        "help" | "--help" | "-h" => Ok(CliCommand::Help),
        "bridge" | "runtime" | "relay" | "mcp" => {
            let mut host = validate_bind_host(&default_bind_host())?;
            let mut port = match items[0].as_str() {
                "bridge" => default_port_from_env("MATEONE_BRIDGE_PORT", DEFAULT_BRIDGE_PORT),
                "runtime" => default_port_from_env("MATEONE_RUNTIME_PORT", DEFAULT_RUNTIME_PORT),
                "relay" => default_port_from_env("MATEONE_RELAY_PORT", DEFAULT_RELAY_PORT),
                _ => default_port_from_env("MATEONE_MCP_PORT", DEFAULT_MCP_PORT),
            };
            let mut i = 1;
            while i < items.len() {
                if items[i] == "--port" || items[i] == "-p" {
                    port = parse_port(&items[i], i)?;
                    i += 2;
                } else if items[i] == "--host" || items[i] == "-H" {
                    host = parse_host(&items[i], i)?;
                    i += 2;
                } else {
                    return Err(format!("Unknown argument: {}", items[i]));
                }
            }
            Ok(match items[0].as_str() {
                "bridge" => CliCommand::Bridge { host, port },
                "runtime" => CliCommand::Runtime { host, port },
                "relay" => CliCommand::Relay { host, port },
                _ => CliCommand::Mcp { host, port },
            })
        }
        "daemon" => {
            let mut host = validate_bind_host(&default_bind_host())?;
            let mut bridge_port =
                default_port_from_env("MATEONE_BRIDGE_PORT", DEFAULT_BRIDGE_PORT);
            let mut runtime_port =
                default_port_from_env("MATEONE_RUNTIME_PORT", DEFAULT_RUNTIME_PORT);
            let mut relay_port = default_port_from_env("MATEONE_RELAY_PORT", DEFAULT_RELAY_PORT);
            let mut mcp_port = default_port_from_env("MATEONE_MCP_PORT", DEFAULT_MCP_PORT);
            let mut i = 1;
            while i < items.len() {
                match items[i].as_str() {
                    "--host" | "-H" => {
                        host = parse_host(&items[i], i)?;
                        i += 2;
                    }
                    "--bridge-port" => {
                        bridge_port = parse_port("--bridge-port", i)?;
                        i += 2;
                    }
                    "--runtime-port" => {
                        runtime_port = parse_port("--runtime-port", i)?;
                        i += 2;
                    }
                    "--relay-port" => {
                        relay_port = parse_port("--relay-port", i)?;
                        i += 2;
                    }
                    "--mcp-port" => {
                        mcp_port = parse_port("--mcp-port", i)?;
                        i += 2;
                    }
                    other => return Err(format!("Unknown daemon argument: {other}")),
                }
            }
            Ok(CliCommand::Daemon {
                host,
                bridge_port,
                runtime_port,
                relay_port,
                mcp_port,
            })
        }
        "start" => {
            let mut host = validate_bind_host(&default_bind_host())?;
            let mut bridge_port =
                default_port_from_env("MATEONE_BRIDGE_PORT", DEFAULT_BRIDGE_PORT);
            let mut runtime_port =
                default_port_from_env("MATEONE_RUNTIME_PORT", DEFAULT_RUNTIME_PORT);
            let mut relay_port = default_port_from_env("MATEONE_RELAY_PORT", DEFAULT_RELAY_PORT);
            let mut mcp_port = default_port_from_env("MATEONE_MCP_PORT", DEFAULT_MCP_PORT);
            let mut web_port = default_port_from_env("MATEONE_WEB_PORT", DEFAULT_WEB_PORT);
            let mut web_dir = std::env::var("MATEONE_WEB_DIR")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
                .map(PathBuf::from);
            let mut open_browser = false;
            let mut i = 1;
            while i < items.len() {
                match items[i].as_str() {
                    "--host" | "-H" => {
                        host = parse_host(&items[i], i)?;
                        i += 2;
                    }
                    "--bridge-port" => {
                        bridge_port = parse_port("--bridge-port", i)?;
                        i += 2;
                    }
                    "--runtime-port" => {
                        runtime_port = parse_port("--runtime-port", i)?;
                        i += 2;
                    }
                    "--relay-port" => {
                        relay_port = parse_port("--relay-port", i)?;
                        i += 2;
                    }
                    "--mcp-port" => {
                        mcp_port = parse_port("--mcp-port", i)?;
                        i += 2;
                    }
                    "--web-port" => {
                        web_port = parse_port("--web-port", i)?;
                        i += 2;
                    }
                    "--web-dir" => {
                        let val = items
                            .get(i + 1)
                            .ok_or_else(|| "Missing value for --web-dir".to_string())?;
                        web_dir = Some(PathBuf::from(val));
                        i += 2;
                    }
                    "--open" => {
                        open_browser = true;
                        i += 1;
                    }
                    other => return Err(format!("Unknown start argument: {other}")),
                }
            }
            Ok(CliCommand::Start {
                host,
                bridge_port,
                runtime_port,
                relay_port,
                mcp_port,
                web_port,
                web_dir,
                open_browser,
            })
        }
        "headless" => {
            if items.len() < 2 {
                return Err("headless requires a prompt argument".to_string());
            }
            let prompt = items[1..].join(" ");
            if prompt.trim().is_empty() {
                return Err("headless prompt must not be empty".to_string());
            }
            Ok(CliCommand::Headless { prompt })
        }
        other => Err(format!("Unknown subcommand: {other}")),
    }
}

pub fn run_probe() -> Value {
    let adapter = host_platform_adapter();
    let paths = adapter.paths();
    let caps = adapter.capabilities();
    let appearance = adapter.system_appearance();
    json!({
        "service": "mateone-cli",
        "version": env!("CARGO_PKG_VERSION"),
        "platform": adapter.kind(),
        "appearance": appearance,
        "capabilities": caps,
        "paths": paths,
        "defaultPorts": {
            "bridge": DEFAULT_BRIDGE_PORT,
            "runtime": DEFAULT_RUNTIME_PORT,
            "relay": DEFAULT_RELAY_PORT,
            "mcp": DEFAULT_MCP_PORT,
        }
    })
}

pub fn run_headless(prompt: &str) -> Value {
    let registry = SessionRegistry::new();
    let cwd = std::env::current_dir()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|_| ".".to_string());
    let snap = registry.create_session(None, HarnessKind::Native, cwd, Some(64));
    let events = registry
        .execute_turn(
            &snap.session_id,
            &TurnRequest {
                prompt: prompt.to_string(),
                model: None,
                system_prompt: None,
            },
        )
        .unwrap_or_default();
    let detail = registry.get_session(&snap.session_id, 8);
    json!({
        "sessionId": snap.session_id,
        "harness": snap.harness,
        "eventsCount": events.len(),
        "events": events,
        "transcript": detail.map(|d| d.recent_transcript).unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cli_subcommands_and_flags() {
        assert_eq!(DEFAULT_BRIDGE_PORT, 8081);
        assert_eq!(DEFAULT_RUNTIME_PORT, 8082);
        assert_eq!(DEFAULT_RELAY_PORT, 8083);
        assert_eq!(DEFAULT_MCP_PORT, 8084);
        assert_eq!(
            default_port_from_env_with("MATEONE_MCP_PORT", DEFAULT_MCP_PORT, |_| Some("9094".to_string())),
            9094
        );
        assert_eq!(
            default_port_from_env_with("MATEONE_MCP_PORT", DEFAULT_MCP_PORT, |_| Some("invalid".to_string())),
            8084
        );

        assert_eq!(parse_args(["probe".to_string()]).unwrap(), CliCommand::Probe);
        assert_eq!(
            parse_args([
                "daemon".to_string(),
                "--mcp-port".to_string(),
                "8094".to_string()
            ])
            .unwrap(),
            CliCommand::Daemon {
                host: DEFAULT_BIND_HOST.to_string(),
                bridge_port: DEFAULT_BRIDGE_PORT,
                runtime_port: DEFAULT_RUNTIME_PORT,
                relay_port: DEFAULT_RELAY_PORT,
                mcp_port: 8094,
            }
        );
        assert_eq!(
            parse_args([
                "daemon".to_string(),
                "--host".to_string(),
                "0.0.0.0".to_string(),
                "--bridge-port".to_string(),
                "8091".to_string(),
            ])
            .unwrap(),
            CliCommand::Daemon {
                host: "0.0.0.0".to_string(),
                bridge_port: 8091,
                runtime_port: DEFAULT_RUNTIME_PORT,
                relay_port: DEFAULT_RELAY_PORT,
                mcp_port: DEFAULT_MCP_PORT,
            }
        );
        assert_eq!(
            parse_args([
                "bridge".to_string(),
                "--host".to_string(),
                "0.0.0.0".to_string(),
                "--port".to_string(),
                "8081".to_string(),
            ])
            .unwrap(),
            CliCommand::Bridge {
                host: "0.0.0.0".to_string(),
                port: 8081,
            }
        );
        assert!(parse_args([
            "daemon".to_string(),
            "--host".to_string(),
            "not-an-ip".to_string(),
        ])
        .is_err());
        assert_eq!(
            parse_args(["headless".to_string(), "check".to_string(), "status".to_string()]).unwrap(),
            CliCommand::Headless {
                prompt: "check status".to_string(),
            }
        );
        assert_eq!(
            parse_args([
                "start".to_string(),
                "--web-port".to_string(),
                "3001".to_string(),
                "--web-dir".to_string(),
                "/tmp/dist".to_string(),
                "--open".to_string(),
            ])
            .unwrap(),
            CliCommand::Start {
                host: DEFAULT_BIND_HOST.to_string(),
                bridge_port: DEFAULT_BRIDGE_PORT,
                runtime_port: DEFAULT_RUNTIME_PORT,
                relay_port: DEFAULT_RELAY_PORT,
                mcp_port: DEFAULT_MCP_PORT,
                web_port: 3001,
                web_dir: Some(PathBuf::from("/tmp/dist")),
                open_browser: true,
            }
        );
        assert!(parse_args(["start".to_string(), "--web-dir".to_string()]).is_err());
    }

    #[test]
    fn run_probe_and_headless_return_structured_json() {
        let probe = run_probe();
        assert_eq!(probe["service"], "mateone-cli");
        assert_eq!(probe["defaultPorts"]["mcp"], DEFAULT_MCP_PORT);

        let headless = run_headless("summarize workspace");
        assert!(headless["eventsCount"].as_u64().unwrap_or(0) >= 1);
    }
}
