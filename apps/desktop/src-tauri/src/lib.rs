mod drag_drop;
mod open_files;
mod ssh_bridge;

use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{Manager, RunEvent};
use tauri_plugin_updater::UpdaterExt;

const MAX_DAEMON_LOG_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub is_desktop: bool,
    pub platform: &'static str,
    pub app_version: &'static str,
    pub custom_titlebar: bool,
    pub daemon_managed: bool,
    pub daemon_pid: Option<u32>,
    pub daemon_log_path: Option<String>,
    pub bridge_port: u16,
    pub runtime_port: u16,
    pub relay_port: u16,
    pub mcp_port: u16,
}

fn use_custom_titlebar() -> bool {
    if cfg!(target_os = "macos") {
        true
    } else if cfg!(any(target_os = "windows", target_os = "linux")) {
        std::env::var("MATEONE_NATIVE_TITLEBAR")
            .map(|v| v.trim() != "1")
            .unwrap_or(true)
    } else {
        false
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopUpdateCheckResult {
    pub current_version: String,
    pub update_available: bool,
    pub latest_version: Option<String>,
    pub release_date: Option<String>,
    pub release_notes: Option<String>,
    pub checked_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopUpdateInstallResult {
    pub installed: bool,
    pub version: Option<String>,
    pub message: String,
}

struct DaemonSupervisorState {
    child: Mutex<Option<Child>>,
    daemon_log_path: Mutex<Option<PathBuf>>,
    bridge_port: u16,
    runtime_port: u16,
    relay_port: u16,
    mcp_port: u16,
}

impl Default for DaemonSupervisorState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            daemon_log_path: Mutex::new(None),
            bridge_port: 8081,
            runtime_port: 8082,
            relay_port: 8083,
            mcp_port: 8084,
        }
    }
}

pub fn build_enriched_path(current_path: Option<&str>, home_dir: Option<&Path>) -> String {
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut entries: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_path = |p: &str| {
        let trimmed = p.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            entries.push(trimmed.to_string());
        }
    };

    if let Some(existing) = current_path {
        for segment in existing.split(sep) {
            push_path(segment);
        }
    }

    if !cfg!(windows) {
        for sys in ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin"] {
            push_path(sys);
        }
        if let Some(home) = home_dir {
            for rel in [
                ".local/bin",
                ".cargo/bin",
                ".volta/bin",
                ".local/share/mise/shims",
                ".nvm/current/bin",
                ".bun/bin",
            ] {
                push_path(&home.join(rel).to_string_lossy());
            }
        }
    } else if let Some(home) = home_dir {
        for rel in [".cargo\\bin", ".volta\\bin", ".local\\bin"] {
            push_path(&home.join(rel).to_string_lossy());
        }
    }

    entries.join(sep)
}

fn user_home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub fn rotate_log_if_oversized(log_path: &Path, max_bytes: u64) {
    if let Ok(meta) = fs::metadata(log_path) {
        if meta.len() > max_bytes {
            let rotated = log_path.with_extension("log.1");
            let _ = fs::remove_file(&rotated);
            let _ = fs::rename(log_path, rotated);
        }
    }
}

fn open_daemon_log_file() -> Option<(PathBuf, File, File)> {
    let base_dir = std::env::var_os("MATEONE_DATA_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| user_home_dir().map(|h| h.join(".mateone")))?;
    let log_dir = base_dir.join("logs");
    if fs::create_dir_all(&log_dir).is_err() {
        return None;
    }
    let log_path = log_dir.join("desktop-daemon.log");
    rotate_log_if_oversized(&log_path, MAX_DAEMON_LOG_BYTES);
    let stdout_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .ok()?;
    let stderr_file = stdout_file.try_clone().ok()?;
    Some((log_path, stdout_file, stderr_file))
}

pub fn port_is_mateone_healthy(port: u16, expected_service: &str) -> bool {
    let Ok(addr) = format!("127.0.0.1:{port}").parse() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(180)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(180)));
    let req = format!(
        "GET /health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut acc = Vec::with_capacity(512);
    let mut buf = [0u8; 512];
    while acc.len() < 2048 {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                acc.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&acc);
                if (text.starts_with("HTTP/1.1 200") || text.starts_with("HTTP/1.0 200"))
                    && (expected_service.is_empty() || text.contains(expected_service))
                {
                    return true;
                }
            }
        }
    }
    let text = String::from_utf8_lossy(&acc);
    (text.starts_with("HTTP/1.1 200") || text.starts_with("HTTP/1.0 200"))
        && (expected_service.is_empty() || text.contains(expected_service))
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
            if let Ok(entries) = fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if fname.starts_with("mateone-") && entry.path().is_file() {
                        return Some(entry.path());
                    }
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
    // Skip spawning only when both bridge and runtime ports confirm MateOne /health identity.
    if port_is_mateone_healthy(state.bridge_port, "mateone-llm-bridge")
        && port_is_mateone_healthy(state.runtime_port, "mateone-agent-runtime")
    {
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

    let enriched_path = build_enriched_path(
        std::env::var("PATH").ok().as_deref(),
        user_home_dir().as_deref(),
    );
    if !enriched_path.is_empty() {
        cmd.env("PATH", enriched_path);
    }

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
    ]);

    if let Some((log_path, out_f, err_f)) = open_daemon_log_file() {
        *state.daemon_log_path.lock().expect("log path mutex") = Some(log_path);
        cmd.stdout(Stdio::from(out_f)).stderr(Stdio::from(err_f));
    } else {
        cmd.stdout(Stdio::null()).stderr(Stdio::null());
    }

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
        #[cfg(unix)]
        {
            let pid = child.id().to_string();
            let kill_bin = if Path::new("/bin/kill").exists() {
                "/bin/kill"
            } else {
                "kill"
            };
            let _ = Command::new(kill_bin).args(["-TERM", &pid]).status();
            let deadline = Instant::now() + Duration::from_secs(2);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = child.try_wait() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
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
    let log_path = state
        .daemon_log_path
        .lock()
        .expect("log path mutex")
        .as_ref()
        .map(|p| p.to_string_lossy().to_string());

    DesktopRuntimeInfo {
        is_desktop: true,
        platform: std::env::consts::OS,
        app_version: env!("CARGO_PKG_VERSION"),
        custom_titlebar: use_custom_titlebar(),
        daemon_managed: pid.is_some(),
        daemon_pid: pid,
        daemon_log_path: log_path,
        bridge_port: state.bridge_port,
        runtime_port: state.runtime_port,
        relay_port: state.relay_port,
        mcp_port: state.mcp_port,
    }
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
async fn check_desktop_update(app: tauri::AppHandle) -> Result<DesktopUpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    let updater = app
        .updater()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?;
    let checked_at_ms = current_epoch_ms();

    if let Some(u) = update {
        Ok(DesktopUpdateCheckResult {
            current_version,
            update_available: true,
            latest_version: Some(u.version),
            release_date: u.date.map(|d| d.to_string()),
            release_notes: u.body,
            checked_at_ms,
        })
    } else {
        Ok(DesktopUpdateCheckResult {
            current_version,
            update_available: false,
            latest_version: None,
            release_date: None,
            release_notes: None,
            checked_at_ms,
        })
    }
}

#[tauri::command]
async fn install_desktop_update(
    app: tauri::AppHandle,
    state: tauri::State<'_, DaemonSupervisorState>,
) -> Result<DesktopUpdateInstallResult, String> {
    let updater = app
        .updater()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?
    else {
        return Ok(DesktopUpdateInstallResult {
            installed: false,
            version: None,
            message: "Already on the latest version.".to_string(),
        });
    };

    let target_version = update.version.clone();
    // Stop managed local Rust sidecar before replacing binaries to avoid file locks.
    stop_local_daemon(&state);

    if let Err(err) = update.download_and_install(|_, _| {}, || {}).await {
        spawn_local_daemon(&state);
        return Err(format!("Failed to install update {target_version}: {err}"));
    }

    app.restart();
}

#[tauri::command]
fn restart_local_daemon(state: tauri::State<'_, DaemonSupervisorState>) -> DesktopRuntimeInfo {
    stop_local_daemon(&state);
    spawn_local_daemon(&state);
    get_desktop_runtime_info(state)
}

pub fn normalize_picked_dir(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed == "/" {
        return Some("/".to_string());
    }
    #[cfg(windows)]
    {
        let stripped = trimmed.trim_end_matches(['\\', '/']);
        if stripped.len() == 2 && stripped.as_bytes()[1] == b':' {
            return Some(format!("{stripped}\\"));
        }
        return if stripped.is_empty() {
            None
        } else {
            Some(stripped.to_string())
        };
    }
    #[cfg(not(windows))]
    {
        let stripped = trimmed.trim_end_matches('/');
        if stripped.is_empty() {
            Some("/".to_string())
        } else {
            Some(stripped.to_string())
        }
    }
}

#[tauri::command]
async fn pick_workspace_directory(initial_dir: Option<String>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let valid_initial = initial_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "." && Path::new(s).is_dir())
            .map(str::to_string);

        #[cfg(target_os = "macos")]
        {
            let script = r#"
on run argv
  if (count of argv) > 0 and (item 1 of argv) is not "" then
    try
      set defaultLoc to POSIX file (item 1 of argv) as alias
      set picked to choose folder with prompt "Select Project Folder" default location defaultLoc
      return POSIX path of picked
    end try
  end if
  set picked to choose folder with prompt "Select Project Folder"
  return POSIX path of picked
end run
"#;
            let mut cmd = Command::new("/usr/bin/osascript");
            cmd.arg("-e").arg(script);
            if let Some(dir) = valid_initial {
                cmd.arg(dir);
            }
            let out = cmd.output().ok()?;
            if !out.status.success() {
                return None;
            }
            let stdout = String::from_utf8_lossy(&out.stdout);
            normalize_picked_dir(&stdout)
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Select Project Folder'
$dlg.ShowNewFolderButton = $true
if ($env:MATEONE_PICK_INIT -and (Test-Path -LiteralPath $env:MATEONE_PICK_INIT)) {
  $dlg.SelectedPath = $env:MATEONE_PICK_INIT
}
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::Out.Write($dlg.SelectedPath)
}
"#;
            let mut cmd = Command::new("powershell");
            cmd.args(["-NoProfile", "-STA", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW);
            if let Some(dir) = valid_initial {
                cmd.env("MATEONE_PICK_INIT", dir);
            }
            let out = cmd.output().ok()?;
            if !out.status.success() {
                return None;
            }
            let stdout = String::from_utf8_lossy(&out.stdout);
            normalize_picked_dir(&stdout)
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let mut zenity = Command::new("zenity");
            zenity.args(["--file-selection", "--directory", "--title=Select Project Folder"]);
            if let Some(ref dir) = valid_initial {
                zenity.arg(format!("--filename={dir}/"));
            }
            if let Ok(out) = zenity.output() {
                if out.status.success() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    if let Some(norm) = normalize_picked_dir(&stdout) {
                        return Some(norm);
                    }
                }
            }
            let mut kdialog = Command::new("kdialog");
            kdialog.arg("--getexistingdirectory");
            if let Some(dir) = valid_initial {
                kdialog.arg(dir);
            }
            let out = kdialog.output().ok()?;
            if !out.status.success() {
                return None;
            }
            let stdout = String::from_utf8_lossy(&out.stdout);
            normalize_picked_dir(&stdout)
        }
    })
    .await
    .ok()
    .flatten()
}

pub fn resolve_reveal_parent(path: &Path) -> Option<PathBuf> {
    if path.as_os_str().is_empty() {
        return None;
    }
    if path.is_dir() {
        return Some(path.to_path_buf());
    }
    path.parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
}

#[tauri::command]
async fn reveal_path_in_file_manager(path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return false;
        }
        let target = PathBuf::from(trimmed);
        if !target.exists() {
            return false;
        }
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .args(["-R", trimmed])
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(target_os = "windows")]
        {
            let norm = trimmed.replace('/', "\\");
            Command::new("explorer")
                .arg(format!("/select,{norm}"))
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            let Some(parent) = resolve_reveal_parent(&target) else {
                return false;
            };
            Command::new("xdg-open")
                .arg(parent)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
async fn open_path_in_editor(path: String, line: Option<u32>) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return false;
        }
        let target = PathBuf::from(trimmed);
        if !target.exists() {
            return false;
        }
        let goto_arg = match line {
            Some(l) if l > 0 => format!("{trimmed}:{l}"),
            _ => trimmed.to_string(),
        };
        if let Ok(status) = Command::new("code").args(["--goto", &goto_arg]).status() {
            if status.success() {
                return true;
            }
        }
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .arg(trimmed)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(target_os = "windows")]
        {
            Command::new("cmd")
                .args(["/C", "start", "", trimmed])
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            Command::new("xdg-open")
                .arg(trimmed)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
fn desktop_window_minimize(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn desktop_window_toggle_maximize(window: tauri::Window) -> bool {
    let currently_max = window.is_maximized().unwrap_or(false);
    if currently_max {
        let _ = window.unmaximize();
        false
    } else {
        let _ = window.maximize();
        true
    }
}

#[tauri::command]
fn desktop_window_is_maximized(window: tauri::Window) -> bool {
    window.is_maximized().unwrap_or(false)
}

#[tauri::command]
fn desktop_window_is_fullscreen(window: tauri::Window) -> bool {
    window.is_fullscreen().unwrap_or(false)
}

#[tauri::command]
fn desktop_window_close(window: tauri::Window) {
    let _ = window.close();
}

fn should_hide_on_close_request(window_label: &str, is_macos: bool) -> bool {
    is_macos && window_label == "main"
}

#[tauri::command]
fn desktop_window_start_dragging(window: tauri::Window) {
    let _ = window.start_dragging();
}

#[tauri::command]
fn desktop_print_webview(window: tauri::WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|e| format!("Failed to open print dialog: {e}"))
}

pub fn validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty".to_string());
    }
    if trimmed.len() > 4096 {
        return Err("URL is too long".to_string());
    }
    if trimmed.chars().any(|c| c == '\r' || c == '\n' || c == '\0') {
        return Err("URL contains invalid control characters".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("Only http:// and https:// URLs are allowed".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_url(&url)?;
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(&safe_url);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &safe_url]);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(&safe_url);
        c
    };
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to open URL: {e}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cli_paths = open_files::extract_cli_open_paths(std::env::args().skip(1));
    if !cli_paths.is_empty() && open_files::try_forward_paths_to_running_instance(&cli_paths) {
        return;
    }
    let initial_open_targets = open_files::resolve_open_code_targets(&cli_paths);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(DaemonSupervisorState::default())
        .manage(open_files::OpenFilesState::with_initial_targets(initial_open_targets))
        .manage(drag_drop::DragDropState::default())
        .manage(ssh_bridge::SshDesktopState::open_default())
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::DragDrop(drag_ev) => {
                window
                    .app_handle()
                    .state::<drag_drop::DragDropState>()
                    .handle_window_event(drag_ev);
            }
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if should_hide_on_close_request(window.label(), cfg!(target_os = "macos")) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            _ => {}
        })
        .setup(|app| {
            let state = app.state::<DaemonSupervisorState>();
            spawn_local_daemon(&state);
            open_files::start_single_instance_listener(app.handle().clone());
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            if use_custom_titlebar() {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_decorations(false);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            restart_local_daemon,
            check_desktop_update,
            install_desktop_update,
            pick_workspace_directory,
            reveal_path_in_file_manager,
            open_path_in_editor,
            open_external_url,
            desktop_window_minimize,
            desktop_window_toggle_maximize,
            desktop_window_is_maximized,
            desktop_window_is_fullscreen,
            desktop_window_close,
            desktop_window_start_dragging,
            desktop_print_webview,
            open_files::subscribe_open_code_files,
            open_files::resolve_open_code_targets_cmd,
            drag_drop::subscribe_desktop_drag_drop,
            drag_drop::read_dropped_local_files,
            ssh_bridge::ssh_platform_profile,
            ssh_bridge::ssh_list_hosts,
            ssh_bridge::ssh_upsert_host,
            ssh_bridge::ssh_delete_host,
            ssh_bridge::ssh_import_ssh_config,
            ssh_bridge::ssh_sync_local_config,
            ssh_bridge::ssh_list_local_keys,
            ssh_bridge::ssh_generate_local_key,
            ssh_bridge::ssh_test_draft_host,
            ssh_bridge::ssh_connect_host,
            ssh_bridge::ssh_disconnect_host,
            ssh_bridge::ssh_pty_open,
            ssh_bridge::ssh_pty_write,
            ssh_bridge::ssh_pty_resize,
            ssh_bridge::ssh_pty_close,
            ssh_bridge::ssh_sftp_list,
            ssh_bridge::ssh_sftp_read,
            ssh_bridge::ssh_sftp_write,
            ssh_bridge::ssh_sftp_mkdir,
            ssh_bridge::ssh_sftp_remove,
            ssh_bridge::ssh_sftp_rename,
            ssh_bridge::ssh_sftp_upload,
            ssh_bridge::ssh_sftp_download,
            ssh_bridge::ssh_sftp_upload_local,
            ssh_bridge::ssh_sftp_download_local,
            ssh_bridge::ssh_local_fs_list,
            ssh_bridge::ssh_local_fs_mkdir,
            ssh_bridge::ssh_list_host_keys,
            ssh_bridge::ssh_remove_host_key,
            ssh_bridge::ssh_push_exec_script,
            ssh_bridge::ssh_collect_metrics,
            ssh_bridge::ssh_tail_logs,
            ssh_bridge::ssh_manage_service,
            ssh_bridge::ssh_probe_containers,
            ssh_bridge::ssh_batch_exec,
            ssh_bridge::ssh_review_propose,
            ssh_bridge::ssh_review_list,
            ssh_bridge::ssh_review_decide,
            ssh_bridge::ssh_audit_query,
            ssh_bridge::ssh_recordings_list,
            ssh_bridge::ssh_recording_load,
            ssh_bridge::ssh_recording_export_cast
        ])
        .build(tauri::generate_context!())
        .expect("error while building MateOne desktop application");

    app.run(|app_handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            open_files::focus_main_window(app_handle);
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        RunEvent::Opened { urls } => {
            let raws: Vec<String> = urls.into_iter().map(|u| u.to_string()).collect();
            let targets = open_files::resolve_open_code_targets(&raws);
            if !targets.is_empty() {
                app_handle.state::<open_files::OpenFilesState>().push_targets(targets);
            }
            open_files::focus_main_window(app_handle);
        }
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
            open_files::cleanup_single_instance_lock();
            let state = app_handle.state::<DaemonSupervisorState>();
            stop_local_daemon(&state);
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn enriches_path_without_duplicates() {
        let home = PathBuf::from("/Users/tester");
        let built = build_enriched_path(Some("/usr/bin:/usr/local/bin"), Some(&home));
        let sep = if cfg!(windows) { ';' } else { ':' };
        let parts: Vec<&str> = built.split(sep).collect();
        assert!(parts.contains(&"/usr/bin"));
        assert!(parts.contains(&"/usr/local/bin"));
        if !cfg!(windows) {
            assert!(parts.contains(&"/opt/homebrew/bin"));
            assert!(parts.contains(&"/Users/tester/.cargo/bin"));
        }
        assert_eq!(
            parts.iter().filter(|&&p| p == "/usr/local/bin").count(),
            1
        );
    }

    #[test]
    fn rotates_oversized_log_file() {
        let dir = std::env::temp_dir().join(format!("mo-desk-log-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let log = dir.join("desktop-daemon.log");
        fs::write(&log, vec![b'x'; 256]).unwrap();
        rotate_log_if_oversized(&log, 100);
        assert!(!log.exists());
        assert!(dir.join("desktop-daemon.log.1").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn detects_healthy_mateone_http_endpoint_with_service_signature() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            for idx in 0..2 {
                if let Ok((mut sock, _)) = listener.accept() {
                    let mut req = [0u8; 256];
                    let _ = sock.read(&mut req);
                    if idx == 0 {
                        let body = r#"{"status":"ok","service":"mateone-agent-runtime"}"#;
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = sock.write_all(resp.as_bytes());
                    } else {
                        let body = r#"{"status":"ok","service":"other-service"}"#;
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = sock.write_all(resp.as_bytes());
                    }
                }
            }
        });
        assert!(port_is_mateone_healthy(port, "mateone-agent-runtime"));
        assert!(!port_is_mateone_healthy(port, "mateone-agent-runtime"));
        let _ = handle.join();
    }

    #[test]
    fn normalizes_picked_directory_paths() {
        assert_eq!(normalize_picked_dir(""), None);
        assert_eq!(normalize_picked_dir("   \n"), None);
        assert_eq!(normalize_picked_dir("/"), Some("/".to_string()));
        assert_eq!(
            normalize_picked_dir("/Users/demo/my-repo/\n"),
            Some("/Users/demo/my-repo".to_string())
        );
        assert_eq!(
            normalize_picked_dir("/Users/demo/my-repo///"),
            Some("/Users/demo/my-repo".to_string())
        );
    }

    #[test]
    fn resolves_reveal_target_parent_cleanly() {
        assert_eq!(resolve_reveal_parent(Path::new("")), None);
        assert_eq!(
            resolve_reveal_parent(Path::new("/Users/demo/repo/src/main.rs")),
            Some(PathBuf::from("/Users/demo/repo/src"))
        );
        let temp_dir = std::env::temp_dir();
        assert_eq!(resolve_reveal_parent(&temp_dir), Some(temp_dir));
    }

    #[test]
    fn desktop_package_version_matches_release() {
        assert_eq!(env!("CARGO_PKG_VERSION"), "0.3.4-SNAPSHOT");
    }

    #[test]
    fn validates_external_url_scheme_and_rejects_unsafe_inputs() {
        assert_eq!(
            validate_external_url("http://127.0.0.1:8082/a/2g2ximxxykfjlhwe5pftmm3grq/"),
            Ok("http://127.0.0.1:8082/a/2g2ximxxykfjlhwe5pftmm3grq/".to_string())
        );
        assert_eq!(
            validate_external_url("  https://example.com/docs?q=1  "),
            Ok("https://example.com/docs?q=1".to_string())
        );
        assert!(validate_external_url("").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("https://example.com/\nrm").is_err());
    }

    #[test]
    fn hides_only_main_window_on_macos_close_request() {
        assert!(should_hide_on_close_request("main", true));
        assert!(!should_hide_on_close_request("secondary", true));
        assert!(!should_hide_on_close_request("main", false));
    }
}
