use chrono::Utc;
use mateone_collections::{FxHashMap, Mutex, RwLock};
use mateone_core::protocol::device_link::{DeviceInfo, PresenceSnapshot, RelayErrorCode};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectedDevice {
    pub device_id: String,
    pub user_id: String,
    pub device_name: String,
    pub platform: String,
    pub app: Option<String>,
    pub app_version: String,
    pub remote_control_enabled: bool,
    pub remote_desktop_enabled: bool,
    pub busy: bool,
    pub online: bool,
    pub last_seen_at_ms: i64,
    pub device_info: Option<DeviceInfo>,
    pub capabilities: Vec<String>,
}

impl ConnectedDevice {
    pub fn to_presence_snapshot(&self) -> PresenceSnapshot {
        PresenceSnapshot {
            device_id: self.device_id.clone(),
            online: self.online,
            device_name: self.device_name.clone(),
            self_name: None,
            device_info: self.device_info.clone(),
            platform: self.platform.clone(),
            app: self.app.clone(),
            app_version: self.app_version.clone(),
            last_seen_at: self.last_seen_at_ms,
            remote_control_enabled: self.remote_control_enabled,
            remote_desktop_enabled: Some(self.remote_desktop_enabled),
            busy: self.busy,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairingTicket {
    pub token: String,
    pub user_id: String,
    pub host_device_id: String,
    pub expires_at_ms: i64,
    pub claimed_by_device_id: Option<String>,
}

#[derive(Debug, Clone)]
struct RateBucket {
    tokens: f64,
    last_refill_ms: i64,
}

/// Token-bucket rate limiter per connected device.
pub struct RelayRateLimiter {
    buckets: Mutex<FxHashMap<String, RateBucket>>,
    capacity: f64,
    refill_per_sec: f64,
}

impl RelayRateLimiter {
    pub fn new(capacity: u32, refill_per_sec: f64) -> Self {
        Self {
            buckets: Mutex::new(FxHashMap::default()),
            capacity: capacity.max(1) as f64,
            refill_per_sec: refill_per_sec.max(0.1),
        }
    }

    pub fn allow(&self, device_id: &str, now_ms: i64) -> Result<(), RelayErrorCode> {
        let mut guard = self.buckets.lock();
        let entry = guard.entry(device_id.to_string()).or_insert(RateBucket {
            tokens: self.capacity,
            last_refill_ms: now_ms,
        });
        let elapsed_secs = ((now_ms - entry.last_refill_ms).max(0) as f64) / 1000.0;
        entry.tokens = (entry.tokens + elapsed_secs * self.refill_per_sec).min(self.capacity);
        entry.last_refill_ms = now_ms;
        if entry.tokens >= 1.0 {
            entry.tokens -= 1.0;
            Ok(())
        } else {
            Err(RelayErrorCode::RateLimited)
        }
    }
}

pub struct DeviceRegistry {
    devices: RwLock<FxHashMap<String, ConnectedDevice>>,
    pairing_tickets: RwLock<FxHashMap<String, PairingTicket>>,
    presence_tx: broadcast::Sender<PresenceSnapshot>,
    rate_limiter: RelayRateLimiter,
}

impl Default for DeviceRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl DeviceRegistry {
    pub fn new() -> Self {
        let (presence_tx, _) = broadcast::channel(256);
        Self {
            devices: RwLock::new(FxHashMap::default()),
            pairing_tickets: RwLock::new(FxHashMap::default()),
            presence_tx,
            rate_limiter: RelayRateLimiter::new(120, 60.0),
        }
    }

    pub fn with_rate_limiter(capacity: u32, refill_per_sec: f64) -> Self {
        let (presence_tx, _) = broadcast::channel(256);
        Self {
            devices: RwLock::new(FxHashMap::default()),
            pairing_tickets: RwLock::new(FxHashMap::default()),
            presence_tx,
            rate_limiter: RelayRateLimiter::new(capacity, refill_per_sec),
        }
    }

    pub fn subscribe_presence(&self) -> broadcast::Receiver<PresenceSnapshot> {
        self.presence_tx.subscribe()
    }

    pub fn check_rate_limit(&self, device_id: &str) -> Result<(), RelayErrorCode> {
        self.rate_limiter
            .allow(device_id, Utc::now().timestamp_millis())
    }

    pub fn upsert_device(&self, mut device: ConnectedDevice) -> PresenceSnapshot {
        device.last_seen_at_ms = Utc::now().timestamp_millis();
        device.online = true;
        let snap = device.to_presence_snapshot();
        self.devices
            .write()
            .insert(device.device_id.clone(), device);
        let _ = self.presence_tx.send(snap.clone());
        snap
    }

    pub fn set_presence(
        &self,
        device_id: &str,
        remote_control_enabled: Option<bool>,
        remote_desktop_enabled: Option<bool>,
        busy: Option<bool>,
        online: Option<bool>,
    ) -> Option<PresenceSnapshot> {
        let mut guard = self.devices.write();
        let dev = guard.get_mut(device_id)?;
        if let Some(rc) = remote_control_enabled {
            dev.remote_control_enabled = rc;
        }
        if let Some(rd) = remote_desktop_enabled {
            dev.remote_desktop_enabled = rd;
        }
        if let Some(b) = busy {
            dev.busy = b;
        }
        if let Some(on) = online {
            dev.online = on;
        }
        dev.last_seen_at_ms = Utc::now().timestamp_millis();
        let snap = dev.to_presence_snapshot();
        let _ = self.presence_tx.send(snap.clone());
        Some(snap)
    }

    pub fn get_device(&self, device_id: &str) -> Option<ConnectedDevice> {
        self.devices.read().get(device_id).cloned()
    }

    pub fn presence_for_user(&self, user_id: &str) -> Vec<PresenceSnapshot> {
        self.devices
            .read()
            .values()
            .filter(|d| d.user_id == user_id)
            .map(ConnectedDevice::to_presence_snapshot)
            .collect()
    }

    pub fn issue_pairing_token(
        &self,
        user_id: &str,
        host_device_id: &str,
        ttl_ms: i64,
    ) -> PairingTicket {
        let now = Utc::now().timestamp_millis();
        let token = format!("pair_{}", &Uuid::new_v4().simple().to_string()[..16]);
        let ticket = PairingTicket {
            token: token.clone(),
            user_id: user_id.to_string(),
            host_device_id: host_device_id.to_string(),
            expires_at_ms: now + ttl_ms.max(1_000),
            claimed_by_device_id: None,
        };
        self.pairing_tickets.write().insert(token, ticket.clone());
        ticket
    }

    pub fn claim_pairing_token(
        &self,
        token: &str,
        guest_device_id: &str,
        now_ms: i64,
    ) -> Result<PairingTicket, RelayErrorCode> {
        let mut guard = self.pairing_tickets.write();
        let ticket = guard.get_mut(token).ok_or(RelayErrorCode::BadRequest)?;
        if now_ms > ticket.expires_at_ms || ticket.claimed_by_device_id.is_some() {
            return Err(RelayErrorCode::BadRequest);
        }
        ticket.claimed_by_device_id = Some(guest_device_id.to_string());
        Ok(ticket.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_presence_pairing_and_rate_limiter() {
        let reg = DeviceRegistry::with_rate_limiter(2, 0.1);
        let snap = reg.upsert_device(ConnectedDevice {
            device_id: "dev_mac".into(),
            user_id: "usr_1".into(),
            device_name: "MacBook Pro".into(),
            platform: "macos".into(),
            app: Some("mateone".into()),
            app_version: "0.1.0".into(),
            remote_control_enabled: true,
            remote_desktop_enabled: false,
            busy: false,
            online: true,
            last_seen_at_ms: 0,
            device_info: None,
            capabilities: vec!["notify".into()],
        });
        assert!(snap.online);
        assert_eq!(reg.presence_for_user("usr_1").len(), 1);

        let now = Utc::now().timestamp_millis();
        let ticket = reg.issue_pairing_token("usr_1", "dev_mac", 60_000);
        let claimed = reg
            .claim_pairing_token(&ticket.token, "dev_ios", now + 100)
            .expect("claim valid token");
        assert_eq!(claimed.claimed_by_device_id.as_deref(), Some("dev_ios"));
        assert!(reg.claim_pairing_token(&ticket.token, "dev_other", now + 200).is_err());

        // Rate limiter allows 2 bursts then rejects 3rd
        assert!(reg.check_rate_limit("dev_mac").is_ok());
        assert!(reg.check_rate_limit("dev_mac").is_ok());
        assert_eq!(reg.check_rate_limit("dev_mac"), Err(RelayErrorCode::RateLimited));
    }
}
