use chrono::DateTime;
use serde::{Deserialize, Serialize};

pub const INDEFINITE_SNOOZE_UNTIL: &str = "9999-12-31T23:59:59.999Z";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum LiveTaskPriorityRank {
    Waiting = 0,
    Unread = 1,
    Running = 2,
    Rest = 3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct LiveTaskPrioritySignals {
    pub waiting: bool,
    pub unread: bool,
    pub running: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TaskInboxSection {
    Inbox,
    Working,
    Snoozed,
    Archived,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TurnInboxPolicy {
    Silent,
    Notify,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInboxState {
    pub pinned_at: Option<String>,
    pub status: Option<String>,
    pub snoozed_until: Option<String>,
    pub snoozed_at: Option<String>,
    pub user_send_at: Option<String>,
    pub last_activity_at: Option<String>,
    pub inbox_handled_at: Option<String>,
    pub im_inbox_bound: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInboxSignals {
    #[serde(default)]
    pub waiting: bool,
    #[serde(default)]
    pub running: bool,
    #[serde(default)]
    pub unread: bool,
    #[serde(default)]
    pub following: bool,
    #[serde(default)]
    pub quiet_run: bool,
    #[serde(default)]
    pub teammate: bool,
    #[serde(default)]
    pub project_muted: bool,
    pub turn_inbox_policy: Option<TurnInboxPolicy>,
}

pub fn live_task_priority_rank(signals: LiveTaskPrioritySignals) -> LiveTaskPriorityRank {
    if signals.waiting {
        return LiveTaskPriorityRank::Waiting;
    }
    if signals.unread && !signals.running {
        return LiveTaskPriorityRank::Unread;
    }
    if signals.running {
        return LiveTaskPriorityRank::Running;
    }
    LiveTaskPriorityRank::Rest
}

fn parse_iso_ms(raw: Option<&str>) -> Option<i64> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|dt| dt.timestamp_millis())
}

pub fn task_inbox_handled(task: &TaskInboxState) -> bool {
    let Some(raw_handled) = task.inbox_handled_at.as_deref() else {
        return false;
    };
    let Some(handled) = parse_iso_ms(Some(raw_handled)) else {
        return false;
    };
    let shown = parse_iso_ms(task.last_activity_at.as_deref())
        .or_else(|| parse_iso_ms(task.user_send_at.as_deref()));
    match shown {
        None => true,
        Some(ts) => handled >= ts,
    }
}

pub fn is_handled_im_task(task: &TaskInboxState) -> bool {
    task.status.as_deref() == Some("active")
        && task.im_inbox_bound == Some(true)
        && task.inbox_handled_at.as_ref().is_some_and(|s| !s.is_empty())
        && task_inbox_handled(task)
}

pub fn task_snooze_until(task: &TaskInboxState) -> Option<i64> {
    if task.snoozed_until.as_deref() == Some(INDEFINITE_SNOOZE_UNTIL) {
        if let (Some(at), Some(sent)) = (
            parse_iso_ms(task.snoozed_at.as_deref()),
            parse_iso_ms(task.user_send_at.as_deref()),
        ) {
            if sent > at {
                return None;
            }
        }
        return Some(i64::MAX);
    }
    let until = parse_iso_ms(task.snoozed_until.as_deref())?;
    if let (Some(at), Some(sent)) = (
        parse_iso_ms(task.snoozed_at.as_deref()),
        parse_iso_ms(task.user_send_at.as_deref()),
    ) {
        if sent > at {
            return None;
        }
    }
    Some(until)
}

pub fn task_inbox_section(
    task: &TaskInboxState,
    signals: TaskInboxSignals,
    now_ms: i64,
) -> Option<TaskInboxSection> {
    if task.status.as_deref() == Some("archived") {
        return Some(TaskInboxSection::Archived);
    }
    if task_snooze_until(task).is_some_and(|until| until > now_ms) {
        return Some(TaskInboxSection::Snoozed);
    }
    if signals.waiting {
        return Some(TaskInboxSection::Inbox);
    }
    if signals.running {
        return Some(TaskInboxSection::Working);
    }
    if signals.teammate
        || signals.turn_inbox_policy == Some(TurnInboxPolicy::Silent)
        || (signals.project_muted && signals.turn_inbox_policy != Some(TurnInboxPolicy::Notify))
    {
        return None;
    }
    if signals.unread {
        return Some(TaskInboxSection::Inbox);
    }
    if is_handled_im_task(task) {
        return Some(TaskInboxSection::Archived);
    }
    if signals.quiet_run {
        return Some(TaskInboxSection::Working);
    }
    if signals.following {
        return Some(if task_inbox_handled(task) {
            TaskInboxSection::Working
        } else {
            TaskInboxSection::Inbox
        });
    }
    if task.pinned_at.is_some() {
        return if task_inbox_handled(task) {
            None
        } else {
            Some(TaskInboxSection::Inbox)
        };
    }
    Some(TaskInboxSection::Inbox)
}

pub fn task_inbox_signals_from_rank(
    viewed_rank: LiveTaskPriorityRank,
    natural_rank: LiveTaskPriorityRank,
) -> LiveTaskPrioritySignals {
    LiveTaskPrioritySignals {
        waiting: viewed_rank == LiveTaskPriorityRank::Waiting,
        unread: viewed_rank == LiveTaskPriorityRank::Unread,
        running: natural_rank == LiveTaskPriorityRank::Running,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn priority_rank_matches_cindy_contract() {
        assert_eq!(
            live_task_priority_rank(LiveTaskPrioritySignals {
                waiting: true,
                unread: true,
                running: true
            }),
            LiveTaskPriorityRank::Waiting
        );
        assert_eq!(
            live_task_priority_rank(LiveTaskPrioritySignals {
                waiting: false,
                unread: true,
                running: true
            }),
            LiveTaskPriorityRank::Running
        );
        assert_eq!(
            live_task_priority_rank(LiveTaskPrioritySignals {
                waiting: false,
                unread: true,
                running: false
            }),
            LiveTaskPriorityRank::Unread
        );
    }

    #[test]
    fn snooze_clears_when_user_sends_after_snooze() {
        let task = TaskInboxState {
            snoozed_until: Some("2026-12-13T00:00:00Z".into()),
            snoozed_at: Some("2026-12-12T10:00:00Z".into()),
            user_send_at: Some("2026-12-12T11:00:00Z".into()),
            ..Default::default()
        };
        assert_eq!(task_snooze_until(&task), None);
        assert_eq!(
            task_inbox_section(&task, TaskInboxSignals::default(), 1_797_000_000_000),
            Some(TaskInboxSection::Inbox)
        );
    }

    #[test]
    fn indefinite_snooze_stays_snoozed() {
        let task = TaskInboxState {
            snoozed_until: Some(INDEFINITE_SNOOZE_UNTIL.into()),
            snoozed_at: Some("2026-12-12T10:00:00Z".into()),
            ..Default::default()
        };
        assert_eq!(
            task_inbox_section(&task, TaskInboxSignals::default(), i64::MAX - 1),
            Some(TaskInboxSection::Snoozed)
        );
    }

    #[test]
    fn handled_im_task_moves_to_archived() {
        let task = TaskInboxState {
            status: Some("active".into()),
            im_inbox_bound: Some(true),
            last_activity_at: Some("2026-12-12T10:00:00Z".into()),
            inbox_handled_at: Some("2026-12-12T10:05:00Z".into()),
            ..Default::default()
        };
        assert!(is_handled_im_task(&task));
        assert_eq!(
            task_inbox_section(&task, TaskInboxSignals::default(), 0),
            Some(TaskInboxSection::Archived)
        );
    }
}
