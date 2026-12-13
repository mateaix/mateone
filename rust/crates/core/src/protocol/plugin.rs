use mateone_collections::FxHashSet;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const GHOST_MANIFEST_FILE: &str = "ghost.json";
pub const GHOST_MANIFEST_SCHEMA_VERSION: u32 = 3;
pub const GHOST_MANIFEST_SUMMARY_MAX_CHARS: usize = 300;
pub const GHOST_TOOLS_MAX: usize = 64;

pub const GHOST_HOST_TOOL_GROUPS: [&str; 15] = [
    "history",
    "control",
    "handoff",
    "settings",
    "scheduler",
    "terminal",
    "files",
    "storage",
    "browser",
    "computer",
    "ssh",
    "docs",
    "discovery",
    "usage",
    "github",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GhostLaunchMode {
    OnDemand,
    Resident,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GhostPanelPosition {
    Left,
    Right,
    Top,
    Bottom,
    Tab,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostPanelDecl {
    pub title: Option<String>,
    pub position: Option<GhostPanelPosition>,
    pub html: String,
    pub min_width: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostMainViewDecl {
    pub title: Option<String>,
    pub icon: Option<String>,
    pub html: String,
    pub open: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostTaskViewDecl {
    pub title: Option<String>,
    pub html: String,
    pub remote: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostToolDecl {
    pub name: String,
    pub description: String,
    pub parameters: Option<Value>,
    pub exposure: Option<String>,
    pub approval: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostAgentSetting {
    pub key: String,
    pub scope: String,
    pub read_tool: String,
    pub update_tool: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GhostManifestLocales {
    pub en: String,
    #[serde(rename = "zh-CN", skip_serializing_if = "Option::is_none")]
    pub zh_cn: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ja: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub es: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ko: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostManifest {
    pub id: String,
    pub schema_version: u32,
    pub name: String,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub launch_mode: Option<GhostLaunchMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locales: Option<GhostManifestLocales>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub panel: Option<GhostPanelDecl>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main_view: Option<GhostMainViewDecl>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_view: Option<GhostTaskViewDecl>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<GhostToolDecl>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_settings: Option<Vec<GhostAgentSetting>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_tools: Option<Vec<String>>,
}

pub fn validate_ghost_manifest(manifest: &GhostManifest) -> Result<(), Vec<String>> {
    let mut errors = Vec::new();
    let id_re = Regex::new(r"^[a-z0-9][a-z0-9-]{0,31}$").expect("valid regex");
    let win_reserved = Regex::new(r"(?i)^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$")
        .expect("valid regex");
    let setting_key_re = Regex::new(r"^[a-z][a-z0-9_-]{0,63}$").expect("valid regex");

    if manifest.schema_version != GHOST_MANIFEST_SCHEMA_VERSION {
        errors.push(format!(
            "schemaVersion must be {}, got {}",
            GHOST_MANIFEST_SCHEMA_VERSION, manifest.schema_version
        ));
    }
    if !id_re.is_match(&manifest.id) || win_reserved.is_match(&manifest.id) {
        errors.push(format!("Invalid ghost plugin id '{}'", manifest.id));
    }
    if manifest.name.trim().is_empty() {
        errors.push("name must not be empty".to_string());
    }
    if let Some(summary) = &manifest.summary {
        if summary.chars().count() > GHOST_MANIFEST_SUMMARY_MAX_CHARS {
            errors.push(format!(
                "summary exceeds {} chars",
                GHOST_MANIFEST_SUMMARY_MAX_CHARS
            ));
        }
    }
    if let Some(locales) = &manifest.locales {
        if locales.en.trim().is_empty() {
            errors.push("locales.en is required as primary locale".to_string());
        }
    }

    let mut tool_names = FxHashSet::default();
    if let Some(tools) = &manifest.tools {
        if tools.len() > GHOST_TOOLS_MAX {
            errors.push(format!("tools exceed max limit of {}", GHOST_TOOLS_MAX));
        }
        for t in tools {
            if !tool_names.insert(t.name.as_str()) {
                errors.push(format!("Duplicate tool name '{}'", t.name));
            }
        }
    }

    if let Some(settings) = &manifest.agent_settings {
        let mut keys = FxHashSet::default();
        let mut readers = FxHashSet::default();
        for s in settings {
            if !setting_key_re.is_match(&s.key) || !keys.insert(s.key.as_str()) {
                errors.push(format!("Invalid or duplicate agentSetting key '{}'", s.key));
            }
            if s.scope != "device" && s.scope != "account" {
                errors.push(format!(
                    "Invalid scope '{}' for agentSetting '{}'",
                    s.scope, s.key
                ));
            }
            if !tool_names.contains(s.read_tool.as_str()) {
                errors.push(format!(
                    "agentSetting '{}' references unknown readTool '{}'",
                    s.key, s.read_tool
                ));
            }
            readers.insert(s.read_tool.as_str());
            if let Some(upd) = &s.update_tool {
                if upd == &s.read_tool || !tool_names.contains(upd.as_str()) {
                    errors.push(format!(
                        "agentSetting '{}' has invalid updateTool '{}'",
                        s.key, upd
                    ));
                }
            }
        }
        for s in settings {
            if let Some(upd) = &s.update_tool {
                if readers.contains(upd.as_str()) {
                    errors.push(format!(
                        "updateTool '{}' overlaps with a readTool",
                        upd
                    ));
                }
            }
        }
    }

    if let Some(groups) = &manifest.host_tools {
        for g in groups {
            if !GHOST_HOST_TOOL_GROUPS.contains(&g.as_str()) {
                errors.push(format!("Unknown host tool group '{}'", g));
            }
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_reserved_id_and_reader_writer_overlap() {
        let m = GhostManifest {
            id: "con".into(),
            schema_version: 3,
            name: "Bad".into(),
            version: "1.0.0".into(),
            summary: None,
            launch_mode: Some(GhostLaunchMode::OnDemand),
            locales: Some(GhostManifestLocales {
                en: "locales/en.json".into(),
                zh_cn: None,
                ja: None,
                es: None,
                ko: None,
            }),
            panel: None,
            main_view: None,
            task_view: None,
            tools: Some(vec![GhostToolDecl {
                name: "get_cfg".into(),
                description: "Get".into(),
                parameters: None,
                exposure: None,
                approval: None,
            }]),
            agent_settings: Some(vec![GhostAgentSetting {
                key: "mode".into(),
                scope: "device".into(),
                read_tool: "get_cfg".into(),
                update_tool: Some("get_cfg".into()),
            }]),
            host_tools: Some(vec!["files".into()]),
        };
        let errs = validate_ghost_manifest(&m).unwrap_err();
        assert!(errs.iter().any(|e| e.contains("Invalid ghost plugin id")));
        assert!(errs.iter().any(|e| e.contains("invalid updateTool")));
    }
}
