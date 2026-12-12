use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::device_link::RelayErrorCode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::registry::DeviceRegistry;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SignalingMessage {
    Offer { sdp: String },
    Answer { sdp: String },
    IceCandidate { candidate: String, sdp_mid: Option<String> },
    InputEvent { kind: String, payload_json: String },
    SessionEnd { reason: Option<String> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDesktopSession {
    pub session_id: String,
    pub host_device_id: String,
    pub viewer_device_id: String,
    pub active: bool,
    pub created_at_ms: i64,
    pub last_signal_at_ms: i64,
}

pub struct RemoteDesktopRelay {
    sessions: RwLock<FxHashMap<String, RemoteDesktopSession>>,
}

impl Default for RemoteDesktopRelay {
    fn default() -> Self {
        Self::new()
    }
}

impl RemoteDesktopRelay {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(FxHashMap::default()),
        }
    }

    /// Starts a Remote Desktop signaling session ONLY when `host.remote_desktop_enabled` is true.
    /// Cindy parity invariant: `remote_control_enabled` alone MUST NOT grant remote desktop access!
    pub fn open_session(
        &self,
        registry: &DeviceRegistry,
        host_device_id: &str,
        viewer_device_id: &str,
    ) -> Result<RemoteDesktopSession, RelayErrorCode> {
        let host = registry
            .get_device(host_device_id)
            .ok_or(RelayErrorCode::DeviceOffline)?;
        if !host.online {
            return Err(RelayErrorCode::DeviceOffline);
        }
        if !host.remote_desktop_enabled {
            return Err(RelayErrorCode::RemoteDisabled);
        }
        let now = Utc::now().timestamp_millis();
        let session = RemoteDesktopSession {
            session_id: format!("rd_{}", &Uuid::new_v4().simple().to_string()[..14]),
            host_device_id: host_device_id.to_string(),
            viewer_device_id: viewer_device_id.to_string(),
            active: true,
            created_at_ms: now,
            last_signal_at_ms: now,
        };
        self.sessions
            .write()
            .insert(session.session_id.clone(), session.clone());
        Ok(session)
    }

    pub fn relay_signal(
        &self,
        registry: &DeviceRegistry,
        session_id: &str,
        sender_device_id: &str,
        msg: &SignalingMessage,
    ) -> Result<String, RelayErrorCode> {
        let mut guard = self.sessions.write();
        let sess = guard.get_mut(session_id).ok_or(RelayErrorCode::BadRequest)?;
        if !sess.active {
            return Err(RelayErrorCode::BadRequest);
        }
        let host = registry
            .get_device(&sess.host_device_id)
            .ok_or(RelayErrorCode::DeviceOffline)?;
        if !host.remote_desktop_enabled {
            return Err(RelayErrorCode::RemoteDisabled);
        }

        let target = if sender_device_id == sess.viewer_device_id {
            sess.host_device_id.clone()
        } else if sender_device_id == sess.host_device_id {
            sess.viewer_device_id.clone()
        } else {
            return Err(RelayErrorCode::BadRequest);
        };
        sess.last_signal_at_ms = Utc::now().timestamp_millis();
        if matches!(msg, SignalingMessage::SessionEnd { .. }) {
            sess.active = false;
        }
        Ok(target)
    }

    pub fn list_sessions(&self) -> Vec<RemoteDesktopSession> {
        self.sessions.read().values().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::registry::ConnectedDevice;

    fn sample_device(id: &str, rc: bool, rd: bool) -> ConnectedDevice {
        ConnectedDevice {
            device_id: id.into(),
            user_id: "u1".into(),
            device_name: id.into(),
            platform: "macos".into(),
            app: None,
            app_version: "0.1.0".into(),
            remote_control_enabled: rc,
            remote_desktop_enabled: rd,
            busy: false,
            online: true,
            last_seen_at_ms: 0,
            device_info: None,
            capabilities: vec![],
        }
    }

    #[test]
    fn enforces_independent_remote_desktop_enabled_gate() {
        let reg = DeviceRegistry::new();
        // Even with remote_control_enabled=true, remote_desktop_enabled=false MUST be rejected
        reg.upsert_device(sample_device("dev_rc_only", true, false));
        reg.upsert_device(sample_device("dev_rd_on", false, true));
        reg.upsert_device(sample_device("dev_viewer", false, false));

        let rd = RemoteDesktopRelay::new();
        assert_eq!(
            rd.open_session(&reg, "dev_rc_only", "dev_viewer").err(),
            Some(RelayErrorCode::RemoteDisabled)
        );

        let sess = rd.open_session(&reg, "dev_rd_on", "dev_viewer").unwrap();
        let dst = rd
            .relay_signal(
                &reg,
                &sess.session_id,
                "dev_viewer",
                &SignalingMessage::Offer {
                    sdp: "v=0...".into(),
                },
            )
            .unwrap();
        assert_eq!(dst, "dev_rd_on");
    }
}
