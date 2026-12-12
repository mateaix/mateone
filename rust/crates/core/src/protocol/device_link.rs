use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROTOCOL_VERSION: u32 = 1;
pub const MAX_FRAME_BYTES: usize = 2 * 1024 * 1024;
pub const WS_MAX_PAYLOAD_BYTES: usize = 4 * 1024 * 1024;
pub const SERVER_CAPABILITY_NOTIFY: &str = "notify";

pub const NOTIFY_TITLE_MAX_LENGTH: usize = 120;
pub const NOTIFY_BODY_MAX_LENGTH: usize = 240;
pub const NOTIFY_DEEP_LINK_MAX_LENGTH: usize = 512;
pub const NOTIFY_COLLAPSE_ID_MAX_LENGTH: usize = 128;
pub const NOTIFY_AVATAR_JPEG_MAX_LENGTH: usize = 2048;
pub const NOTIFY_ACTION_REQUEST_ID_MAX_LENGTH: usize = 128;
pub const NOTIFY_ACTION_MAX_OPTIONS: usize = 8;
pub const NOTIFY_ACTION_OPTION_MAX_LENGTH: usize = 80;
pub const NOTIFY_ACTION_DETAIL_MAX_LENGTH: usize = 160;
pub const NOTIFY_ACTION_QUESTION_MAX_LENGTH: usize = 600;

pub const SHARED_TASK_RELAY_CAPABILITY: &str = "shared-task-v2";
pub const SHARED_TASK_EXTENDED_GUESTS_CAPABILITY: &str = "shared-task-extended-guests-v1";
pub const PROVIDER_SHARE_RELAY_CAPABILITY: &str = "provider-share-v1";
pub const PROVIDER_SHARE_DIRECT_SIGNAL_CAPABILITY: &str = "provider-share-direct-signal-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EnvelopeKind {
    Hello,
    HelloAck,
    PresenceSet,
    PresenceChanged,
    Ping,
    Pong,
    Notify,
    LinkOpen,
    LinkAccept,
    LinkClose,
    Invoke,
    InvokeResult,
    Push,
    RelayError,
}

impl EnvelopeKind {
    pub fn is_routed(self) -> bool {
        matches!(
            self,
            Self::LinkOpen
                | Self::LinkAccept
                | Self::LinkClose
                | Self::Invoke
                | Self::InvokeResult
                | Self::Push
        )
    }

    pub fn is_control(self) -> bool {
        matches!(self, Self::LinkOpen | Self::Invoke)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RelayErrorCode {
    DeviceOffline,
    RemoteDisabled,
    VersionMismatch,
    PayloadTooLarge,
    RateLimited,
    BadRequest,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "role", rename_all = "kebab-case")]
pub enum ScopeEndpoint {
    Host,
    #[serde(rename_all = "camelCase")]
    Guest { member_id: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedTaskScope {
    pub shared_task_id: String,
    pub target: ScopeEndpoint,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<ScopeEndpoint>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderShareScope {
    pub share_id: String,
    pub target: ScopeEndpoint,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<ScopeEndpoint>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub v: u32,
    pub kind: EnvelopeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub src: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dst: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shared_task: Option<SharedTaskScope>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_share: Option<ProviderShareScope>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
}

impl Envelope {
    pub fn validate_frame_size(bytes: usize) -> Result<(), RelayErrorCode> {
        if bytes > MAX_FRAME_BYTES {
            Err(RelayErrorCode::PayloadTooLarge)
        } else {
            Ok(())
        }
    }

    pub fn validate_version(&self) -> Result<(), RelayErrorCode> {
        if self.v != PROTOCOL_VERSION {
            Err(RelayErrorCode::VersionMismatch)
        } else {
            Ok(())
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_gb: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelloPayload {
    pub device_name: String,
    pub platform: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    pub app_version: String,
    pub remote_control_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_desktop_enabled: Option<bool>,
    pub busy: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_info: Option<DeviceInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capabilities: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelloAckPayload {
    pub server_protocol_version: u32,
    pub device_id: String,
    pub user_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capabilities: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceSnapshot {
    pub device_id: String,
    pub online: bool,
    pub device_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub self_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_info: Option<DeviceInfo>,
    pub platform: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    pub app_version: String,
    pub last_seen_at: i64,
    pub remote_control_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_desktop_enabled: Option<bool>,
    pub busy: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotifyCategory {
    SessionDone,
    SessionError,
    SessionNeedsReply,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotifyActionKind {
    Permission,
    Reply,
    Question,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotifyAction {
    pub kind: NotifyActionKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub question: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotifyPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notification_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipient_id: Option<String>,
    pub category: NotifyCategory,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    pub deep_link: String,
    pub collapse_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<NotifyAction>,
}

impl NotifyPayload {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.title.chars().count() > NOTIFY_TITLE_MAX_LENGTH {
            return Err("notify title exceeds max length");
        }
        if let Some(body) = &self.body {
            if body.chars().count() > NOTIFY_BODY_MAX_LENGTH {
                return Err("notify body exceeds max length");
            }
        }
        if self.deep_link.chars().count() > NOTIFY_DEEP_LINK_MAX_LENGTH {
            return Err("notify deepLink exceeds max length");
        }
        if self.collapse_id.chars().count() > NOTIFY_COLLAPSE_ID_MAX_LENGTH {
            return Err("notify collapseId exceeds max length");
        }
        if let Some(action) = &self.action {
            if let Some(opts) = &action.options {
                if opts.len() > NOTIFY_ACTION_MAX_OPTIONS {
                    return Err("notify action options exceed max count");
                }
            }
            if let Some(q) = &action.question {
                if q.chars().count() > NOTIFY_ACTION_QUESTION_MAX_LENGTH {
                    return Err("notify action question exceeds max length");
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_roundtrip_and_routing_rules() {
        let env = Envelope {
            v: PROTOCOL_VERSION,
            kind: EnvelopeKind::Invoke,
            id: Some("req-1".into()),
            src: Some("dev-a".into()),
            dst: Some("dev-b".into()),
            shared_task: Some(SharedTaskScope {
                shared_task_id: "task_123".into(),
                target: ScopeEndpoint::Guest {
                    member_id: "mem-1".into(),
                },
                source: Some(ScopeEndpoint::Host),
            }),
            provider_share: None,
            payload: Some(serde_json::json!({ "method": "session.send" })),
        };
        assert!(env.kind.is_routed());
        assert!(env.kind.is_control());
        let json = serde_json::to_string(&env).unwrap();
        let back: Envelope = serde_json::from_str(&json).unwrap();
        assert_eq!(back, env);
        assert_eq!(
            Envelope::validate_frame_size(MAX_FRAME_BYTES + 1),
            Err(RelayErrorCode::PayloadTooLarge)
        );
    }
}
