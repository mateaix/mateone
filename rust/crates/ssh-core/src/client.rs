use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use russh::client::{self, AuthResult, Config, Handle, Handler};
use russh::keys::{
    decode_secret_key, load_secret_key, PrivateKeyWithHashAlg, PublicKeyOrCertificate,
};
use russh::MethodSet;
use tokio::net::TcpStream;

use crate::error::SshError;
use crate::model::{AuthMethod, HostKeyDecision, SshHostAsset};
use crate::vault::{compute_host_key_fingerprint, HostAssetStore, HostKeyStore};

/// Optional in-memory credential overrides for testing an unsaved draft host
/// without writing secrets to the vault.
#[derive(Debug, Clone, Default)]
pub struct DraftSshSecrets {
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub passphrase: Option<String>,
}

pub struct MateOneSshHandler {
    hostname: String,
    port: u16,
    strict_host_key: bool,
    host_keys: Arc<HostKeyStore>,
}

impl MateOneSshHandler {
    pub fn new(
        hostname: String,
        port: u16,
        strict_host_key: bool,
        host_keys: Arc<HostKeyStore>,
    ) -> Self {
        Self {
            hostname,
            port,
            strict_host_key,
            host_keys,
        }
    }
}

impl Handler for MateOneSshHandler {
    type Error = SshError;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let pk = server_public_key.public_key();
        let alg = pk.algorithm().to_string();
        let key_bytes = pk.to_bytes().map_err(|e| SshError::ConnectionFailed(e.to_string()))?;
        let fp = compute_host_key_fingerprint(&key_bytes);
        match self
            .host_keys
            .verify_or_trust(&self.hostname, self.port, &alg, &fp, self.strict_host_key)?
        {
            HostKeyDecision::TrustedNew | HostKeyDecision::TrustedExisting => Ok(true),
            HostKeyDecision::Mismatch { expected, received } => Err(SshError::HostKeyMismatch {
                host: format!("{}:{}", self.hostname, self.port),
                expected,
                received,
            }),
        }
    }
}

impl From<russh::Error> for SshError {
    fn from(value: russh::Error) -> Self {
        SshError::ConnectionFailed(value.to_string())
    }
}

pub fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            return Path::new(&home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn build_russh_config(host: &SshHostAsset) -> Arc<Config> {
    let keepalive = if host.keepalive_secs > 0 {
        Some(Duration::from_secs(host.keepalive_secs.clamp(5, 300)))
    } else {
        None
    };
    let mut cfg = Config::default();
    cfg.keepalive_interval = keepalive;
    cfg.keepalive_max = 3;
    Arc::new(cfg)
}

fn format_remaining_methods(methods: &MethodSet) -> String {
    let items: Vec<&'static str> = methods.iter().map(<&'static str>::from).collect();
    if items.is_empty() {
        "none".to_string()
    } else {
        items.join(", ")
    }
}

async fn try_keyboard_interactive(
    handle: &mut Handle<MateOneSshHandler>,
    username: &str,
    password: Option<&str>,
) -> Result<Result<(), Option<String>>, SshError> {
    let mut resp = handle
        .authenticate_keyboard_interactive_start(username, None)
        .await
        .map_err(|e| SshError::AuthFailed(e.to_string()))?;
    for _ in 0..6 {
        match resp {
            client::KeyboardInteractiveAuthResponse::Success => return Ok(Ok(())),
            client::KeyboardInteractiveAuthResponse::Failure {
                remaining_methods, ..
            } => {
                return Ok(Err(Some(format_remaining_methods(&remaining_methods))));
            }
            client::KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                let answers: Vec<String> = prompts
                    .iter()
                    .map(|_| password.unwrap_or_default().to_string())
                    .collect();
                resp = handle
                    .authenticate_keyboard_interactive_respond(answers)
                    .await
                    .map_err(|e| SshError::AuthFailed(e.to_string()))?;
            }
        }
    }
    Err(SshError::AuthFailed(
        "keyboard-interactive exceeded max rounds".to_string(),
    ))
}

async fn try_authenticate_key(
    handle: &mut Handle<MateOneSshHandler>,
    username: &str,
    key: Arc<russh::keys::PrivateKey>,
    rsa_hash: Option<russh::keys::HashAlg>,
) -> Result<Result<(), String>, SshError> {
    let is_rsa = matches!(key.algorithm(), russh::keys::Algorithm::Rsa { .. });
    let candidates: Vec<Option<russh::keys::HashAlg>> = if is_rsa {
        match rsa_hash {
            Some(alg) => vec![Some(alg)],
            None => vec![Some(russh::keys::HashAlg::Sha256), None],
        }
    } else {
        vec![None]
    };

    let mut last_methods = "unknown".to_string();
    for alg in candidates {
        let res = handle
            .authenticate_publickey(
                username,
                PrivateKeyWithHashAlg::new(Arc::clone(&key), alg),
            )
            .await
            .map_err(|e| SshError::AuthFailed(e.to_string()))?;
        match res {
            AuthResult::Success => return Ok(Ok(())),
            AuthResult::Failure {
                remaining_methods, ..
            } => {
                last_methods = format_remaining_methods(&remaining_methods);
            }
        }
    }
    Ok(Err(last_methods))
}

#[cfg(unix)]
async fn try_ssh_agent(
    handle: &mut Handle<MateOneSshHandler>,
    username: &str,
    preferred_pub_bytes: Option<&[u8]>,
    rsa_hash: Option<russh::keys::HashAlg>,
    diagnostics: &mut Vec<String>,
) -> Result<Option<String>, SshError> {
    let mut agent = match russh::keys::agent::client::AgentClient::connect_env().await {
        Ok(a) => a,
        Err(e) => {
            diagnostics.push(format!("ssh-agent unavailable: {e}"));
            return Ok(None);
        }
    };
    let identities = match agent.request_identities().await {
        Ok(ids) => ids,
        Err(e) => {
            diagnostics.push(format!("ssh-agent identities failed: {e}"));
            return Ok(None);
        }
    };
    if identities.is_empty() {
        diagnostics.push("ssh-agent has no loaded keys".to_string());
        return Ok(None);
    }

    let mut keys: Vec<russh::keys::PublicKey> = identities
        .into_iter()
        .filter_map(|ident| match ident {
            russh::keys::agent::AgentIdentity::PublicKey { key, .. } => Some(key),
            _ => None,
        })
        .collect();
    if let Some(pref) = preferred_pub_bytes {
        keys.sort_by_key(|k| if k.to_bytes().ok().as_deref() == Some(pref) { 0 } else { 1 });
    }

    let mut last_methods: Option<String> = None;
    let mut tried = 0usize;
    for key in keys {
        tried += 1;
        let hash_alg = if matches!(key.algorithm(), russh::keys::Algorithm::Rsa { .. }) {
            rsa_hash
        } else {
            None
        };
        match handle
            .authenticate_publickey_with(username, key, hash_alg, &mut agent)
            .await
        {
            Ok(AuthResult::Success) => return Ok(Some(String::new())),
            Ok(AuthResult::Failure {
                remaining_methods, ..
            }) => {
                last_methods = Some(format_remaining_methods(&remaining_methods));
            }
            Err(e) => {
                diagnostics.push(format!("ssh-agent sign error: {e}"));
            }
        }
    }
    diagnostics.push(format!("tried {tried} ssh-agent key(s)"));
    Ok(last_methods)
}

async fn authenticate_handle(
    handle: &mut Handle<MateOneSshHandler>,
    host: &SshHostAsset,
    assets: &HostAssetStore,
    override_secrets: Option<&DraftSshSecrets>,
) -> Result<(), SshError> {
    let resolved_password = match override_secrets.and_then(|s| s.password.as_deref()) {
        Some(p) if !p.is_empty() => Some(p.to_string()),
        _ => assets.get_password(&host.id)?.map(|z| z.to_string()),
    };
    let resolved_private_key = match override_secrets.and_then(|s| s.private_key.as_deref()) {
        Some(k) if !k.is_empty() => Some(k.to_string()),
        _ => assets.get_private_key(&host.id)?.map(|z| z.to_string()),
    };
    let resolved_passphrase = match override_secrets.and_then(|s| s.passphrase.as_deref()) {
        Some(pp) if !pp.is_empty() => Some(pp.to_string()),
        _ => assets.get_passphrase(&host.id)?.map(|z| z.to_string()),
    };

    match host.auth_method {
        AuthMethod::Password => {
            let pw = resolved_password.as_deref().ok_or_else(|| {
                SshError::AuthFailed(format!("no password stored for {}", host.name))
            })?;
            let res = handle
                .authenticate_password(&host.username, pw)
                .await
                .map_err(|e| SshError::AuthFailed(e.to_string()))?;
            match res {
                AuthResult::Success => Ok(()),
                AuthResult::Failure {
                    remaining_methods, ..
                } => {
                    let methods_str = format_remaining_methods(&remaining_methods);
                    if remaining_methods.contains(&russh::MethodKind::KeyboardInteractive) {
                        if let Ok(Ok(())) =
                            try_keyboard_interactive(handle, &host.username, Some(pw)).await
                        {
                            return Ok(());
                        }
                    }
                    Err(SshError::AuthFailed(format!(
                        "password rejected by {} (server accepts: {methods_str})",
                        host.hostname
                    )))
                }
            }
        }
        AuthMethod::PrivateKey | AuthMethod::Agent => {
            let pass_ref = resolved_passphrase.as_deref();
            let rsa_hash = handle
                .best_supported_rsa_hash()
                .await
                .ok()
                .flatten()
                .flatten();
            let mut diagnostics: Vec<String> = Vec::new();
            let mut server_methods: Option<String> = None;
            let mut attempted_any_key = false;

            // Load explicit inline key or identity_file if configured.
            let mut explicit_key_failed = false;
            let mut preferred_pub_bytes: Option<Vec<u8>> = None;

            if let Some(ref inline_pem) = resolved_private_key {
                match decode_secret_key(inline_pem.as_str(), pass_ref) {
                    Ok(key) => {
                        attempted_any_key = true;
                        match try_authenticate_key(handle, &host.username, Arc::new(key), rsa_hash)
                            .await?
                        {
                            Ok(()) => return Ok(()),
                            Err(methods) => {
                                server_methods = Some(methods);
                                diagnostics.push("inline private key rejected".to_string());
                            }
                        }
                    }
                    Err(e) => {
                        return Err(SshError::AuthFailed(format!("invalid inline key: {e}")));
                    }
                }
            } else if let Some(ref id_path) = host.identity_file {
                let resolved = expand_tilde(id_path);
                let pub_path = PathBuf::from(format!("{}.pub", resolved.display()));
                if pub_path.exists() {
                    if let Ok(pub_txt) = std::fs::read_to_string(&pub_path) {
                        if let Ok(pk) = russh::keys::PublicKey::from_openssh(pub_txt.trim()) {
                            preferred_pub_bytes = pk.to_bytes().ok();
                        }
                    }
                }
                if resolved.exists() {
                    match load_secret_key(&resolved, pass_ref) {
                        Ok(key) => {
                            attempted_any_key = true;
                            match try_authenticate_key(
                                handle,
                                &host.username,
                                Arc::new(key),
                                rsa_hash,
                            )
                            .await?
                            {
                                Ok(()) => return Ok(()),
                                Err(methods) => {
                                    server_methods = Some(methods);
                                    diagnostics.push(format!("key {} rejected", resolved.display()));
                                }
                            }
                        }
                        Err(e) => {
                            explicit_key_failed = true;
                            let err_s = e.to_string();
                            let lower = err_s.to_ascii_lowercase();
                            if lower.contains("encrypted") || lower.contains("passphrase") || lower.contains("decrypt") {
                                diagnostics.push(format!(
                                    "key {} requires passphrase",
                                    resolved.display()
                                ));
                            } else {
                                diagnostics.push(format!(
                                    "cannot load key {}: {err_s}",
                                    resolved.display()
                                ));
                            }
                        }
                    }
                } else {
                    explicit_key_failed = true;
                    diagnostics.push(format!("identity file not found: {}", resolved.display()));
                }
            }

            // On Unix, try ssh-agent for Agent hosts, or as fallback when PrivateKey file is
            // encrypted/missing/unset (e.g. macOS Keychain-backed agent keys).
            #[cfg(unix)]
            let should_try_agent = (host.auth_method == AuthMethod::Agent
                && resolved_private_key.is_none())
                || (host.auth_method == AuthMethod::PrivateKey
                    && resolved_private_key.is_none()
                    && (host.identity_file.is_none() || explicit_key_failed));
            #[cfg(unix)]
            if should_try_agent {
                if let Some(res_methods) = try_ssh_agent(
                    handle,
                    &host.username,
                    preferred_pub_bytes.as_deref(),
                    rsa_hash,
                    &mut diagnostics,
                )
                .await?
                {
                    if res_methods.is_empty() {
                        return Ok(());
                    }
                    attempted_any_key = true;
                    server_methods = Some(res_methods);
                }
            }

            // If no explicit key/inline PEM succeeded, probe ALL default OpenSSH keys.
            if resolved_private_key.is_none() && host.identity_file.is_none() {
                for name in ["~/.ssh/id_ed25519", "~/.ssh/id_ecdsa", "~/.ssh/id_rsa"] {
                    let p = expand_tilde(name);
                    if !p.exists() {
                        continue;
                    }
                    match load_secret_key(&p, pass_ref) {
                        Ok(key) => {
                            attempted_any_key = true;
                            match try_authenticate_key(
                                handle,
                                &host.username,
                                Arc::new(key),
                                rsa_hash,
                            )
                            .await?
                            {
                                Ok(()) => return Ok(()),
                                Err(methods) => {
                                    server_methods = Some(methods);
                                    diagnostics.push(format!("key {name} rejected"));
                                }
                            }
                        }
                        Err(e) => {
                            let err_s = e.to_string();
                            let lower = err_s.to_ascii_lowercase();
                            if lower.contains("encrypted") || lower.contains("passphrase") || lower.contains("decrypt") {
                                diagnostics.push(format!("{name} requires passphrase"));
                            } else {
                                diagnostics.push(format!("{name} unreadable: {err_s}"));
                            }
                        }
                    }
                }
            }

            let detail = if diagnostics.is_empty() {
                String::new()
            } else {
                diagnostics.join("; ")
            };
            let methods_note = server_methods
                .as_deref()
                .map(|m| format!("; server accepts: {m}"))
                .unwrap_or_default();
            if attempted_any_key {
                Err(SshError::AuthFailed(format!(
                    "public key rejected by {} ({detail}{methods_note})",
                    host.hostname
                )))
            } else if !detail.is_empty() {
                Err(SshError::AuthFailed(format!(
                    "no usable private key found for {} ({detail})",
                    host.name
                )))
            } else {
                Err(SshError::AuthFailed(format!(
                    "no usable private key found for {}",
                    host.name
                )))
            }
        }
        AuthMethod::KeyboardInteractive => {
            match try_keyboard_interactive(handle, &host.username, resolved_password.as_deref())
                .await?
            {
                Ok(()) => Ok(()),
                Err(Some(methods_str)) => Err(SshError::AuthFailed(format!(
                    "keyboard-interactive rejected by {} (server accepts: {methods_str})",
                    host.hostname
                ))),
                Err(None) => Err(SshError::AuthFailed(format!(
                    "keyboard-interactive rejected by {}",
                    host.hostname
                ))),
            }
        }
    }
}

/// Dials a target host through zero or more bastion jump hosts using `direct-tcpip` streams.
/// Returns the full chain of handles (outermost first, target last) so dropping the parent
/// jump handles won't abruptly sever the tunneled target connection.
pub async fn dial_chain(
    dial_order: &[SshHostAsset],
    assets: &HostAssetStore,
    host_keys: &Arc<HostKeyStore>,
) -> Result<Vec<Handle<MateOneSshHandler>>, SshError> {
    dial_chain_with_overrides(dial_order, assets, host_keys, None).await
}

pub async fn dial_chain_with_overrides(
    dial_order: &[SshHostAsset],
    assets: &HostAssetStore,
    host_keys: &Arc<HostKeyStore>,
    target_overrides: Option<&DraftSshSecrets>,
) -> Result<Vec<Handle<MateOneSshHandler>>, SshError> {
    if dial_order.is_empty() {
        return Err(SshError::InvalidConfig("empty dial chain".to_string()));
    }
    let mut handles: Vec<Handle<MateOneSshHandler>> = Vec::with_capacity(dial_order.len());
    let last_idx = dial_order.len() - 1;

    for (idx, host) in dial_order.iter().enumerate() {
        let config = build_russh_config(host);
        let timeout = Duration::from_secs(host.connect_timeout_secs.clamp(3, 120));
        let handler = MateOneSshHandler::new(
            host.hostname.clone(),
            host.port,
            host.strict_host_key,
            Arc::clone(host_keys),
        );
        let addr = format!("{}:{}", host.hostname, host.port);

        let mut handle = if idx == 0 {
            let tcp = tokio::time::timeout(timeout, TcpStream::connect(&addr))
                .await
                .map_err(|_| SshError::Timeout(timeout.as_secs()))?
                .map_err(|e| SshError::ConnectionFailed(format!("tcp connect {addr}: {e}")))?;
            let _ = tcp.set_nodelay(true);
            tokio::time::timeout(timeout, client::connect_stream(config, tcp, handler))
                .await
                .map_err(|_| SshError::Timeout(timeout.as_secs()))?
                .map_err(|e| {
                    SshError::ConnectionFailed(format!(
                        "SSH handshake/banner failed on {addr}: {e} (check port/firewall/sshd)"
                    ))
                })?
        } else {
            let parent = handles.last().ok_or_else(|| {
                SshError::ConnectionFailed("missing parent jump handle".to_string())
            })?;
            let tunnel = tokio::time::timeout(
                timeout,
                parent.channel_open_direct_tcpip(&host.hostname, host.port as u32, "127.0.0.1", 0),
            )
            .await
            .map_err(|_| SshError::Timeout(timeout.as_secs()))??;
            let stream = tunnel.into_stream();
            tokio::time::timeout(timeout, client::connect_stream(config, stream, handler))
                .await
                .map_err(|_| SshError::Timeout(timeout.as_secs()))?
                .map_err(|e| {
                    SshError::ConnectionFailed(format!(
                        "SSH handshake/banner failed on {addr}: {e} (check port/firewall/sshd)"
                    ))
                })?
        };

        let overrides = if idx == last_idx { target_overrides } else { None };
        authenticate_handle(&mut handle, host, assets, overrides).await?;
        handles.push(handle);
    }

    Ok(handles)
}
