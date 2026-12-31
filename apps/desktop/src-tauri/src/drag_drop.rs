use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::DragDropEvent;

const MAX_ALLOWED_DROPPED_PATHS: usize = 64;
const MAX_READ_PATHS_PER_CALL: usize = 12;
const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_TEXT_PREVIEW_BYTES: usize = 64 * 1024;
const BINARY_SNIFF_BYTES: usize = 8 * 1024;
const OVER_THROTTLE_DURATION: Duration = Duration::from_millis(45);
const OVER_MIN_DELTA_PX: f64 = 10.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DragDropPosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDragDropEvent {
    pub kind: String,
    pub paths: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<DragDropPosition>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedLocalFilePayload {
    pub kind: String,
    pub path: String,
    pub name: String,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub line_count: Option<usize>,
    pub content: Option<String>,
    pub data_url: Option<String>,
    pub truncated: bool,
}

struct DragDropInner {
    channel: Option<Channel<DesktopDragDropEvent>>,
    allowed_set: HashSet<PathBuf>,
    allowed_order: VecDeque<PathBuf>,
    last_over_at: Option<Instant>,
    last_over_pos: Option<DragDropPosition>,
}

pub struct DragDropState(Mutex<DragDropInner>);

impl Default for DragDropState {
    fn default() -> Self {
        Self(Mutex::new(DragDropInner {
            channel: None,
            allowed_set: HashSet::new(),
            allowed_order: VecDeque::new(),
            last_over_at: None,
            last_over_pos: None,
        }))
    }
}

impl DragDropState {
    pub fn register_channel(&self, channel: Channel<DesktopDragDropEvent>) {
        if let Ok(mut inner) = self.0.lock() {
            inner.channel = Some(channel);
        }
    }

    pub fn allow_paths(&self, paths: &[PathBuf]) {
        let Ok(mut inner) = self.0.lock() else {
            return;
        };
        for raw in paths {
            let key = fs::canonicalize(raw).unwrap_or_else(|_| raw.clone());
            if inner.allowed_set.insert(key.clone()) {
                inner.allowed_order.push_back(key);
                while inner.allowed_order.len() > MAX_ALLOWED_DROPPED_PATHS {
                    if let Some(evicted) = inner.allowed_order.pop_front() {
                        inner.allowed_set.remove(&evicted);
                    }
                }
            }
        }
    }

    pub fn is_allowed(&self, path: &Path) -> Option<PathBuf> {
        let canonical = fs::canonicalize(path).ok()?;
        let inner = self.0.lock().ok()?;
        if inner.allowed_set.contains(&canonical) {
            Some(canonical)
        } else {
            None
        }
    }

    pub fn handle_window_event(&self, event: &DragDropEvent) {
        let payload = match event {
            DragDropEvent::Enter { paths, position } => {
                if let Ok(mut inner) = self.0.lock() {
                    inner.last_over_at = None;
                    inner.last_over_pos = None;
                }
                DesktopDragDropEvent {
                    kind: "enter".to_string(),
                    paths: paths.iter().map(|p| path_to_clean_string(p)).collect(),
                    position: Some(DragDropPosition {
                        x: position.x,
                        y: position.y,
                    }),
                }
            }
            DragDropEvent::Over { position } => {
                let next_pos = DragDropPosition {
                    x: position.x,
                    y: position.y,
                };
                let now = Instant::now();
                let should_emit = if let Ok(mut inner) = self.0.lock() {
                    let time_ok = inner
                        .last_over_at
                        .map(|t| now.duration_since(t) >= OVER_THROTTLE_DURATION)
                        .unwrap_or(true);
                    let delta_ok = inner
                        .last_over_pos
                        .as_ref()
                        .map(|prev| {
                            (next_pos.x - prev.x).abs() >= OVER_MIN_DELTA_PX
                                || (next_pos.y - prev.y).abs() >= OVER_MIN_DELTA_PX
                        })
                        .unwrap_or(true);
                    if time_ok && delta_ok {
                        inner.last_over_at = Some(now);
                        inner.last_over_pos = Some(next_pos.clone());
                        true
                    } else {
                        false
                    }
                } else {
                    false
                };
                if !should_emit {
                    return;
                }
                DesktopDragDropEvent {
                    kind: "over".to_string(),
                    paths: Vec::new(),
                    position: Some(next_pos),
                }
            }
            DragDropEvent::Leave => {
                if let Ok(mut inner) = self.0.lock() {
                    inner.last_over_at = None;
                    inner.last_over_pos = None;
                }
                DesktopDragDropEvent {
                    kind: "leave".to_string(),
                    paths: Vec::new(),
                    position: None,
                }
            }
            DragDropEvent::Drop { paths, position } => {
                self.allow_paths(paths);
                if let Ok(mut inner) = self.0.lock() {
                    inner.last_over_at = None;
                    inner.last_over_pos = None;
                }
                DesktopDragDropEvent {
                    kind: "drop".to_string(),
                    paths: paths.iter().map(|p| path_to_clean_string(p)).collect(),
                    position: Some(DragDropPosition {
                        x: position.x,
                        y: position.y,
                    }),
                }
            }
            _ => return,
        };

        let channel_opt = self.0.lock().ok().and_then(|inner| inner.channel.clone());
        if let Some(ch) = channel_opt {
            if ch.send(payload).is_err() {
                if let Ok(mut inner) = self.0.lock() {
                    inner.channel = None;
                }
            }
        }
    }
}

fn path_to_clean_string(path: &Path) -> String {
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

fn image_mime_for_ext(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn is_known_binary_ext(ext: &str) -> bool {
    matches!(
        ext,
        "pdf"
            | "pptx"
            | "ppt"
            | "docx"
            | "doc"
            | "xlsx"
            | "xls"
            | "zip"
            | "tar"
            | "gz"
            | "bz2"
            | "xz"
            | "7z"
            | "rar"
            | "dmg"
            | "exe"
            | "msi"
            | "deb"
            | "rpm"
            | "sqlite"
            | "sqlite3"
            | "db"
            | "mp4"
            | "mov"
            | "mkv"
            | "avi"
            | "webm"
            | "mp3"
            | "wav"
            | "flac"
            | "m4a"
            | "wasm"
            | "o"
            | "a"
            | "so"
            | "dylib"
            | "dll"
            | "bin"
            | "class"
            | "pyc"
            | "ico"
            | "icns"
            | "bmp"
            | "tiff"
    )
}

fn guess_binary_mime(ext: &str) -> &'static str {
    match ext {
        "pdf" => "application/pdf",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "ppt" => "application/vnd.ms-powerpoint",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "doc" => "application/msword",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xls" => "application/vnd.ms-excel",
        "zip" => "application/zip",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}

fn unreadable_payload(path: String, name: String) -> DroppedLocalFilePayload {
    DroppedLocalFilePayload {
        kind: "unreadable".to_string(),
        path,
        name,
        mime_type: None,
        size_bytes: 0,
        line_count: None,
        content: None,
        data_url: None,
        truncated: false,
    }
}

fn read_allowed_file(canonical: &Path) -> DroppedLocalFilePayload {
    let display_path = path_to_clean_string(canonical);
    let name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| display_path.clone());
    let Ok(meta) = fs::metadata(canonical) else {
        return unreadable_payload(display_path, name);
    };
    if meta.is_dir() {
        return DroppedLocalFilePayload {
            kind: "directory".to_string(),
            path: display_path,
            name,
            mime_type: None,
            size_bytes: 0,
            line_count: None,
            content: None,
            data_url: None,
            truncated: false,
        };
    }

    let size_bytes = meta.len();
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if let Some(mime) = image_mime_for_ext(&ext) {
        if size_bytes > MAX_IMAGE_BYTES {
            return DroppedLocalFilePayload {
                kind: "image-too-large".to_string(),
                path: display_path,
                name,
                mime_type: Some(mime.to_string()),
                size_bytes,
                line_count: None,
                content: None,
                data_url: None,
                truncated: false,
            };
        }
        let Ok(bytes) = fs::read(canonical) else {
            return unreadable_payload(display_path, name);
        };
        let encoded = BASE64_STANDARD.encode(bytes);
        return DroppedLocalFilePayload {
            kind: "image".to_string(),
            path: display_path,
            name,
            mime_type: Some(mime.to_string()),
            size_bytes,
            line_count: None,
            content: None,
            data_url: Some(format!("data:{mime};base64,{encoded}")),
            truncated: false,
        };
    }

    if is_known_binary_ext(&ext) {
        return DroppedLocalFilePayload {
            kind: "binary".to_string(),
            path: display_path,
            name,
            mime_type: Some(guess_binary_mime(&ext).to_string()),
            size_bytes,
            line_count: None,
            content: None,
            data_url: None,
            truncated: false,
        };
    }

    let Ok(mut file) = File::open(canonical) else {
        return unreadable_payload(display_path, name);
    };
    let mut buf = Vec::with_capacity(MAX_TEXT_PREVIEW_BYTES.min(size_bytes as usize));
    if file
        .by_ref()
        .take(MAX_TEXT_PREVIEW_BYTES as u64)
        .read_to_end(&mut buf)
        .is_err()
    {
        return unreadable_payload(display_path, name);
    }

    let sniff_len = buf.len().min(BINARY_SNIFF_BYTES);
    if buf[..sniff_len].contains(&0u8) {
        return DroppedLocalFilePayload {
            kind: "binary".to_string(),
            path: display_path,
            name,
            mime_type: Some("application/octet-stream".to_string()),
            size_bytes,
            line_count: None,
            content: None,
            data_url: None,
            truncated: false,
        };
    }

    let truncated = size_bytes > buf.len() as u64;
    let text = String::from_utf8_lossy(&buf).into_owned();
    let line_count = if text.is_empty() {
        0
    } else {
        text.lines().count()
    };
    DroppedLocalFilePayload {
        kind: "text".to_string(),
        path: display_path,
        name,
        mime_type: Some("text/plain".to_string()),
        size_bytes,
        line_count: Some(line_count),
        content: Some(text),
        data_url: None,
        truncated,
    }
}

#[tauri::command]
pub fn subscribe_desktop_drag_drop(
    state: tauri::State<'_, DragDropState>,
    on_event: Channel<DesktopDragDropEvent>,
) {
    state.register_channel(on_event);
}

#[tauri::command]
pub fn read_dropped_local_files(
    state: tauri::State<'_, DragDropState>,
    paths: Vec<String>,
) -> Vec<DroppedLocalFilePayload> {
    let mut out = Vec::new();
    for raw in paths.into_iter().take(MAX_READ_PATHS_PER_CALL) {
        let candidate = PathBuf::from(raw.trim());
        let name = candidate
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| raw.clone());
        match state.is_allowed(&candidate) {
            Some(canonical) => out.push(read_allowed_file(&canonical)),
            None => out.push(unreadable_payload(raw, name)),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("mateone-dragdrop-{tag}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rejects_non_dropped_path() {
        let dir = make_temp_dir("reject");
        let file = dir.join("secret.txt");
        fs::write(&file, "hello").unwrap();

        let state = DragDropState::default();
        assert!(state.is_allowed(&file).is_none());

        let payload = read_allowed_file(&file);
        assert_eq!(payload.kind, "text");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn classifies_text_image_binary_and_directory() {
        let dir = make_temp_dir("classify");
        let sub = dir.join("notes");
        fs::create_dir_all(&sub).unwrap();

        let md = dir.join("README.md");
        fs::write(&md, "# Title\nline 2\n").unwrap();

        let png = dir.join("shot.png");
        fs::write(&png, b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR").unwrap();

        let pdf = dir.join("spec.pdf");
        fs::write(&pdf, b"%PDF-1.7\n").unwrap();

        let nul_bin = dir.join("blob.dat");
        fs::write(&nul_bin, b"abc\x00def").unwrap();

        let state = DragDropState::default();
        state.allow_paths(&[sub.clone(), md.clone(), png.clone(), pdf.clone(), nul_bin.clone()]);

        let r_dir = read_allowed_file(&state.is_allowed(&sub).unwrap());
        assert_eq!(r_dir.kind, "directory");

        let r_md = read_allowed_file(&state.is_allowed(&md).unwrap());
        assert_eq!(r_md.kind, "text");
        assert_eq!(r_md.line_count, Some(2));
        assert!(r_md.content.unwrap().contains("# Title"));

        let r_png = read_allowed_file(&state.is_allowed(&png).unwrap());
        assert_eq!(r_png.kind, "image");
        assert_eq!(r_png.mime_type.as_deref(), Some("image/png"));
        assert!(r_png.data_url.unwrap().starts_with("data:image/png;base64,"));

        let r_pdf = read_allowed_file(&state.is_allowed(&pdf).unwrap());
        assert_eq!(r_pdf.kind, "binary");
        assert_eq!(r_pdf.mime_type.as_deref(), Some("application/pdf"));

        let r_nul = read_allowed_file(&state.is_allowed(&nul_bin).unwrap());
        assert_eq!(r_nul.kind, "binary");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn serializes_position_and_handles_over_event() {
        let ev = DesktopDragDropEvent {
            kind: "over".to_string(),
            paths: Vec::new(),
            position: Some(DragDropPosition { x: 120.5, y: 480.0 }),
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains("\"kind\":\"over\""));
        assert!(json.contains("\"position\":{\"x\":120.5,\"y\":480.0}"));

        let no_pos = DesktopDragDropEvent {
            kind: "leave".to_string(),
            paths: Vec::new(),
            position: None,
        };
        let no_pos_json = serde_json::to_string(&no_pos).unwrap();
        assert!(!no_pos_json.contains("position"));

        let state = DragDropState::default();
        state.handle_window_event(&DragDropEvent::Over {
            position: tauri::PhysicalPosition::new(100.0, 200.0),
        });
        assert!(state.0.lock().unwrap().last_over_pos.is_some());
        state.handle_window_event(&DragDropEvent::Leave);
        assert!(state.0.lock().unwrap().last_over_pos.is_none());
    }
}
