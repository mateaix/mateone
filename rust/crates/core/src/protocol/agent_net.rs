use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentNetPeer {
    pub node_id: String,
    pub device_id: String,
    pub public_key: String,
    pub endpoints: Vec<String>,
    pub relay_region: Option<String>,
    pub last_seen_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentNetFrame {
    pub src_node_id: String,
    pub dst_node_id: String,
    pub stream_id: u64,
    pub seq: u64,
    pub payload_base64: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelSessionMeta {
    pub tunnel_id: String,
    pub host_device_id: String,
    pub guest_device_id: String,
    pub encrypted: bool,
    pub established_at_ms: i64,
}
