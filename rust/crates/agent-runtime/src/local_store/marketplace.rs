use chrono::Utc;
use serde::Deserialize;
use uuid::Uuid;

use super::types::{
    LocalMcpServerRecord, LocalPluginRecord, LocalSkillRecord, UpsertLocalMcpServerReq,
    UpsertLocalPluginReq, UpsertLocalSkillReq,
};
use super::LocalWorkspaceStore;

const MARKETPLACE_CATALOG_JSON: &str =
    include_str!("../../catalog/opensource_marketplace.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCatalog {
    #[serde(default)]
    plugins: Vec<RawCatalogPlugin>,
    #[serde(default)]
    skills: Vec<RawCatalogSkill>,
    #[serde(default)]
    mcp_templates: Vec<RawCatalogMcp>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCatalogPlugin {
    plugin_id: String,
    name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    schema_version: i32,
    #[serde(default)]
    default_seed: bool,
    #[serde(default)]
    manifest_json: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCatalogSkill {
    slug: String,
    name: String,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    author: String,
    #[serde(default)]
    default_seed: bool,
    #[serde(default)]
    content_markdown: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCatalogMcp {
    name: String,
    #[serde(default)]
    transport: String,
    #[serde(default)]
    endpoint_or_command: String,
    #[serde(default)]
    default_seed: bool,
}

pub fn open_source_catalog_json() -> serde_json::Value {
    serde_json::from_str(MARKETPLACE_CATALOG_JSON).unwrap_or_else(|_| {
        serde_json::json!({ "plugins": [], "skills": [], "mcpTemplates": [] })
    })
}

impl LocalWorkspaceStore {
    pub fn ensure_marketplace_seeded(&self) -> Result<(), String> {
        let Ok(catalog) = serde_json::from_str::<RawCatalog>(MARKETPLACE_CATALOG_JSON) else {
            return Ok(());
        };

        {
            let guard = self.data.read();
            if guard.marketplace_seeded {
                let needs_plugin_backfill = catalog.plugins.iter().any(|p| {
                    p.default_seed
                        && !guard.seeded_builtin_plugin_ids.contains(&p.plugin_id)
                        && !guard.plugins.iter().any(|x| x.plugin_id == p.plugin_id)
                });
                let needs_tracking = guard.plugins.iter().any(|p| {
                    !guard.seeded_builtin_plugin_ids.contains(&p.plugin_id)
                        && catalog
                            .plugins
                            .iter()
                            .any(|c| c.default_seed && c.plugin_id == p.plugin_id)
                });
                if !needs_plugin_backfill && !needs_tracking {
                    return Ok(());
                }
            }
        }

        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let already_seeded = guard.marketplace_seeded;
        let mut changed = false;

        for p in catalog.plugins {
            if !p.default_seed {
                continue;
            }
            if guard.plugins.iter().any(|x| x.plugin_id == p.plugin_id) {
                if !guard.seeded_builtin_plugin_ids.contains(&p.plugin_id) {
                    guard.seeded_builtin_plugin_ids.push(p.plugin_id);
                    changed = true;
                }
                continue;
            }
            if already_seeded && guard.seeded_builtin_plugin_ids.contains(&p.plugin_id) {
                continue;
            }
            let pid = p.plugin_id;
            guard.plugins.push(LocalPluginRecord {
                id: format!("lplg_{}", Uuid::new_v4().simple()),
                plugin_id: pid.clone(),
                name: p.name,
                version: if p.version.is_empty() {
                    "1.0.0".into()
                } else {
                    p.version
                },
                schema_version: if p.schema_version == 0 {
                    3
                } else {
                    p.schema_version
                },
                manifest_json: p.manifest_json,
                enabled: true,
                created_at: now,
            });
            if !guard.seeded_builtin_plugin_ids.contains(&pid) {
                guard.seeded_builtin_plugin_ids.push(pid);
            }
            changed = true;
        }

        if !already_seeded {

        for s in catalog.skills {
            if !s.default_seed {
                continue;
            }
            if !guard.skills.iter().any(|x| x.slug == s.slug) {
                let tags_json = serde_json::to_string(&s.tags).unwrap_or_else(|_| "[]".into());
                guard.skills.push(LocalSkillRecord {
                    id: format!("lskl_{}", Uuid::new_v4().simple()),
                    slug: s.slug,
                    name: s.name,
                    summary: s.summary,
                    content_markdown: s.content_markdown,
                    tags_json: Some(tags_json),
                    author: if s.author.is_empty() {
                        "mateone-opensource".into()
                    } else {
                        s.author
                    },
                    downloads: 1,
                    created_at: now,
                });
            }
        }

        for m in catalog.mcp_templates {
            if !m.default_seed {
                continue;
            }
            if !guard
                .mcp_servers
                .iter()
                .any(|x| x.name.eq_ignore_ascii_case(&m.name))
            {
                guard.mcp_servers.push(LocalMcpServerRecord {
                    id: format!("lmcp_{}", Uuid::new_v4().simple()),
                    name: m.name,
                    transport: if m.transport.is_empty() {
                        "stdio".into()
                    } else {
                        m.transport
                    },
                    endpoint_or_command: m.endpoint_or_command,
                    has_env_secret: false,
                    env_json_secret: None,
                    enabled: true,
                    created_at: now,
                });
            }
        }

            guard.marketplace_seeded = true;
            changed = true;
        }
        if changed {
            self.persist_locked(&guard)?;
        }
        Ok(())
    }

    pub fn list_plugins(&self) -> Vec<LocalPluginRecord> {
        let _ = self.ensure_marketplace_seeded();
        self.data.read().plugins.clone()
    }

    pub fn install_plugin(&self, req: UpsertLocalPluginReq) -> Result<LocalPluginRecord, String> {
        let _ = self.ensure_marketplace_seeded();
        let pid = req.plugin_id.trim().to_string();
        let name = req.name.trim().to_string();
        if pid.is_empty() || name.is_empty() {
            return Err("pluginId and name are required".into());
        }
        let version = req
            .version
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1.0.0")
            .to_string();
        let schema_version = req.schema_version.unwrap_or(3);
        let manifest_json = req
            .manifest_json
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                serde_json::json!({
                    "id": pid,
                    "schemaVersion": schema_version,
                    "name": name,
                    "version": version
                })
                .to_string()
            });
        let enabled = req.enabled.unwrap_or(true);
        let now = Utc::now().timestamp_millis();

        let mut guard = self.data.write();
        if let Some(existing) = guard.plugins.iter_mut().find(|p| p.plugin_id == pid) {
            existing.name = name;
            existing.version = version;
            existing.schema_version = schema_version;
            existing.manifest_json = manifest_json;
            existing.enabled = enabled;
            let out = existing.clone();
            self.persist_locked(&guard)?;
            return Ok(out);
        }

        let created = LocalPluginRecord {
            id: format!("lplg_{}", Uuid::new_v4().simple()),
            plugin_id: pid,
            name,
            version,
            schema_version,
            manifest_json,
            enabled,
            created_at: now,
        };
        guard.plugins.insert(0, created.clone());
        self.persist_locked(&guard)?;
        Ok(created)
    }

    pub fn toggle_plugin(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<Option<LocalPluginRecord>, String> {
        let _ = self.ensure_marketplace_seeded();
        let mut guard = self.data.write();
        let Some(p) = guard
            .plugins
            .iter_mut()
            .find(|p| p.id == id || p.plugin_id == id)
        else {
            return Ok(None);
        };
        p.enabled = enabled;
        let out = p.clone();
        self.persist_locked(&guard)?;
        Ok(Some(out))
    }

    pub fn uninstall_plugin(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let removed_ids: Vec<String> = guard
            .plugins
            .iter()
            .filter(|p| p.id == id || p.plugin_id == id)
            .map(|p| p.plugin_id.clone())
            .collect();
        let prev = guard.plugins.len();
        guard.plugins.retain(|p| p.id != id && p.plugin_id != id);
        let removed = guard.plugins.len() != prev;
        if removed {
            for pid in removed_ids {
                if !guard.seeded_builtin_plugin_ids.contains(&pid) {
                    guard.seeded_builtin_plugin_ids.push(pid);
                }
            }
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn list_skills(&self, query: Option<&str>) -> Vec<LocalSkillRecord> {
        let _ = self.ensure_marketplace_seeded();
        let q = query.map(str::trim).unwrap_or("").to_ascii_lowercase();
        let guard = self.data.read();
        if q.is_empty() {
            return guard.skills.clone();
        }
        guard
            .skills
            .iter()
            .filter(|s| {
                s.slug.to_ascii_lowercase().contains(&q)
                    || s.name.to_ascii_lowercase().contains(&q)
                    || s.summary.to_ascii_lowercase().contains(&q)
            })
            .cloned()
            .collect()
    }

    pub fn get_skill_by_slug(&self, slug: &str) -> Option<LocalSkillRecord> {
        let _ = self.ensure_marketplace_seeded();
        let target = slug.trim();
        self.data
            .read()
            .skills
            .iter()
            .find(|s| s.slug == target || s.id == target)
            .cloned()
    }

    pub fn publish_skill(&self, req: UpsertLocalSkillReq) -> Result<LocalSkillRecord, String> {
        let _ = self.ensure_marketplace_seeded();
        let slug = req.slug.trim().to_string();
        let name = req.name.trim().to_string();
        if slug.is_empty() || name.is_empty() {
            return Err("slug and name are required".into());
        }
        let summary = req.summary.unwrap_or_default();
        let content_markdown = req.content_markdown.unwrap_or_default();
        let author = req
            .author
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("local-user")
            .to_string();
        let now = Utc::now().timestamp_millis();

        let mut guard = self.data.write();
        if let Some(existing) = guard.skills.iter_mut().find(|s| s.slug == slug) {
            existing.name = name;
            existing.summary = summary;
            existing.content_markdown = content_markdown;
            if req.tags_json.is_some() {
                existing.tags_json = req.tags_json;
            }
            existing.author = author;
            let out = existing.clone();
            self.persist_locked(&guard)?;
            return Ok(out);
        }

        let created = LocalSkillRecord {
            id: format!("lskl_{}", Uuid::new_v4().simple()),
            slug,
            name,
            summary,
            content_markdown,
            tags_json: req.tags_json,
            author,
            downloads: 1,
            created_at: now,
        };
        guard.skills.insert(0, created.clone());
        self.persist_locked(&guard)?;
        Ok(created)
    }

    pub fn install_skill(&self, id: &str) -> Result<Option<LocalSkillRecord>, String> {
        let _ = self.ensure_marketplace_seeded();
        let mut guard = self.data.write();
        let Some(s) = guard
            .skills
            .iter_mut()
            .find(|s| s.id == id || s.slug == id)
        else {
            return Ok(None);
        };
        s.downloads += 1;
        let out = s.clone();
        self.persist_locked(&guard)?;
        Ok(Some(out))
    }

    pub fn delete_skill(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.skills.len();
        guard.skills.retain(|s| s.id != id && s.slug != id);
        let removed = guard.skills.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn list_mcp_servers(&self) -> Vec<LocalMcpServerRecord> {
        let _ = self.ensure_marketplace_seeded();
        self.data.read().mcp_servers.clone()
    }

    pub fn register_mcp_server(
        &self,
        req: UpsertLocalMcpServerReq,
    ) -> Result<LocalMcpServerRecord, String> {
        let _ = self.ensure_marketplace_seeded();
        let name = req.name.trim().to_string();
        let endpoint = req.endpoint_or_command.trim().to_string();
        if name.is_empty() || endpoint.is_empty() {
            return Err("name and endpointOrCommand are required".into());
        }
        let transport = req
            .transport
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("stdio")
            .to_string();
        let env_secret = req.env_json.filter(|s| !s.trim().is_empty());
        let has_env = env_secret.is_some();
        let enabled = req.enabled.unwrap_or(true);
        let now = Utc::now().timestamp_millis();

        let mut guard = self.data.write();
        if let Some(existing) = guard
            .mcp_servers
            .iter_mut()
            .find(|m| m.name.eq_ignore_ascii_case(&name))
        {
            existing.transport = transport;
            existing.endpoint_or_command = endpoint;
            if has_env {
                existing.has_env_secret = true;
                existing.env_json_secret = env_secret;
            }
            existing.enabled = enabled;
            let out = existing.clone();
            self.persist_locked(&guard)?;
            return Ok(out);
        }

        let created = LocalMcpServerRecord {
            id: format!("lmcp_{}", Uuid::new_v4().simple()),
            name,
            transport,
            endpoint_or_command: endpoint,
            has_env_secret: has_env,
            env_json_secret: env_secret,
            enabled,
            created_at: now,
        };
        guard.mcp_servers.insert(0, created.clone());
        self.persist_locked(&guard)?;
        Ok(created)
    }

    pub fn toggle_mcp_server(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<Option<LocalMcpServerRecord>, String> {
        let _ = self.ensure_marketplace_seeded();
        let mut guard = self.data.write();
        let Some(m) = guard.mcp_servers.iter_mut().find(|m| m.id == id) else {
            return Ok(None);
        };
        m.enabled = enabled;
        let out = m.clone();
        self.persist_locked(&guard)?;
        Ok(Some(out))
    }

    pub fn delete_mcp_server(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.mcp_servers.len();
        guard.mcp_servers.retain(|m| m.id != id);
        let removed = guard.mcp_servers.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn seeds_marketplace_catalog_and_persists_crud() {
        let path = crate::local_store::tests::temp_store_path("marketplace");
        {
            let store = LocalWorkspaceStore::open_at(&path);
            let plugins = store.list_plugins();
            assert!(!plugins.is_empty());
            assert!(plugins.iter().any(|p| p.plugin_id == "dsh-acp"));

            let skills = store.list_skills(Some("plugin"));
            assert!(!skills.is_empty());

            let custom = store
                .install_plugin(UpsertLocalPluginReq {
                    plugin_id: "custom-audit".into(),
                    name: "Custom Audit".into(),
                    version: Some("0.2.0".into()),
                    schema_version: Some(3),
                    manifest_json: None,
                    enabled: Some(true),
                })
                .expect("install plugin");
            let toggled = store
                .toggle_plugin(&custom.id, false)
                .expect("toggle")
                .expect("found");
            assert!(!toggled.enabled);

            let mcp = store
                .register_mcp_server(UpsertLocalMcpServerReq {
                    name: "Local Git MCP".into(),
                    transport: Some("stdio".into()),
                    endpoint_or_command: "npx -y @modelcontextprotocol/server-git".into(),
                    env_json: Some(r#"{"TOKEN":"secret"}"#.into()),
                    enabled: Some(true),
                })
                .expect("register mcp");
            assert!(mcp.has_env_secret);
        }

        let reopened = LocalWorkspaceStore::open_at(&path);
        assert!(reopened
            .list_plugins()
            .iter()
            .any(|p| p.plugin_id == "custom-audit" && !p.enabled));
        assert!(reopened
            .list_mcp_servers()
            .iter()
            .any(|m| m.name == "Local Git MCP"));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn backfills_new_default_plugins_without_resurrecting_uninstalled() {
        let path = std::env::temp_dir().join(format!(
            "mateone_market_backfill_{}.json",
            uuid::Uuid::new_v4().simple()
        ));
        let store = LocalWorkspaceStore::open_at(&path);
        // Simulate an older store seeded before mateone-projects existed.
        let initial = store.list_plugins();
        assert!(initial.iter().any(|p| p.plugin_id == "mateone-projects"));
        assert!(store.uninstall_plugin("mateone-projects").unwrap());

        // Re-seeding must NOT resurrect manually uninstalled mateone-projects.
        let after_uninstall = store.list_plugins();
        assert!(!after_uninstall.iter().any(|p| p.plugin_id == "mateone-projects"));

        // Clearing only the seeded marker simulates a brand-new default plugin arriving on upgrade.
        {
            let mut guard = store.data.write();
            guard
                .seeded_builtin_plugin_ids
                .retain(|id| id != "mateone-projects");
            store.persist_locked(&guard).unwrap();
        }
        let backfilled = store.list_plugins();
        assert!(backfilled.iter().any(|p| p.plugin_id == "mateone-projects"));

        let _ = fs::remove_file(&path);
    }
}
