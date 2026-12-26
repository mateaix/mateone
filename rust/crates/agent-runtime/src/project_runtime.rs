use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_LOG_LINES: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLaunchProfile {
    pub kind: String, // "web" | "static" | "native" | "none"
    pub label: String,
    pub runtime_required: Option<String>, // "node" | "python3" | "blender"
    pub runtime_available: bool,
    pub entry_file: Option<String>,
    pub program: Option<String>,
    pub args: Vec<String>,
    pub default_port: Option<u16>,
    pub serve_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRuntimeStatus {
    pub root: String,
    pub running: bool,
    pub managed: bool,
    pub pid: Option<u32>,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub started_at_ms: Option<i64>,
    pub exit_code: Option<i32>,
    pub logs: Vec<String>,
    pub profile: ProjectLaunchProfile,
}

#[derive(Debug, Deserialize)]
pub struct ProjectRootRequest {
    pub root: String,
    #[serde(default)]
    pub port: Option<u16>,
}

struct ManagedProcessEntry {
    root: String,
    child: Child,
    pid: u32,
    port: u16,
    url: String,
    started_at_ms: i64,
    logs: Arc<Mutex<VecDeque<String>>>,
    profile: ProjectLaunchProfile,
}

pub struct ProjectRuntimeManager {
    entries: Mutex<HashMap<String, ManagedProcessEntry>>,
}

impl Default for ProjectRuntimeManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ProjectRuntimeManager {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }

    pub fn list_running(&self) -> Vec<ProjectRuntimeStatus> {
        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        let keys: Vec<String> = map.keys().cloned().collect();
        let mut out = Vec::new();
        for key in keys {
            if let Some(entry) = map.get_mut(&key) {
                let exit_code = match entry.child.try_wait() {
                    Ok(Some(st)) => Some(st.code().unwrap_or(-1)),
                    _ => None,
                };
                let logs = entry
                    .logs
                    .lock()
                    .map(|q| q.iter().cloned().collect())
                    .unwrap_or_default();
                out.push(ProjectRuntimeStatus {
                    root: entry.root.clone(),
                    running: exit_code.is_none(),
                    managed: true,
                    pid: if exit_code.is_none() {
                        Some(entry.pid)
                    } else {
                        None
                    },
                    port: Some(entry.port),
                    url: Some(entry.url.clone()),
                    started_at_ms: Some(entry.started_at_ms),
                    exit_code,
                    logs,
                    profile: entry.profile.clone(),
                });
            }
        }
        out
    }

    pub fn status(&self, root_path: &Path) -> Result<ProjectRuntimeStatus, String> {
        let canonical = canonical_dir(root_path)?;
        let key = canonical.to_string_lossy().to_string();
        let profile = detect_project_launch(&canonical);

        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = map.get_mut(&key) {
            let exit_code = match entry.child.try_wait() {
                Ok(Some(st)) => Some(st.code().unwrap_or(-1)),
                _ => None,
            };
            let logs: Vec<String> = entry
                .logs
                .lock()
                .map(|q| q.iter().cloned().collect())
                .unwrap_or_default();
            if exit_code.is_none() {
                let detected_url = extract_url_from_logs(&logs).unwrap_or_else(|| entry.url.clone());
                return Ok(ProjectRuntimeStatus {
                    root: key,
                    running: true,
                    managed: true,
                    pid: Some(entry.pid),
                    port: Some(entry.port),
                    url: Some(detected_url),
                    started_at_ms: Some(entry.started_at_ms),
                    exit_code: None,
                    logs,
                    profile,
                });
            }
            return Ok(ProjectRuntimeStatus {
                root: key,
                running: false,
                managed: false,
                pid: None,
                port: Some(entry.port),
                url: None,
                started_at_ms: Some(entry.started_at_ms),
                exit_code,
                logs,
                profile,
            });
        }
        drop(map);

        // Not managed by this daemon: probe if an external server is already listening on defaultPort
        if profile.kind == "web" {
            if let Some(port) = profile.default_port {
                if is_port_listening(port) {
                    return Ok(ProjectRuntimeStatus {
                        root: key,
                        running: true,
                        managed: false,
                        pid: None,
                        port: Some(port),
                        url: Some(format!("http://127.0.0.1:{port}")),
                        started_at_ms: None,
                        exit_code: None,
                        logs: Vec::new(),
                        profile,
                    });
                }
            }
        }

        Ok(ProjectRuntimeStatus {
            root: key,
            running: false,
            managed: false,
            pid: None,
            port: profile.default_port,
            url: None,
            started_at_ms: None,
            exit_code: None,
            logs: Vec::new(),
            profile,
        })
    }

    pub fn start(
        &self,
        root_path: &Path,
        requested_port: Option<u16>,
    ) -> Result<ProjectRuntimeStatus, String> {
        let canonical = canonical_dir(root_path)?;
        let key = canonical.to_string_lossy().to_string();
        let current = self.status(&canonical)?;
        if current.running {
            return Ok(current);
        }

        let profile = current.profile;
        if profile.kind == "native" {
            return Err(format!(
                "Native project ({}): open with system app",
                profile.entry_file.as_deref().unwrap_or("")
            ));
        }
        if profile.kind == "none" {
            return Err("No runnable web or app entry point detected in this project".into());
        }
        if !profile.runtime_available {
            return Err(format!(
                "Required runtime is not installed: {}",
                profile.runtime_required.as_deref().unwrap_or("runtime")
            ));
        }

        let program_name = profile
            .program
            .as_deref()
            .ok_or_else(|| "Missing launch command".to_string())?;
        let program_path = resolve_binary_in_augmented_path(program_name)
            .ok_or_else(|| format!("Executable not found: {program_name}"))?;

        let port = pick_launch_port(requested_port, profile.default_port, &profile.kind);
        let args: Vec<String> = profile
            .args
            .iter()
            .map(|a| a.replace("{port}", &port.to_string()))
            .collect();

        let run_cwd = if let Some(ref sub) = profile.serve_dir {
            let p = canonical.join(sub);
            if p.is_dir() { p } else { canonical.clone() }
        } else {
            canonical.clone()
        };

        let mut cmd = Command::new(&program_path);
        cmd.args(&args)
            .current_dir(&run_cwd)
            .env("PORT", port.to_string())
            .env("PATH", build_augmented_path())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start {}: {e}", program_path.display()))?;
        let pid = child.id();
        let logs = Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOG_LINES)));

        if let Some(stdout) = child.stdout.take() {
            spawn_log_drainer(stdout, Arc::clone(&logs), false);
        }
        if let Some(stderr) = child.stderr.take() {
            spawn_log_drainer(stderr, Arc::clone(&logs), true);
        }

        let url = format!("http://127.0.0.1:{port}");
        let started_at_ms = Utc::now().timestamp_millis();

        let deadline = Instant::now() + Duration::from_millis(3500);
        let mut early_exit: Option<i32> = None;
        let mut detected_url = url.clone();
        while Instant::now() < deadline {
            if let Ok(Some(st)) = child.try_wait() {
                early_exit = Some(st.code().unwrap_or(-1));
                break;
            }
            if let Ok(q) = logs.lock() {
                let snap: Vec<String> = q.iter().cloned().collect();
                if let Some(found) = extract_url_from_logs(&snap) {
                    detected_url = found;
                    break;
                }
            }
            if is_port_listening(port) {
                break;
            }
            std::thread::sleep(Duration::from_millis(120));
        }

        let snapshot_logs: Vec<String> = logs
            .lock()
            .map(|q| q.iter().cloned().collect())
            .unwrap_or_default();

        if let Some(code) = early_exit {
            let tail = snapshot_logs
                .iter()
                .rev()
                .take(4)
                .rev()
                .cloned()
                .collect::<Vec<_>>()
                .join(" | ");
            return Err(format!("Process exited immediately (code {code}): {tail}"));
        }

        let effective_port = parse_port_from_url(&detected_url).unwrap_or(port);
        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        map.insert(
            key.clone(),
            ManagedProcessEntry {
                root: key.clone(),
                child,
                pid,
                port: effective_port,
                url: detected_url.clone(),
                started_at_ms,
                logs,
                profile: profile.clone(),
            },
        );

        Ok(ProjectRuntimeStatus {
            root: key,
            running: true,
            managed: true,
            pid: Some(pid),
            port: Some(effective_port),
            url: Some(detected_url),
            started_at_ms: Some(started_at_ms),
            exit_code: None,
            logs: snapshot_logs,
            profile,
        })
    }

    pub fn stop(&self, root_path: &Path) -> Result<(bool, String), String> {
        let canonical = canonical_dir(root_path)?;
        let key = canonical.to_string_lossy().to_string();
        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut entry) = map.remove(&key) {
            terminate_child_gracefully(&mut entry.child);
            return Ok((true, "Stopped managed project process".into()));
        }
        Ok((false, "No managed process running for this project".into()))
    }
}

impl Drop for ProjectRuntimeManager {
    fn drop(&mut self) {
        if let Ok(mut map) = self.entries.lock() {
            for (_, mut entry) in map.drain() {
                terminate_child_gracefully(&mut entry.child);
            }
        }
    }
}

fn terminate_child_gracefully(child: &mut Child) {
    #[cfg(unix)]
    {
        let pid = child.id().to_string();
        let _ = Command::new("kill").args(["-TERM", &pid]).status();
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) => std::thread::sleep(Duration::from_millis(80)),
                Err(_) => break,
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn spawn_log_drainer<R: std::io::Read + Send + 'static>(
    reader: R,
    logs: Arc<Mutex<VecDeque<String>>>,
    is_err: bool,
) {
    std::thread::spawn(move || {
        let buf = BufReader::new(reader);
        for line in buf.lines().map_while(Result::ok) {
            let clean = if is_err && !line.starts_with("[err]") {
                format!("[err] {line}")
            } else {
                line
            };
            if let Ok(mut q) = logs.lock() {
                if q.len() >= MAX_LOG_LINES {
                    q.pop_front();
                }
                q.push_back(clean);
            }
        }
    });
}

fn canonical_dir(path: &Path) -> Result<PathBuf, String> {
    let canon = std::fs::canonicalize(path)
        .map_err(|e| format!("Project path not found ({}): {e}", path.display()))?;
    if !canon.is_dir() {
        return Err(format!("Path is not a directory: {}", canon.display()));
    }
    Ok(canon)
}

pub fn build_augmented_path() -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        let managed_bin = home.join(".mateone").join("runtimes").join("bin");
        let managed_node = home.join(".mateone").join("runtimes").join("node").join("bin");
        let local_bin = home.join(".local").join("bin");
        for p in [managed_bin, managed_node, local_bin] {
            if p.is_dir() {
                parts.push(p.to_string_lossy().to_string());
            }
        }
    }
    for sys in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
        if Path::new(sys).is_dir() {
            parts.push(sys.to_string());
        }
    }
    if let Ok(existing) = std::env::var("PATH") {
        for seg in existing.split(':') {
            if !seg.is_empty() && !parts.iter().any(|p| p == seg) {
                parts.push(seg.to_string());
            }
        }
    }
    parts.join(":")
}

pub fn resolve_binary_in_augmented_path(name: &str) -> Option<PathBuf> {
    let path_str = build_augmented_path();
    for dir in path_str.split(':') {
        let candidate = Path::new(dir).join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
        #[cfg(target_os = "windows")]
        {
            for ext in ["exe", "cmd", "bat"] {
                let win_cand = Path::new(dir).join(format!("{name}.{ext}"));
                if win_cand.is_file() {
                    return Some(win_cand);
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    if name == "blender" {
        let app_bin = PathBuf::from("/Applications/Blender.app/Contents/MacOS/Blender");
        if app_bin.is_file() {
            return Some(app_bin);
        }
    }
    None
}

fn is_port_listening(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok()
}

fn pick_launch_port(requested: Option<u16>, default_port: Option<u16>, kind: &str) -> u16 {
    if let Some(p) = requested {
        return p;
    }
    if kind == "web" {
        if let Some(p) = default_port {
            if !is_port_listening(p) {
                return p;
            }
        }
    }
    for p in 4180..4280 {
        if TcpListener::bind(("127.0.0.1", p)).is_ok() {
            return p;
        }
    }
    default_port.unwrap_or(4180)
}

fn extract_port_hint(text: &str) -> Option<u16> {
    for marker in ["PORT ?? ", "PORT || ", "PORT??", "PORT||", "listen(", "--port ", "-p "] {
        if let Some(idx) = text.find(marker) {
            let digits: String = text[idx + marker.len()..]
                .chars()
                .skip_while(|c| c.is_whitespace() || *c == '\'' || *c == '"')
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if let Ok(port) = digits.parse::<u16>() {
                if port >= 1024 {
                    return Some(port);
                }
            }
        }
    }
    None
}

fn extract_url_from_logs(lines: &[String]) -> Option<String> {
    for line in lines {
        for prefix in ["http://127.0.0.1:", "http://localhost:"] {
            if let Some(idx) = line.find(prefix) {
                let tail: String = line[idx + prefix.len()..]
                    .chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                if let Ok(port) = tail.parse::<u16>() {
                    if port > 0 {
                        return Some(format!("http://127.0.0.1:{port}"));
                    }
                }
            }
        }
    }
    None
}

fn parse_port_from_url(url: &str) -> Option<u16> {
    let after = url.split("://").nth(1)?;
    let port_str = after.split(':').nth(1)?.split('/').next()?;
    port_str.parse::<u16>().ok()
}

pub fn detect_project_launch(root: &Path) -> ProjectLaunchProfile {
    // 1. package.json dev / start script
    let pkg_path = root.join("package.json");
    if let Ok(raw) = std::fs::read_to_string(&pkg_path) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if let Some(scripts) = val.get("scripts").and_then(Value::as_object) {
                let picked = if scripts.contains_key("dev") {
                    Some(("dev", scripts["dev"].as_str().unwrap_or("")))
                } else if scripts.contains_key("start") {
                    Some(("start", scripts["start"].as_str().unwrap_or("")))
                } else {
                    None
                };
                if let Some((script_name, script_cmd)) = picked {
                    let runner = if root.join("pnpm-lock.yaml").exists() {
                        "pnpm"
                    } else if root.join("bun.lockb").exists() || root.join("bun.lock").exists() {
                        "bun"
                    } else if root.join("yarn.lock").exists() {
                        "yarn"
                    } else {
                        "npm"
                    };
                    let port_hint = extract_port_hint(script_cmd).or_else(|| {
                        if script_cmd.contains("vite") {
                            Some(5173)
                        } else {
                            Some(3000)
                        }
                    });
                    return ProjectLaunchProfile {
                        kind: "web".into(),
                        label: format!("{runner} run {script_name}"),
                        runtime_required: Some("node".into()),
                        runtime_available: resolve_binary_in_augmented_path("node").is_some(),
                        entry_file: Some("package.json".into()),
                        program: Some(runner.into()),
                        args: vec!["run".into(), script_name.into()],
                        default_port: port_hint,
                        serve_dir: None,
                    };
                }
            }
        }
    }

    // 2. Standalone Node HTTP server
    for rel in [
        "src/server.mjs",
        "src/server.js",
        "server.mjs",
        "server.js",
        "index.mjs",
        "app.mjs",
    ] {
        let p = root.join(rel);
        if p.is_file() {
            let content = std::fs::read_to_string(&p).unwrap_or_default();
            let port_hint = extract_port_hint(&content).or(Some(3000));
            return ProjectLaunchProfile {
                kind: "web".into(),
                label: format!("node {rel}"),
                runtime_required: Some("node".into()),
                runtime_available: resolve_binary_in_augmented_path("node").is_some(),
                entry_file: Some(rel.into()),
                program: Some("node".into()),
                args: vec![rel.into()],
                default_port: port_hint,
                serve_dir: None,
            };
        }
    }

    // 3. Python web app
    for rel in ["app.py", "server.py", "main.py"] {
        let p = root.join(rel);
        if p.is_file() {
            let content = std::fs::read_to_string(&p).unwrap_or_default();
            let lower = content.to_lowercase();
            if lower.contains("flask")
                || lower.contains("fastapi")
                || lower.contains("uvicorn")
                || lower.contains("http.server")
            {
                let port_hint = extract_port_hint(&content).or(Some(8000));
                return ProjectLaunchProfile {
                    kind: "web".into(),
                    label: format!("python3 {rel}"),
                    runtime_required: Some("python3".into()),
                    runtime_available: resolve_binary_in_augmented_path("python3").is_some(),
                    entry_file: Some(rel.into()),
                    program: Some("python3".into()),
                    args: vec![rel.into()],
                    default_port: port_hint,
                    serve_dir: None,
                };
            }
        }
    }

    // 4. Static HTML web app
    for (dir_opt, rel_file) in [(Some("public"), "public/index.html"), (None, "index.html")] {
        if root.join(rel_file).is_file() {
            return ProjectLaunchProfile {
                kind: "static".into(),
                label: rel_file.into(),
                runtime_required: Some("python3".into()),
                runtime_available: resolve_binary_in_augmented_path("python3").is_some(),
                entry_file: Some(rel_file.into()),
                program: Some("python3".into()),
                args: vec![
                    "-m".into(),
                    "http.server".into(),
                    "{port}".into(),
                    "--bind".into(),
                    "127.0.0.1".into(),
                ],
                default_port: Some(4180),
                serve_dir: dir_opt.map(|s| s.to_string()),
            };
        }
    }

    // 5. Blender 3D project (.blend)
    for sub in ["scene", ""] {
        let dir = if sub.is_empty() {
            root.to_path_buf()
        } else {
            root.join(sub)
        };
        if let Ok(entries) = std::fs::read_dir(dir) {
            for ent in entries.flatten() {
                let name = ent.file_name().to_string_lossy().to_string();
                if name.to_lowercase().ends_with(".blend") && ent.path().is_file() {
                    let rel = if sub.is_empty() {
                        name
                    } else {
                        format!("{sub}/{name}")
                    };
                    return ProjectLaunchProfile {
                        kind: "native".into(),
                        label: "Blender 3D".into(),
                        runtime_required: Some("blender".into()),
                        runtime_available: resolve_binary_in_augmented_path("blender").is_some(),
                        entry_file: Some(rel),
                        program: None,
                        args: Vec::new(),
                        default_port: None,
                        serve_dir: None,
                    };
                }
            }
        }
    }

    ProjectLaunchProfile {
        kind: "none".into(),
        label: String::new(),
        runtime_required: None,
        runtime_available: true,
        entry_file: None,
        program: None,
        args: Vec::new(),
        default_port: None,
        serve_dir: None,
    }
}

pub fn project_runtime_routes() -> Router<crate::server::RuntimeAppState> {
    Router::new()
        .route("/v1/projects/runtime/detect", post(handle_detect))
        .route("/v1/projects/runtime/status", post(handle_status))
        .route("/v1/projects/runtime/start", post(handle_start))
        .route("/v1/projects/runtime/stop", post(handle_stop))
        .route("/v1/projects/runtime/list", get(handle_list))
}

async fn handle_detect(Json(req): Json<ProjectRootRequest>) -> impl IntoResponse {
    match canonical_dir(Path::new(&req.root)) {
        Ok(dir) => (StatusCode::OK, Json(serde_json::to_value(detect_project_launch(&dir)).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": err }))),
    }
}

async fn handle_status(
    State(state): State<crate::server::RuntimeAppState>,
    Json(req): Json<ProjectRootRequest>,
) -> impl IntoResponse {
    match state.project_runtime.status(Path::new(&req.root)) {
        Ok(st) => (StatusCode::OK, Json(serde_json::to_value(st).unwrap())),
        Err(err) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": err }))),
    }
}

async fn handle_start(
    State(state): State<crate::server::RuntimeAppState>,
    Json(req): Json<ProjectRootRequest>,
) -> impl IntoResponse {
    let mgr = Arc::clone(&state.project_runtime);
    let root = PathBuf::from(req.root);
    let port = req.port;
    let res = tokio::task::spawn_blocking(move || mgr.start(&root, port)).await;
    match res {
        Ok(Ok(st)) => (StatusCode::OK, Json(serde_json::to_value(st).unwrap())),
        Ok(Err(err)) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": err }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        ),
    }
}

async fn handle_stop(
    State(state): State<crate::server::RuntimeAppState>,
    Json(req): Json<ProjectRootRequest>,
) -> impl IntoResponse {
    match state.project_runtime.stop(Path::new(&req.root)) {
        Ok((stopped, message)) => (
            StatusCode::OK,
            Json(serde_json::json!({ "stopped": stopped, "message": message })),
        ),
        Err(err) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": err }))),
    }
}

async fn handle_list(State(state): State<crate::server::RuntimeAppState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(serde_json::to_value(state.project_runtime.list_running()).unwrap()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn detects_node_static_package_and_blender_projects() {
        let base = std::env::temp_dir().join(format!("mateone_rt_detect_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(base.join("node_app/src")).unwrap();
        std::fs::write(
            base.join("node_app/src/server.mjs"),
            "const port = Number(process.env.PORT ?? 3890);\nconsole.log(port);",
        )
        .unwrap();
        let node_prof = detect_project_launch(&base.join("node_app"));
        assert_eq!(node_prof.kind, "web");
        assert_eq!(node_prof.runtime_required.as_deref(), Some("node"));
        assert_eq!(node_prof.default_port, Some(3890));
        assert_eq!(node_prof.entry_file.as_deref(), Some("src/server.mjs"));

        std::fs::create_dir_all(base.join("static_app")).unwrap();
        std::fs::write(base.join("static_app/index.html"), "<h1>Hi</h1>").unwrap();
        let static_prof = detect_project_launch(&base.join("static_app"));
        assert_eq!(static_prof.kind, "static");
        assert_eq!(static_prof.runtime_required.as_deref(), Some("python3"));

        std::fs::create_dir_all(base.join("blend_app/scene")).unwrap();
        std::fs::write(base.join("blend_app/scene/city.blend"), b"BLENDER").unwrap();
        let blend_prof = detect_project_launch(&base.join("blend_app"));
        assert_eq!(blend_prof.kind, "native");
        assert_eq!(blend_prof.entry_file.as_deref(), Some("scene/city.blend"));

        std::fs::create_dir_all(base.join("pkg_app")).unwrap();
        std::fs::write(
            base.join("pkg_app/package.json"),
            r#"{"scripts":{"dev":"vite --port 5199"}}"#,
        )
        .unwrap();
        let pkg_prof = detect_project_launch(&base.join("pkg_app"));
        assert_eq!(pkg_prof.kind, "web");
        assert_eq!(pkg_prof.default_port, Some(5199));

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn starts_checks_and_stops_node_server_cleanly() {
        if resolve_binary_in_augmented_path("node").is_none() {
            return;
        }
        let base = std::env::temp_dir().join(format!("mateone_rt_live_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&base).unwrap();
        std::fs::write(
            base.join("server.mjs"),
            "import http from 'node:http'; const p = Number(process.env.PORT || 4265); http.createServer((_, r) => r.end('ok')).listen(p, '127.0.0.1', () => console.log(`listening http://127.0.0.1:${p}`));",
        )
        .unwrap();

        let mgr = ProjectRuntimeManager::new();
        let free_port = pick_launch_port(None, Some(4265), "web");
        let started = mgr.start(&base, Some(free_port)).expect("start node server");
        assert!(started.running);
        assert!(started.managed);
        assert_eq!(started.port, Some(free_port));
        assert!(is_port_listening(free_port));

        let st = mgr.status(&base).expect("status");
        assert!(st.running);
        assert!(st.managed);

        let (stopped, _) = mgr.stop(&base).expect("stop");
        assert!(stopped);
        std::thread::sleep(Duration::from_millis(120));
        let st2 = mgr.status(&base).expect("status after stop");
        assert!(!st2.running);

        let _ = std::fs::remove_dir_all(&base);
    }
}
