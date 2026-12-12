use mateone_collections::{FxHashMap, RwLock};
use mateone_core::platform::{
    AccessibilityNode, OperationReport, PlatformAdapter, PlatformCapabilities, PlatformError,
    PlatformKind, PlatformPaths, SystemAppearance,
};

pub struct LinuxPlatformAdapter {
    secrets: RwLock<FxHashMap<String, String>>,
    clipboard: RwLock<String>,
}

impl Default for LinuxPlatformAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl LinuxPlatformAdapter {
    pub fn new() -> Self {
        Self {
            secrets: RwLock::new(FxHashMap::default()),
            clipboard: RwLock::new(String::new()),
        }
    }
}

impl PlatformAdapter for LinuxPlatformAdapter {
    fn kind(&self) -> PlatformKind {
        PlatformKind::Linux
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            accessibility_tree: true,
            keychain_storage: true,
            remote_desktop: true,
            system_tray: true,
            native_notifications: true,
            git_worktree: true,
            clipboard: true,
        }
    }

    fn paths(&self) -> PlatformPaths {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        let data = std::env::var("XDG_DATA_HOME").unwrap_or_else(|_| format!("{home}/.local/share"));
        let config = std::env::var("XDG_CONFIG_HOME").unwrap_or_else(|_| format!("{home}/.config"));
        let cache = std::env::var("XDG_CACHE_HOME").unwrap_or_else(|_| format!("{home}/.cache"));
        let state = std::env::var("XDG_STATE_HOME").unwrap_or_else(|_| format!("{home}/.local/state"));
        PlatformPaths {
            data_dir: format!("{data}/mateone"),
            config_dir: format!("{config}/mateone"),
            cache_dir: format!("{cache}/mateone"),
            logs_dir: format!("{state}/mateone/logs"),
        }
    }

    fn system_appearance(&self) -> SystemAppearance {
        SystemAppearance::Dark
    }

    fn os_version(&self) -> String {
        format!("Linux-{}", std::env::consts::ARCH)
    }

    fn hostname(&self) -> String {
        std::env::var("HOSTNAME").unwrap_or_else(|_| "linux-host".to_string())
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
            action: "linux.clipboard.write".to_string(),
            detail: Some(format!("{} bytes", text.len())),
        })
    }

    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError> {
        Ok(vec![AccessibilityNode {
            ref_id: "@root:e0".to_string(),
            role: "AtSpiFrame".to_string(),
            title: Some("MateOne".to_string()),
            value: None,
            interactive: false,
            children: Vec::new(),
        }])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linux_adapter_xdg_paths() {
        let adapter = LinuxPlatformAdapter::new();
        assert_eq!(adapter.kind(), PlatformKind::Linux);
        assert!(adapter.paths().config_dir.ends_with("/mateone"));
    }
}
