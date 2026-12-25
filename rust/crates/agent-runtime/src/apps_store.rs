use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use axum::{
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use chrono::Utc;
use mateone_collections::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::server::RuntimeAppState;

const MAX_CUSTOM_APPS: usize = 48;
const MAX_SAVED_COMBOS: usize = 24;
const MAX_RECENT_IDS: usize = 16;
const MAX_COMBO_COLORS: usize = 128;
const MAX_DELETED_IDS: usize = 128;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAppsState {
    #[serde(default)]
    pub custom_apps: Vec<Value>,
    #[serde(default)]
    pub saved_combos: Vec<Value>,
    #[serde(default)]
    pub combo_colors: BTreeMap<String, String>,
    #[serde(default)]
    pub recent_app_ids: Vec<String>,
    #[serde(default)]
    pub deleted_ids: BTreeMap<String, i64>,
    #[serde(default)]
    pub updated_at_ms: i64,
}

fn sanitize_apps_state(mut next: PersistedAppsState) -> PersistedAppsState {
    next.custom_apps.retain(|v| v.is_object());
    next.custom_apps.truncate(MAX_CUSTOM_APPS);
    next.saved_combos.retain(|v| v.is_object());
    next.saved_combos.truncate(MAX_SAVED_COMBOS);
    if next.combo_colors.len() > MAX_COMBO_COLORS {
        next.combo_colors = next
            .combo_colors
            .into_iter()
            .filter(|(k, v)| !k.trim().is_empty() && !v.trim().is_empty())
            .take(MAX_COMBO_COLORS)
            .collect();
    } else {
        next.combo_colors
            .retain(|k, v| !k.trim().is_empty() && !v.trim().is_empty());
    }
    let mut seen = std::collections::HashSet::new();
    next.recent_app_ids.retain(|id| {
        let trimmed = id.trim();
        !trimmed.is_empty() && seen.insert(trimmed.to_string())
    });
    next.recent_app_ids.truncate(MAX_RECENT_IDS);
    next.deleted_ids
        .retain(|k, ts| !k.trim().is_empty() && *ts > 0);
    if next.deleted_ids.len() > MAX_DELETED_IDS {
        let mut pairs: Vec<(String, i64)> = next.deleted_ids.into_iter().collect();
        pairs.sort_by(|a, b| b.1.cmp(&a.1));
        pairs.truncate(MAX_DELETED_IDS);
        next.deleted_ids = pairs.into_iter().collect();
    }
    if next.updated_at_ms <= 0 {
        next.updated_at_ms = Utc::now().timestamp_millis();
    }
    next
}

fn load_apps_state(path: &Path) -> PersistedAppsState {
    if !path.exists() {
        return PersistedAppsState::default();
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<PersistedAppsState>(&raw).ok())
        .map(sanitize_apps_state)
        .unwrap_or_default()
}

pub struct AppsStateStore {
    path: PathBuf,
    data: RwLock<PersistedAppsState>,
}

impl AppsStateStore {
    pub fn open_at<P: Into<PathBuf>>(path: P) -> Self {
        let path = path.into();
        let data = load_apps_state(&path);
        Self {
            path,
            data: RwLock::new(data),
        }
    }

    pub fn get(&self) -> PersistedAppsState {
        self.data.read().clone()
    }

    pub fn save(&self, next: PersistedAppsState) -> Result<PersistedAppsState, String> {
        let sanitized = sanitize_apps_state(next);
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create apps state dir failed: {e}"))?;
        }
        let body = serde_json::to_string_pretty(&sanitized)
            .map_err(|e| format!("serialize apps state failed: {e}"))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, body.as_bytes()).map_err(|e| format!("write temp apps state failed: {e}"))?;
        if let Err(err) = fs::rename(&tmp, &self.path) {
            if let Err(copy_err) = fs::copy(&tmp, &self.path) {
                let _ = fs::remove_file(&tmp);
                return Err(format!("persist apps state failed: {err}; copy fallback: {copy_err}"));
            }
            let _ = fs::remove_file(&tmp);
        }
        *self.data.write() = sanitized.clone();
        Ok(sanitized)
    }
}

pub fn apps_routes() -> Router<RuntimeAppState> {
    Router::new().route(
        "/v1/apps/state",
        get(get_apps_state)
            .put(put_apps_state)
            .layer(DefaultBodyLimit::max(512 * 1024)),
    )
}

async fn get_apps_state(State(state): State<RuntimeAppState>) -> impl IntoResponse {
    Json(state.apps_store.get())
}

async fn put_apps_state(
    State(state): State<RuntimeAppState>,
    Json(body): Json<PersistedAppsState>,
) -> impl IntoResponse {
    match state.apps_store.save(body) {
        Ok(saved) => (StatusCode::OK, Json(serde_json::to_value(saved).unwrap())),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_defaults_and_save_reopen_round_trips() {
        let base = std::env::temp_dir().join(format!(
            "mateone_apps_store_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let path = base.join("apps-state.json");
        let empty = AppsStateStore::open_at(&path);
        assert!(empty.get().custom_apps.is_empty());
        assert!(empty.get().saved_combos.is_empty());

        let mut colors = BTreeMap::new();
        colors.insert("combo-1".to_string(), "teal".to_string());
        let mut deleted = BTreeMap::new();
        deleted.insert("old-combo".to_string(), 999);
        let saved = empty
            .save(PersistedAppsState {
                custom_apps: vec![json!({ "id": "custom-1", "nameZh": "周报助手" })],
                saved_combos: vec![json!({ "id": "combo-1", "name": "经营复盘", "appIds": ["a", "b"] })],
                combo_colors: colors,
                recent_app_ids: vec!["excel".to_string(), "excel".to_string(), "pm".to_string()],
                deleted_ids: deleted,
                updated_at_ms: 0,
            })
            .unwrap();
        assert!(saved.updated_at_ms > 0);
        assert_eq!(saved.recent_app_ids, vec!["excel", "pm"]);
        assert_eq!(saved.deleted_ids.get("old-combo").copied(), Some(999));

        let reopened = AppsStateStore::open_at(&path);
        let got = reopened.get();
        assert_eq!(got.custom_apps.len(), 1);
        assert_eq!(got.saved_combos.len(), 1);
        assert_eq!(got.combo_colors.get("combo-1").map(String::as_str), Some("teal"));
        assert_eq!(got.deleted_ids.get("old-combo").copied(), Some(999));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn caps_counts_and_drops_non_object_entries() {
        let base = std::env::temp_dir().join(format!(
            "mateone_apps_store_cap_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let store = AppsStateStore::open_at(base.join("apps-state.json"));
        let mut custom_apps: Vec<Value> = vec![json!("bad"), json!(123)];
        for i in 0..60 {
            custom_apps.push(json!({ "id": format!("c-{i}") }));
        }
        let mut saved_combos: Vec<Value> = vec![json!(null)];
        for i in 0..35 {
            saved_combos.push(json!({ "id": format!("cb-{i}") }));
        }
        let mut deleted_ids = BTreeMap::new();
        for i in 0..150i64 {
            deleted_ids.insert(format!("del-{i}"), i + 1);
        }
        let saved = store
            .save(PersistedAppsState {
                custom_apps,
                saved_combos,
                combo_colors: BTreeMap::new(),
                recent_app_ids: Vec::new(),
                deleted_ids,
                updated_at_ms: 42,
            })
            .unwrap();
        assert_eq!(saved.custom_apps.len(), MAX_CUSTOM_APPS);
        assert_eq!(saved.saved_combos.len(), MAX_SAVED_COMBOS);
        assert_eq!(saved.deleted_ids.len(), MAX_DELETED_IDS);
        assert!(saved.deleted_ids.contains_key("del-149"));
        assert!(!saved.deleted_ids.contains_key("del-0"));
        assert_eq!(saved.custom_apps[0]["id"], "c-0");
        assert_eq!(saved.saved_combos[0]["id"], "cb-0");
        let _ = fs::remove_dir_all(&base);
    }
}
