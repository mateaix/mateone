use mateone_collections::{FxHashMap, RwLock};
use mateone_core::platform::{
    AccessibilityNode, OperationReport, PlatformAdapter, PlatformCapabilities, PlatformError,
    PlatformKind, PlatformPaths, SystemAppearance,
};

pub struct WindowsPlatformAdapter {
    secrets: RwLock<FxHashMap<String, String>>,
    clipboard: RwLock<String>,
}

impl Default for WindowsPlatformAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl WindowsPlatformAdapter {
    pub fn new() -> Self {
        Self {
            secrets: RwLock::new(FxHashMap::default()),
            clipboard: RwLock::new(String::new()),
        }
    }
}

impl PlatformAdapter for WindowsPlatformAdapter {
    fn kind(&self) -> PlatformKind {
        PlatformKind::Windows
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
        let appdata = std::env::var("APPDATA").unwrap_or_else(|_| "C:\\Users\\MateOne\\AppData\\Roaming".to_string());
        let local = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| "C:\\Users\\MateOne\\AppData\\Local".to_string());
        PlatformPaths {
            data_dir: format!("{appdata}\\MateOne\\data"),
            config_dir: format!("{appdata}\\MateOne\\config"),
            cache_dir: format!("{local}\\MateOne\\cache"),
            logs_dir: format!("{local}\\MateOne\\logs"),
        }
    }

    fn system_appearance(&self) -> SystemAppearance {
        SystemAppearance::Dark
    }

    fn os_version(&self) -> String {
        format!("Windows-{}", std::env::consts::ARCH)
    }

    fn hostname(&self) -> String {
        std::env::var("COMPUTERNAME").unwrap_or_else(|_| "windows-host".to_string())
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
            action: "windows.clipboard.write".to_string(),
            detail: Some(format!("{} bytes", text.len())),
        })
    }

    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError> {
        Ok(vec![AccessibilityNode {
            ref_id: "@root:e0".to_string(),
            role: "UIAWindow".to_string(),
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
    fn windows_adapter_contract() {
        let adapter = WindowsPlatformAdapter::new();
        assert_eq!(adapter.kind(), PlatformKind::Windows);
        assert!(adapter.capabilities().remote_desktop);
    }
}
