use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use russh::client::Handle;
use russh::ChannelMsg;
use tokio::net::TcpListener;
use tokio::sync::{watch, Mutex, RwLock};
use tokio::task::JoinHandle;

use crate::client::{dial_chain, dial_chain_with_overrides, DraftSshSecrets, MateOneSshHandler};
use crate::error::SshError;
use crate::jump::{resolve_dial_order, ReconnectPolicy};
use crate::model::{
    AuthMethod, HostConnectionStatus, PortForwardKind, SshHostAsset, SshTestResult,
    UpsertHostRequest,
};
use crate::vault::{HostAssetStore, HostKeyStore};

/// Ephemeral localhost TCP forward backed by an SSH `direct-tcpip` channel.
/// Automatically shuts down the listener and background task when dropped.
pub struct EphemeralSshTunnel {
    local_addr: SocketAddr,
    shutdown_tx: watch::Sender<bool>,
    task: Mutex<Option<JoinHandle<()>>>,
}

impl EphemeralSshTunnel {
    pub fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    pub fn local_port(&self) -> u16 {
        self.local_addr.port()
    }

    pub async fn close(self) {
        let _ = self.shutdown_tx.send(true);
        let task = {
            let mut guard = self.task.lock().await;
            guard.take()
        };
        if let Some(handle) = task {
            handle.abort();
            let _ = handle.await;
        }
    }
}

impl Drop for EphemeralSshTunnel {
    fn drop(&mut self) {
        let _ = self.shutdown_tx.send(true);
        if let Ok(mut guard) = self.task.try_lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
    }
}

pub struct PooledConnection {
    pub host_id: String,
    /// Ordered chain from outermost jump host to target (last element is target).
    chain: Mutex<Vec<Handle<MateOneSshHandler>>>,
    forward_tasks: Mutex<Vec<(watch::Sender<bool>, JoinHandle<()>)>>,
}

impl PooledConnection {
    pub async fn is_alive(&self) -> bool {
        let guard = self.chain.lock().await;
        !guard.is_empty() && guard.iter().all(|h| !h.is_closed())
    }

    pub async fn target_handle_channel_exec(
        &self,
        command: &str,
        timeout_secs: u64,
        max_output_bytes: usize,
    ) -> Result<(i32, Vec<u8>, Vec<u8>, bool), SshError> {
        let mut channel = {
            let guard = self.chain.lock().await;
            let handle = guard
                .last()
                .ok_or_else(|| SshError::ConnectionFailed("connection closed".to_string()))?;
            handle
                .channel_open_session()
                .await
                .map_err(|e| SshError::ExecFailed(e.to_string()))?
        };
        channel
            .exec(true, command)
            .await
            .map_err(|e| SshError::ExecFailed(e.to_string()))?;

        let mut stdout = Vec::new();
        let mut stderr = Vec::new();
        let mut exit_code: Option<i32> = None;
        let mut got_eof = false;
        let mut truncated = false;
        let deadline = tokio::time::sleep(Duration::from_secs(timeout_secs.clamp(1, 300)));
        tokio::pin!(deadline);

        loop {
            tokio::select! {
                msg = channel.wait() => {
                    match msg {
                        Some(ChannelMsg::Data { data }) => {
                            append_bounded(&mut stdout, data.as_ref(), max_output_bytes, &mut truncated);
                        }
                        Some(ChannelMsg::ExtendedData { data, ext: 1 }) => {
                            append_bounded(&mut stderr, data.as_ref(), max_output_bytes, &mut truncated);
                        }
                        Some(ChannelMsg::ExitStatus { exit_status }) => {
                            exit_code = Some(exit_status as i32);
                            if got_eof {
                                break;
                            }
                        }
                        Some(ChannelMsg::Eof) => {
                            // RFC 4254 / OpenSSH commonly sends Eof before ExitStatus;
                            // keep draining until ExitStatus or channel close so non-zero codes are preserved.
                            got_eof = true;
                            if exit_code.is_some() {
                                break;
                            }
                        }
                        None => break,
                        _ => {}
                    }
                }
                _ = &mut deadline => {
                    let _ = channel.close().await;
                    return Err(SshError::Timeout(timeout_secs));
                }
            }
        }
        let _ = channel.close().await;
        Ok((exit_code.unwrap_or(0), stdout, stderr, truncated))
    }

    pub async fn open_session_channel(&self) -> Result<russh::Channel<russh::client::Msg>, SshError> {
        let guard = self.chain.lock().await;
        let handle = guard
            .last()
            .ok_or_else(|| SshError::ConnectionFailed("connection closed".to_string()))?;
        handle
            .channel_open_session()
            .await
            .map_err(|e| SshError::ConnectionFailed(e.to_string()))
    }

    pub async fn open_sftp_channel(&self) -> Result<russh::Channel<russh::client::Msg>, SshError> {
        let channel = self.open_session_channel().await?;
        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(|e| SshError::Sftp(format!("request sftp subsystem failed: {e}")))?;
        Ok(channel)
    }

    pub async fn close(&self) {
        let tasks: Vec<(watch::Sender<bool>, JoinHandle<()>)> = {
            let mut fg = self.forward_tasks.lock().await;
            std::mem::take(&mut *fg)
        };
        for (tx, handle) in tasks {
            let _ = tx.send(true);
            handle.abort();
        }
        let handles: Vec<Handle<MateOneSshHandler>> = {
            let mut cg = self.chain.lock().await;
            std::mem::take(&mut *cg)
        };
        for h in handles.into_iter().rev() {
            let _ = h.disconnect(russh::Disconnect::ByApplication, "closed", "en").await;
        }
    }
}

fn append_bounded(buf: &mut Vec<u8>, chunk: &[u8], max_bytes: usize, truncated: &mut bool) {
    if buf.len() >= max_bytes {
        *truncated = true;
        return;
    }
    let remaining = max_bytes - buf.len();
    if chunk.len() > remaining {
        buf.extend_from_slice(&chunk[..remaining]);
        *truncated = true;
    } else {
        buf.extend_from_slice(chunk);
    }
}

pub struct SshConnectionPool {
    assets: Arc<HostAssetStore>,
    host_keys: Arc<HostKeyStore>,
    connections: RwLock<HashMap<String, Arc<PooledConnection>>>,
    reconnect_policy: ReconnectPolicy,
}

impl SshConnectionPool {
    pub fn new(assets: Arc<HostAssetStore>, host_keys: Arc<HostKeyStore>) -> Self {
        Self {
            assets,
            host_keys,
            connections: RwLock::new(HashMap::new()),
            reconnect_policy: ReconnectPolicy::default(),
        }
    }

    pub fn assets(&self) -> &Arc<HostAssetStore> {
        &self.assets
    }

    pub fn host_keys(&self) -> &Arc<HostKeyStore> {
        &self.host_keys
    }

    pub async fn get(&self, host_id: &str) -> Option<Arc<PooledConnection>> {
        let conn = self.connections.read().await.get(host_id).cloned()?;
        if conn.is_alive().await {
            return Some(conn);
        }
        // Evict stale dead connection so UI/status never reports fake-online state.
        let mut guard = self.connections.write().await;
        if guard.get(host_id).is_some_and(|c| Arc::ptr_eq(c, &conn)) {
            guard.remove(host_id);
        }
        drop(guard);
        let _ = self
            .assets
            .set_status(host_id, HostConnectionStatus::Disconnected, Some("connection closed".to_string()));
        None
    }

    pub async fn is_connected(&self, host_id: &str) -> bool {
        self.get(host_id).await.is_some()
    }

    pub async fn connect(&self, host_id: &str) -> Result<SshHostAsset, SshError> {
        if self.is_connected(host_id).await {
            return self
                .assets
                .get(host_id)?
                .ok_or_else(|| SshError::HostNotFound(host_id.to_string()));
        }

        let all_hosts = self.assets.list()?;
        let dial_order = resolve_dial_order(&all_hosts, host_id)?;
        let _ = self
            .assets
            .set_status(host_id, HostConnectionStatus::Connecting, None);

        match dial_chain(&dial_order, &self.assets, &self.host_keys).await {
            Ok(handles) => {
                let conn = Arc::new(PooledConnection {
                    host_id: host_id.to_string(),
                    chain: Mutex::new(handles),
                    forward_tasks: Mutex::new(Vec::new()),
                });
                if let Some(host) = dial_order.last() {
                    self.start_auto_forwards(&conn, host).await;
                }
                self.connections
                    .write()
                    .await
                    .insert(host_id.to_string(), conn);
                let _ = self
                    .assets
                    .set_status(host_id, HostConnectionStatus::Connected, None);
                self.assets
                    .get(host_id)?
                    .ok_or_else(|| SshError::HostNotFound(host_id.to_string()))
            }
            Err(err) => {
                let _ = self.assets.set_status(
                    host_id,
                    HostConnectionStatus::Error,
                    Some(err.to_string()),
                );
                Err(err)
            }
        }
    }

    pub async fn test_draft(&self, req: &UpsertHostRequest) -> Result<SshTestResult, SshError> {
        let hostname = req.hostname.trim().to_string();
        if hostname.is_empty() {
            return Err(SshError::InvalidConfig("hostname is required".to_string()));
        }
        let port = req.port.unwrap_or(22);
        if port == 0 {
            return Err(SshError::InvalidConfig("port must be 1..=65535".to_string()));
        }
        let id = req
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| "__draft__".to_string());
        let name = {
            let trimmed = req.name.trim();
            if trimmed.is_empty() {
                hostname.clone()
            } else {
                trimmed.to_string()
            }
        };
        let jump_host_id = req
            .jump_host_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let identity_file = req
            .identity_file
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let username = req
            .username
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("root")
            .to_string();
        let now = chrono::Utc::now().timestamp_millis();

        let ephemeral = SshHostAsset {
            id: id.clone(),
            name: name.clone(),
            group: req.group.clone().unwrap_or_else(|| "Default".to_string()),
            tags: req.tags.clone(),
            hostname: hostname.clone(),
            port,
            username: username.clone(),
            auth_method: req.auth_method.unwrap_or(AuthMethod::PrivateKey),
            identity_file,
            has_password_secret: req.password_secret.as_deref().is_some_and(|s| !s.is_empty()),
            has_private_key_secret: req
                .private_key_secret
                .as_deref()
                .is_some_and(|s| !s.is_empty()),
            has_passphrase_secret: req
                .passphrase_secret
                .as_deref()
                .is_some_and(|s| !s.is_empty()),
            jump_host_id,
            port_forwards: Vec::new(),
            keepalive_secs: req.keepalive_secs.unwrap_or(30).clamp(5, 300),
            connect_timeout_secs: req.connect_timeout_secs.unwrap_or(15).clamp(3, 60),
            strict_host_key: req.strict_host_key.unwrap_or(true),
            env_vars: Default::default(),
            auto_connect: false,
            source: "draft".to_string(),
            notes: String::new(),
            status: HostConnectionStatus::Disconnected,
            last_error: None,
            last_connected_ms: None,
            created_at_ms: now,
            updated_at_ms: now,
        };

        let mut all_hosts = self.assets.list()?;
        if let Some(pos) = all_hosts.iter().position(|h| h.id == id) {
            all_hosts[pos] = ephemeral;
        } else {
            all_hosts.push(ephemeral);
        }
        let dial_order = resolve_dial_order(&all_hosts, &id)?;

        let effective_password = if req.clear_secrets {
            None
        } else {
            match req.password_secret.as_deref().filter(|s| !s.is_empty()) {
                Some(p) => Some(p.to_string()),
                None if id != "__draft__" => self.assets.get_password(&id)?.map(|z| z.to_string()),
                None => None,
            }
        };
        let effective_private_key = if req.clear_secrets {
            None
        } else {
            match req.private_key_secret.as_deref().filter(|s| !s.is_empty()) {
                Some(k) => Some(k.to_string()),
                None if id != "__draft__" => {
                    self.assets.get_private_key(&id)?.map(|z| z.to_string())
                }
                None => None,
            }
        };
        let effective_passphrase = if req.clear_secrets {
            None
        } else {
            match req.passphrase_secret.as_deref().filter(|s| !s.is_empty()) {
                Some(pp) => Some(pp.to_string()),
                None if id != "__draft__" => {
                    self.assets.get_passphrase(&id)?.map(|z| z.to_string())
                }
                None => None,
            }
        };
        let overrides = DraftSshSecrets {
            password: effective_password,
            private_key: effective_private_key,
            passphrase: effective_passphrase,
        };

        let started = std::time::Instant::now();
        let handles =
            dial_chain_with_overrides(&dial_order, &self.assets, &self.host_keys, Some(&overrides))
                .await?;
        let latency_ms = started.elapsed().as_millis() as u64;
        for h in handles.into_iter().rev() {
            let _ = h
                .disconnect(russh::Disconnect::ByApplication, "test complete", "en")
                .await;
        }
        Ok(SshTestResult {
            ok: true,
            latency_ms,
            message: format!("Connected to {username}@{hostname}:{port} ({latency_ms} ms)"),
        })
    }

    pub async fn reconnect(&self, host_id: &str) -> Result<SshHostAsset, SshError> {
        self.disconnect(host_id).await;
        let _ = self
            .assets
            .set_status(host_id, HostConnectionStatus::Reconnecting, None);
        let mut last_err = SshError::ConnectionFailed("reconnect failed".to_string());
        for attempt in 1..=self.reconnect_policy.max_attempts {
            match self.connect(host_id).await {
                Ok(host) => return Ok(host),
                Err(err) => {
                    last_err = err;
                    if attempt < self.reconnect_policy.max_attempts {
                        tokio::time::sleep(self.reconnect_policy.delay_for_attempt(attempt)).await;
                    }
                }
            }
        }
        Err(last_err)
    }

    pub async fn disconnect(&self, host_id: &str) {
        let removed = self.connections.write().await.remove(host_id);
        if let Some(conn) = removed {
            conn.close().await;
        }
        let _ = self
            .assets
            .set_status(host_id, HostConnectionStatus::Disconnected, None);
    }

    pub async fn disconnect_all(&self) {
        let all: Vec<Arc<PooledConnection>> = {
            let mut guard = self.connections.write().await;
            guard.drain().map(|(_, v)| v).collect()
        };
        for conn in all {
            conn.close().await;
            let _ = self
                .assets
                .set_status(&conn.host_id, HostConnectionStatus::Disconnected, None);
        }
    }

    pub async fn exec_raw(
        &self,
        host_id: &str,
        command: &str,
        timeout_secs: u64,
        max_output_bytes: usize,
    ) -> Result<(i32, Vec<u8>, Vec<u8>, bool), SshError> {
        let conn = match self.get(host_id).await {
            Some(c) => c,
            None => {
                // Transparently attempt a single bounded reconnect when pooled handle was missing/closed.
                self.reconnect(host_id).await?;
                self.get(host_id).await.ok_or_else(|| {
                    SshError::ConnectionFailed(format!("host {host_id} is not connected"))
                })?
            }
        };
        match conn
            .target_handle_channel_exec(command, timeout_secs, max_output_bytes)
            .await
        {
            Ok(out) => Ok(out),
            Err(err) => {
                // Only retry once if the underlying SSH session actually dropped.
                if !conn.is_alive().await {
                    self.reconnect(host_id).await?;
                    let fresh = self.get(host_id).await.ok_or(err)?;
                    fresh
                        .target_handle_channel_exec(command, timeout_secs, max_output_bytes)
                        .await
                } else {
                    Err(err)
                }
            }
        }
    }

    /// Opens an ephemeral `127.0.0.1:0` local forward to `(remote_host, remote_port)`
    /// through the target SSH host (including any configured JumpHost chain).
    pub async fn open_ephemeral_local_forward(
        &self,
        host_id: &str,
        remote_host: &str,
        remote_port: u16,
    ) -> Result<EphemeralSshTunnel, SshError> {
        let target_host = remote_host.trim().to_string();
        if target_host.is_empty() || remote_port == 0 {
            return Err(SshError::ConnectionFailed(
                "invalid tunnel destination host or port".to_string(),
            ));
        }

        let conn = match self.get(host_id).await {
            Some(c) => c,
            None => {
                self.connect(host_id).await?;
                self.get(host_id).await.ok_or_else(|| {
                    SshError::ConnectionFailed(format!("host {host_id} is not connected"))
                })?
            }
        };

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| SshError::ConnectionFailed(format!("bind ephemeral tunnel failed: {e}")))?;
        let local_addr = listener
            .local_addr()
            .map_err(|e| SshError::ConnectionFailed(format!("read tunnel local addr failed: {e}")))?;
        let local_port = u32::from(local_addr.port());
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        let conn_clone = Arc::clone(&conn);

        let task = tokio::spawn(async move {
            loop {
                tokio::select! {
                    res = listener.accept() => {
                        let Ok((mut inbound, peer)) = res else {
                            break;
                        };
                        let th = target_host.clone();
                        let cc = Arc::clone(&conn_clone);
                        let peer_port = u32::from(peer.port());
                        let originator_port = if peer_port > 0 { peer_port } else { local_port };
                        tokio::spawn(async move {
                            let ch_res = {
                                let cg = cc.chain.lock().await;
                                let Some(handle) = cg.last() else {
                                    return;
                                };
                                handle
                                    .channel_open_direct_tcpip(
                                        &th,
                                        u32::from(remote_port),
                                        "127.0.0.1",
                                        originator_port,
                                    )
                                    .await
                            };
                            if let Ok(ch) = ch_res {
                                let mut remote = ch.into_stream();
                                let _ = tokio::io::copy_bidirectional(&mut inbound, &mut remote).await;
                            }
                        });
                    }
                    _ = shutdown_rx.changed() => break,
                }
            }
        });

        Ok(EphemeralSshTunnel {
            local_addr,
            shutdown_tx,
            task: Mutex::new(Some(task)),
        })
    }

    async fn start_auto_forwards(&self, conn: &Arc<PooledConnection>, host: &SshHostAsset) {
        for pf in host
            .port_forwards
            .iter()
            .filter(|p| p.auto_start && p.kind == PortForwardKind::Local)
        {
            let bind_addr = format!("{}:{}", pf.bind_host, pf.bind_port);
            let Ok(listener) = TcpListener::bind(&bind_addr).await else {
                continue;
            };
            let target_host = pf.target_host.clone();
            let target_port = pf.target_port;
            let conn_clone = Arc::clone(conn);
            let (stop_tx, mut stop_rx) = watch::channel(false);
            let task = tokio::spawn(async move {
                loop {
                    tokio::select! {
                        res = listener.accept() => {
                            let Ok((mut inbound, peer)) = res else {
                                break;
                            };
                            let th = target_host.clone();
                            let cc = Arc::clone(&conn_clone);
                            tokio::spawn(async move {
                                let ch_res = {
                                    let cg = cc.chain.lock().await;
                                    let Some(handle) = cg.last() else {
                                        return;
                                    };
                                    handle
                                        .channel_open_direct_tcpip(
                                            &th,
                                            target_port as u32,
                                            &peer.ip().to_string(),
                                            peer.port() as u32,
                                        )
                                        .await
                                };
                                if let Ok(ch) = ch_res {
                                    let mut remote = ch.into_stream();
                                    let _ = tokio::io::copy_bidirectional(&mut inbound, &mut remote).await;
                                }
                            });
                        }
                        _ = stop_rx.changed() => break,
                    }
                }
            });
            conn.forward_tasks.lock().await.push((stop_tx, task));
        }
    }
}
