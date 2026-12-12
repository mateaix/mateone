use mateone_collections::{FxHashMap, RwLock};
use mateone_core::platform::{
    AccessibilityNode, OperationReport, PlatformAdapter, PlatformCapabilities, PlatformError,
    PlatformKind, PlatformPaths, SystemAppearance,
};

use mateone_core::protocol::device_link::NotifyPayload;
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MobileOs {
    Ios,
    Android,
}

pub fn format_mobile_push_payload(os: MobileOs, payload: &NotifyPayload) -> Value {
    match os {
        MobileOs::Ios => json!({
            "aps": {
                "alert": {
                    "title": payload.title,
                    "body": payload.body.as_deref().unwrap_or(""),
                },
                "thread-id": payload.collapse_id,
                "category": payload.category,
                "mutable-content": 1,
            },
            "mateone": {
                "deepLink": payload.deep_link,
                "collapseId": payload.collapse_id,
                "action": payload.action,
            }
        }),
        MobileOs::Android => json!({
            "message": {
                "notification": {
                    "title": payload.title,
                    "body": payload.body.as_deref().unwrap_or(""),
                },
                "android": {
                    "collapse_key": payload.collapse_id,
                    "priority": "high",
                },
                "data": {
                    "deepLink": payload.deep_link,
                    "category": payload.category,
                    "actionJson": payload.action.as_ref().map(|a| serde_json::to_string(a).unwrap_or_default()).unwrap_or_default(),
                }
            }
        }),
    }
}

pub struct MobilePlatformAdapter {
    os: MobileOs,
    sandbox_root: String,
    appearance: RwLock<SystemAppearance>,
    secrets: RwLock<FxHashMap<String, String>>,
    clipboard: RwLock<String>,
}

impl MobilePlatformAdapter {
    pub fn new(os: MobileOs, sandbox_root: impl Into<String>) -> Self {
        Self {
            os,
            sandbox_root: sandbox_root.into(),
            appearance: RwLock::new(SystemAppearance::Dark),
            secrets: RwLock::new(FxHashMap::default()),
            clipboard: RwLock::new(String::new()),
        }
    }

    pub fn set_system_appearance(&self, appearance: SystemAppearance) {
        *self.appearance.write() = appearance;
    }
}

impl PlatformAdapter for MobilePlatformAdapter {
    fn kind(&self) -> PlatformKind {
        match self.os {
            MobileOs::Ios => PlatformKind::Ios,
            MobileOs::Android => PlatformKind::Android,
        }
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            accessibility_tree: self.os == MobileOs::Android,
            keychain_storage: true,
            remote_desktop: false,
            system_tray: false,
            native_notifications: true,
            git_worktree: false,
            clipboard: true,
        }
    }

    fn paths(&self) -> PlatformPaths {
        let root = self.sandbox_root.trim_end_matches('/');
        PlatformPaths {
            data_dir: format!("{root}/data"),
            config_dir: format!("{root}/config"),
            cache_dir: format!("{root}/cache"),
            logs_dir: format!("{root}/logs"),
        }
    }

    fn system_appearance(&self) -> SystemAppearance {
        *self.appearance.read()
    }

    fn os_version(&self) -> String {
        match self.os {
            MobileOs::Ios => format!("iOS-{}", std::env::consts::ARCH),
            MobileOs::Android => format!("Android-{}", std::env::consts::ARCH),
        }
    }

    fn hostname(&self) -> String {
        match self.os {
            MobileOs::Ios => "ios-device".to_string(),
            MobileOs::Android => "android-device".to_string(),
        }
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
            action: "mobile.clipboard.write".to_string(),
            detail: Some(format!("{} bytes", text.len())),
        })
    }

    fn capture_accessibility_tree(&self) -> Result<Vec<AccessibilityNode>, PlatformError> {
        if self.os == MobileOs::Ios {
            return Err(PlatformError::Unsupported(
                "iOS sandbox blocks cross-app accessibility capture".to_string(),
            ));
        }
        Ok(vec![AccessibilityNode {
            ref_id: "@android:e0".to_string(),
            role: "AccessibilityNodeInfo".to_string(),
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
    fn ios_and_android_capabilities_match_platform_constraints() {
        let ios = MobilePlatformAdapter::new(MobileOs::Ios, "/var/mobile/MateOne");
        assert_eq!(ios.kind(), PlatformKind::Ios);
        assert!(!ios.capabilities().git_worktree);
        assert!(ios.capture_accessibility_tree().is_err());

        let android = MobilePlatformAdapter::new(MobileOs::Android, "/data/user/0/vip.mate.mateone");
        assert_eq!(android.kind(), PlatformKind::Android);
        assert!(android.capabilities().accessibility_tree);
        assert!(android.capture_accessibility_tree().is_ok());

        let notify = NotifyPayload {
            notification_id: Some("n1".into()),
            recipient_id: None,
            category: mateone_core::protocol::device_link::NotifyCategory::SessionNeedsReply,
            title: "Question".into(),
            body: Some("Choose target".into()),
            deep_link: "mateone://sessions/s1".into(),
            collapse_id: "s1".into(),
            target_device_id: None,
            action: None,
        };
        let apns = format_mobile_push_payload(MobileOs::Ios, &notify);
        assert_eq!(apns["aps"]["alert"]["title"], "Question");
        let fcm = format_mobile_push_payload(MobileOs::Android, &notify);
        assert_eq!(fcm["message"]["android"]["collapse_key"], "s1");
    }
}
