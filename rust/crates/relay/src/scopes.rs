use mateone_collections::{FxHashMap, RwLock};
use mateone_core::protocol::device_link::{
    ProviderShareScope, RelayErrorCode, ScopeEndpoint, SharedTaskScope,
};
use serde::{Deserialize, Serialize};

const ALLOWED_IPC_METHODS: &[&str] = &[
    "session.send",
    "session.list",
    "session.history",
    "files.tree",
    "files.read",
    "files.fuzzy",
    "git.context",
    "git.diff",
    "provider.invoke",
    "remote_desktop.signal",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedTaskBinding {
    pub shared_task_id: String,
    pub host_device_id: String,
    pub guest_devices: FxHashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderShareBinding {
    pub share_id: String,
    pub host_device_id: String,
    pub guest_devices: FxHashMap<String, String>,
    pub allowed_models: Vec<String>,
}

pub struct ScopeRoutingTable {
    shared_tasks: RwLock<FxHashMap<String, SharedTaskBinding>>,
    provider_shares: RwLock<FxHashMap<String, ProviderShareBinding>>,
}

impl Default for ScopeRoutingTable {
    fn default() -> Self {
        Self::new()
    }
}

impl ScopeRoutingTable {
    pub fn new() -> Self {
        Self {
            shared_tasks: RwLock::new(FxHashMap::default()),
            provider_shares: RwLock::new(FxHashMap::default()),
        }
    }

    pub fn upsert_shared_task(&self, binding: SharedTaskBinding) {
        self.shared_tasks
            .write()
            .insert(binding.shared_task_id.clone(), binding);
    }

    pub fn list_shared_tasks(&self) -> Vec<SharedTaskBinding> {
        self.shared_tasks.read().values().cloned().collect()
    }

    pub fn upsert_provider_share(&self, binding: ProviderShareBinding) {
        self.provider_shares
            .write()
            .insert(binding.share_id.clone(), binding);
    }

    pub fn list_provider_shares(&self) -> Vec<ProviderShareBinding> {
        self.provider_shares.read().values().cloned().collect()
    }

    pub fn validate_ipc_method(method: &str) -> Result<(), RelayErrorCode> {
        if ALLOWED_IPC_METHODS.contains(&method) {
            Ok(())
        } else {
            Err(RelayErrorCode::BadRequest)
        }
    }

    pub fn resolve_shared_task_target(
        &self,
        scope: &SharedTaskScope,
        sender_device_id: &str,
    ) -> Result<String, RelayErrorCode> {
        let guard = self.shared_tasks.read();
        let binding = guard
            .get(&scope.shared_task_id)
            .ok_or(RelayErrorCode::BadRequest)?;
        match &scope.target {
            ScopeEndpoint::Host => {
                // Verify sender is either the host or an authorized guest
                let authorized = sender_device_id == binding.host_device_id
                    || binding.guest_devices.values().any(|d| d == sender_device_id);
                if !authorized {
                    return Err(RelayErrorCode::BadRequest);
                }
                Ok(binding.host_device_id.clone())
            }
            ScopeEndpoint::Guest { member_id } => {
                if sender_device_id != binding.host_device_id {
                    return Err(RelayErrorCode::BadRequest);
                }
                binding
                    .guest_devices
                    .get(member_id)
                    .cloned()
                    .ok_or(RelayErrorCode::DeviceOffline)
            }
        }
    }

    pub fn resolve_provider_share_target(
        &self,
        scope: &ProviderShareScope,
        sender_device_id: &str,
        requested_model: Option<&str>,
    ) -> Result<String, RelayErrorCode> {
        let guard = self.provider_shares.read();
        let binding = guard
            .get(&scope.share_id)
            .ok_or(RelayErrorCode::BadRequest)?;
        if let Some(model) = requested_model {
            if !binding.allowed_models.is_empty()
                && !binding.allowed_models.iter().any(|m| m == model)
            {
                return Err(RelayErrorCode::RemoteDisabled);
            }
        }
        match &scope.target {
            ScopeEndpoint::Host => {
                if !binding.guest_devices.values().any(|d| d == sender_device_id)
                    && sender_device_id != binding.host_device_id
                {
                    return Err(RelayErrorCode::BadRequest);
                }
                Ok(binding.host_device_id.clone())
            }
            ScopeEndpoint::Guest { member_id } => {
                if sender_device_id != binding.host_device_id {
                    return Err(RelayErrorCode::BadRequest);
                }
                binding
                    .guest_devices
                    .get(member_id)
                    .cloned()
                    .ok_or(RelayErrorCode::DeviceOffline)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_shared_task_and_provider_share_scopes_with_allowlist() {
        let table = ScopeRoutingTable::new();
        let mut guests = FxHashMap::default();
        guests.insert("mem_alice".into(), "dev_alice".into());
        table.upsert_shared_task(SharedTaskBinding {
            shared_task_id: "task_1".into(),
            host_device_id: "dev_host".into(),
            guest_devices: guests.clone(),
        });
        table.upsert_provider_share(ProviderShareBinding {
            share_id: "ps_1".into(),
            host_device_id: "dev_host".into(),
            guest_devices: guests,
            allowed_models: vec!["claude-sonnet-4-6".into()],
        });

        let to_guest = table
            .resolve_shared_task_target(
                &SharedTaskScope {
                    shared_task_id: "task_1".into(),
                    target: ScopeEndpoint::Guest {
                        member_id: "mem_alice".into(),
                    },
                    source: Some(ScopeEndpoint::Host),
                },
                "dev_host",
            )
            .unwrap();
        assert_eq!(to_guest, "dev_alice");

        let to_host = table
            .resolve_shared_task_target(
                &SharedTaskScope {
                    shared_task_id: "task_1".into(),
                    target: ScopeEndpoint::Host,
                    source: Some(ScopeEndpoint::Guest {
                        member_id: "mem_alice".into(),
                    }),
                },
                "dev_alice",
            )
            .unwrap();
        assert_eq!(to_host, "dev_host");

        // Unauthorized guest blocked
        assert_eq!(
            table.resolve_shared_task_target(
                &SharedTaskScope {
                    shared_task_id: "task_1".into(),
                    target: ScopeEndpoint::Host,
                    source: None,
                },
                "dev_intruder",
            ),
            Err(RelayErrorCode::BadRequest)
        );

        // Provider share rejects disallowed model
        assert_eq!(
            table.resolve_provider_share_target(
                &ProviderShareScope {
                    share_id: "ps_1".into(),
                    target: ScopeEndpoint::Host,
                    source: None,
                },
                "dev_alice",
                Some("gpt-5"),
            ),
            Err(RelayErrorCode::RemoteDisabled)
        );

        // IPC tunnel allowlist
        assert!(ScopeRoutingTable::validate_ipc_method("session.send").is_ok());
        assert_eq!(
            ScopeRoutingTable::validate_ipc_method("shell.exec_raw"),
            Err(RelayErrorCode::BadRequest)
        );
    }
}
