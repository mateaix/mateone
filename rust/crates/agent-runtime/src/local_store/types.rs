use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSession {
    pub id: String,
    pub account_id: String,
    pub title: String,
    pub harness_kind: String,
    pub provider_id: Option<String>,
    pub model_id: Option<String>,
    pub working_dir: String,
    pub status: String,
    pub snoozed_until: Option<i64>,
    pub archived_at: Option<i64>,
    pub last_user_message_at: Option<i64>,
    pub last_assistant_message_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub source: String,
    pub im_inbox_bound: bool,
    #[serde(default)]
    pub synced_remote_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionView {
    pub session: LocalSession,
    pub inbox_section: String,
    pub priority_rank: i32,
    pub message_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMessage {
    pub id: String,
    pub session_id: String,
    pub seq: i64,
    pub role: String,
    pub harness_kind: Option<String>,
    pub sender_name: Option<String>,
    pub content_text: String,
    #[serde(default)]
    pub tool_calls_json: Option<String>,
    pub usage_json: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionDetailView {
    pub session: LocalSessionView,
    pub messages: Vec<LocalMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_more: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oldest_seq: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_messages: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalInboxGrouped {
    pub inbox: Vec<LocalSessionView>,
    pub working: Vec<LocalSessionView>,
    pub snoozed: Vec<LocalSessionView>,
    pub archived: Vec<LocalSessionView>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalSessionSearchHit {
    pub session_id: String,
    pub title: String,
    pub harness_kind: String,
    pub updated_at: i64,
    pub match_count: usize,
    pub snippet: Option<String>,
    pub matched_in_title: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBot {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub avatar_json: String,
    pub role_prompt: Option<String>,
    #[serde(default)]
    pub system_prompt: Option<String>,
    #[serde(default)]
    pub system_instructions: Option<String>,
    pub default_harness: String,
    pub default_model: Option<String>,
    #[serde(default = "default_bot_skills_json")]
    pub skills_json: String,
    #[serde(default = "default_bot_tools_json")]
    pub tools_json: String,
    pub avatar_emoji: Option<String>,
    pub version: i32,
    #[serde(default)]
    pub is_cloud: bool,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub synced_remote_id: Option<String>,
}

fn default_bot_skills_json() -> String {
    "[]".to_string()
}

fn default_bot_tools_json() -> String {
    "{}".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroup {
    pub id: String,
    pub account_id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroupMember {
    pub group_id: String,
    pub bot_id: String,
    pub role: String,
    pub joined_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroupMessage {
    pub id: String,
    pub group_id: String,
    #[serde(default)]
    pub thread_root_id: Option<String>,
    pub sender_type: String,
    pub sender_id: String,
    pub content_text: String,
    #[serde(default = "default_bot_tools_json")]
    pub metadata_json: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroupPlan {
    pub id: String,
    pub group_id: String,
    pub title: String,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroupPlanStep {
    pub id: String,
    pub plan_id: String,
    pub seq: i32,
    pub description: String,
    #[serde(default)]
    pub assignee_bot_id: Option<String>,
    pub status: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBotGroupPlanWithSteps {
    pub plan: LocalBotGroupPlan,
    pub steps: Vec<LocalBotGroupPlanStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalCustomProvider {
    pub id: String,
    pub name: String,
    pub protocol_type: String,
    pub base_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    pub api_key_masked: String,
    pub models_json: String,
    pub share_enabled: bool,
    pub enabled: bool,
    pub owned_by_caller: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalCustomProviderPublic {
    pub id: String,
    pub name: String,
    pub protocol_type: String,
    pub base_url: String,
    pub api_key_masked: String,
    pub models_json: String,
    pub share_enabled: bool,
    pub enabled: bool,
    pub owned_by_caller: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFavorite {
    pub id: String,
    pub provider_id: String,
    pub model_id: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMemory {
    pub id: String,
    pub scope: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn default_goal_status() -> String {
    "active".to_string()
}

fn default_no_progress_limit() -> Option<u32> {
    Some(3)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalGoal {
    pub id: String,
    #[serde(default)]
    pub session_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub objective: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub acceptance_criteria: Option<String>,
    #[serde(default = "default_goal_status")]
    pub status: String,
    #[serde(default)]
    pub progress_pct: i32,
    #[serde(default)]
    pub max_turns: Option<u32>,
    #[serde(default)]
    pub budget_tokens: Option<u64>,
    #[serde(default = "default_no_progress_limit")]
    pub no_progress_limit: Option<u32>,
    #[serde(default)]
    pub turns_used: u32,
    #[serde(default)]
    pub tokens_used: u64,
    #[serde(default)]
    pub no_progress_streak: u32,
    #[serde(default)]
    pub last_reason: Option<String>,
    #[serde(default)]
    pub waiting_since: Option<i64>,
    #[serde(default)]
    pub usage_reset_at: Option<i64>,
    #[serde(default)]
    pub network_first_failed_at: Option<i64>,
    #[serde(default)]
    pub network_online_attempts: u32,
    #[serde(default)]
    pub check_interval_ms: Option<u64>,
    #[serde(default)]
    pub started_at: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImBinding {
    pub id: String,
    pub account_id: String,
    pub platform: String,
    pub external_channel_id: String,
    pub session_id: String,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default = "default_group_policy")]
    pub group_policy: String,
    #[serde(default)]
    pub credentials_masked: String,
    #[serde(default)]
    pub(super) credentials_secret: Option<String>,
    #[serde(default)]
    pub sync_cursor: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImBindingPublic {
    pub id: String,
    pub account_id: String,
    pub platform: String,
    pub external_channel_id: String,
    pub session_id: String,
    pub bot_id: Option<String>,
    pub working_dir: Option<String>,
    pub group_policy: String,
    pub credentials_masked: String,
    pub sync_cursor: Option<String>,
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImMessage {
    pub id: String,
    pub binding_id: String,
    pub direction: String,
    pub external_message_id: String,
    pub sender_id: String,
    pub content_text: String,
    pub status: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImDefaults {
    #[serde(default)]
    pub default_bot_id: Option<String>,
    #[serde(default)]
    pub default_working_dir: Option<String>,
    #[serde(default = "default_group_policy")]
    pub group_policy: String,
    #[serde(default = "default_true")]
    pub auto_chunk: bool,
}

impl Default for LocalImDefaults {
    fn default() -> Self {
        Self {
            default_bot_id: None,
            default_working_dir: None,
            group_policy: default_group_policy(),
            auto_chunk: true,
        }
    }
}

fn default_group_policy() -> String {
    "mention_only".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPluginRecord {
    pub id: String,
    pub plugin_id: String,
    pub name: String,
    pub version: String,
    pub schema_version: i32,
    pub manifest_json: String,
    pub enabled: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSkillRecord {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub summary: String,
    pub content_markdown: String,
    #[serde(default)]
    pub tags_json: Option<String>,
    pub author: String,
    pub downloads: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CachedMcpTool {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub input_schema: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpServerRecord {
    pub id: String,
    pub name: String,
    pub transport: String,
    pub endpoint_or_command: String,
    pub has_env_secret: bool,
    #[serde(default)]
    pub env_json_secret: Option<String>,
    pub enabled: bool,
    pub created_at: i64,
    #[serde(default)]
    pub last_probe_status: Option<String>,
    #[serde(default)]
    pub last_probe_error: Option<String>,
    #[serde(default)]
    pub last_probed_at: Option<i64>,
    #[serde(default)]
    pub cached_tools: Vec<CachedMcpTool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpServerPublic {
    pub id: String,
    pub name: String,
    pub transport: String,
    pub endpoint_or_command: String,
    pub has_env_secret: bool,
    pub env_keys: Vec<String>,
    pub enabled: bool,
    pub created_at: i64,
    pub last_probe_status: Option<String>,
    pub last_probe_error: Option<String>,
    pub last_probed_at: Option<i64>,
    pub cached_tools: Vec<CachedMcpTool>,
}

pub fn extract_env_keys(raw: Option<&str>) -> Vec<String> {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let Some(obj) = val.as_object() else {
        return Vec::new();
    };
    let mut keys: Vec<String> = obj.keys().cloned().collect();
    keys.sort();
    keys
}

impl From<&LocalMcpServerRecord> for LocalMcpServerPublic {
    fn from(rec: &LocalMcpServerRecord) -> Self {
        Self {
            id: rec.id.clone(),
            name: rec.name.clone(),
            transport: rec.transport.clone(),
            endpoint_or_command: rec.endpoint_or_command.clone(),
            has_env_secret: rec.has_env_secret
                || rec
                    .env_json_secret
                    .as_deref()
                    .is_some_and(|s| !s.trim().is_empty()),
            env_keys: extract_env_keys(rec.env_json_secret.as_deref()),
            enabled: rec.enabled,
            created_at: rec.created_at,
            last_probe_status: rec.last_probe_status.clone(),
            last_probe_error: rec.last_probe_error.clone(),
            last_probed_at: rec.last_probed_at,
            cached_tools: rec.cached_tools.clone(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalPluginReq {
    pub plugin_id: String,
    pub name: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub schema_version: Option<i32>,
    #[serde(default)]
    pub manifest_json: Option<String>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleEnabledReq {
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalSkillReq {
    pub slug: String,
    pub name: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub content_markdown: Option<String>,
    #[serde(default)]
    pub tags_json: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalMcpServerReq {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub transport: Option<String>,
    pub endpoint_or_command: String,
    #[serde(default)]
    pub env_json: Option<String>,
    #[serde(default)]
    pub clear_env_secret: Option<bool>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct PersistedWorkspaceData {
    #[serde(default = "default_schema_version")]
    pub(super) schema_version: u32,
    #[serde(default)]
    pub(super) sessions: Vec<LocalSession>,
    #[serde(default)]
    pub(super) messages: BTreeMap<String, Vec<LocalMessage>>,
    #[serde(default)]
    pub(super) bots: Vec<LocalBot>,
    #[serde(default)]
    pub(super) providers: Vec<LocalCustomProvider>,
    #[serde(default)]
    pub(super) favorites: Vec<LocalFavorite>,
    #[serde(default)]
    pub(super) memories: Vec<LocalMemory>,
    #[serde(default)]
    pub(super) goals: Vec<LocalGoal>,
    #[serde(default)]
    pub(super) im_bindings: Vec<LocalImBinding>,
    #[serde(default)]
    pub(super) im_messages: BTreeMap<String, Vec<LocalImMessage>>,
    #[serde(default)]
    pub(super) im_defaults: LocalImDefaults,
    #[serde(default)]
    pub(super) bot_groups: Vec<LocalBotGroup>,
    #[serde(default)]
    pub(super) bot_group_members: Vec<LocalBotGroupMember>,
    #[serde(default)]
    pub(super) bot_group_messages: Vec<LocalBotGroupMessage>,
    #[serde(default)]
    pub(super) bot_group_plans: Vec<LocalBotGroupPlan>,
    #[serde(default)]
    pub(super) bot_group_plan_steps: Vec<LocalBotGroupPlanStep>,
    #[serde(default)]
    pub(super) marketplace_seeded: bool,
    #[serde(default)]
    pub(super) seeded_builtin_plugin_ids: Vec<String>,
    #[serde(default)]
    pub(super) plugins: Vec<LocalPluginRecord>,
    #[serde(default)]
    pub(super) skills: Vec<LocalSkillRecord>,
    #[serde(default)]
    pub(super) mcp_servers: Vec<LocalMcpServerRecord>,
    #[serde(default)]
    pub(super) appearance: LocalAppearancePrefs,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalAppearancePrefs {
    #[serde(default)]
    pub locale: Option<String>,
    #[serde(default)]
    pub theme_mode: Option<String>,
    #[serde(default)]
    pub theme_id: Option<String>,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLocalAppearanceReq {
    #[serde(default)]
    pub locale: Option<String>,
    #[serde(default)]
    pub theme_mode: Option<String>,
    #[serde(default)]
    pub theme_id: Option<String>,
}

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalSessionReq {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub harness_kind: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub im_inbox_bound: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLocalSessionReq {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppendLocalMessageReq {
    pub role: String,
    #[serde(default)]
    pub harness_kind: Option<String>,
    #[serde(default)]
    pub sender_name: Option<String>,
    pub content_text: String,
    #[serde(default)]
    pub tool_calls_json: Option<String>,
    #[serde(default)]
    pub usage_json: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffLocalSessionReq {
    pub target_harness: String,
    #[serde(default)]
    pub summary_text: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnoozeLocalSessionReq {
    #[serde(default)]
    pub snooze_until: Option<i64>,
    #[serde(default)]
    pub snoozed_until: Option<i64>,
    #[serde(default)]
    pub minutes: Option<i64>,
}

fn deserialize_nullable_string<'de, D>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::<String>::deserialize(deserializer)?))
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalBotReq {
    pub name: String,
    #[serde(default)]
    pub avatar_json: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_string")]
    pub role_prompt: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_string")]
    pub system_prompt: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_string")]
    pub system_instructions: Option<Option<String>>,
    #[serde(default)]
    pub default_harness: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_string")]
    pub default_model: Option<Option<String>>,
    #[serde(default)]
    pub skills_json: Option<String>,
    #[serde(default)]
    pub tools_json: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_string")]
    pub avatar_emoji: Option<Option<String>>,
    #[serde(default)]
    pub is_cloud: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalBotGroupReq {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddLocalBotGroupMemberReq {
    pub bot_id: String,
    #[serde(default)]
    pub role: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostLocalBotGroupMessageReq {
    #[serde(default)]
    pub thread_root_id: Option<String>,
    #[serde(default)]
    pub sender_type: Option<String>,
    #[serde(default)]
    pub sender_id: Option<String>,
    pub content_text: String,
    #[serde(default)]
    pub metadata_json: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalBotGroupPlanStepInput {
    pub description: String,
    #[serde(default)]
    pub assignee_bot_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalBotGroupPlanReq {
    pub title: String,
    #[serde(default)]
    pub steps: Vec<CreateLocalBotGroupPlanStepInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLocalBotGroupStepStatusReq {
    pub status: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalProviderReq {
    pub name: String,
    #[serde(default)]
    pub protocol_type: Option<String>,
    pub base_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub models_json: Option<String>,
    #[serde(default)]
    pub share_enabled: Option<bool>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleLocalFavoriteReq {
    pub provider_id: String,
    pub model_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalMemoryReq {
    #[serde(default)]
    pub scope: Option<String>,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

fn deserialize_nullable_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::deserialize(deserializer)?))
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLocalGoalReq {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub objective: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub acceptance_criteria: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub progress_pct: Option<i32>,
    #[serde(default)]
    pub max_turns: Option<u32>,
    #[serde(default)]
    pub budget_tokens: Option<u64>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub no_progress_limit: Option<Option<u32>>,
    #[serde(default)]
    pub check_interval_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLocalGoalReq {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub objective: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub acceptance_criteria: Option<Option<String>>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub progress_pct: Option<i32>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub max_turns: Option<Option<u32>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub budget_tokens: Option<Option<u64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub no_progress_limit: Option<Option<u32>>,
    #[serde(default)]
    pub turns_used: Option<u32>,
    #[serde(default)]
    pub tokens_used: Option<u64>,
    #[serde(default)]
    pub no_progress_streak: Option<u32>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub last_reason: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub waiting_since: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub usage_reset_at: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub network_first_failed_at: Option<Option<i64>>,
    #[serde(default)]
    pub network_online_attempts: Option<u32>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    pub check_interval_ms: Option<Option<u64>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLocalImBindingReq {
    pub platform: String,
    pub external_channel_id: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub credentials: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLocalImBindingReq {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub bot_id: Option<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub credentials: Option<String>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLocalImDefaultsReq {
    #[serde(default)]
    pub default_bot_id: Option<String>,
    #[serde(default)]
    pub default_working_dir: Option<String>,
    #[serde(default)]
    pub group_policy: Option<String>,
    #[serde(default)]
    pub auto_chunk: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalStoreStats {
    pub db_path: String,
    pub sessions_count: usize,
    pub unsynced_sessions_count: usize,
    pub messages_count: usize,
    pub bots_count: usize,
    pub providers_count: usize,
    pub favorites_count: usize,
    pub memories_count: usize,
    pub goals_count: usize,
}

impl LocalImBinding {
    pub fn to_public(&self) -> LocalImBindingPublic {
        LocalImBindingPublic {
            id: self.id.clone(),
            account_id: self.account_id.clone(),
            platform: self.platform.clone(),
            external_channel_id: self.external_channel_id.clone(),
            session_id: self.session_id.clone(),
            bot_id: self.bot_id.clone(),
            working_dir: self.working_dir.clone(),
            group_policy: self.group_policy.clone(),
            credentials_masked: self.credentials_masked.clone(),
            sync_cursor: self.sync_cursor.clone(),
            enabled: self.enabled,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

impl LocalCustomProvider {
    pub fn to_public(&self) -> LocalCustomProviderPublic {
        LocalCustomProviderPublic {
            id: self.id.clone(),
            name: self.name.clone(),
            protocol_type: self.protocol_type.clone(),
            base_url: self.base_url.clone(),
            api_key_masked: self.api_key_masked.clone(),
            models_json: self.models_json.clone(),
            share_enabled: self.share_enabled,
            enabled: self.enabled,
            owned_by_caller: self.owned_by_caller,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

pub(super) fn mask_api_key(key: Option<&str>) -> String {
    let Some(k) = key.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let chars: Vec<char> = k.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    let head: String = chars[..4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}
