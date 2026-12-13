use serde::Serialize;
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub is_desktop: bool,
    pub platform: &'static str,
    pub daemon_managed: bool,
    pub daemon_pid: Option<u32>,
    pub bridge_port: u16,
    pub runtime_port: u16,
    pub relay_port: u16,
    pub mcp_port: u16,
}

struct DaemonSupervisorState {
    child: Mutex<Option<Child>>,
    bridge_port: u16,
    runtime_port: u16,
    relay_port: u16,
    mcp_port: u16,
}

impl Default for DaemonSupervisorState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            bridge_port: 8081,
            runtime_port: 8082,
            relay_port: 8083,
            mcp_port: 8084,
        }
    }
}

fn port_in_use(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(120),
    )
    .is_ok()
}

fn find_mateone_cli_binary() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("MATEONE_CLI_BIN") {
        let p = PathBuf::from(explicit);
        if p.exists() {
            return Some(p);
        }
    }

    let bin_names: &[&str] = if cfg!(windows) {
        &["mateone.exe", "mateone-cli.exe"]
    } else {
        &["mateone", "mateone-cli"]
    };

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in bin_names {
                let sibling = dir.join(name);
                if sibling.exists() {
                    return Some(sibling);
                }
            }
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    for rel_dir in ["../../../rust/target/release", "../../../rust/target/debug"] {
        for name in bin_names {
            let candidate = manifest_dir.join(rel_dir).join(name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    None
}

fn spawn_local_daemon(state: &DaemonSupervisorState) {
    // Skip spawning if the user already started mateone daemon externally.
    if port_in_use(state.bridge_port) && port_in_use(state.runtime_port) {
        return;
    }

    let mut guard = state.child.lock().expect("daemon mutex");
    if guard.is_some() {
        return;
    }

    let mut cmd = if let Some(bin) = find_mateone_cli_binary() {
        Command::new(bin)
    } else {
        Command::new(if cfg!(windows) {
            "mateone.exe"
        } else {
            "mateone"
        })
    };

    cmd.args([
        "daemon",
        "--bridge-port",
        &state.bridge_port.to_string(),
        "--runtime-port",
        &state.runtime_port.to_string(),
        "--relay-port",
        &state.relay_port.to_string(),
        "--mcp-port",
        &state.mcp_port.to_string(),
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    if let Ok(child) = cmd.spawn() {
        *guard = Some(child);
    }
}

fn stop_local_daemon(state: &DaemonSupervisorState) {
    let mut guard = state.child.lock().expect("daemon mutex");
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[tauri::command]
fn get_desktop_runtime_info(state: tauri::State<'_, DaemonSupervisorState>) -> DesktopRuntimeInfo {
    let mut guard = state.child.lock().expect("daemon mutex");
    let pid = match guard.as_mut() {
        Some(child) => match child.try_wait() {
            Ok(Some(_)) => {
                *guard = None;
                None
            }
            Ok(None) | Err(_) => Some(child.id()),
        },
        None => None,
    };

    DesktopRuntimeInfo {
        is_desktop: true,
        platform: std::env::consts::OS,
        daemon_managed: pid.is_some(),
        daemon_pid: pid,
        bridge_port: state.bridge_port,
        runtime_port: state.runtime_port,
        relay_port: state.relay_port,
        mcp_port: state.mcp_port,
    }
}

#[tauri::command]
fn restart_local_daemon(state: tauri::State<'_, DaemonSupervisorState>) -> DesktopRuntimeInfo {
    stop_local_daemon(&state);
    spawn_local_daemon(&state);
    get_desktop_runtime_info(state)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(DaemonSupervisorState::default())
        .setup(|app| {
            let state = app.state::<DaemonSupervisorState>();
            spawn_local_daemon(&state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            restart_local_daemon
        ])
        .build(tauri::generate_context!())
        .expect("error while building MateOne desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            let state = app_handle.state::<DaemonSupervisorState>();
            stop_local_daemon(&state);
        }
    });
}
