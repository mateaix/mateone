use std::collections::HashMap;
use std::sync::Arc;

use mateone_ssh_core::{EphemeralSshTunnel, SshConnectionPool};
use tokio::sync::{Mutex as AsyncMutex, RwLock};

use crate::driver::DbDriver;
use crate::drivers::clickhouse::ClickHouseDriver;
use crate::drivers::elasticsearch::ElasticsearchDriver;
use crate::drivers::mongodb::MongoDriver;
use crate::drivers::mssql::MssqlDriver;
use crate::drivers::mysql::MysqlDriver;
use crate::drivers::postgres::PostgresDriver;
use crate::drivers::redis::RedisDriver;
use crate::drivers::sqlite::SqliteDriver;
use crate::error::DbError;
use crate::model::{
    DbConnectionAsset, DbConnectionStatus, DbConnectionTestResult, DbEngine, DbSslMode,
    DbWireFamily, UpsertDbConnectionRequest,
};
use crate::vault::DbConnectionStore;

struct ActiveDriverEntry {
    driver: Arc<dyn DbDriver>,
    _tunnel: Option<EphemeralSshTunnel>,
    updated_at_ms: i64,
}

pub struct DbConnectionManager {
    store: Arc<DbConnectionStore>,
    ssh_pool: Arc<SshConnectionPool>,
    active: RwLock<HashMap<String, ActiveDriverEntry>>,
    connecting: parking_lot::Mutex<HashMap<String, Arc<AsyncMutex<()>>>>,
}

impl DbConnectionManager {
    pub fn new(store: Arc<DbConnectionStore>, ssh_pool: Arc<SshConnectionPool>) -> Self {
        Self {
            store,
            ssh_pool,
            active: RwLock::new(HashMap::new()),
            connecting: parking_lot::Mutex::new(HashMap::new()),
        }
    }

    pub fn store(&self) -> &Arc<DbConnectionStore> {
        &self.store
    }

    pub async fn invalidate(&self, id: &str) {
        self.active.write().await.remove(id);
        self.connecting.lock().remove(id);
    }

    pub async fn get_or_connect(&self, id_or_name: &str) -> Result<(DbConnectionAsset, Arc<dyn DbDriver>), DbError> {
        let asset = self
            .store
            .get(id_or_name)
            .ok_or_else(|| DbError::NotFound(id_or_name.to_string()))?;

        // Fast path: live cached handle with matching updated_at_ms
        if let Some(entry) = self.active.read().await.get(&asset.id) {
            if entry.updated_at_ms == asset.updated_at_ms && entry.driver.is_alive() {
                return Ok((asset, Arc::clone(&entry.driver)));
            }
        }

        // Singleflight per-connection mutex prevents 50 concurrent cache-misses from dialing 50 tunnels/sockets.
        let gate = {
            let mut map = self.connecting.lock();
            Arc::clone(
                map.entry(asset.id.clone())
                    .or_insert_with(|| Arc::new(AsyncMutex::new(()))),
            )
        };
        let _guard = gate.lock().await;

        // Double-check after acquiring per-connection gate.
        {
            let mut active = self.active.write().await;
            if let Some(entry) = active.get(&asset.id) {
                if entry.updated_at_ms == asset.updated_at_ms && entry.driver.is_alive() {
                    return Ok((asset, Arc::clone(&entry.driver)));
                }
                active.remove(&asset.id);
            }
        }

        let password = self.store.get_password(&asset.id)?;
        let (driver, tunnel) = self
            .open_driver_ephemeral(
                asset.engine,
                &asset.host,
                asset.port,
                &asset.database,
                &asset.username,
                password.as_deref(),
                asset.file_path.as_deref(),
                asset.ssl_mode,
                asset.ssh_host_id.as_deref(),
                asset.timeout_secs,
                asset.read_only_lock,
            )
            .await?;

        self.active.write().await.insert(
            asset.id.clone(),
            ActiveDriverEntry {
                driver: Arc::clone(&driver),
                _tunnel: tunnel,
                updated_at_ms: asset.updated_at_ms,
            },
        );
        Ok((asset, driver))
    }

    #[allow(clippy::too_many_arguments)]
    async fn open_driver_ephemeral(
        &self,
        engine: DbEngine,
        host: &str,
        port: u16,
        database: &str,
        username: &str,
        password: Option<&str>,
        file_path: Option<&str>,
        ssl_mode: DbSslMode,
        ssh_host_id: Option<&str>,
        timeout_secs: u64,
        read_only_lock: bool,
    ) -> Result<(Arc<dyn DbDriver>, Option<EphemeralSshTunnel>), DbError> {
        let (target_host, target_port, tunnel) = if let Some(ssh_id) = ssh_host_id {
            if !ssh_id.trim().is_empty() && !engine.is_file_based() {
                let t = self
                    .ssh_pool
                    .open_ephemeral_local_forward(ssh_id, host, port)
                    .await
                    .map_err(|e| DbError::SshTunnelFailed(e.to_string()))?;
                let local_port = t.local_port();
                ("127.0.0.1".to_string(), local_port, Some(t))
            } else {
                (host.to_string(), port, None)
            }
        } else {
            (host.to_string(), port, None)
        };

        let driver: Arc<dyn DbDriver> = match engine.wire_family() {
            DbWireFamily::SqliteFile => {
                let path = file_path
                    .filter(|p| !p.trim().is_empty())
                    .map(ToString::to_string)
                    .ok_or_else(|| DbError::InvalidDsn("sqlite file_path is missing".into()))?;
                Arc::new(SqliteDriver::new(path, read_only_lock)?)
            }
            DbWireFamily::PostgresWire => Arc::new(
                PostgresDriver::connect(
                    &target_host,
                    target_port,
                    database,
                    username,
                    password,
                    ssl_mode,
                    timeout_secs,
                    read_only_lock,
                )
                .await?,
            ),
            DbWireFamily::MysqlWire => Arc::new(MysqlDriver::new(
                &target_host,
                target_port,
                database,
                username,
                password,
                ssl_mode,
                timeout_secs,
                read_only_lock,
            )?),
            DbWireFamily::ClickHouseHttp => Arc::new(ClickHouseDriver::new(
                &target_host,
                target_port,
                database,
                username,
                password,
                ssl_mode,
                timeout_secs,
            )?),
            DbWireFamily::RedisResp => Arc::new(
                RedisDriver::connect(
                    &target_host,
                    target_port,
                    database,
                    username,
                    password,
                    ssl_mode,
                    timeout_secs,
                )
                .await?,
            ),
            DbWireFamily::MssqlWire => Arc::new(
                MssqlDriver::connect(
                    &target_host,
                    target_port,
                    database,
                    username,
                    password,
                    ssl_mode,
                    timeout_secs,
                )
                .await?,
            ),
            DbWireFamily::MongoWire => Arc::new(
                MongoDriver::connect(
                    &target_host,
                    target_port,
                    database,
                    username,
                    password,
                    ssl_mode,
                )
                .await?,
            ),
            DbWireFamily::ElasticsearchHttp => Arc::new(ElasticsearchDriver::new(
                &target_host,
                target_port,
                database,
                username,
                password,
                ssl_mode,
                timeout_secs,
            )?),
            other => {
                return Err(DbError::UnsupportedEngine(format!(
                    "{} ({other:?}) does not have an active pure-Rust wire driver yet",
                    engine.display_name()
                )));
            }
        };

        Ok((driver, tunnel))
    }

    pub async fn test_draft(
        &self,
        req: &UpsertDbConnectionRequest,
    ) -> Result<DbConnectionTestResult, DbError> {
        if req.engine == DbEngine::Sqlite {
            if let Some(ref fp) = req.file_path {
                crate::drivers::sqlite::validate_sqlite_path(fp)?;
            } else {
                return Err(DbError::InvalidDsn("sqlite file_path is missing".into()));
            }
        }
        let port = if req.port == 0 && !req.engine.is_file_based() {
            req.engine.default_port()
        } else {
            req.port
        };
        let password = if req.clear_password {
            None
        } else if let Some(pw) = req.password.as_deref().filter(|s| !s.is_empty()) {
            Some(pw.to_string())
        } else if let Some(id) = req.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            self.store.get_password(id)?
        } else {
            None
        };
        let timeout_secs = req.timeout_secs.unwrap_or(15).clamp(1, 30);
        let read_only_lock = req.read_only_lock.unwrap_or(true);
        let host = req.host.trim();
        let database = req.database.trim();
        let username = req.username.trim();
        let file_path = req
            .file_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let ssh_host_id = req
            .ssh_host_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let (driver, _tunnel) = self
            .open_driver_ephemeral(
                req.engine,
                host,
                port,
                database,
                username,
                password.as_deref(),
                file_path,
                req.ssl_mode,
                ssh_host_id,
                timeout_secs,
                read_only_lock,
            )
            .await?;
        let latency_ms = driver.ping().await?;
        let fingerprint = driver.fingerprint().await.ok();
        Ok(DbConnectionTestResult {
            ok: true,
            latency_ms,
            detected_variant: fingerprint.as_ref().map(|fp| fp.variant.clone()),
            detected_version: fingerprint.as_ref().map(|fp| fp.server_version.clone()),
            fingerprint,
        })
    }

    pub async fn test_connection(&self, id: &str) -> Result<DbConnectionAsset, DbError> {
        self.invalidate(id).await;
        match self.get_or_connect(id).await {
            Ok((asset, driver)) => {
                match driver.ping().await {
                    Ok(latency_ms) => {
                        let fp = driver.fingerprint().await.ok();
                        self.store.update_status(
                            &asset.id,
                            DbConnectionStatus::Connected,
                            Some(latency_ms),
                            None,
                            fp,
                        );
                        self.store
                            .get(&asset.id)
                            .ok_or_else(|| DbError::NotFound(asset.id))
                    }
                    Err(err) => {
                        self.invalidate(&asset.id).await;
                        self.store.update_status(
                            &asset.id,
                            DbConnectionStatus::Error,
                            None,
                            Some(err.to_string()),
                            None,
                        );
                        Err(err)
                    }
                }
            }
            Err(err) => {
                self.store.update_status(
                    id,
                    DbConnectionStatus::Error,
                    None,
                    Some(err.to_string()),
                    None,
                );
                Err(err)
            }
        }
    }
}
