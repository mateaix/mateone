use std::path::Path;
use std::time::{Duration, Instant};

use mateone_ops_platform::{
    detect_line_ending, join_remote_posix_path, normalize_for_remote_posix,
    normalize_remote_posix_path, LineEnding,
};
use russh_sftp::client::fs::Metadata;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::OpenFlags;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

use crate::error::SshError;
use crate::pool::SshConnectionPool;

pub const MAX_INLINE_EDITOR_BYTES: u64 = 10 * 1024 * 1024;
pub const READ_PREVIEW_CAP: usize = 2 * 1024 * 1024;
pub const MAX_BINARY_TRANSFER_BYTES: u64 = 25 * 1024 * 1024;
pub const SFTP_STREAM_CHUNK_BYTES: usize = 64 * 1024;
pub const HARD_MAX_TRANSFER_BYTES: u64 = 256 * 1024 * 1024;
pub const SFTP_PROGRESS_MIN_BYTES: u64 = 128 * 1024;
pub const SFTP_PROGRESS_MIN_INTERVAL: Duration = Duration::from_millis(80);
pub const SFTP_OP_TIMEOUT: Duration = Duration::from_secs(30);

pub fn sanitize_entry_name(name: &str) -> Result<String, SshError> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err(SshError::InvalidConfig(
            "entry name cannot be empty, '.', or '..'".to_string(),
        ));
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err(SshError::InvalidConfig(
            "entry name cannot contain path separators or null bytes".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

async fn with_sftp_timeout<T, F>(label: &str, fut: F) -> Result<T, SshError>
where
    F: std::future::Future<Output = Result<T, SshError>>,
{
    tokio::time::timeout(SFTP_OP_TIMEOUT, fut)
        .await
        .map_err(|_| SshError::Sftp(format!("{label} timed out after {}s", SFTP_OP_TIMEOUT.as_secs())))?
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub permissions: String,
    pub modified_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileContent {
    pub path: String,
    pub content: String,
    pub line_ending: LineEnding,
    pub size_bytes: u64,
    pub had_bom: bool,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub is_binary: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpTransferProgress {
    pub transfer_id: String,
    pub direction: String,
    pub file_name: String,
    pub remote_path: String,
    pub bytes_transferred: u64,
    pub total_bytes: u64,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpTransferResult {
    pub local_path: String,
    pub remote_path: String,
    pub file_name: String,
    pub bytes: u64,
    pub sha256: String,
}

async fn open_sftp(pool: &SshConnectionPool, host_id: &str) -> Result<SftpSession, SshError> {
    with_sftp_timeout("open_sftp", async {
        let conn = pool
            .get(host_id)
            .await
            .ok_or_else(|| SshError::ConnectionFailed(format!("host {host_id} is not connected")))?;
        let channel = conn.open_sftp_channel().await?;
        SftpSession::new(channel.into_stream())
            .await
            .map_err(|e| SshError::Sftp(format!("sftp init failed: {e}")))
    })
    .await
}

fn format_unix_mode(perm: Option<u32>, is_dir: bool) -> String {
    let mode = perm.unwrap_or(if is_dir { 0o755 } else { 0o644 });
    format!("{:04o}", mode & 0o7777)
}

pub async fn sftp_list_dir(
    pool: &SshConnectionPool,
    host_id: &str,
    dir_path: &str,
) -> Result<Vec<RemoteFileEntry>, SshError> {
    let sftp = open_sftp(pool, host_id).await?;
    let trimmed = dir_path.trim();
    let norm_dir = if trimmed.is_empty() || trimmed == "~" || trimmed == "." {
        match with_sftp_timeout("canonicalize", async {
            sftp.canonicalize(".")
                .await
                .map_err(|e| SshError::Sftp(format!("canonicalize .: {e}")))
        })
        .await
        {
            Ok(home) => normalize_remote_posix_path(&home).unwrap_or_else(|_| "/".to_string()),
            Err(_) => "/".to_string(),
        }
    } else {
        normalize_remote_posix_path(trimmed)?
    };
    let entries = with_sftp_timeout("read_dir", async {
        sftp.read_dir(&norm_dir)
            .await
            .map_err(|e| SshError::Sftp(format!("read_dir {norm_dir}: {e}")))
    })
    .await?;

    let mut out = Vec::new();
    for entry in entries {
        let name = entry.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let meta = entry.metadata();
        let mut is_dir = meta.is_dir();
        let is_symlink = meta.is_symlink();
        let mut size = meta.size.unwrap_or(0);
        let full_path = join_remote_posix_path(&norm_dir, &name)?;
        if is_symlink {
            if let Ok(Ok(target)) =
                tokio::time::timeout(Duration::from_secs(3), sftp.metadata(&full_path)).await
            {
                is_dir = target.is_dir();
                if !is_dir {
                    size = target.size.unwrap_or(size);
                }
            }
        }
        let modified_ms = meta.mtime.map(|s| i64::from(s) * 1000);
        out.push(RemoteFileEntry {
            name,
            path: full_path,
            is_dir,
            is_symlink,
            size,
            permissions: format_unix_mode(meta.permissions, is_dir),
            modified_ms,
        });
    }
    let _ = sftp.close().await;
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    Ok(out)
}

pub fn decode_remote_text_owned(bytes: Vec<u8>) -> Result<(String, LineEnding, bool), SshError> {
    let size = bytes.len() as u64;
    if size > MAX_INLINE_EDITOR_BYTES {
        return Err(SshError::FileTooLarge {
            size,
            max: MAX_INLINE_EDITOR_BYTES,
        });
    }
    let raw = String::from_utf8(bytes)
        .map_err(|_| SshError::Sftp("file is not valid UTF-8 text".to_string()))?;
    let had_bom = raw.starts_with('\u{feff}');
    let stripped = if had_bom {
        raw.strip_prefix('\u{feff}').unwrap_or(&raw).to_string()
    } else {
        raw
    };
    let ending = detect_line_ending(&stripped);
    Ok((stripped, ending, had_bom))
}

pub fn decode_remote_text(bytes: &[u8]) -> Result<(String, LineEnding, bool), SshError> {
    let size = bytes.len() as u64;
    if size > MAX_INLINE_EDITOR_BYTES {
        return Err(SshError::FileTooLarge {
            size,
            max: MAX_INLINE_EDITOR_BYTES,
        });
    }
    decode_remote_text_owned(bytes.to_vec())
}

pub(crate) fn classify_preview_bytes(bytes: Vec<u8>) -> (String, LineEnding, bool, bool) {
    let is_binary = bytes.iter().take(4096).any(|&b| b == 0);
    if is_binary {
        return (String::new(), LineEnding::Lf, false, true);
    }
    let raw = String::from_utf8_lossy(&bytes).into_owned();
    let had_bom = raw.starts_with('\u{feff}');
    let stripped = if had_bom {
        raw.strip_prefix('\u{feff}').unwrap_or(&raw).to_string()
    } else {
        raw
    };
    let ending = detect_line_ending(&stripped);
    (stripped, ending, had_bom, false)
}

pub async fn sftp_read_text(
    pool: &SshConnectionPool,
    host_id: &str,
    file_path: &str,
) -> Result<RemoteFileContent, SshError> {
    let norm = normalize_remote_posix_path(file_path)?;
    let sftp = open_sftp(pool, host_id).await?;
    let meta = tokio::time::timeout(SFTP_OP_TIMEOUT, sftp.metadata(&norm))
        .await
        .ok()
        .and_then(|r| r.ok());
    let total_size = meta.as_ref().and_then(|m| m.size).unwrap_or(0);
    let mut file = with_sftp_timeout("open", async {
        sftp.open(&norm)
            .await
            .map_err(|e| SshError::Sftp(format!("open {norm}: {e}")))
    })
    .await?;

    let mut buf = Vec::with_capacity(READ_PREVIEW_CAP.min(64 * 1024));
    let mut chunk = [0u8; 16 * 1024];
    let mut truncated = false;
    let read_res = with_sftp_timeout("read", async {
        loop {
            if buf.len() >= READ_PREVIEW_CAP {
                let mut probe = [0u8; 1];
                if let Ok(n) = file.read(&mut probe).await {
                    if n > 0 {
                        truncated = true;
                    }
                }
                break;
            }
            let want = (READ_PREVIEW_CAP - buf.len()).min(chunk.len());
            match file.read(&mut chunk[..want]).await {
                Ok(0) => break,
                Ok(n) => buf.extend_from_slice(&chunk[..n]),
                Err(e) => return Err(SshError::Sftp(format!("read {norm}: {e}"))),
            }
        }
        Ok(())
    })
    .await;
    let _ = sftp.close().await;
    read_res?;

    let size_bytes = total_size.max(buf.len() as u64);
    let (content, line_ending, had_bom, is_binary) = classify_preview_bytes(buf);
    Ok(RemoteFileContent {
        path: norm,
        content,
        line_ending,
        size_bytes,
        had_bom,
        truncated,
        is_binary,
    })
}

pub async fn sftp_write_text_with_mode(
    pool: &SshConnectionPool,
    host_id: &str,
    file_path: &str,
    content: &str,
    normalize_lf: bool,
    executable: bool,
) -> Result<u64, SshError> {
    let norm = normalize_remote_posix_path(file_path)?;
    let payload = if normalize_lf {
        normalize_for_remote_posix(content)
    } else {
        content.to_string()
    };
    let bytes = payload.as_bytes();
    if bytes.len() as u64 > MAX_INLINE_EDITOR_BYTES {
        return Err(SshError::FileTooLarge {
            size: bytes.len() as u64,
            max: MAX_INLINE_EDITOR_BYTES,
        });
    }
    let sftp = open_sftp(pool, host_id).await?;
    let res = with_sftp_timeout("write", async {
        sftp.write(&norm, bytes)
            .await
            .map_err(|e| SshError::Sftp(format!("write {norm}: {e}")))?;
        if executable {
            let mut meta = Metadata::empty();
            meta.permissions = Some(0o755);
            sftp.set_metadata(&norm, meta)
                .await
                .map_err(|e| SshError::Sftp(format!("chmod {norm}: {e}")))?;
        }
        Ok(())
    })
    .await;
    let _ = sftp.close().await;
    res?;
    Ok(bytes.len() as u64)
}

pub async fn sftp_write_text(
    pool: &SshConnectionPool,
    host_id: &str,
    file_path: &str,
    content: &str,
    normalize_lf: bool,
) -> Result<u64, SshError> {
    sftp_write_text_with_mode(pool, host_id, file_path, content, normalize_lf, false).await
}

pub async fn sftp_mkdir(
    pool: &SshConnectionPool,
    host_id: &str,
    dir_path: &str,
) -> Result<String, SshError> {
    let norm = normalize_remote_posix_path(dir_path)?;
    let sftp = open_sftp(pool, host_id).await?;
    let res = with_sftp_timeout("mkdir", async {
        sftp.create_dir(&norm)
            .await
            .map_err(|e| SshError::Sftp(format!("mkdir {norm}: {e}")))
    })
    .await;
    let _ = sftp.close().await;
    res?;
    Ok(norm)
}

pub async fn sftp_remove(
    pool: &SshConnectionPool,
    host_id: &str,
    target_path: &str,
    is_dir: bool,
) -> Result<(), SshError> {
    let norm = normalize_remote_posix_path(target_path)?;
    if norm == "/" {
        return Err(SshError::InvalidConfig("refusing to remove root directory /".to_string()));
    }
    let sftp = open_sftp(pool, host_id).await?;
    let res = with_sftp_timeout("remove", async {
        if is_dir {
            sftp.remove_dir(&norm).await
        } else {
            sftp.remove_file(&norm).await
        }
        .map_err(|e| SshError::Sftp(format!("remove {norm}: {e}")))
    })
    .await;
    let _ = sftp.close().await;
    res
}

pub async fn sftp_rename(
    pool: &SshConnectionPool,
    host_id: &str,
    old_path: &str,
    new_path: &str,
) -> Result<(), SshError> {
    let old_norm = normalize_remote_posix_path(old_path)?;
    let new_norm = normalize_remote_posix_path(new_path)?;
    let sftp = open_sftp(pool, host_id).await?;
    let res = with_sftp_timeout("rename", async {
        sftp.rename(&old_norm, &new_norm)
            .await
            .map_err(|e| SshError::Sftp(format!("rename {old_norm} -> {new_norm}: {e}")))
    })
    .await;
    let _ = sftp.close().await;
    res
}

pub async fn sftp_read_bytes(
    pool: &SshConnectionPool,
    host_id: &str,
    file_path: &str,
) -> Result<Vec<u8>, SshError> {
    let norm = normalize_remote_posix_path(file_path)?;
    let sftp = open_sftp(pool, host_id).await?;
    let meta = with_sftp_timeout("metadata", async {
        sftp.metadata(&norm)
            .await
            .map_err(|e| SshError::Sftp(format!("stat {norm}: {e}")))
    })
    .await?;
    let size = meta.size.unwrap_or(0);
    if size > MAX_BINARY_TRANSFER_BYTES {
        let _ = sftp.close().await;
        return Err(SshError::FileTooLarge {
            size,
            max: MAX_BINARY_TRANSFER_BYTES,
        });
    }
    let bytes = with_sftp_timeout("read_bytes", async {
        sftp.read(&norm)
            .await
            .map_err(|e| SshError::Sftp(format!("read {norm}: {e}")))
    })
    .await;
    let _ = sftp.close().await;
    bytes
}

pub async fn sftp_write_bytes(
    pool: &SshConnectionPool,
    host_id: &str,
    file_path: &str,
    bytes: &[u8],
) -> Result<u64, SshError> {
    let size = bytes.len() as u64;
    if size > MAX_BINARY_TRANSFER_BYTES {
        return Err(SshError::FileTooLarge {
            size,
            max: MAX_BINARY_TRANSFER_BYTES,
        });
    }
    let norm = normalize_remote_posix_path(file_path)?;
    let sftp = open_sftp(pool, host_id).await?;
    let res = with_sftp_timeout("write_bytes", async {
        sftp.write(&norm, bytes)
            .await
            .map_err(|e| SshError::Sftp(format!("write {norm}: {e}")))
    })
    .await;
    let _ = sftp.close().await;
    res?;
    Ok(size)
}

/// Streaming upload from a local file into a remote directory (64 KiB chunks, 256 MiB cap, SHA-256).
pub async fn sftp_upload_local_file<F>(
    pool: &SshConnectionPool,
    host_id: &str,
    local_path: &Path,
    remote_dir: &str,
    remote_name: Option<&str>,
    transfer_id: &str,
    mut on_progress: F,
) -> Result<SftpTransferResult, SshError>
where
    F: FnMut(SftpTransferProgress),
{
    let meta = tokio::fs::metadata(local_path).await.map_err(|e| {
        SshError::Sftp(format!("cannot read local file '{}': {e}", local_path.display()))
    })?;
    if !meta.is_file() {
        return Err(SshError::InvalidConfig(format!(
            "'{}' is not a regular file",
            local_path.display()
        )));
    }
    let total_bytes = meta.len();
    if total_bytes > HARD_MAX_TRANSFER_BYTES {
        return Err(SshError::FileTooLarge {
            size: total_bytes,
            max: HARD_MAX_TRANSFER_BYTES,
        });
    }

    let raw_name = remote_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| local_path.file_name().and_then(|s| s.to_str()))
        .ok_or_else(|| SshError::InvalidConfig("cannot determine upload file name".to_string()))?;
    let file_name = sanitize_entry_name(raw_name)?;
    let norm_dir = {
        let trimmed = remote_dir.trim();
        if trimmed.is_empty() || trimmed == "~" || trimmed == "." {
            "/tmp".to_string()
        } else {
            normalize_remote_posix_path(trimmed)?
        }
    };
    let remote_path = join_remote_posix_path(&norm_dir, &file_name)?;

    let mut local_file = tokio::fs::File::open(local_path).await.map_err(|e| {
        SshError::Sftp(format!("cannot open local file '{}': {e}", local_path.display()))
    })?;

    let sftp = open_sftp(pool, host_id).await?;
    let mut remote_file = with_sftp_timeout("upload_open", async {
        sftp.open_with_flags(
            &remote_path,
            OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE,
        )
        .await
        .map_err(|e| SshError::Sftp(format!("create remote file '{remote_path}': {e}")))
    })
    .await?;

    let mut buf = vec![0u8; SFTP_STREAM_CHUNK_BYTES];
    let mut hasher = Sha256::new();
    let mut transferred: u64 = 0;
    let mut last_reported: u64 = 0;
    let mut last_at = Instant::now();

    on_progress(SftpTransferProgress {
        transfer_id: transfer_id.to_string(),
        direction: "upload".to_string(),
        file_name: file_name.clone(),
        remote_path: remote_path.clone(),
        bytes_transferred: 0,
        total_bytes,
        done: false,
    });

    let stream_res: Result<(), SshError> = async {
        loop {
            let n = local_file
                .read(&mut buf)
                .await
                .map_err(|e| SshError::Sftp(format!("read local file: {e}")))?;
            if n == 0 {
                break;
            }
            transferred = transferred.saturating_add(n as u64);
            if transferred > HARD_MAX_TRANSFER_BYTES {
                return Err(SshError::FileTooLarge {
                    size: transferred,
                    max: HARD_MAX_TRANSFER_BYTES,
                });
            }
            hasher.update(&buf[..n]);
            with_sftp_timeout("upload_write", async {
                remote_file
                    .write_all(&buf[..n])
                    .await
                    .map_err(|e| SshError::Sftp(format!("write '{remote_path}': {e}")))
            })
            .await?;

            if transferred.saturating_sub(last_reported) >= SFTP_PROGRESS_MIN_BYTES
                || last_at.elapsed() >= SFTP_PROGRESS_MIN_INTERVAL
            {
                last_reported = transferred;
                last_at = Instant::now();
                on_progress(SftpTransferProgress {
                    transfer_id: transfer_id.to_string(),
                    direction: "upload".to_string(),
                    file_name: file_name.clone(),
                    remote_path: remote_path.clone(),
                    bytes_transferred: transferred,
                    total_bytes: total_bytes.max(transferred),
                    done: false,
                });
            }
        }
        with_sftp_timeout("upload_flush", async {
            remote_file
                .shutdown()
                .await
                .map_err(|e| SshError::Sftp(format!("flush '{remote_path}': {e}")))
        })
        .await
    }
    .await;

    let _ = tokio::time::timeout(Duration::from_secs(2), sftp.close()).await;
    stream_res?;

    let sha256 = hex::encode(hasher.finalize());
    on_progress(SftpTransferProgress {
        transfer_id: transfer_id.to_string(),
        direction: "upload".to_string(),
        file_name: file_name.clone(),
        remote_path: remote_path.clone(),
        bytes_transferred: transferred,
        total_bytes: total_bytes.max(transferred),
        done: true,
    });

    Ok(SftpTransferResult {
        local_path: local_path.to_string_lossy().into_owned(),
        remote_path,
        file_name,
        bytes: transferred,
        sha256,
    })
}

/// Streaming download from a remote file into a local directory via atomic `.part` rename.
pub async fn sftp_download_to_local_dir<F>(
    pool: &SshConnectionPool,
    host_id: &str,
    remote_path: &str,
    local_dir: &Path,
    transfer_id: &str,
    mut on_progress: F,
) -> Result<SftpTransferResult, SshError>
where
    F: FnMut(SftpTransferProgress),
{
    let norm_remote = normalize_remote_posix_path(remote_path)?;
    if norm_remote == "/" {
        return Err(SshError::InvalidConfig(
            "refusing to download root directory '/'".to_string(),
        ));
    }
    let dir_meta = tokio::fs::metadata(local_dir).await.map_err(|e| {
        SshError::Sftp(format!("cannot access local dir '{}': {e}", local_dir.display()))
    })?;
    if !dir_meta.is_dir() {
        return Err(SshError::InvalidConfig(format!(
            "'{}' is not a directory",
            local_dir.display()
        )));
    }
    let raw_name = norm_remote
        .rsplit('/')
        .next()
        .ok_or_else(|| SshError::InvalidConfig("cannot parse remote file name".to_string()))?;
    let file_name = sanitize_entry_name(raw_name)?;
    let final_path = local_dir.join(&file_name);
    let part_path = local_dir.join(format!(".{file_name}.{}.part", Uuid::new_v4().simple()));

    let sftp = open_sftp(pool, host_id).await?;
    let meta = with_sftp_timeout("download_stat", async {
        sftp.metadata(&norm_remote)
            .await
            .map_err(|e| SshError::Sftp(format!("stat '{norm_remote}': {e}")))
    })
    .await?;
    if meta.is_dir() {
        let _ = sftp.close().await;
        return Err(SshError::InvalidConfig(format!(
            "'{norm_remote}' is a directory"
        )));
    }
    let total_bytes = meta.size.unwrap_or(0);
    if total_bytes > HARD_MAX_TRANSFER_BYTES {
        let _ = sftp.close().await;
        return Err(SshError::FileTooLarge {
            size: total_bytes,
            max: HARD_MAX_TRANSFER_BYTES,
        });
    }

    let mut remote_file = with_sftp_timeout("download_open", async {
        sftp.open_with_flags(&norm_remote, OpenFlags::READ)
            .await
            .map_err(|e| SshError::Sftp(format!("open '{norm_remote}': {e}")))
    })
    .await?;

    let mut local_file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| SshError::Sftp(format!("create temp file '{}': {e}", part_path.display())))?;

    let mut buf = vec![0u8; SFTP_STREAM_CHUNK_BYTES];
    let mut hasher = Sha256::new();
    let mut transferred: u64 = 0;
    let mut last_reported: u64 = 0;
    let mut last_at = Instant::now();

    on_progress(SftpTransferProgress {
        transfer_id: transfer_id.to_string(),
        direction: "download".to_string(),
        file_name: file_name.clone(),
        remote_path: norm_remote.clone(),
        bytes_transferred: 0,
        total_bytes,
        done: false,
    });

    let stream_res: Result<(), SshError> = async {
        loop {
            let n = with_sftp_timeout("download_read", async {
                remote_file
                    .read(&mut buf)
                    .await
                    .map_err(|e| SshError::Sftp(format!("read '{norm_remote}': {e}")))
            })
            .await?;
            if n == 0 {
                break;
            }
            transferred = transferred.saturating_add(n as u64);
            if transferred > HARD_MAX_TRANSFER_BYTES {
                return Err(SshError::FileTooLarge {
                    size: transferred,
                    max: HARD_MAX_TRANSFER_BYTES,
                });
            }
            hasher.update(&buf[..n]);
            local_file
                .write_all(&buf[..n])
                .await
                .map_err(|e| SshError::Sftp(format!("write local file: {e}")))?;

            if transferred.saturating_sub(last_reported) >= SFTP_PROGRESS_MIN_BYTES
                || last_at.elapsed() >= SFTP_PROGRESS_MIN_INTERVAL
            {
                last_reported = transferred;
                last_at = Instant::now();
                on_progress(SftpTransferProgress {
                    transfer_id: transfer_id.to_string(),
                    direction: "download".to_string(),
                    file_name: file_name.clone(),
                    remote_path: norm_remote.clone(),
                    bytes_transferred: transferred,
                    total_bytes: total_bytes.max(transferred),
                    done: false,
                });
            }
        }
        local_file
            .flush()
            .await
            .map_err(|e| SshError::Sftp(format!("flush local file: {e}")))
    }
    .await;

    drop(local_file);
    let _ = tokio::time::timeout(Duration::from_secs(2), sftp.close()).await;
    if let Err(err) = stream_res {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(err);
    }
    if let Err(e) = tokio::fs::rename(&part_path, &final_path).await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(SshError::Sftp(format!(
            "finalize download '{}': {e}",
            final_path.display()
        )));
    }

    let sha256 = hex::encode(hasher.finalize());
    on_progress(SftpTransferProgress {
        transfer_id: transfer_id.to_string(),
        direction: "download".to_string(),
        file_name: file_name.clone(),
        remote_path: norm_remote.clone(),
        bytes_transferred: transferred,
        total_bytes: total_bytes.max(transferred),
        done: true,
    });

    Ok(SftpTransferResult {
        local_path: final_path.to_string_lossy().into_owned(),
        remote_path: norm_remote,
        file_name,
        bytes: transferred,
        sha256,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_with_bom_and_detects_crlf() {
        let raw = "\u{feff}line1\r\nline2\r\n".as_bytes();
        let (text, ending, bom) = decode_remote_text(raw).unwrap();
        assert!(bom);
        assert_eq!(ending, LineEnding::Crlf);
        assert_eq!(text, "line1\r\nline2\r\n");
    }

    #[test]
    fn rejects_oversized_text_payload() {
        let big = vec![b'x'; (MAX_INLINE_EDITOR_BYTES + 1) as usize];
        assert!(matches!(decode_remote_text(&big), Err(SshError::FileTooLarge { .. })));
    }

    #[test]
    fn binary_transfer_limit_is_25_mib() {
        assert_eq!(MAX_BINARY_TRANSFER_BYTES, 25 * 1024 * 1024);
    }

    #[test]
    fn sanitizes_entry_names_and_detects_binary_preview() {
        assert_eq!(sanitize_entry_name("  report.log  ").unwrap(), "report.log");
        assert!(sanitize_entry_name("").is_err());
        assert!(sanitize_entry_name("..").is_err());
        assert!(sanitize_entry_name("a/b").is_err());
        assert!(sanitize_entry_name("a\\b").is_err());

        let (text, _, _, is_bin) = classify_preview_bytes(vec![0x89, 0x50, 0x00, 0x47]);
        assert!(is_bin);
        assert!(text.is_empty());

        let (text2, ending2, bom2, is_bin2) =
            classify_preview_bytes("\u{feff}echo hi\n".as_bytes().to_vec());
        assert!(!is_bin2);
        assert!(bom2);
        assert_eq!(ending2, LineEnding::Lf);
        assert_eq!(text2, "echo hi\n");
    }
}
