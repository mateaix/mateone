#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

pub mod client;
pub mod error;
pub mod jump;
pub mod local_fs;
pub mod local_keys;
pub mod model;
pub mod pool;
pub mod pty;
pub mod script;
pub mod sftp;
pub mod vault;

pub use client::{dial_chain, dial_chain_with_overrides, expand_tilde, DraftSshSecrets, MateOneSshHandler};
pub use error::SshError;
pub use jump::{resolve_dial_order, ReconnectPolicy};
pub use local_fs::{
    create_local_dir, list_local_dir, LocalFsEntry, LocalFsListing, LocalFsShortcut,
};
pub use local_keys::{
    default_ssh_dir, generate_local_ssh_key, generate_ssh_key_in_dir, list_local_ssh_keys,
    scan_ssh_keys_in_dir, LocalSshKeyInfo, LocalSshKeysSnapshot,
};
pub use model::{
    AuthMethod, HostConnectionStatus, HostKeyDecision, HostKeyRecord, PortForwardKind,
    PortForwardSpec, SshConfigSyncResult, SshHostAsset, SshTestResult, UpsertHostRequest,
};
pub use pool::{EphemeralSshTunnel, PooledConnection, SshConnectionPool};
pub use pty::{
    MicroBatcher, PtyInput, PtySessionManager, PtySessionMeta, PtyStreamBatch,
    DEFAULT_MICRO_BATCH_MS, MAX_BATCH_BYTES,
};
pub use script::{
    build_inline_script_exec_command, build_script_exec_command, posix_single_quote,
    push_and_exec_script, ScriptExecResult,
};
pub use sftp::{
    decode_remote_text, decode_remote_text_owned, sanitize_entry_name, sftp_download_to_local_dir,
    sftp_list_dir, sftp_mkdir, sftp_read_bytes, sftp_read_text, sftp_remove, sftp_rename,
    sftp_upload_local_file, sftp_write_bytes, sftp_write_text, sftp_write_text_with_mode,
    RemoteFileContent, RemoteFileEntry, SftpTransferProgress, SftpTransferResult,
    HARD_MAX_TRANSFER_BYTES, MAX_BINARY_TRANSFER_BYTES, MAX_INLINE_EDITOR_BYTES, SFTP_OP_TIMEOUT,
};
pub use vault::{
    compute_host_key_fingerprint, format_host_key_id, parse_openssh_config,
    parse_openssh_config_with_warnings, HostAssetStore, HostKeyStore,
};
