use serde::{Deserialize, Serialize};
use std::collections::hash_map::RandomState;
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use tauri::Manager;

const MAX_PENDING_OPEN_TARGETS: usize = 64;
const MAX_FORWARD_LINE_BYTES: u64 = 64 * 1024;
const FORWARD_TIMEOUT: Duration = Duration::from_millis(400);
const LOCK_FILE_NAME: &str = "desktop-open.lock";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeTarget {
    pub root_path: String,
    pub file_path: Option<String>,
    pub tab: String,
    pub is_git_repo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SingleInstanceLock {
    port: u16,
    token: String,
    pid: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ForwardRequest {
    token: String,
    paths: Vec<String>,
}

struct OpenFilesInner {
    pending: Vec<OpenCodeTarget>,
    channel: Option<Channel<Vec<OpenCodeTarget>>>,
}

pub struct OpenFilesState(Mutex<OpenFilesInner>);

impl Default for OpenFilesState {
    fn default() -> Self {
        Self::with_initial_targets(Vec::new())
    }
}

impl OpenFilesState {
    pub fn with_initial_targets(targets: Vec<OpenCodeTarget>) -> Self {
        let mut inner = OpenFilesInner {
            pending: Vec::new(),
            channel: None,
        };
        append_dedup_targets(&mut inner.pending, targets);
        Self(Mutex::new(inner))
    }

    pub fn push_targets(&self, targets: Vec<OpenCodeTarget>) {
        if targets.is_empty() {
            return;
        }
        let Ok(mut inner) = self.0.lock() else {
            return;
        };
        if let Some(ch) = inner.channel.clone() {
            if ch.send(targets.clone()).is_ok() {
                return;
            }
            inner.channel = None;
        }
        append_dedup_targets(&mut inner.pending, targets);
    }

    pub fn register_channel(&self, channel: Channel<Vec<OpenCodeTarget>>) -> Vec<OpenCodeTarget> {
        let Ok(mut inner) = self.0.lock() else {
            return Vec::new();
        };
        inner.channel = Some(channel);
        std::mem::take(&mut inner.pending)
    }

    #[cfg(test)]
    fn take_pending_for_test(&self) -> Vec<OpenCodeTarget> {
        let Ok(mut inner) = self.0.lock() else {
            return Vec::new();
        };
        std::mem::take(&mut inner.pending)
    }
}

fn append_dedup_targets(dst: &mut Vec<OpenCodeTarget>, incoming: Vec<OpenCodeTarget>) {
    for target in incoming {
        if dst.len() >= MAX_PENDING_OPEN_TARGETS {
            break;
        }
        let exists = dst
            .iter()
            .any(|t| t.root_path == target.root_path && t.file_path == target.file_path);
        if !exists {
            dst.push(target);
        }
    }
}

#[tauri::command]
pub fn subscribe_open_code_files(
    state: tauri::State<'_, OpenFilesState>,
    on_event: Channel<Vec<OpenCodeTarget>>,
) -> Vec<OpenCodeTarget> {
    state.register_channel(on_event)
}

#[tauri::command]
pub fn resolve_open_code_targets_cmd(paths: Vec<String>) -> Vec<OpenCodeTarget> {
    resolve_open_code_targets(&paths)
}

pub fn focus_main_window(app_handle: &tauri::AppHandle) {
    if let Some(window) = app_handle.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Pure-Rust percent decoder that preserves valid multi-byte UTF-8 sequences
/// and leaves malformed `%` escapes unchanged.
pub fn decode_percent_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn has_non_file_url_scheme(s: &str) -> bool {
    let Some(colon_idx) = s.find(':') else {
        return false;
    };
    // Single ASCII letter followed by `:` is a Windows drive letter (e.g. `C:\...`).
    if colon_idx == 1 && s.as_bytes().first().is_some_and(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    if colon_idx == 0 {
        return false;
    }
    let scheme = &s[..colon_idx];
    let looks_like_scheme = scheme
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'-' || b == b'.');
    if !looks_like_scheme {
        return false;
    }
    let rest = &s[colon_idx + 1..];
    rest.starts_with("//") && !scheme.eq_ignore_ascii_case("file")
}

fn strip_windows_drive_slash(decoded: &str) -> &str {
    let b = decoded.as_bytes();
    if b.len() >= 3 && b[0] == b'/' && b[1].is_ascii_alphabetic() && b[2] == b':' {
        &decoded[1..]
    } else {
        decoded
    }
}

/// Decodes a `file://` URL or raw filesystem path argument into a `PathBuf`.
/// Rejects empty strings, CLI flags (including macOS `-psn_...`), and non-file URLs.
pub fn decode_open_arg_to_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') || has_non_file_url_scheme(trimmed) {
        return None;
    }
    if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("file://") {
        let after_scheme = &trimmed[7..];
        let path_part = if let Some(rest) = after_scheme.strip_prefix("localhost") {
            if rest.starts_with('/') {
                rest
            } else {
                return None;
            }
        } else if let Some(rest) = after_scheme.strip_prefix("LOCALHOST") {
            if rest.starts_with('/') {
                rest
            } else {
                return None;
            }
        } else if after_scheme.starts_with('/') {
            after_scheme
        } else {
            return None;
        };
        let path_no_query = path_part.split(['?', '#']).next().unwrap_or(path_part);
        let decoded = decode_percent_utf8(path_no_query);
        if decoded.is_empty() {
            return None;
        }
        let normalized = if cfg!(windows) {
            strip_windows_drive_slash(&decoded)
        } else {
            decoded.as_str()
        };
        return Some(PathBuf::from(normalized));
    }
    Some(PathBuf::from(trimmed))
}

fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if cfg!(windows) {
        if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{stripped}");
        }
        if let Some(stripped) = raw.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    raw.into_owned()
}

/// Walks upward from `dir` looking for `.git` (directory or worktree file).
pub fn find_enclosing_git_root(dir: &Path) -> Option<PathBuf> {
    dir.ancestors()
        .find(|ancestor| ancestor.join(".git").exists())
        .map(|p| p.to_path_buf())
}

/// Resolves a CLI arg or `file://` URL into an `OpenCodeTarget` suitable for
/// MateOne's Code & Git reader view. Returns `None` if invalid or nonexistent.
pub fn resolve_open_code_target(raw: &str) -> Option<OpenCodeTarget> {
    let decoded = decode_open_arg_to_path(raw)?;
    let canonical = fs::canonicalize(&decoded).ok()?;
    if canonical.is_dir() {
        let is_git_repo = find_enclosing_git_root(&canonical).is_some();
        return Some(OpenCodeTarget {
            root_path: strip_windows_verbatim_prefix(&canonical),
            file_path: None,
            tab: "reader".to_string(),
            is_git_repo,
        });
    }
    if canonical.is_file() {
        let parent = canonical.parent()?;
        let git_root = find_enclosing_git_root(parent);
        let is_git_repo = git_root.is_some();
        let root_dir = git_root.unwrap_or_else(|| parent.to_path_buf());
        let rel = canonical
            .strip_prefix(&root_dir)
            .ok()?
            .to_string_lossy()
            .replace('\\', "/");
        if rel.is_empty() {
            return None;
        }
        return Some(OpenCodeTarget {
            root_path: strip_windows_verbatim_prefix(&root_dir),
            file_path: Some(rel),
            tab: "reader".to_string(),
            is_git_repo,
        });
    }
    None
}

pub fn extract_cli_open_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut out = Vec::new();
    for arg in args {
        let s = arg.as_ref().trim();
        if s.is_empty() || s.starts_with('-') || has_non_file_url_scheme(s) {
            continue;
        }
        out.push(s.to_string());
    }
    out
}

pub fn resolve_open_code_targets(raws: &[String]) -> Vec<OpenCodeTarget> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raws {
        if let Some(target) = resolve_open_code_target(raw) {
            let key = (target.root_path.clone(), target.file_path.clone());
            if seen.insert(key) {
                out.push(target);
            }
        }
    }
    out
}

fn lock_file_path() -> PathBuf {
    let base = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join(".mateone").join(LOCK_FILE_NAME)
}

fn generate_lock_token() -> String {
    let mut h1 = RandomState::new().build_hasher();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    h1.write_u128(nanos);
    h1.write_u32(std::process::id());
    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(h1.finish());
    h2.write_u128(nanos.wrapping_mul(31));
    format!("{:016x}{:016x}", h1.finish(), h2.finish())
}

fn write_lock_file_at(path: &Path, lock: &SingleInstanceLock) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let body = serde_json::to_vec(lock)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    let mut opts = OpenOptions::new();
    opts.create(true).truncate(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path)?;
    f.write_all(&body)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn read_lock_file_at(path: &Path) -> Option<SingleInstanceLock> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn forward_paths_with_lock(lock: &SingleInstanceLock, paths: &[String]) -> bool {
    let addr = format!("127.0.0.1:{}", lock.port);
    let Ok(sock_addr) = addr.parse() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&sock_addr, FORWARD_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(FORWARD_TIMEOUT));
    let _ = stream.set_write_timeout(Some(FORWARD_TIMEOUT));
    let payload = ForwardRequest {
        token: lock.token.clone(),
        paths: paths.to_vec(),
    };
    let Ok(mut line) = serde_json::to_vec(&payload) else {
        return false;
    };
    line.push(b'\n');
    if stream.write_all(&line).is_err() {
        return false;
    }
    let mut resp = [0u8; 16];
    match stream.read(&mut resp) {
        Ok(n) => resp[..n].starts_with(b"OK"),
        Err(_) => false,
    }
}

/// Attempts to forward file/folder arguments to an already-running MateOne desktop
/// instance via loopback IPC. Returns `true` only when acknowledged with `OK`.
pub fn try_forward_paths_to_running_instance(paths: &[String]) -> bool {
    if paths.is_empty() {
        return false;
    }
    let path = lock_file_path();
    let Some(lock) = read_lock_file_at(&path) else {
        return false;
    };
    forward_paths_with_lock(&lock, paths)
}

fn handle_forward_connection<F>(mut stream: TcpStream, expected_token: &str, on_paths: &F)
where
    F: Fn(Vec<String>),
{
    let _ = stream.set_read_timeout(Some(FORWARD_TIMEOUT));
    let _ = stream.set_write_timeout(Some(FORWARD_TIMEOUT));
    let mut reader = BufReader::new((&stream).take(MAX_FORWARD_LINE_BYTES));
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() || line.is_empty() {
        return;
    }
    let Ok(req) = serde_json::from_str::<ForwardRequest>(&line) else {
        return;
    };
    if req.token != expected_token {
        let _ = stream.write_all(b"ERR\n");
        return;
    }
    let _ = stream.write_all(b"OK\n");
    if !req.paths.is_empty() {
        on_paths(req.paths);
    }
}

/// Starts a loopback listener for warm-launch file forwarding (Windows, Linux, and CLI).
pub fn start_single_instance_listener(app_handle: tauri::AppHandle) {
    let Ok(listener) = TcpListener::bind("127.0.0.1:0") else {
        return;
    };
    let Ok(local_addr) = listener.local_addr() else {
        return;
    };
    let token = generate_lock_token();
    let lock = SingleInstanceLock {
        port: local_addr.port(),
        token: token.clone(),
        pid: std::process::id(),
    };
    let lock_path = lock_file_path();
    if write_lock_file_at(&lock_path, &lock).is_err() {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("mateone-open-files-ipc".to_string())
        .spawn(move || {
            for incoming in listener.incoming() {
                let Ok(stream) = incoming else {
                    continue;
                };
                let app_for_conn = app_handle.clone();
                handle_forward_connection(stream, &token, &move |paths| {
                    let targets = resolve_open_code_targets(&paths);
                    if !targets.is_empty() {
                        app_for_conn.state::<OpenFilesState>().push_targets(targets);
                    }
                    focus_main_window(&app_for_conn);
                });
            }
        });
}

/// Removes the single-instance lockfile only if it belongs to this process.
pub fn cleanup_single_instance_lock() {
    let path = lock_file_path();
    if let Some(lock) = read_lock_file_at(&path) {
        if lock.pid == std::process::id() {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Instant;

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "mateone-open-files-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn decodes_file_urls_including_utf8_spaces_and_windows_drive() {
        assert_eq!(decode_percent_utf8("hello%20world"), "hello world");
        assert_eq!(
            decode_percent_utf8("%E4%B8%AD%E6%96%87/%E6%96%87%E6%A1%A3.md"),
            "中文/文档.md"
        );
        // Invalid percent sequences are preserved without panicking.
        assert_eq!(decode_percent_utf8("100%done%2"), "100%done%2");

        let decoded = decode_open_arg_to_path("file:///tmp/my%20repo/%E6%96%87%E6%A1%A3.md");
        assert_eq!(decoded, Some(PathBuf::from("/tmp/my repo/文档.md")));

        let localhost = decode_open_arg_to_path("file://localhost/tmp/readme.md");
        assert_eq!(localhost, Some(PathBuf::from("/tmp/readme.md")));

        assert_eq!(strip_windows_drive_slash("/C:/Users/dev/app.rs"), "C:/Users/dev/app.rs");
        assert_eq!(strip_windows_drive_slash("/tmp/app.rs"), "/tmp/app.rs");
    }

    #[test]
    fn ignores_flags_and_non_file_urls() {
        assert_eq!(decode_open_arg_to_path(""), None);
        assert_eq!(decode_open_arg_to_path("   "), None);
        assert_eq!(decode_open_arg_to_path("-psn_0_12345"), None);
        assert_eq!(decode_open_arg_to_path("--headless"), None);
        assert_eq!(decode_open_arg_to_path("https://example.com/a.md"), None);
        assert_eq!(decode_open_arg_to_path("http://127.0.0.1:8082"), None);
        assert_eq!(decode_open_arg_to_path("mateone://open?x=1"), None);

        let args = vec![
            "-psn_0_987",
            "--flag",
            "https://example.com",
            "file:///tmp/README.md",
            "/tmp/main.rs",
        ];
        assert_eq!(
            extract_cli_open_paths(args),
            vec!["file:///tmp/README.md".to_string(), "/tmp/main.rs".to_string()]
        );
    }

    #[test]
    fn resolves_file_inside_git_repo_and_worktree() {
        // Normal .git directory
        let repo = make_temp_dir("git-repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        let src_dir = repo.join("src").join("nested");
        fs::create_dir_all(&src_dir).unwrap();
        let file = src_dir.join("main.rs");
        fs::write(&file, "fn main() {}\n").unwrap();

        let target = resolve_open_code_target(file.to_str().unwrap()).unwrap();
        let canon_repo = strip_windows_verbatim_prefix(&fs::canonicalize(&repo).unwrap());
        assert_eq!(target.root_path, canon_repo);
        assert_eq!(target.file_path.as_deref(), Some("src/nested/main.rs"));
        assert_eq!(target.tab, "reader");
        assert!(target.is_git_repo);

        // Git worktree (.git file instead of directory)
        let wt = make_temp_dir("git-wt");
        fs::write(wt.join(".git"), "gitdir: /some/repo/.git/worktrees/wt\n").unwrap();
        let wt_md = wt.join("README.md");
        fs::write(&wt_md, "# hello\n").unwrap();
        let wt_target = resolve_open_code_target(wt_md.to_str().unwrap()).unwrap();
        let canon_wt = strip_windows_verbatim_prefix(&fs::canonicalize(&wt).unwrap());
        assert_eq!(wt_target.root_path, canon_wt);
        assert_eq!(wt_target.file_path.as_deref(), Some("README.md"));
        assert!(wt_target.is_git_repo);

        let _ = fs::remove_dir_all(repo);
        let _ = fs::remove_dir_all(wt);
    }

    #[test]
    fn resolves_standalone_markdown_file_outside_git_repo() {
        let dir = make_temp_dir("standalone-md");
        let md = dir.join("notes.md");
        fs::write(&md, "# Notes\n").unwrap();

        let target = resolve_open_code_target(md.to_str().unwrap()).unwrap();
        let canon_dir = strip_windows_verbatim_prefix(&fs::canonicalize(&dir).unwrap());
        assert_eq!(target.root_path, canon_dir);
        assert_eq!(target.file_path.as_deref(), Some("notes.md"));
        assert_eq!(target.tab, "reader");
        assert!(!target.is_git_repo);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn resolves_directory_open_target() {
        let repo = make_temp_dir("dir-open");
        fs::create_dir_all(repo.join(".git")).unwrap();

        let target = resolve_open_code_target(repo.to_str().unwrap()).unwrap();
        let canon_repo = strip_windows_verbatim_prefix(&fs::canonicalize(&repo).unwrap());
        assert_eq!(target.root_path, canon_repo);
        assert_eq!(target.file_path, None);
        assert_eq!(target.tab, "reader");
        assert!(target.is_git_repo);

        let _ = fs::remove_dir_all(repo);
    }

    #[test]
    fn buffers_and_drains_pending_targets_and_deduplicates() {
        let t1 = OpenCodeTarget {
            root_path: "/r".to_string(),
            file_path: Some("a.rs".to_string()),
            tab: "reader".to_string(),
            is_git_repo: true,
        };
        let t2 = OpenCodeTarget {
            root_path: "/r".to_string(),
            file_path: Some("README.md".to_string()),
            tab: "reader".to_string(),
            is_git_repo: true,
        };
        let state = OpenFilesState::with_initial_targets(vec![t1.clone(), t1.clone()]);
        state.push_targets(vec![t1.clone(), t2.clone()]);
        let drained = state.take_pending_for_test();
        assert_eq!(drained, vec![t1, t2]);
        assert!(state.take_pending_for_test().is_empty());
    }

    #[test]
    fn forwards_paths_over_loopback_with_token_verification() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let token = "secret-test-token-123".to_string();
        let received: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let rec_clone = Arc::clone(&received);
        let tok_clone = token.clone();
        let server = std::thread::spawn(move || {
            let start = Instant::now();
            for _ in 0..2 {
                if start.elapsed() > Duration::from_secs(5) {
                    break;
                }
                if let Ok((stream, _)) = listener.accept() {
                    let rec = Arc::clone(&rec_clone);
                    handle_forward_connection(stream, &tok_clone, &move |paths| {
                        rec.lock().unwrap().extend(paths);
                    });
                }
            }
        });

        let bad_lock = SingleInstanceLock {
            port,
            token: "wrong-token".to_string(),
            pid: std::process::id(),
        };
        assert!(!forward_paths_with_lock(&bad_lock, &["/tmp/a.md".to_string()]));

        let good_lock = SingleInstanceLock {
            port,
            token,
            pid: std::process::id(),
        };
        assert!(forward_paths_with_lock(&good_lock, &["/tmp/b.rs".to_string()]));
        let _ = server.join();
        assert_eq!(*received.lock().unwrap(), vec!["/tmp/b.rs".to_string()]);
    }
}
