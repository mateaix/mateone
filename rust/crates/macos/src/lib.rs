use mateone_collections::{FxHashMap, RwLock};
use mateone_core::platform::{
    AccessibilityNode, OperationReport, PlatformAdapter, PlatformCapabilities, PlatformError,
    PlatformKind, PlatformPaths, SystemAppearance,
};

pub struct MacOsPlatformAdapter {
    secrets: RwLock<FxHashMap<String, String>>,
    clipboard: RwLock<String>,
}

impl Default for MacOsPlatformAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl MacOsPlatformAdapter {
    pub fn new() -> Self {
        Self {
            secrets: RwLock::new(FxHashMap::default()),
            clipboard: RwLock::new(String::new()),
        }
    }

    fn detect_macos_appearance() -> SystemAppearance {
        #[cfg(target_os = "macos")]
        {
            if let Ok(output) = std::process::Command::new("defaults")
                .args(["read", "-g", "AppleInterfaceStyle"])
                .output()
            {
                if output.status.success() {
                    let stdout = String::from_utf8_lossy(&output.stdout);
                    if stdout.trim().eq_ignore_ascii_case("Dark") {
                        return SystemAppearance::Dark;
                    }
                } else {
                    return SystemAppearance::Light;
                }
            }
        }
        SystemAppearance::Dark
    }
}

impl PlatformAdapter for MacOsPlatformAdapter {
    fn kind(&self) -> PlatformKind {
        PlatformKind::MacOs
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
        let base = format!("{home}/Library/Application Support/MateOne");
        PlatformPaths {
            data_dir: format!("{base}/data"),
            config_dir: format!("{base}/config"),
            cache_dir: format!("{home}/Library/Caches/MateOne"),
            logs_dir: format!("{home}/Library/Logs/MateOne"),
        }
    }

    fn system_appearance(&self) -> SystemAppearance {
        Self::detect_macos_appearance()
    }

    fn os_version(&self) -> String {
        format!("macOS-{}", std::env::consts::ARCH)
    }

    fn hostname(&self) -> String {
        std::env::var("HOSTNAME").unwrap_or_else(|_| "mac-host".to_string())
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
            action: "macos.clipboard.write".to_string(),
            detail: Some(format!("{} bytes", text.len())),
        })
    }

    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError> {
        Ok(vec![AccessibilityNode {
            ref_id: "@root:e0".to_string(),
            role: "AXApplication".to_string(),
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
    fn macos_adapter_paths_and_capabilities() {
        let adapter = MacOsPlatformAdapter::new();
        assert_eq!(adapter.kind(), PlatformKind::MacOs);
        assert!(adapter.capabilities().accessibility_tree);
        assert!(adapter.paths().data_dir.contains("Application Support/MateOne"));
    }
}
