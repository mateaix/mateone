use mateone_agent_runtime::harness::{HarnessKind, TurnRequest};
use mateone_agent_runtime::registry::SessionRegistry;
use mateone_core::platform::PlatformAdapter;
use serde_json::{json, Value};

pub const DEFAULT_BRIDGE_PORT: u16 = 4900;
pub const DEFAULT_RUNTIME_PORT: u16 = 4901;
pub const DEFAULT_RELAY_PORT: u16 = 4902;
pub const DEFAULT_MCP_PORT: u16 = 4903;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliCommand {
    Probe,
    Bridge {
        port: u16,
    },
    Runtime {
        port: u16,
    },
    Relay {
        port: u16,
    },
    Mcp {
        port: u16,
    },
    Daemon {
        bridge_port: u16,
        runtime_port: u16,
        relay_port: u16,
        mcp_port: u16,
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

    match items[0].as_str() {
        "probe" => Ok(CliCommand::Probe),
        "version" | "--version" | "-V" => Ok(CliCommand::Version),
        "help" | "--help" | "-h" => Ok(CliCommand::Help),
        "bridge" | "runtime" | "relay" | "mcp" => {
            let mut port = match items[0].as_str() {
                "bridge" => DEFAULT_BRIDGE_PORT,
                "runtime" => DEFAULT_RUNTIME_PORT,
                "relay" => DEFAULT_RELAY_PORT,
                _ => DEFAULT_MCP_PORT,
            };
            let mut i = 1;
            while i < items.len() {
                if items[i] == "--port" || items[i] == "-p" {
                    port = parse_port(&items[i], i)?;
                    i += 2;
                } else {
                    return Err(format!("Unknown argument: {}", items[i]));
                }
            }
            Ok(match items[0].as_str() {
                "bridge" => CliCommand::Bridge { port },
                "runtime" => CliCommand::Runtime { port },
                "relay" => CliCommand::Relay { port },
                _ => CliCommand::Mcp { port },
            })
        }
        "daemon" => {
            let mut bridge_port = DEFAULT_BRIDGE_PORT;
            let mut runtime_port = DEFAULT_RUNTIME_PORT;
            let mut relay_port = DEFAULT_RELAY_PORT;
            let mut mcp_port = DEFAULT_MCP_PORT;
            let mut i = 1;
            while i < items.len() {
                match items[i].as_str() {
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
                bridge_port,
                runtime_port,
                relay_port,
                mcp_port,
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
        assert_eq!(parse_args(["probe".to_string()]).unwrap(), CliCommand::Probe);
        assert_eq!(
            parse_args([
                "daemon".to_string(),
                "--mcp-port".to_string(),
                "4913".to_string()
            ])
            .unwrap(),
            CliCommand::Daemon {
                bridge_port: DEFAULT_BRIDGE_PORT,
                runtime_port: DEFAULT_RUNTIME_PORT,
                relay_port: DEFAULT_RELAY_PORT,
                mcp_port: 4913,
            }
        );
        assert_eq!(
            parse_args(["headless".to_string(), "check".to_string(), "status".to_string()]).unwrap(),
            CliCommand::Headless {
                prompt: "check status".to_string(),
            }
        );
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
