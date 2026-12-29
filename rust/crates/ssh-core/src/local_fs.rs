//! Local filesystem browsing and directory creation for the SFTP dual-pane view.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::client::expand_tilde;
use crate::error::SshError;
use crate::sftp::sanitize_entry_name;

const MAX_LOCAL_ENTRIES: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFsShortcut {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFsListing {
    pub cwd: String,
    pub parent: Option<String>,
    pub home: String,
    pub shortcuts: Vec<LocalFsShortcut>,
    pub entries: Vec<LocalFsEntry>,
}

fn resolve_home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .or_else(|| std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn build_shortcuts(home: &Path) -> Vec<LocalFsShortcut> {
    let candidates = [
        ("主目录", home.to_path_buf()),
        ("桌面", home.join("Desktop")),
        ("下载", home.join("Downloads")),
        ("文档", home.join("Documents")),
    ];
    let mut out = Vec::new();
    for (label, path) in candidates {
        if path.is_dir() {
            out.push(LocalFsShortcut {
                label: label.to_string(),
                path: path.to_string_lossy().into_owned(),
            });
        }
    }
    out
}

pub fn list_local_dir(raw_path: Option<&str>) -> Result<LocalFsListing, SshError> {
    let home = resolve_home_dir();
    let target = match raw_path
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != ".")
    {
        None | Some("~") => home.clone(),
        Some(p) => expand_tilde(p),
    };
    let meta = fs::metadata(&target).map_err(|e| {
        SshError::Sftp(format!("cannot access local dir '{}': {e}", target.display()))
    })?;
    if !meta.is_dir() {
        return Err(SshError::InvalidConfig(format!(
            "'{}' is not a directory",
            target.display()
        )));
    }

    let rd = fs::read_dir(&target).map_err(|e| {
        SshError::Sftp(format!("cannot read local dir '{}': {e}", target.display()))
    })?;
    let mut entries = Vec::new();
    for item in rd.flatten() {
        if entries.len() >= MAX_LOCAL_ENTRIES {
            break;
        }
        let path = item.path();
        let Ok(m) = item.metadata() else {
            continue;
        };
        let is_dir = m.is_dir();
        let size = if is_dir { 0 } else { m.len() };
        let mtime = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs());
        let name = item.file_name().to_string_lossy().into_owned();
        entries.push(LocalFsEntry {
            name,
            path: path.to_string_lossy().into_owned(),
            is_dir,
            size,
            mtime,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let parent = target.parent().map(|p| p.to_string_lossy().into_owned());
    Ok(LocalFsListing {
        cwd: target.to_string_lossy().into_owned(),
        parent,
        home: home.to_string_lossy().into_owned(),
        shortcuts: build_shortcuts(&home),
        entries,
    })
}

pub fn create_local_dir(parent_dir: &str, name: &str) -> Result<String, SshError> {
    let clean_name = sanitize_entry_name(name)?;
    let parent_trimmed = parent_dir.trim();
    if parent_trimmed.is_empty() {
        return Err(SshError::InvalidConfig(
            "parent directory path is required".to_string(),
        ));
    }
    let parent = expand_tilde(parent_trimmed);
    let meta = fs::metadata(&parent).map_err(|e| {
        SshError::Sftp(format!("cannot access local dir '{}': {e}", parent.display()))
    })?;
    if !meta.is_dir() {
        return Err(SshError::InvalidConfig(format!(
            "'{}' is not a directory",
            parent.display()
        )));
    }
    let target = parent.join(clean_name);
    fs::create_dir(&target).map_err(|e| {
        SshError::Sftp(format!("cannot create local dir '{}': {e}", target.display()))
    })?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_dirs_first_and_validates_mkdir() {
        let dir = std::env::temp_dir().join(format!(
            "mateone-ssh-local-fs-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("z.txt"), b"hi").unwrap();
        fs::write(dir.join("a.txt"), b"hello").unwrap();
        fs::create_dir(dir.join("bin")).unwrap();
        fs::create_dir(dir.join("App")).unwrap();

        let listing = list_local_dir(Some(&dir.to_string_lossy())).unwrap();
        let names: Vec<&str> = listing.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["App", "bin", "a.txt", "z.txt"]);
        assert!(listing.parent.is_some());
        assert!(!listing.home.is_empty());

        let created = create_local_dir(&dir.to_string_lossy(), "releases").unwrap();
        assert!(Path::new(&created).is_dir());

        assert!(create_local_dir(&dir.to_string_lossy(), "../evil").is_err());
        assert!(create_local_dir(&dir.to_string_lossy(), "a/b").is_err());
        assert!(create_local_dir(&dir.to_string_lossy(), "").is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
