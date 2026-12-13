use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const HOOK_PROTOCOL_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ImPlatform {
    Wechat,
    Feishu,
    Dingtalk,
    Wecom,
    Slack,
    Telegram,
    Discord,
    Imessage,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookEnvelope {
    pub v: u32,
    #[serde(rename = "type")]
    pub message_type: String,
    pub id: String,
    pub ts: i64,
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImAttachment {
    pub kind: String,
    pub file_name: String,
    pub mime_type: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImInboundEvent {
    pub platform: ImPlatform,
    pub channel_id: String,
    pub thread_id: Option<String>,
    pub sender_id: String,
    pub sender_name: Option<String>,
    pub text: String,
    pub attachments: Vec<ImAttachment>,
    pub received_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImOutboundMessage {
    pub platform: ImPlatform,
    pub channel_id: String,
    pub thread_id: Option<String>,
    pub text: String,
    pub attachments: Vec<ImAttachment>,
}
