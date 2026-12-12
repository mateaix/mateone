use mateone_collections::{FxHashMap, RwLock};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PlatformKind {
    MacOs,
    Windows,
    Linux,
    Ios,
    Android,
    Web,
    Headless,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SystemAppearance {
    Light,
    #[default]
    Dark,
    HighContrastDark,
    HighContrastLight,
}

impl SystemAppearance {
    pub fn is_dark(self) -> bool {
        matches!(self, Self::Dark | Self::HighContrastDark)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCapabilities {
    pub accessibility_tree: bool,
    pub keychain_storage: bool,
    pub remote_desktop: bool,
    pub system_tray: bool,
    pub native_notifications: bool,
    pub git_worktree: bool,
    pub clipboard: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformPaths {
    pub data_dir: String,
    pub config_dir: String,
    pub cache_dir: String,
    pub logs_dir: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformRuntimeInfo {
    pub kind: PlatformKind,
    pub os_version: String,
    pub hostname: String,
    pub arch: String,
    pub appearance: SystemAppearance,
    pub capabilities: PlatformCapabilities,
    pub paths: PlatformPaths,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessibilityNode {
    pub ref_id: String,
    pub role: String,
    pub title: Option<String>,
    pub value: Option<String>,
    pub interactive: bool,
    pub children: Vec<AccessibilityNode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationReport {
    pub ok: bool,
    pub action: String,
    pub detail: Option<String>,
}

#[derive(Debug, Error)]
pub enum PlatformError {
    #[error("Secret not found for key '{0}'")]
    SecretNotFound(String),
    #[error("Platform capability unsupported: {0}")]
    Unsupported(String),
    #[error("Platform operation failed: {0}")]
    OperationFailed(String),
}

/// Dependency-inversion boundary modeled after agent-desktop's PlatformAdapter.
/// Core never depends on OS crates; OS/mobile crates implement this trait.
pub trait PlatformAdapter: Send + Sync {
    fn kind(&self) -> PlatformKind;
    fn capabilities(&self) -> PlatformCapabilities;
    fn paths(&self) -> PlatformPaths;
    fn system_appearance(&self) -> SystemAppearance;
    fn os_version(&self) -> String;
    fn hostname(&self) -> String;

    fn store_secret(&self, key: &str, value: &str) -> Result<(), PlatformError>;
    fn read_secret(&self, key: &str) -> Result<String, PlatformError>;
    fn delete_secret(&self, key: &str) -> Result<(), PlatformError>;

    fn read_clipboard(&self) -> Result<String, PlatformError>;
    fn write_clipboard(&self, text: &str) -> Result<OperationReport, PlatformError>;
    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError>;

    fn runtime_info(&self) -> PlatformRuntimeInfo {
        PlatformRuntimeInfo {
            kind: self.kind(),
            os_version: self.os_version(),
            hostname: self.hostname(),
            arch: std::env::consts::ARCH.to_string(),
            appearance: self.system_appearance(),
            capabilities: self.capabilities(),
            paths: self.paths(),
        }
    }
}

/// In-memory reference adapter used in headless servers and cross-platform tests.
pub struct StubPlatformAdapter {
    kind: PlatformKind,
    appearance: SystemAppearance,
    secrets: RwLock<FxHashMap<String, String>>,
    clipboard: RwLock<String>,
}

impl StubPlatformAdapter {
    pub fn new(kind: PlatformKind) -> Self {
        Self {
            kind,
            appearance: SystemAppearance::Dark,
            secrets: RwLock::new(FxHashMap::default()),
            clipboard: RwLock::new(String::new()),
        }
    }

    pub fn with_appearance(mut self, appearance: SystemAppearance) -> Self {
        self.appearance = appearance;
        self
    }
}

impl Default for StubPlatformAdapter {
    fn default() -> Self {
        Self::new(PlatformKind::Headless)
    }
}

impl PlatformAdapter for StubPlatformAdapter {
    fn kind(&self) -> PlatformKind {
        self.kind
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            accessibility_tree: false,
            keychain_storage: true,
            remote_desktop: false,
            system_tray: false,
            native_notifications: false,
            git_worktree: true,
            clipboard: true,
        }
    }

    fn paths(&self) -> PlatformPaths {
        PlatformPaths {
            data_dir: ".mateone/data".to_string(),
            config_dir: ".mateone/config".to_string(),
            cache_dir: ".mateone/cache".to_string(),
            logs_dir: ".mateone/logs".to_string(),
        }
    }

    fn system_appearance(&self) -> SystemAppearance {
        self.appearance
    }

    fn os_version(&self) -> String {
        format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
    }

    fn hostname(&self) -> String {
        "mateone-headless".to_string()
    }

    fn store_secret(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        self.secrets.write().insert(key.to_string(), value.to_string());
        Ok(())
    }

    fn read_secret(&self, key: &str) -> Result<String, PlatformError> {
        self.secrets
            .read()
            .get(key)
            .cloned()
            .ok_or_else(|| PlatformError::SecretNotFound(key.to_string()))
    }

    fn delete_secret(&self, key: &str) -> Result<(), PlatformError> {
        self.secrets.write().remove(key);
        Ok(())
    }

    fn read_clipboard(&self) -> Result<String, PlatformError> {
        Ok(self.clipboard.read().clone())
    }

    fn write_clipboard(&self, text: &str) -> Result<OperationReport, PlatformError> {
        *self.clipboard.write() = text.to_string();
        Ok(OperationReport {
            ok: true,
            action: "clipboard.write".to_string(),
            detail: Some(format!("{} bytes", text.len())),
        })
    }

    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError> {
        Err(PlatformError::Unsupported(
            "accessibility tree is disabled in headless stub".to_string(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stub_adapter_secrets_and_clipboard_roundtrip() {
        let adapter = StubPlatformAdapter::default();
        adapter.store_secret("token", "secret-val").unwrap();
        assert_eq!(adapter.read_secret("token").unwrap(), "secret-val");
        adapter.delete_secret("token").unwrap();
        assert!(matches!(
            adapter.read_secret("token"),
            Err(PlatformError::SecretNotFound(_))
        ));

        let report = adapter.write_clipboard("hello mateone").unwrap();
        assert!(report.ok);
        assert_eq!(adapter.read_clipboard().unwrap(), "hello mateone");
    }
}
