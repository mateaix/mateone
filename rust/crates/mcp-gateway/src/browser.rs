use std::collections::HashMap;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserTab {
    pub id: String,
    pub url: String,
    pub title: String,
    pub active: bool,
    pub dom_snapshot: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserSession {
    pub id: String,
    pub cdp_endpoint: Option<String>,
    pub tabs: Vec<BrowserTab>,
    pub created_at: DateTime<Utc>,
}

pub fn validate_navigation_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed == "about:blank"
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
    {
        return Ok(());
    }
    Err(format!(
        "Blocked URL '{}': only http://, https://, and about:blank are allowed",
        trimmed
    ))
}

#[derive(Default)]
pub struct BrowserSessionManager {
    sessions: RwLock<HashMap<String, BrowserSession>>,
}

impl BrowserSessionManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn create_session(&self, cdp_endpoint: Option<String>) -> BrowserSession {
        let session = BrowserSession {
            id: Uuid::new_v4().to_string(),
            cdp_endpoint,
            tabs: vec![BrowserTab {
                id: Uuid::new_v4().to_string(),
                url: "about:blank".to_string(),
                title: "New Tab".to_string(),
                active: true,
                dom_snapshot: None,
            }],
            created_at: Utc::now(),
        };
        self.sessions
            .write()
            .insert(session.id.clone(), session.clone());
        session
    }

    pub fn open_tab(
        &self,
        session_id: &str,
        url: &str,
        title: Option<String>,
    ) -> Result<BrowserTab, String> {
        validate_navigation_url(url)?;
        let mut guard = self.sessions.write();
        let session = guard
            .get_mut(session_id)
            .ok_or_else(|| format!("Browser session '{}' not found", session_id))?;
        for tab in &mut session.tabs {
            tab.active = false;
        }
        let tab = BrowserTab {
            id: Uuid::new_v4().to_string(),
            url: url.trim().to_string(),
            title: title.unwrap_or_else(|| url.trim().to_string()),
            active: true,
            dom_snapshot: None,
        };
        session.tabs.push(tab.clone());
        Ok(tab)
    }

    pub fn navigate_tab(
        &self,
        session_id: &str,
        tab_id: &str,
        url: &str,
    ) -> Result<BrowserTab, String> {
        validate_navigation_url(url)?;
        let mut guard = self.sessions.write();
        let session = guard
            .get_mut(session_id)
            .ok_or_else(|| format!("Browser session '{}' not found", session_id))?;
        let tab = session
            .tabs
            .iter_mut()
            .find(|t| t.id == tab_id)
            .ok_or_else(|| format!("Browser tab '{}' not found", tab_id))?;
        tab.url = url.trim().to_string();
        Ok(tab.clone())
    }

    pub fn list_sessions(&self) -> Vec<BrowserSession> {
        let mut out: Vec<_> = self.sessions.read().values().cloned().collect();
        out.sort_by(|a, b| a.created_at.cmp(&b.created_at));
        out
    }

    pub fn get_session(&self, session_id: &str) -> Option<BrowserSession> {
        self.sessions.read().get(session_id).cloned()
    }

    pub fn install_browser_tools(self: &Arc<Self>, host: &McpGatewayHost) {
        let mgr_open = Arc::clone(self);
        host.register_tool(
            McpToolDefinition {
                name: "browser_open_tab".to_string(),
                description: "Open a browser tab in an allowlisted http/https CDP session"
                    .to_string(),
                input_schema: serde_json::json!({
                    "type": "object",
                    "properties": {
                        "sessionId": { "type": "string" },
                        "url": { "type": "string" },
                        "title": { "type": "string" }
                    },
                    "required": ["sessionId", "url"]
                }),
                server_id: Some("browser-control-runtime".to_string()),
            },
            Arc::new(move |args| {
                let Some(session_id) = args.get("sessionId").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("sessionId is required");
                };
                let Some(url) = args.get("url").and_then(|v| v.as_str()) else {
                    return McpToolCallResult::error("url is required");
                };
                let title = args
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                match mgr_open.open_tab(session_id, url, title) {
                    Ok(tab) => McpToolCallResult::text(
                        format!("Opened tab {} at {}", tab.id, tab.url),
                        serde_json::to_value(tab).ok(),
                    ),
                    Err(err) => McpToolCallResult::error(err),
                }
            }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_navigation_allowlist_and_manages_tabs() {
        let mgr = Arc::new(BrowserSessionManager::new());
        let session = mgr.create_session(Some("ws://127.0.0.1:9222/devtools/browser".to_string()));
        assert_eq!(session.tabs.len(), 1);

        let err = mgr
            .open_tab(&session.id, "file:///etc/passwd", None)
            .unwrap_err();
        assert!(err.contains("Blocked URL"));

        let tab = mgr
            .open_tab(&session.id, "https://example.com", Some("Example".to_string()))
            .expect("https allowed");
        assert!(tab.active);

        let updated = mgr
            .navigate_tab(&session.id, &tab.id, "about:blank")
            .expect("about:blank allowed");
        assert_eq!(updated.url, "about:blank");
    }
}
