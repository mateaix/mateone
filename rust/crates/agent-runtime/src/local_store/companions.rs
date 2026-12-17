use chrono::Utc;
use uuid::Uuid;

use super::{
    AddLocalBotGroupMemberReq, CreateLocalBotGroupPlanReq, CreateLocalBotGroupReq, LocalBotGroup,
    LocalBotGroupMember, LocalBotGroupMessage, LocalBotGroupPlan, LocalBotGroupPlanStep,
    LocalBotGroupPlanWithSteps, LocalWorkspaceStore, PostLocalBotGroupMessageReq,
};

impl LocalWorkspaceStore {
    pub fn list_bot_groups(&self) -> Vec<LocalBotGroup> {
        let mut groups = self.data.read().bot_groups.clone();
        groups.sort_by_key(|g| std::cmp::Reverse(g.updated_at));
        groups
    }

    pub fn create_bot_group(&self, req: CreateLocalBotGroupReq) -> Result<LocalBotGroup, String> {
        let clean_name = req.name.trim();
        if clean_name.is_empty() {
            return Err("Group name is required".to_string());
        }
        let mut guard = self.data.write();
        let now = Utc::now().timestamp_millis();
        let group = LocalBotGroup {
            id: format!("lgrp_{}", Uuid::new_v4().simple()),
            account_id: "local".to_string(),
            name: clean_name.to_string(),
            description: req.description.filter(|d| !d.trim().is_empty()),
            created_at: now,
            updated_at: now,
        };
        guard.bot_groups.insert(0, group.clone());
        self.persist_locked(&guard)?;
        Ok(group)
    }

    pub fn delete_bot_group(&self, id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.bot_groups.len();
        guard.bot_groups.retain(|g| g.id != id);
        let removed = guard.bot_groups.len() != prev;
        if removed {
            guard.bot_group_members.retain(|m| m.group_id != id);
            guard.bot_group_messages.retain(|m| m.group_id != id);
            let plan_ids: Vec<String> = guard
                .bot_group_plans
                .iter()
                .filter(|p| p.group_id == id)
                .map(|p| p.id.clone())
                .collect();
            guard.bot_group_plans.retain(|p| p.group_id != id);
            guard
                .bot_group_plan_steps
                .retain(|s| !plan_ids.contains(&s.plan_id));
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn add_bot_group_member(
        &self,
        group_id: &str,
        req: AddLocalBotGroupMemberReq,
    ) -> Result<Option<LocalBotGroupMember>, String> {
        let clean_bot = req.bot_id.trim();
        if clean_bot.is_empty() {
            return Err("botId is required".to_string());
        }
        let mut guard = self.data.write();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return Ok(None);
        }
        let role = req
            .role
            .map(|r| r.trim().to_string())
            .filter(|r| !r.is_empty())
            .unwrap_or_else(|| "member".to_string());
        let now = Utc::now().timestamp_millis();
        if let Some(existing) = guard
            .bot_group_members
            .iter_mut()
            .find(|m| m.group_id == group_id && m.bot_id == clean_bot)
        {
            existing.role = role;
            let cloned = existing.clone();
            self.persist_locked(&guard)?;
            return Ok(Some(cloned));
        }
        let member = LocalBotGroupMember {
            group_id: group_id.to_string(),
            bot_id: clean_bot.to_string(),
            role,
            joined_at: now,
        };
        guard.bot_group_members.push(member.clone());
        if let Some(g) = guard.bot_groups.iter_mut().find(|g| g.id == group_id) {
            g.updated_at = now;
        }
        self.persist_locked(&guard)?;
        Ok(Some(member))
    }

    pub fn remove_bot_group_member(&self, group_id: &str, bot_id: &str) -> Result<bool, String> {
        let mut guard = self.data.write();
        let prev = guard.bot_group_members.len();
        guard
            .bot_group_members
            .retain(|m| !(m.group_id == group_id && m.bot_id == bot_id));
        let removed = guard.bot_group_members.len() != prev;
        if removed {
            self.persist_locked(&guard)?;
        }
        Ok(removed)
    }

    pub fn list_bot_group_members(&self, group_id: &str) -> Option<Vec<LocalBotGroupMember>> {
        let guard = self.data.read();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return None;
        }
        let members = guard
            .bot_group_members
            .iter()
            .filter(|m| m.group_id == group_id)
            .cloned()
            .collect();
        Some(members)
    }

    pub fn post_bot_group_message(
        &self,
        group_id: &str,
        req: PostLocalBotGroupMessageReq,
    ) -> Result<Option<LocalBotGroupMessage>, String> {
        if req.content_text.trim().is_empty() {
            return Err("contentText is required".to_string());
        }
        let mut guard = self.data.write();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return Ok(None);
        }
        let now = Utc::now().timestamp_millis();
        let msg = LocalBotGroupMessage {
            id: format!("lgmsg_{}", Uuid::new_v4().simple()),
            group_id: group_id.to_string(),
            thread_root_id: req.thread_root_id.filter(|v| !v.trim().is_empty()),
            sender_type: req
                .sender_type
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "user".to_string()),
            sender_id: req
                .sender_id
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "local".to_string()),
            content_text: req.content_text,
            metadata_json: req
                .metadata_json
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "{}".to_string()),
            created_at: now,
        };
        guard.bot_group_messages.push(msg.clone());
        if let Some(g) = guard.bot_groups.iter_mut().find(|g| g.id == group_id) {
            g.updated_at = now;
        }
        self.persist_locked(&guard)?;
        Ok(Some(msg))
    }

    pub fn list_bot_group_messages(
        &self,
        group_id: &str,
        thread_root_id: Option<&str>,
    ) -> Option<Vec<LocalBotGroupMessage>> {
        let guard = self.data.read();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return None;
        }
        let clean_root = thread_root_id.map(str::trim).filter(|s| !s.is_empty());
        let mut msgs: Vec<LocalBotGroupMessage> = guard
            .bot_group_messages
            .iter()
            .filter(|m| {
                m.group_id == group_id
                    && match clean_root {
                        Some(root) => {
                            m.thread_root_id.as_deref() == Some(root) || m.id == root
                        }
                        None => true,
                    }
            })
            .cloned()
            .collect();
        msgs.sort_by_key(|m| m.created_at);
        Some(msgs)
    }

    pub fn create_bot_group_plan(
        &self,
        group_id: &str,
        req: CreateLocalBotGroupPlanReq,
    ) -> Result<Option<LocalBotGroupPlanWithSteps>, String> {
        let clean_title = req.title.trim();
        if clean_title.is_empty() {
            return Err("Plan title is required".to_string());
        }
        let mut guard = self.data.write();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return Ok(None);
        }
        let now = Utc::now().timestamp_millis();
        let plan_id = format!("lplan_{}", Uuid::new_v4().simple());
        let plan = LocalBotGroupPlan {
            id: plan_id.clone(),
            group_id: group_id.to_string(),
            title: clean_title.to_string(),
            status: "PENDING".to_string(),
            created_at: now,
            updated_at: now,
        };
        guard.bot_groups.iter_mut().for_each(|g| {
            if g.id == group_id {
                g.updated_at = now;
            }
        });
        guard.bot_group_plans.insert(0, plan.clone());
        let mut steps = Vec::new();
        for (idx, item) in req.steps.into_iter().enumerate() {
            let desc = item.description.trim();
            if desc.is_empty() {
                continue;
            }
            let step = LocalBotGroupPlanStep {
                id: format!("lstep_{}", Uuid::new_v4().simple()),
                plan_id: plan_id.clone(),
                seq: (idx + 1) as i32,
                description: desc.to_string(),
                assignee_bot_id: item.assignee_bot_id.filter(|v| !v.trim().is_empty()),
                status: "PENDING".to_string(),
                updated_at: now,
            };
            guard.bot_group_plan_steps.push(step.clone());
            steps.push(step);
        }
        self.persist_locked(&guard)?;
        Ok(Some(LocalBotGroupPlanWithSteps { plan, steps }))
    }

    pub fn list_bot_group_plans(&self, group_id: &str) -> Option<Vec<LocalBotGroupPlanWithSteps>> {
        let guard = self.data.read();
        if !guard.bot_groups.iter().any(|g| g.id == group_id) {
            return None;
        }
        let mut plans: Vec<LocalBotGroupPlan> = guard
            .bot_group_plans
            .iter()
            .filter(|p| p.group_id == group_id)
            .cloned()
            .collect();
        plans.sort_by_key(|p| std::cmp::Reverse(p.updated_at));
        let out = plans
            .into_iter()
            .map(|plan| {
                let mut steps: Vec<LocalBotGroupPlanStep> = guard
                    .bot_group_plan_steps
                    .iter()
                    .filter(|s| s.plan_id == plan.id)
                    .cloned()
                    .collect();
                steps.sort_by_key(|s| s.seq);
                LocalBotGroupPlanWithSteps { plan, steps }
            })
            .collect();
        Some(out)
    }

    pub fn update_bot_group_plan_step_status(
        &self,
        group_id: &str,
        plan_id: &str,
        step_id: &str,
        status: &str,
    ) -> Result<Option<LocalBotGroupPlanStep>, String> {
        let next_status = status.trim().to_uppercase();
        if next_status.is_empty() {
            return Err("status is required".to_string());
        }
        let mut guard = self.data.write();
        if !guard
            .bot_group_plans
            .iter()
            .any(|p| p.id == plan_id && p.group_id == group_id)
        {
            return Ok(None);
        }
        let now = Utc::now().timestamp_millis();
        let Some(step_pos) = guard
            .bot_group_plan_steps
            .iter()
            .position(|s| s.id == step_id && s.plan_id == plan_id)
        else {
            return Ok(None);
        };
        guard.bot_group_plan_steps[step_pos].status = next_status;
        guard.bot_group_plan_steps[step_pos].updated_at = now;
        let updated_step = guard.bot_group_plan_steps[step_pos].clone();

        let step_statuses: Vec<String> = guard
            .bot_group_plan_steps
            .iter()
            .filter(|s| s.plan_id == plan_id)
            .map(|s| s.status.clone())
            .collect();
        let derived_plan_status = if !step_statuses.is_empty()
            && step_statuses.iter().all(|s| s == "COMPLETED")
        {
            "COMPLETED"
        } else if step_statuses.iter().any(|s| s == "RUNNING") {
            "RUNNING"
        } else if step_statuses.iter().any(|s| s == "FAILED") {
            "FAILED"
        } else if step_statuses.iter().any(|s| s == "COMPLETED") {
            "IN_PROGRESS"
        } else {
            "PENDING"
        };
        if let Some(plan) = guard.bot_group_plans.iter_mut().find(|p| p.id == plan_id) {
            plan.status = derived_plan_status.to_string();
            plan.updated_at = now;
        }
        self.persist_locked(&guard)?;
        Ok(Some(updated_step))
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::local_store::tests::temp_store_path;
    use crate::local_store::{CreateLocalBotGroupPlanStepInput, UpsertLocalBotReq};

    #[test]
    fn bot_groups_members_messages_and_plans_roundtrip() {
        let path = temp_store_path("bot-groups");
        let store = LocalWorkspaceStore::open_at(&path);

        let bot = store
            .create_bot(UpsertLocalBotReq {
                name: "Planner".into(),
                system_instructions: Some(Some("Break down complex engineering tasks.".into())),
                default_harness: Some("codex".into()),
                ..Default::default()
            })
            .unwrap();

        let grp = store
            .create_bot_group(CreateLocalBotGroupReq {
                name: "Architecture Guild".into(),
                description: Some("Design reviews".into()),
            })
            .unwrap();
        assert_eq!(store.list_bot_groups().len(), 1);

        let member = store
            .add_bot_group_member(
                &grp.id,
                AddLocalBotGroupMemberReq {
                    bot_id: bot.id.clone(),
                    role: Some("lead".into()),
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(member.role, "lead");
        assert_eq!(store.list_bot_group_members(&grp.id).unwrap().len(), 1);

        let msg = store
            .post_bot_group_message(
                &grp.id,
                PostLocalBotGroupMessageReq {
                    thread_root_id: None,
                    sender_type: Some("bot".into()),
                    sender_id: Some(bot.id.clone()),
                    content_text: "Reviewed architecture".into(),
                    metadata_json: None,
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(msg.sender_id, bot.id);
        assert_eq!(store.list_bot_group_messages(&grp.id, None).unwrap().len(), 1);

        let plan = store
            .create_bot_group_plan(
                &grp.id,
                CreateLocalBotGroupPlanReq {
                    title: "API Audit".into(),
                    steps: vec![CreateLocalBotGroupPlanStepInput {
                        description: "Check endpoints".into(),
                        assignee_bot_id: Some(bot.id.clone()),
                    }],
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(plan.steps.len(), 1);

        let done = store
            .update_bot_group_plan_step_status(&grp.id, &plan.plan.id, &plan.steps[0].id, "COMPLETED")
            .unwrap()
            .unwrap();
        assert_eq!(done.status, "COMPLETED");
        let refreshed_plans = store.list_bot_group_plans(&grp.id).unwrap();
        assert_eq!(refreshed_plans[0].plan.status, "COMPLETED");

        assert!(store.remove_bot_group_member(&grp.id, &bot.id).unwrap());
        assert!(store.delete_bot_group(&grp.id).unwrap());
        assert_eq!(store.list_bot_groups().len(), 0);
        let _ = fs::remove_file(&path);
    }
}
