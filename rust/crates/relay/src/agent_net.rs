use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::agent_net::{AgentNetFrame, AgentNetPeer, TunnelSessionMeta};
use mateone_core::protocol::device_link::RelayErrorCode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeartbeatSummary {
    pub active_nodes: usize,
    pub active_tunnels: usize,
    pub total_routed_frames: u64,
    pub timestamp_ms: i64,
}

pub struct AgentNetMesh {
    peers: RwLock<FxHashMap<String, AgentNetPeer>>,
    tunnels: RwLock<FxHashMap<String, TunnelSessionMeta>>,
    routed_frames: RwLock<u64>,
}

impl Default for AgentNetMesh {
    fn default() -> Self {
        Self::new()
    }
}

impl AgentNetMesh {
    pub fn new() -> Self {
        Self {
            peers: RwLock::new(FxHashMap::default()),
            tunnels: RwLock::new(FxHashMap::default()),
            routed_frames: RwLock::new(0),
        }
    }

    pub fn upsert_peer(&self, mut peer: AgentNetPeer, now_ms: Option<i64>) -> AgentNetPeer {
        peer.last_seen_ms = now_ms.unwrap_or_else(|| Utc::now().timestamp_millis());
        self.peers
            .write()
            .insert(peer.node_id.clone(), peer.clone());
        peer
    }

    pub fn record_heartbeat(&self, node_id: &str, now_ms: Option<i64>) -> Option<AgentNetPeer> {
        let mut guard = self.peers.write();
        let peer = guard.get_mut(node_id)?;
        peer.last_seen_ms = now_ms.unwrap_or_else(|| Utc::now().timestamp_millis());
        Some(peer.clone())
    }

    pub fn list_peers(&self, ttl_ms: i64, now_ms: i64) -> Vec<AgentNetPeer> {
        self.peers
            .read()
            .values()
            .filter(|p| now_ms.saturating_sub(p.last_seen_ms) <= ttl_ms)
            .cloned()
            .collect()
    }

    pub fn open_tunnel(
        &self,
        host_device_id: &str,
        guest_device_id: &str,
        encrypted: bool,
    ) -> TunnelSessionMeta {
        let meta = TunnelSessionMeta {
            tunnel_id: format!("tun_{}", &Uuid::new_v4().simple().to_string()[..14]),
            host_device_id: host_device_id.to_string(),
            guest_device_id: guest_device_id.to_string(),
            encrypted,
            established_at_ms: Utc::now().timestamp_millis(),
        };
        self.tunnels
            .write()
            .insert(meta.tunnel_id.clone(), meta.clone());
        meta
    }

    pub fn close_tunnel(&self, tunnel_id: &str) -> bool {
        self.tunnels.write().remove(tunnel_id).is_some()
    }

    pub fn list_tunnels(&self) -> Vec<TunnelSessionMeta> {
        self.tunnels.read().values().cloned().collect()
    }

    pub fn route_frame(&self, frame: &AgentNetFrame) -> Result<String, RelayErrorCode> {
        let peers = self.peers.read();
        if !peers.contains_key(&frame.src_node_id) {
            return Err(RelayErrorCode::BadRequest);
        }
        if !peers.contains_key(&frame.dst_node_id) {
            return Err(RelayErrorCode::DeviceOffline);
        }
        let mut count = self.routed_frames.write();
        *count = count.saturating_add(1);
        Ok(frame.dst_node_id.clone())
    }

    pub fn online_summary(&self, ttl_ms: i64) -> HeartbeatSummary {
        let now = Utc::now().timestamp_millis();
        let active_nodes = self.list_peers(ttl_ms, now).len();
        let active_tunnels = self.tunnels.read().len();
        let total_routed_frames = *self.routed_frames.read();
        HeartbeatSummary {
            active_nodes,
            active_tunnels,
            total_routed_frames,
            timestamp_ms: now,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_net_peer_ttl_tunnel_and_frame_routing() {
        let mesh = AgentNetMesh::new();
        mesh.upsert_peer(
            AgentNetPeer {
                node_id: "node_a".into(),
                device_id: "dev_a".into(),
                public_key: "pub_a".into(),
                endpoints: vec!["127.0.0.1:9001".into()],
                relay_region: Some("global".into()),
                last_seen_ms: 0,
            },
            Some(1_000),
        );
        mesh.upsert_peer(
            AgentNetPeer {
                node_id: "node_b".into(),
                device_id: "dev_b".into(),
                public_key: "pub_b".into(),
                endpoints: vec!["127.0.0.1:9002".into()],
                relay_region: Some("cn".into()),
                last_seen_ms: 0,
            },
            Some(5_000),
        );

        // At now=10_000 with TTL=6_000, node_a is stale (diff 9_000) and node_b is fresh (diff 5_000)
        let fresh = mesh.list_peers(6_000, 10_000);
        assert_eq!(fresh.len(), 1);
        assert_eq!(fresh[0].node_id, "node_b");

        let tun = mesh.open_tunnel("dev_a", "dev_b", true);
        assert!(tun.encrypted);
        assert_eq!(mesh.list_tunnels().len(), 1);

        let dst = mesh
            .route_frame(&AgentNetFrame {
                src_node_id: "node_a".into(),
                dst_node_id: "node_b".into(),
                stream_id: 1,
                seq: 1,
                payload_base64: "aGVsbG8=".into(),
            })
            .unwrap();
        assert_eq!(dst, "node_b");
        assert!(mesh.close_tunnel(&tun.tunnel_id));
    }
}
