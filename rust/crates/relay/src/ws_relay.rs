use std::sync::Arc;

use chrono::Utc;
use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::device_link::{
    Envelope, EnvelopeKind, HelloAckPayload, HelloPayload, NotifyPayload, RelayErrorCode,
    PROTOCOL_VERSION, SERVER_CAPABILITY_NOTIFY,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::registry::{ConnectedDevice, DeviceRegistry};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceSetPayload {
    #[serde(default)]
    pub remote_control_enabled: Option<bool>,
    #[serde(default)]
    pub remote_desktop_enabled: Option<bool>,
    #[serde(default)]
    pub busy: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
}

#[derive(Debug, Clone)]
pub struct RelayDispatchResult {
    pub direct_reply: Option<Envelope>,
    pub forward_to_device: Option<(String, Envelope)>,
    pub broadcast_user_id: Option<(String, Envelope)>,
}

pub struct RelayRouter {
    pub registry: Arc<DeviceRegistry>,
    outboxes: RwLock<FxHashMap<String, mpsc::UnboundedSender<Envelope>>>,
}

impl RelayRouter {
    pub fn new(registry: Arc<DeviceRegistry>) -> Self {
        Self {
            registry,
            outboxes: RwLock::new(FxHashMap::default()),
        }
    }

    pub fn register_outbox(&self, device_id: &str, tx: mpsc::UnboundedSender<Envelope>) {
        self.outboxes.write().insert(device_id.to_string(), tx);
    }

    pub fn unregister_outbox(&self, device_id: &str) {
        self.outboxes.write().remove(device_id);
        self.registry
            .set_presence(device_id, None, None, None, Some(false));
    }

    pub fn push_to_device(&self, device_id: &str, env: &Envelope) -> bool {
        if let Some(tx) = self.outboxes.read().get(device_id) {
            return tx.send(env.clone()).is_ok();
        }
        false
    }

    pub fn build_error_envelope(
        id: Option<String>,
        dst: Option<String>,
        code: RelayErrorCode,
        message: &str,
    ) -> Envelope {
        Envelope {
            v: PROTOCOL_VERSION,
            kind: EnvelopeKind::RelayError,
            id,
            src: Some("relay".into()),
            dst,
            shared_task: None,
            provider_share: None,
            payload: Some(json!({
                "code": code,
                "message": message,
            })),
        }
    }

    /// Processes any of the 14 Cindy DeviceLink `EnvelopeKind`s, enforcing version, frame size,
    /// rate limits, online presence, and independent `remote_control_enabled` gates.
    pub fn handle_envelope(
        &self,
        raw_bytes_len: usize,
        session_device_id: &str,
        session_user_id: &str,
        env: Envelope,
    ) -> RelayDispatchResult {
        if let Err(code) = Envelope::validate_frame_size(raw_bytes_len) {
            return RelayDispatchResult {
                direct_reply: Some(Self::build_error_envelope(
                    env.id,
                    Some(session_device_id.into()),
                    code,
                    "frame exceeds MAX_FRAME_BYTES",
                )),
                forward_to_device: None,
                broadcast_user_id: None,
            };
        }
        if let Err(code) = env.validate_version() {
            return RelayDispatchResult {
                direct_reply: Some(Self::build_error_envelope(
                    env.id,
                    Some(session_device_id.into()),
                    code,
                    "unsupported protocol version",
                )),
                forward_to_device: None,
                broadcast_user_id: None,
            };
        }
        if let Err(code) = self.registry.check_rate_limit(session_device_id) {
            return RelayDispatchResult {
                direct_reply: Some(Self::build_error_envelope(
                    env.id,
                    Some(session_device_id.into()),
                    code,
                    "device rate limit exceeded",
                )),
                forward_to_device: None,
                broadcast_user_id: None,
            };
        }

        match env.kind {
            EnvelopeKind::Hello => {
                let hello: HelloPayload = match env
                    .payload
                    .as_ref()
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                {
                    Some(h) => h,
                    None => {
                        return RelayDispatchResult {
                            direct_reply: Some(Self::build_error_envelope(
                                env.id,
                                Some(session_device_id.into()),
                                RelayErrorCode::BadRequest,
                                "invalid HelloPayload",
                            )),
                            forward_to_device: None,
                            broadcast_user_id: None,
                        };
                    }
                };
                self.registry.upsert_device(ConnectedDevice {
                    device_id: session_device_id.to_string(),
                    user_id: session_user_id.to_string(),
                    device_name: hello.device_name,
                    platform: hello.platform,
                    app: hello.app,
                    app_version: hello.app_version,
                    remote_control_enabled: hello.remote_control_enabled,
                    remote_desktop_enabled: hello.remote_desktop_enabled.unwrap_or(false),
                    busy: hello.busy,
                    online: true,
                    last_seen_at_ms: Utc::now().timestamp_millis(),
                    device_info: hello.device_info,
                    capabilities: hello.capabilities.unwrap_or_default(),
                });
                let ack = HelloAckPayload {
                    server_protocol_version: PROTOCOL_VERSION,
                    device_id: session_device_id.to_string(),
                    user_id: session_user_id.to_string(),
                    capabilities: Some(vec![SERVER_CAPABILITY_NOTIFY.into()]),
                };
                RelayDispatchResult {
                    direct_reply: Some(Envelope {
                        v: PROTOCOL_VERSION,
                        kind: EnvelopeKind::HelloAck,
                        id: env.id,
                        src: Some("relay".into()),
                        dst: Some(session_device_id.into()),
                        shared_task: None,
                        provider_share: None,
                        payload: Some(serde_json::to_value(ack).unwrap_or(Value::Null)),
                    }),
                    forward_to_device: None,
                    broadcast_user_id: None,
                }
            }
            EnvelopeKind::HelloAck => RelayDispatchResult {
                direct_reply: None,
                forward_to_device: None,
                broadcast_user_id: None,
            },
            EnvelopeKind::Ping => RelayDispatchResult {
                direct_reply: Some(Envelope {
                    v: PROTOCOL_VERSION,
                    kind: EnvelopeKind::Pong,
                    id: env.id,
                    src: Some("relay".into()),
                    dst: Some(session_device_id.into()),
                    shared_task: None,
                    provider_share: None,
                    payload: Some(json!({ "ts": Utc::now().timestamp_millis() })),
                }),
                forward_to_device: None,
                broadcast_user_id: None,
            },
            EnvelopeKind::Pong | EnvelopeKind::RelayError | EnvelopeKind::PresenceChanged => {
                RelayDispatchResult {
                    direct_reply: None,
                    forward_to_device: None,
                    broadcast_user_id: None,
                }
            }
            EnvelopeKind::PresenceSet => {
                let ps: PresenceSetPayload = env
                    .payload
                    .as_ref()
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or(PresenceSetPayload {
                        remote_control_enabled: None,
                        remote_desktop_enabled: None,
                        busy: None,
                        online: None,
                    });
                let snap = self.registry.set_presence(
                    session_device_id,
                    ps.remote_control_enabled,
                    ps.remote_desktop_enabled,
                    ps.busy,
                    ps.online,
                );
                let changed = snap.map(|s| Envelope {
                    v: PROTOCOL_VERSION,
                    kind: EnvelopeKind::PresenceChanged,
                    id: env.id.clone(),
                    src: Some("relay".into()),
                    dst: None,
                    shared_task: None,
                    provider_share: None,
                    payload: Some(serde_json::to_value(s).unwrap_or(Value::Null)),
                });
                RelayDispatchResult {
                    direct_reply: None,
                    forward_to_device: None,
                    broadcast_user_id: changed.map(|e| (session_user_id.to_string(), e)),
                }
            }
            EnvelopeKind::Notify => {
                let parsed: Option<NotifyPayload> = env
                    .payload
                    .as_ref()
                    .and_then(|v| serde_json::from_value(v.clone()).ok());
                let Some(notify) = parsed else {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::BadRequest,
                            "invalid NotifyPayload",
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                };
                if let Err(msg) = notify.validate() {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::BadRequest,
                            msg,
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                }
                let target = notify.target_device_id.clone().or(env.dst.clone());
                let routed = Envelope {
                    v: PROTOCOL_VERSION,
                    kind: EnvelopeKind::Notify,
                    id: env.id,
                    src: Some(session_device_id.into()),
                    dst: target.clone(),
                    shared_task: None,
                    provider_share: None,
                    payload: env.payload,
                };
                RelayDispatchResult {
                    direct_reply: None,
                    forward_to_device: target.map(|d| (d, routed)),
                    broadcast_user_id: None,
                }
            }
            kind if kind.is_routed() => {
                let Some(dst) = env.dst.clone() else {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::BadRequest,
                            "routed envelope requires dst",
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                };
                let Some(target) = self.registry.get_device(&dst) else {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::DeviceOffline,
                            "target device not registered",
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                };
                if !target.online {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::DeviceOffline,
                            "target device offline",
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                }
                if kind.is_control() && !target.remote_control_enabled {
                    return RelayDispatchResult {
                        direct_reply: Some(Self::build_error_envelope(
                            env.id,
                            Some(session_device_id.into()),
                            RelayErrorCode::RemoteDisabled,
                            "remote control is disabled on target device",
                        )),
                        forward_to_device: None,
                        broadcast_user_id: None,
                    };
                }

                let mut forwarded = env;
                forwarded.src = Some(session_device_id.into());
                let _ = self.push_to_device(&dst, &forwarded);
                RelayDispatchResult {
                    direct_reply: None,
                    forward_to_device: Some((dst, forwarded)),
                    broadcast_user_id: None,
                }
            }
            _ => RelayDispatchResult {
                direct_reply: None,
                forward_to_device: None,
                broadcast_user_id: None,
            },
        }
    }
}
