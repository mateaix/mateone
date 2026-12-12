use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleKind {
    Cron,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AgentKind {
    ClaudeCode,
    Codex,
    Pi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleAgentKind {
    ClaudeCode,
    Codex,
    Pi,
    Acp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleStatus {
    Active,
    Paused,
    Expired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleWorkspaceKind {
    Project,
    Dialogue,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleExecutionMode {
    Agent,
    Script,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ScriptCapability {
    #[serde(rename = "github.read")]
    GithubRead,
    #[serde(rename = "jira.read")]
    JiraRead,
    #[serde(rename = "jira.comment")]
    JiraComment,
    #[serde(rename = "sessions.dispatch")]
    SessionsDispatch,
    #[serde(rename = "feishu.read")]
    FeishuRead,
    #[serde(rename = "settings.read")]
    SettingsRead,
    #[serde(rename = "usage.read")]
    UsageRead,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleFireSource {
    Automatic,
    RunNow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleRunPhase {
    Loading,
    Claiming,
    Persisting,
    Precheck,
    Running,
    Queued,
    Cancelling,
    Finalizing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RunStatus {
    Running,
    Success,
    Failed,
    Aborted,
    Interrupted,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JobType {
    Prompt,
    IssueTriage,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleNotifyConfig {
    pub desktop: bool,
    pub feishu: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wecom_group: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScheduleGroupDeliverySender {
    Assistant,
    Bot,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleGroupDelivery {
    pub group_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thread_root_id: Option<String>,
    pub sender: ScheduleGroupDeliverySender,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bot_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_name: Option<String>,
}

impl ScheduleGroupDelivery {
    pub fn validate(&self) -> Result<(), &'static str> {
        if Uuid::parse_str(self.group_id.trim()).is_err() {
            return Err("Invalid group delivery groupId");
        }
        if let Some(root) = &self.thread_root_id {
            if !root.is_empty() && Uuid::parse_str(root.trim()).is_err() {
                return Err("Invalid group delivery threadRootId");
            }
        }
        if self.sender == ScheduleGroupDeliverySender::Bot {
            let ok = self
                .bot_id
                .as_ref()
                .is_some_and(|b| !b.trim().is_empty() && b.trim().len() <= 128);
            if !ok {
                return Err("Invalid group delivery botId");
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerInflightRun {
    pub schedule_id: String,
    pub schedule_name: Option<String>,
    pub run_id: String,
    pub source: ScheduleFireSource,
    pub execution_mode: Option<ScheduleExecutionMode>,
    pub started_at: i64,
    pub phase: ScheduleRunPhase,
    pub last_progress_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerRuntimeSnapshot {
    pub scheduler_instance_id: String,
    pub process_id: Option<u32>,
    pub in_flight: usize,
    pub slots_in_use: usize,
    pub max_concurrent_runs: usize,
    pub in_flight_runs: Vec<SchedulerInflightRun>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_group_delivery_uuids_and_bot_id() {
        let valid = ScheduleGroupDelivery {
            group_id: Uuid::new_v4().to_string(),
            thread_root_id: None,
            sender: ScheduleGroupDeliverySender::Bot,
            bot_id: Some("bot-1".into()),
            group_name: Some("Eng".into()),
        };
        assert!(valid.validate().is_ok());

        let missing_bot = ScheduleGroupDelivery {
            bot_id: None,
            ..valid
        };
        assert!(missing_bot.validate().is_err());
    }
}
