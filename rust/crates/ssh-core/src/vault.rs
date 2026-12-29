use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use chrono::Utc;
use mateone_ops_platform::{enforce_private_file_permissions, SecretStore};
use sha2::{Digest, Sha256};
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::error::SshError;
use crate::model::{
    secret_key_passphrase, secret_key_password, secret_key_private_key, AuthMethod,
    HostConnectionStatus, HostKeyDecision, HostKeyRecord, SshConfigSyncResult, SshHostAsset,
    UpsertHostRequest,
};

pub fn compute_host_key_fingerprint(key_bytes: &[u8]) -> String {
    let digest = Sha256::digest(key_bytes);
    format!("SHA256:{}", base64::Engine::encode(&base64::engine::general_purpose::STANDARD_NO_PAD, digest))
}

pub fn format_host_key_id(hostname: &str, port: u16) -> String {
    let h = hostname.trim().to_ascii_lowercase();
    if port == 22 {
        h
    } else {
        format!("[{h}]:{port}")
    }
}

fn read_file_mtime(path: &Path) -> Option<std::time::SystemTime> {
    std::fs::metadata(path).ok().and_then(|m| m.modified().ok())
}

pub struct HostKeyStore {
    path: PathBuf,
    records: RwLock<BTreeMap<String, HostKeyRecord>>,
    last_mtime: RwLock<Option<std::time::SystemTime>>,
}

impl HostKeyStore {
    pub fn open_at(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let mtime = read_file_mtime(&path);
        let records = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<BTreeMap<String, HostKeyRecord>>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            records: RwLock::new(records),
            last_mtime: RwLock::new(mtime),
        }
    }

    fn reload_if_changed(&self) {
        let disk_mtime = read_file_mtime(&self.path);
        let needs_reload = self
            .last_mtime
            .read()
            .ok()
            .is_some_and(|prev| disk_mtime.is_some() && disk_mtime != *prev);
        if !needs_reload {
            return;
        }
        if let Ok(raw) = std::fs::read_to_string(&self.path) {
            if let Ok(parsed) = serde_json::from_str::<BTreeMap<String, HostKeyRecord>>(&raw) {
                if let Ok(mut guard) = self.records.write() {
                    *guard = parsed;
                }
                if let Ok(mut mt) = self.last_mtime.write() {
                    *mt = disk_mtime;
                }
            }
        }
    }

    fn persist_locked(&self, map: &BTreeMap<String, HostKeyRecord>) -> Result<(), SshError> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let encoded = serde_json::to_vec_pretty(map)?;
        std::fs::write(&tmp, encoded)?;
        let _ = enforce_private_file_permissions(&tmp);
        std::fs::rename(&tmp, &self.path)?;
        let _ = enforce_private_file_permissions(&self.path);
        if let Ok(mut mt) = self.last_mtime.write() {
            *mt = read_file_mtime(&self.path);
        }
        Ok(())
    }

    pub fn verify_or_trust(
        &self,
        hostname: &str,
        port: u16,
        algorithm: &str,
        fingerprint_sha256: &str,
        strict: bool,
    ) -> Result<HostKeyDecision, SshError> {
        self.reload_if_changed();
        let host_id = format_host_key_id(hostname, port);
        let now = Utc::now().timestamp_millis();
        let mut guard = self.records.write().map_err(|_| SshError::LockPoisoned)?;
        if let Some(existing) = guard.get_mut(&host_id) {
            if existing.fingerprint_sha256 == fingerprint_sha256 {
                existing.last_seen_ms = now;
                let _ = self.persist_locked(&guard);
                return Ok(HostKeyDecision::TrustedExisting);
            }
            if strict {
                return Ok(HostKeyDecision::Mismatch {
                    expected: existing.fingerprint_sha256.clone(),
                    received: fingerprint_sha256.to_string(),
                });
            }
        }
        guard.insert(
            host_id.clone(),
            HostKeyRecord {
                host_id,
                algorithm: algorithm.to_string(),
                fingerprint_sha256: fingerprint_sha256.to_string(),
                first_seen_ms: now,
                last_seen_ms: now,
            },
        );
        self.persist_locked(&guard)?;
        Ok(HostKeyDecision::TrustedNew)
    }

    pub fn remove(&self, hostname: &str, port: u16) -> Result<bool, SshError> {
        self.reload_if_changed();
        let host_id = format_host_key_id(hostname, port);
        let mut guard = self.records.write().map_err(|_| SshError::LockPoisoned)?;
        let removed = guard.remove(&host_id).is_some();
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn list(&self) -> Result<Vec<HostKeyRecord>, SshError> {
        self.reload_if_changed();
        let guard = self.records.read().map_err(|_| SshError::LockPoisoned)?;
        Ok(guard.values().cloned().collect())
    }
}

pub struct HostAssetStore {
    path: PathBuf,
    hosts: RwLock<Vec<SshHostAsset>>,
    secrets: Arc<dyn SecretStore>,
    last_mtime: RwLock<Option<std::time::SystemTime>>,
}

impl HostAssetStore {
    pub fn open_at(path: impl Into<PathBuf>, secrets: Arc<dyn SecretStore>) -> Self {
        let path = path.into();
        let mtime = read_file_mtime(&path);
        let mut hosts = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<SshHostAsset>>(&raw).ok())
            .unwrap_or_default();
        for host in &mut hosts {
            if matches!(
                host.status,
                HostConnectionStatus::Connected
                    | HostConnectionStatus::Connecting
                    | HostConnectionStatus::Reconnecting
            ) {
                host.status = HostConnectionStatus::Disconnected;
            }
        }
        Self {
            path,
            hosts: RwLock::new(hosts),
            secrets,
            last_mtime: RwLock::new(mtime),
        }
    }

    fn reload_if_changed(&self) {
        let disk_mtime = read_file_mtime(&self.path);
        let needs_reload = self
            .last_mtime
            .read()
            .ok()
            .is_some_and(|prev| disk_mtime.is_some() && disk_mtime != *prev);
        if !needs_reload {
            return;
        }
        if let Ok(raw) = std::fs::read_to_string(&self.path) {
            if let Ok(mut parsed) = serde_json::from_str::<Vec<SshHostAsset>>(&raw) {
                if let Ok(mut guard) = self.hosts.write() {
                    // Preserve active in-memory connection status for existing hosts.
                    let status_map: BTreeMap<String, (HostConnectionStatus, Option<String>, Option<i64>)> = guard
                        .iter()
                        .map(|h| (h.id.clone(), (h.status, h.last_error.clone(), h.last_connected_ms)))
                        .collect();
                    for h in &mut parsed {
                        if let Some((st, err, ts)) = status_map.get(&h.id) {
                            h.status = *st;
                            h.last_error = err.clone();
                            h.last_connected_ms = *ts;
                        }
                    }
                    *guard = parsed;
                }
                if let Ok(mut mt) = self.last_mtime.write() {
                    *mt = disk_mtime;
                }
            }
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn persist_locked(&self, items: &[SshHostAsset]) -> Result<(), SshError> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let encoded = serde_json::to_vec_pretty(items)?;
        std::fs::write(&tmp, encoded)?;
        let _ = enforce_private_file_permissions(&tmp);
        std::fs::rename(&tmp, &self.path)?;
        let _ = enforce_private_file_permissions(&self.path);
        if let Ok(mut mt) = self.last_mtime.write() {
            *mt = read_file_mtime(&self.path);
        }
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<SshHostAsset>, SshError> {
        self.reload_if_changed();
        let guard = self.hosts.read().map_err(|_| SshError::LockPoisoned)?;
        Ok(guard.clone())
    }

    pub fn get(&self, id: &str) -> Result<Option<SshHostAsset>, SshError> {
        self.reload_if_changed();
        let guard = self.hosts.read().map_err(|_| SshError::LockPoisoned)?;
        Ok(guard.iter().find(|h| h.id == id).cloned())
    }

    fn validate_jump_acyclic(
        hosts: &[SshHostAsset],
        self_id: &str,
        candidate_jump_id: Option<&str>,
    ) -> Result<(), SshError> {
        let Some(mut cursor) = candidate_jump_id.map(str::trim).filter(|s| !s.is_empty()) else {
            return Ok(());
        };
        let mut visited = HashSet::new();
        visited.insert(self_id.to_string());
        loop {
            if !visited.insert(cursor.to_string()) {
                return Err(SshError::JumpCycle(cursor.to_string()));
            }
            let Some(next_host) = hosts.iter().find(|h| h.id == cursor) else {
                return Err(SshError::JumpHostMissing(cursor.to_string()));
            };
            match next_host
                .jump_host_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(next_id) => cursor = next_id,
                None => return Ok(()),
            }
        }
    }

    pub fn upsert(&self, req: UpsertHostRequest) -> Result<SshHostAsset, SshError> {
        let name = req.name.trim().to_string();
        let hostname = req.hostname.trim().to_string();
        if name.is_empty() || hostname.is_empty() {
            return Err(SshError::InvalidConfig(
                "host name and hostname are required".to_string(),
            ));
        }
        let port = req.port.unwrap_or(22);
        if port == 0 {
            return Err(SshError::InvalidConfig("port must be 1..=65535".to_string()));
        }

        let now = Utc::now().timestamp_millis();
        let id = req
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("host_{}", &Uuid::new_v4().simple().to_string()[..12]));

        let jump_norm = req
            .jump_host_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        // Validate jump host chain before mutating secrets or disk.
        {
            let guard = self.hosts.read().map_err(|_| SshError::LockPoisoned)?;
            Self::validate_jump_acyclic(&guard, &id, jump_norm.as_deref())?;
        }

        if req.clear_secrets {
            self.secrets.delete_secret(&secret_key_password(&id))?;
            self.secrets.delete_secret(&secret_key_private_key(&id))?;
            self.secrets.delete_secret(&secret_key_passphrase(&id))?;
        }

        let mut set_pw = false;
        if let Some(pw) = req.password_secret.as_deref().filter(|s| !s.is_empty()) {
            self.secrets.set_secret(&secret_key_password(&id), pw)?;
            set_pw = true;
        }
        let mut set_key = false;
        if let Some(key) = req.private_key_secret.as_deref().filter(|s| !s.is_empty()) {
            self.secrets.set_secret(&secret_key_private_key(&id), key)?;
            set_key = true;
        }
        let mut set_pass = false;
        if let Some(pp) = req.passphrase_secret.as_deref().filter(|s| !s.is_empty()) {
            self.secrets.set_secret(&secret_key_passphrase(&id), pp)?;
            set_pass = true;
        }

        let mut guard = self.hosts.write().map_err(|_| SshError::LockPoisoned)?;
        let record = if let Some(existing) = guard.iter_mut().find(|h| h.id == id) {
            existing.name = name;
            existing.group = req
                .group
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| existing.group.clone());
            if !req.tags.is_empty() {
                existing.tags = req.tags;
            }
            existing.hostname = hostname;
            existing.port = port;
            if let Some(u) = req.username.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                existing.username = u.to_string();
            }
            if let Some(am) = req.auth_method {
                existing.auth_method = am;
            }
            if req.identity_file.is_some() {
                existing.identity_file = req
                    .identity_file
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string);
            }
            existing.jump_host_id = jump_norm;
            if let Some(pf) = req.port_forwards {
                existing.port_forwards = pf;
            }
            if let Some(ka) = req.keepalive_secs {
                existing.keepalive_secs = ka.clamp(5, 300);
            }
            if let Some(to) = req.connect_timeout_secs {
                existing.connect_timeout_secs = to.clamp(3, 120);
            }
            if let Some(strict) = req.strict_host_key {
                existing.strict_host_key = strict;
            }
            if let Some(env) = req.env_vars {
                existing.env_vars = env;
            }
            if let Some(ac) = req.auto_connect {
                existing.auto_connect = ac;
            }
            if let Some(src) = req.source.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                existing.source = src.to_string();
            }
            if let Some(notes) = req.notes {
                existing.notes = notes;
            }
            if req.clear_secrets {
                existing.has_password_secret = set_pw;
                existing.has_private_key_secret = set_key;
                existing.has_passphrase_secret = set_pass;
            } else {
                existing.has_password_secret |= set_pw;
                existing.has_private_key_secret |= set_key;
                existing.has_passphrase_secret |= set_pass;
            }
            existing.updated_at_ms = now;
            existing.clone()
        } else {
            let created = SshHostAsset {
                id,
                name,
                group: req
                    .group
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Default")
                    .to_string(),
                tags: req.tags,
                hostname,
                port,
                username: req
                    .username
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("root")
                    .to_string(),
                auth_method: req.auth_method.unwrap_or(AuthMethod::PrivateKey),
                identity_file: req
                    .identity_file
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string),
                has_password_secret: set_pw,
                has_private_key_secret: set_key,
                has_passphrase_secret: set_pass,
                jump_host_id: jump_norm,
                port_forwards: req.port_forwards.unwrap_or_default(),
                keepalive_secs: req.keepalive_secs.unwrap_or(30).clamp(5, 300),
                connect_timeout_secs: req.connect_timeout_secs.unwrap_or(15).clamp(3, 120),
                strict_host_key: req.strict_host_key.unwrap_or(true),
                env_vars: req.env_vars.unwrap_or_default(),
                auto_connect: req.auto_connect.unwrap_or(false),
                source: req
                    .source
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("manual")
                    .to_string(),
                notes: req.notes.unwrap_or_default(),
                status: HostConnectionStatus::Disconnected,
                last_error: None,
                last_connected_ms: None,
                created_at_ms: now,
                updated_at_ms: now,
            };
            guard.push(created.clone());
            created
        };

        self.persist_locked(&guard)?;
        Ok(record)
    }

    pub fn set_status(
        &self,
        id: &str,
        status: HostConnectionStatus,
        last_error: Option<String>,
    ) -> Result<(), SshError> {
        let mut guard = self.hosts.write().map_err(|_| SshError::LockPoisoned)?;
        if let Some(host) = guard.iter_mut().find(|h| h.id == id) {
            host.status = status;
            host.last_error = last_error;
            if status == HostConnectionStatus::Connected {
                host.last_connected_ms = Some(Utc::now().timestamp_millis());
            }
            self.persist_locked(&guard)?;
        }
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<bool, SshError> {
        let mut guard = self.hosts.write().map_err(|_| SshError::LockPoisoned)?;
        let before = guard.len();
        guard.retain(|h| h.id != id);
        let removed = guard.len() != before;
        if removed {
            // Clear dangling jump host references rather than leaving silent broken pointers.
            for host in guard.iter_mut() {
                if host.jump_host_id.as_deref() == Some(id) {
                    host.jump_host_id = None;
                }
            }
            let _ = self.secrets.delete_secret(&secret_key_password(id));
            let _ = self.secrets.delete_secret(&secret_key_private_key(id));
            let _ = self.secrets.delete_secret(&secret_key_passphrase(id));
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn get_password(&self, host_id: &str) -> Result<Option<Zeroizing<String>>, SshError> {
        Ok(self.secrets.get_secret(&secret_key_password(host_id))?)
    }

    pub fn get_private_key(&self, host_id: &str) -> Result<Option<Zeroizing<String>>, SshError> {
        Ok(self.secrets.get_secret(&secret_key_private_key(host_id))?)
    }

    pub fn get_passphrase(&self, host_id: &str) -> Result<Option<Zeroizing<String>>, SshError> {
        Ok(self.secrets.get_secret(&secret_key_passphrase(host_id))?)
    }

    pub fn import_ssh_config(&self, config_text: &str) -> Result<Vec<SshHostAsset>, SshError> {
        let parsed = parse_openssh_config(config_text);
        let mut imported = Vec::with_capacity(parsed.len());
        let mut jump_aliases: Vec<(usize, Option<String>)> = Vec::with_capacity(parsed.len());

        // Pass 1: upsert all parsed hosts first so ProxyJump aliases can resolve across the batch.
        for (mut req, proxy_jump_alias) in parsed {
            if req.source.is_none() {
                req.source = Some("ssh_config".to_string());
            }
            let idx = imported.len();
            imported.push(self.upsert(req)?);
            jump_aliases.push((idx, proxy_jump_alias));
        }

        // Build case-insensitive alias -> host id map (existing hosts overlaid with imported hosts).
        let mut alias_to_id: std::collections::HashMap<String, String> =
            std::collections::HashMap::new();
        for existing in self.list()? {
            alias_to_id.insert(existing.name.to_ascii_lowercase(), existing.id);
        }
        for host in &imported {
            alias_to_id.insert(host.name.to_ascii_lowercase(), host.id.clone());
        }

        // Pass 2: resolve first ProxyJump hop alias to jump_host_id, skipping unknown/self/cycles safely.
        for (idx, maybe_pj) in jump_aliases {
            let Some(raw_pj) = maybe_pj else {
                continue;
            };
            let first_hop = raw_pj.split(',').next().unwrap_or("").trim();
            if first_hop.is_empty() || first_hop.eq_ignore_ascii_case("none") {
                continue;
            }
            let without_user = first_hop
                .rsplit_once('@')
                .map(|(_, host_part)| host_part)
                .unwrap_or(first_hop);
            let target_alias = if let Some(bracketed) = without_user.strip_prefix('[') {
                bracketed
                    .split_once(']')
                    .map(|(h, _)| h)
                    .unwrap_or(without_user)
            } else {
                without_user
                    .split_once(':')
                    .map(|(h, _)| h)
                    .unwrap_or(without_user)
            }
            .trim()
            .to_ascii_lowercase();
            if target_alias.is_empty() {
                continue;
            }
            let Some(target_id) = alias_to_id.get(&target_alias).cloned() else {
                continue;
            };
            let host = &imported[idx];
            if target_id == host.id {
                continue;
            }
            let update_req = UpsertHostRequest {
                id: Some(host.id.clone()),
                name: host.name.clone(),
                group: Some(host.group.clone()),
                tags: host.tags.clone(),
                hostname: host.hostname.clone(),
                port: Some(host.port),
                username: Some(host.username.clone()),
                auth_method: Some(host.auth_method),
                identity_file: host.identity_file.clone(),
                jump_host_id: Some(target_id),
                port_forwards: Some(host.port_forwards.clone()),
                keepalive_secs: Some(host.keepalive_secs),
                connect_timeout_secs: Some(host.connect_timeout_secs),
                strict_host_key: Some(host.strict_host_key),
                notes: Some(host.notes.clone()),
                ..Default::default()
            };
            match self.upsert(update_req) {
                Ok(updated) => imported[idx] = updated,
                Err(SshError::JumpCycle(_)) => {
                    // Safely ignore cyclic ProxyJump definitions during batch import.
                }
                Err(e) => return Err(e),
            }
        }
        Ok(imported)
    }

    /// Reads local `~/.ssh/config` (if present), merges discovered hosts idempotently
    /// without duplicating entries or overwriting user's `auto_connect` / `notes` / `port_forwards`,
    /// and reports unparsed rule warnings (e.g. `Match`, `ProxyCommand`).
    pub fn sync_local_ssh_config(&self) -> Result<SshConfigSyncResult, SshError> {
        let cfg_path = crate::local_keys::default_ssh_dir().join("config");
        if !cfg_path.exists() {
            return Ok(SshConfigSyncResult {
                hosts: self.list()?,
                warning_count: 0,
                warnings: Vec::new(),
                config_path: cfg_path.display().to_string(),
            });
        }
        let raw = std::fs::read_to_string(&cfg_path)?;
        self.sync_ssh_config_text(&raw, &cfg_path.display().to_string())
    }

    pub fn sync_ssh_config_text(
        &self,
        config_text: &str,
        config_path: &str,
    ) -> Result<SshConfigSyncResult, SshError> {
        let (parsed, warnings) = parse_openssh_config_with_warnings(config_text);
        let existing_hosts = self.list()?;
        let mut by_name: std::collections::HashMap<String, SshHostAsset> = existing_hosts
            .into_iter()
            .map(|h| (h.name.to_ascii_lowercase(), h))
            .collect();

        let mut synced = Vec::with_capacity(parsed.len());
        let mut jump_aliases: Vec<(usize, Option<String>)> = Vec::with_capacity(parsed.len());

        for (mut req, pj) in parsed {
            let key = req.name.to_ascii_lowercase();
            req.source = Some("ssh_config".to_string());
            if let Some(prev) = by_name.get(&key) {
                req.id = Some(prev.id.clone());
                req.group = Some(prev.group.clone());
                req.auto_connect = Some(prev.auto_connect);
                req.notes = Some(prev.notes.clone());
                req.port_forwards = Some(prev.port_forwards.clone());
                req.strict_host_key = Some(prev.strict_host_key);
                if req.username.is_none() {
                    req.username = Some(prev.username.clone());
                }
                let preserve_auth = prev.has_password_secret
                    || prev.has_private_key_secret
                    || prev.auth_method == AuthMethod::Password
                    || prev.auth_method == AuthMethod::KeyboardInteractive
                    || (prev.auth_method == AuthMethod::PrivateKey && req.identity_file.is_none());
                if preserve_auth {
                    req.auth_method = Some(prev.auth_method);
                }
                if req.identity_file.is_none() {
                    req.identity_file = prev.identity_file.clone();
                }
            } else {
                req.group = Some("SSH Config".to_string());
            }
            let saved = self.upsert(req)?;
            by_name.insert(key, saved.clone());
            let idx = synced.len();
            synced.push(saved);
            jump_aliases.push((idx, pj));
        }

        // Resolve ProxyJump aliases safely across existing + synced hosts.
        let alias_to_id: std::collections::HashMap<String, String> = self
            .list()?
            .into_iter()
            .map(|h| (h.name.to_ascii_lowercase(), h.id))
            .collect();
        for (idx, maybe_pj) in jump_aliases {
            let Some(raw_pj) = maybe_pj else {
                continue;
            };
            let first_hop = raw_pj.split(',').next().unwrap_or("").trim();
            if first_hop.is_empty() || first_hop.eq_ignore_ascii_case("none") {
                continue;
            }
            let without_user = first_hop
                .rsplit_once('@')
                .map(|(_, host_part)| host_part)
                .unwrap_or(first_hop);
            let target_alias = without_user
                .split_once(':')
                .map(|(h, _)| h)
                .unwrap_or(without_user)
                .trim()
                .to_ascii_lowercase();
            let Some(target_id) = alias_to_id.get(&target_alias).cloned() else {
                continue;
            };
            let host = &synced[idx];
            if target_id == host.id {
                continue;
            }
            let _ = self.upsert(UpsertHostRequest {
                id: Some(host.id.clone()),
                name: host.name.clone(),
                group: Some(host.group.clone()),
                tags: host.tags.clone(),
                hostname: host.hostname.clone(),
                port: Some(host.port),
                username: Some(host.username.clone()),
                auth_method: Some(host.auth_method),
                identity_file: host.identity_file.clone(),
                jump_host_id: Some(target_id),
                port_forwards: Some(host.port_forwards.clone()),
                keepalive_secs: Some(host.keepalive_secs),
                connect_timeout_secs: Some(host.connect_timeout_secs),
                strict_host_key: Some(host.strict_host_key),
                auto_connect: Some(host.auto_connect),
                source: Some(host.source.clone()),
                notes: Some(host.notes.clone()),
                ..Default::default()
            });
        }

        let hosts = self.list()?;
        Ok(SshConfigSyncResult {
            hosts,
            warning_count: warnings.len(),
            warnings,
            config_path: config_path.to_string(),
        })
    }
}

pub fn parse_openssh_config_with_warnings(
    text: &str,
) -> (Vec<(UpsertHostRequest, Option<String>)>, Vec<String>) {
    let mut warnings = Vec::new();
    for (idx, raw) in text.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        if lower.starts_with("match ") {
            warnings.push(format!("Line {}: Match directive is skipped", idx + 1));
        } else if lower.starts_with("proxycommand ") || lower.starts_with("proxycommand=") {
            warnings.push(format!("Line {}: ProxyCommand is not emulated", idx + 1));
        } else if lower.starts_with("localcommand ") || lower.starts_with("remotecommand ") {
            warnings.push(format!("Line {}: Local/RemoteCommand is skipped", idx + 1));
        } else if lower.starts_with("include ") {
            warnings.push(format!("Line {}: Include directive may define additional hosts", idx + 1));
        }
    }
    (parse_openssh_config(text), warnings)
}

pub fn parse_openssh_config(text: &str) -> Vec<(UpsertHostRequest, Option<String>)> {
    let mut results = Vec::new();
    let mut aliases: Vec<String> = Vec::new();
    let mut hostname: Option<String> = None;
    let mut user: Option<String> = None;
    let mut port: Option<u16> = None;
    let mut identity: Option<String> = None;
    let mut proxy_jump: Option<String> = None;

    let flush = |out: &mut Vec<(UpsertHostRequest, Option<String>)>,
                 aliases: &mut Vec<String>,
                 hn: &mut Option<String>,
                 u: &mut Option<String>,
                 p: &mut Option<u16>,
                 id_f: &mut Option<String>,
                 pj: &mut Option<String>| {
        for alias in aliases.drain(..) {
            if alias.contains('*') || alias.contains('?') {
                continue;
            }
            let req = UpsertHostRequest {
                name: alias.clone(),
                group: Some("Imported".to_string()),
                hostname: hn.clone().unwrap_or(alias),
                port: *p,
                username: u.clone(),
                auth_method: Some(if id_f.is_some() {
                    AuthMethod::PrivateKey
                } else {
                    AuthMethod::Agent
                }),
                identity_file: id_f.clone(),
                ..Default::default()
            };
            out.push((req, pj.clone()));
        }
        *hn = None;
        *u = None;
        *p = None;
        *id_f = None;
        *pj = None;
    };

    for raw in text.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, |c: char| c.is_whitespace() || c == '=');
        let key = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        let val = parts.next().unwrap_or("").trim().trim_start_matches('=').trim();
        if val.is_empty() {
            continue;
        }
        if key == "host" {
            flush(&mut results, &mut aliases, &mut hostname, &mut user, &mut port, &mut identity, &mut proxy_jump);
            aliases = val.split_whitespace().map(ToString::to_string).collect();
        } else if !aliases.is_empty() {
            match key.as_str() {
                "hostname" => hostname = Some(val.to_string()),
                "user" => user = Some(val.to_string()),
                "port" => {
                    if let Ok(parsed) = val.parse::<u16>() {
                        port = Some(parsed);
                    }
                }
                "identityfile" => identity = Some(val.to_string()),
                "proxyjump" => proxy_jump = Some(val.to_string()),
                _ => {}
            }
        }
    }
    flush(&mut results, &mut aliases, &mut hostname, &mut user, &mut port, &mut identity, &mut proxy_jump);
    results
}

#[cfg(test)]
mod tests {
    use super::*;
    use mateone_ops_platform::MemorySecretStore;

    #[test]
    fn isolates_secrets_and_rejects_jump_cycles() {
        let dir = std::env::temp_dir().join(format!("mateone_ssh_vault_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let hosts_path = dir.join("hosts.json");
        let secrets = Arc::new(MemorySecretStore::new());
        let store = HostAssetStore::open_at(&hosts_path, secrets);

        let bastion = store
            .upsert(UpsertHostRequest {
                name: "bastion".into(),
                hostname: "10.0.0.1".into(),
                password_secret: Some("top-secret-pw".into()),
                ..Default::default()
            })
            .unwrap();

        let disk_json = std::fs::read_to_string(&hosts_path).unwrap();
        assert!(!disk_json.contains("top-secret-pw"));
        assert!(bastion.has_password_secret);
        assert_eq!(store.get_password(&bastion.id).unwrap().unwrap().as_str(), "top-secret-pw");

        // Self-cycle rejected.
        let err = store.upsert(UpsertHostRequest {
            id: Some(bastion.id.clone()),
            name: "bastion".into(),
            hostname: "10.0.0.1".into(),
            jump_host_id: Some(bastion.id.clone()),
            ..Default::default()
        });
        assert!(matches!(err, Err(SshError::JumpCycle(_))));

        // Missing jump host rejected.
        let missing = store.upsert(UpsertHostRequest {
            name: "app".into(),
            hostname: "10.0.1.5".into(),
            jump_host_id: Some("host_missing".into()),
            ..Default::default()
        });
        assert!(matches!(missing, Err(SshError::JumpHostMissing(_))));

        let app = store
            .upsert(UpsertHostRequest {
                name: "app".into(),
                hostname: "10.0.1.5".into(),
                jump_host_id: Some(bastion.id.clone()),
                ..Default::default()
            })
            .unwrap();

        // Indirect cycle bastion -> app -> bastion rejected.
        let cycle = store.upsert(UpsertHostRequest {
            id: Some(bastion.id.clone()),
            name: "bastion".into(),
            hostname: "10.0.0.1".into(),
            jump_host_id: Some(app.id.clone()),
            ..Default::default()
        });
        assert!(matches!(cycle, Err(SshError::JumpCycle(_))));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn verifies_host_key_tofu_and_detects_mismatch() {
        let dir = std::env::temp_dir().join(format!("mateone_hk_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let store = HostKeyStore::open_at(dir.join("known.json"));
        let fp1 = compute_host_key_fingerprint(b"ssh-ed25519 key-v1");
        let fp2 = compute_host_key_fingerprint(b"ssh-ed25519 key-v2");
        assert_eq!(store.verify_or_trust("node1", 22, "ssh-ed25519", &fp1, true).unwrap(), HostKeyDecision::TrustedNew);
        assert_eq!(store.verify_or_trust("node1", 22, "ssh-ed25519", &fp1, true).unwrap(), HostKeyDecision::TrustedExisting);
        assert!(matches!(
            store.verify_or_trust("node1", 22, "ssh-ed25519", &fp2, true).unwrap(),
            HostKeyDecision::Mismatch { .. }
        ));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn imports_openssh_config_skipping_wildcards() {
        let cfg = "Host *\n  ServerAliveInterval 60\nHost web-1\n  HostName 192.168.1.10\n  User deploy\n  Port 2222\n  IdentityFile ~/.ssh/id_ed25519\n";
        let parsed = parse_openssh_config(cfg);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].0.name, "web-1");
        assert_eq!(parsed[0].0.port, Some(2222));
        assert_eq!(parsed[0].0.username.as_deref(), Some("deploy"));
    }

    #[test]
    fn imports_openssh_proxy_jump_and_handles_cycles_safely() {
        let dir = std::env::temp_dir().join(format!("mateone_ssh_pj_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let store = HostAssetStore::open_at(dir.join("hosts.json"), Arc::new(MemorySecretStore::new()));

        let cfg = "\
Host *
  ServerAliveInterval 30
Host r02-bastion
  HostName 10.90.0.2
  User jump
Host r02-app
  HostName 10.90.0.3
  User deploy
  Port 2224
  ProxyJump jump@r02-bastion:22
";
        let imported = store.import_ssh_config(cfg).unwrap();
        assert_eq!(imported.len(), 2);
        let bastion = imported.iter().find(|h| h.name == "r02-bastion").unwrap();
        let app = imported.iter().find(|h| h.name == "r02-app").unwrap();
        assert_eq!(app.jump_host_id.as_deref(), Some(bastion.id.as_str()));
        assert_eq!(bastion.jump_host_id, None);

        // Cyclic ProxyJump should not fail import; second link is skipped cleanly.
        let cycle_cfg = "\
Host cyc-a
  HostName 10.0.0.10
  ProxyJump cyc-b
Host cyc-b
  HostName 10.0.0.11
  ProxyJump cyc-a
";
        let cyc = store.import_ssh_config(cycle_cfg).unwrap();
        assert_eq!(cyc.len(), 2);
        let a = cyc.iter().find(|h| h.name == "cyc-a").unwrap();
        let b = cyc.iter().find(|h| h.name == "cyc-b").unwrap();
        assert_eq!(a.jump_host_id.as_deref(), Some(b.id.as_str()));
        assert_eq!(b.jump_host_id, None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_ssh_config_deduplicates_preserves_auto_connect_and_warns() {
        let dir = std::env::temp_dir().join(format!("mateone_ssh_sync_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let store = HostAssetStore::open_at(dir.join("hosts.json"), Arc::new(MemorySecretStore::new()));

        let cfg = "\
Match host *.internal
  User special
Host prod-a
  HostName 10.1.0.5
  User admin
  ProxyCommand ssh -W %h:%p gateway
";
        let res1 = store.sync_ssh_config_text(cfg, "/tmp/cfg").unwrap();
        assert_eq!(res1.hosts.len(), 1);
        assert_eq!(res1.hosts[0].source, "ssh_config");
        assert!(res1.warning_count >= 2);

        // User enables auto_connect on synced host.
        let hid = res1.hosts[0].id.clone();
        store
            .upsert(UpsertHostRequest {
                id: Some(hid.clone()),
                name: "prod-a".into(),
                hostname: "10.1.0.5".into(),
                auto_connect: Some(true),
                notes: Some("primary db".into()),
                ..Default::default()
            })
            .unwrap();

        // Re-syncing must NOT duplicate and MUST preserve auto_connect + notes.
        let res2 = store.sync_ssh_config_text(cfg, "/tmp/cfg").unwrap();
        assert_eq!(res2.hosts.len(), 1);
        assert_eq!(res2.hosts[0].id, hid);
        assert!(res2.hosts[0].auto_connect);
        assert_eq!(res2.hosts[0].notes, "primary db");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn open_at_resets_transient_statuses_and_preserves_error_state() {
        let dir = std::env::temp_dir().join(format!("mateone_ssh_reset_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("hosts.json");
        let secrets = Arc::new(MemorySecretStore::new());
        let store = HostAssetStore::open_at(&path, Arc::clone(&secrets) as Arc<dyn SecretStore>);

        let h_conn = store
            .upsert(UpsertHostRequest {
                name: "was-connected".into(),
                hostname: "10.0.0.1".into(),
                ..Default::default()
            })
            .unwrap();
        let h_ing = store
            .upsert(UpsertHostRequest {
                name: "was-connecting".into(),
                hostname: "10.0.0.2".into(),
                ..Default::default()
            })
            .unwrap();
        let h_re = store
            .upsert(UpsertHostRequest {
                name: "was-reconnecting".into(),
                hostname: "10.0.0.3".into(),
                ..Default::default()
            })
            .unwrap();
        let h_err = store
            .upsert(UpsertHostRequest {
                name: "was-error".into(),
                hostname: "10.0.0.4".into(),
                ..Default::default()
            })
            .unwrap();

        store.set_status(&h_conn.id, HostConnectionStatus::Connected, None).unwrap();
        store.set_status(&h_ing.id, HostConnectionStatus::Connecting, None).unwrap();
        store.set_status(&h_re.id, HostConnectionStatus::Reconnecting, None).unwrap();
        store
            .set_status(
                &h_err.id,
                HostConnectionStatus::Error,
                Some("banner timeout".into()),
            )
            .unwrap();

        let reopened = HostAssetStore::open_at(&path, secrets);
        let c = reopened.get(&h_conn.id).unwrap().unwrap();
        let i = reopened.get(&h_ing.id).unwrap().unwrap();
        let r = reopened.get(&h_re.id).unwrap().unwrap();
        let e = reopened.get(&h_err.id).unwrap().unwrap();
        assert_eq!(c.status, HostConnectionStatus::Disconnected);
        assert!(c.last_connected_ms.is_some());
        assert_eq!(i.status, HostConnectionStatus::Disconnected);
        assert_eq!(r.status, HostConnectionStatus::Disconnected);
        assert_eq!(e.status, HostConnectionStatus::Error);
        assert_eq!(e.last_error.as_deref(), Some("banner timeout"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_ssh_config_preserves_user_customized_password_auth() {
        let dir = std::env::temp_dir().join(format!("mateone_ssh_authkeep_{}", Uuid::new_v4().simple()));
        let _ = std::fs::create_dir_all(&dir);
        let store = HostAssetStore::open_at(dir.join("hosts.json"), Arc::new(MemorySecretStore::new()));

        let cfg = "\
Host app-pw
  HostName 10.2.0.9
  User root
";
        let res1 = store.sync_ssh_config_text(cfg, "/tmp/cfg").unwrap();
        assert_eq!(res1.hosts[0].auth_method, AuthMethod::Agent);

        let hid = res1.hosts[0].id.clone();
        let updated = store
            .upsert(UpsertHostRequest {
                id: Some(hid.clone()),
                name: "app-pw".into(),
                hostname: "10.2.0.9".into(),
                username: Some("root".into()),
                auth_method: Some(AuthMethod::Password),
                password_secret: Some("s3cr3t".into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(updated.auth_method, AuthMethod::Password);
        assert!(updated.has_password_secret);

        let res2 = store.sync_ssh_config_text(cfg, "/tmp/cfg").unwrap();
        assert_eq!(res2.hosts.len(), 1);
        assert_eq!(res2.hosts[0].id, hid);
        assert_eq!(res2.hosts[0].auth_method, AuthMethod::Password);
        assert!(res2.hosts[0].has_password_secret);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
