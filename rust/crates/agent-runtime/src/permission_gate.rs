use chrono::Utc;
use mateone_collections::{FxHashMap, FxHashSet, Mutex};
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionRiskLevel {
    Low,
    Medium,
    High,
    Critical,
}

impl PermissionRiskLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Critical => "critical",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PermissionOption {
    pub option_id: String,
    pub label: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PendingPermissionRequest {
    pub request_id: String,
    pub turn_id: String,
    pub session_id: Option<String>,
    pub harness: String,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub risk_level: PermissionRiskLevel,
    pub risk_reasons: Vec<String>,
    pub options: Vec<PermissionOption>,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionDecision {
    AllowOnce,
    AllowSession,
    Reject,
}

impl PermissionDecision {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::AllowOnce => "allow_once",
            Self::AllowSession => "allow_session",
            Self::Reject => "reject",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionResolution {
    pub decision: PermissionDecision,
    #[serde(default)]
    pub option_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptDecision {
    AutoAllow,
    AutoReject,
    AiReview,
    PromptUser,
}

pub fn assess_permission_risk(
    kind: &str,
    title: &str,
    detail: &str,
) -> (PermissionRiskLevel, Vec<String>) {
    let combined = format!("{kind}\n{title}\n{detail}").to_ascii_lowercase();
    let mut reasons = Vec::new();
    let mut level = PermissionRiskLevel::Low;

    let critical_rules: &[(&str, &str)] = &[
        ("rm -rf", "Recursive force delete (rm -rf)"),
        ("rm -fr", "Recursive force delete (rm -fr)"),
        ("mkfs", "Filesystem format command (mkfs)"),
        ("dd if=", "Raw block write (dd if=)"),
        ("git push --force", "Force push rewrites remote history"),
        ("git push -f", "Force push rewrites remote history"),
        ("git reset --hard", "Hard reset discards uncommitted changes"),
        ("drop table", "Destructive SQL DROP TABLE"),
        ("drop database", "Destructive SQL DROP DATABASE"),
        ("truncate table", "Destructive SQL TRUNCATE TABLE"),
        ("chmod 777", "World-writable permission change (chmod 777)"),
        ("sudo ", "Elevated privilege execution (sudo)"),
    ];
    for (needle, reason) in critical_rules {
        if combined.contains(needle) {
            level = PermissionRiskLevel::Critical;
            reasons.push((*reason).to_string());
        }
    }
    if (combined.contains("curl ") || combined.contains("wget ")) && combined.contains("| sh") {
        level = PermissionRiskLevel::Critical;
        reasons.push("Remote script pipe execution (| sh)".to_string());
    }
    if (combined.contains("curl ") || combined.contains("wget ")) && combined.contains("| bash") {
        level = PermissionRiskLevel::Critical;
        reasons.push("Remote script pipe execution (| bash)".to_string());
    }

    let high_rules: &[(&str, &str)] = &[
        ("git clean", "Removes untracked workspace files (git clean)"),
        ("git checkout -- .", "Discards unstaged modifications"),
        ("delete from", "SQL DELETE FROM mutation"),
        ("kill -9", "Force-terminates process (kill -9)"),
        (".env", "Accesses or modifies environment secrets (.env)"),
        (".ssh", "Touches SSH keys or config (.ssh)"),
        ("id_rsa", "Touches private key file (id_rsa)"),
        ("credentials", "References credentials store"),
        ("secrets", "References secrets configuration"),
        ("npm publish", "Publishes package to registry (npm publish)"),
        ("cargo publish", "Publishes crate to registry (cargo publish)"),
        ("curl -d", "Sends data over network (curl -d)"),
        ("curl --data", "Sends data over network (curl --data)"),
        ("scp ", "Copies files to remote host (scp)"),
        ("rsync ", "Syncs files to remote host (rsync)"),
        ("nc ", "Opens raw network socket (nc)"),
    ];
    for (needle, reason) in high_rules {
        if combined.contains(needle) {
            if level < PermissionRiskLevel::High {
                level = PermissionRiskLevel::High;
            }
            reasons.push((*reason).to_string());
        }
    }

    let kind_lower = kind.to_ascii_lowercase();
    let title_lower = title.to_ascii_lowercase();
    let is_write_or_exec = kind_lower.contains("command")
        || kind_lower.contains("bash")
        || kind_lower.contains("shell")
        || kind_lower.contains("file_change")
        || kind_lower.contains("write")
        || kind_lower.contains("edit")
        || kind_lower.contains("patch")
        || kind_lower.contains("delete")
        || title_lower.contains("command")
        || title_lower.contains("write")
        || title_lower.contains("edit");

    let detail_lower = detail.trim().to_ascii_lowercase();
    let has_shell_mutation_tokens = detail_lower.contains('>')
        || detail_lower.contains('|')
        || detail_lower.contains(';')
        || detail_lower.contains("&&")
        || detail_lower.contains("||")
        || detail_lower.contains("$(");
    let safe_read_cmd = !has_shell_mutation_tokens
        && [
            "git status",
            "git diff",
            "git log",
            "git show",
            "git branch",
            "ls",
            "pwd",
            "cat ",
            "head ",
            "tail ",
            "rg ",
            "find ",
            "grep ",
        ]
        .iter()
        .any(|p| detail_lower == *p || detail_lower.starts_with(p));

    let is_read_only_orchestration = !is_write_or_exec
        && [
            "list_workers",
            "get_worker",
            "worker_status",
            "list_subagents",
            "list_tasks",
            "list_teams",
            "read_worker",
        ]
        .iter()
        .any(|needle| kind_lower.contains(needle) || title_lower.contains(needle));

    let is_read_only = safe_read_cmd
        || is_read_only_orchestration
        || ((kind_lower.contains("read")
            || kind_lower.contains("search")
            || kind_lower.contains("list")
            || kind_lower.contains("grep")
            || kind_lower.contains("glob"))
            && !is_write_or_exec);

    if level == PermissionRiskLevel::Low {
        if safe_read_cmd {
            // Keep Low risk for read-only inspection commands.
        } else if is_write_or_exec {
            level = PermissionRiskLevel::Medium;
            reasons.push("Mutates workspace files or executes shell command".to_string());
        } else if !is_read_only && !combined.trim().is_empty() {
            level = PermissionRiskLevel::Medium;
            reasons.push("Requires external tool or runtime action".to_string());
        }
    }

    (level, reasons)
}

pub fn should_prompt_interactively(
    perm_mode: &str,
    risk: PermissionRiskLevel,
    interactive: bool,
) -> PromptDecision {
    if !interactive {
        return if perm_mode == "plan" {
            PromptDecision::AutoReject
        } else {
            PromptDecision::AutoAllow
        };
    }

    match perm_mode {
        "plan" => match risk {
            PermissionRiskLevel::Low => PromptDecision::AutoAllow,
            _ => PromptDecision::AutoReject,
        },
        "bypassPermissions" => PromptDecision::AutoAllow,
        "auto" => match risk {
            PermissionRiskLevel::Low => PromptDecision::AutoAllow,
            PermissionRiskLevel::Medium | PermissionRiskLevel::High => PromptDecision::AiReview,
            PermissionRiskLevel::Critical => PromptDecision::PromptUser,
        },
        "acceptEdits" => match risk {
            PermissionRiskLevel::Low | PermissionRiskLevel::Medium => PromptDecision::AutoAllow,
            PermissionRiskLevel::High | PermissionRiskLevel::Critical => PromptDecision::PromptUser,
        },
        _ => match risk {
            PermissionRiskLevel::Low => PromptDecision::AutoAllow,
            PermissionRiskLevel::Medium
            | PermissionRiskLevel::High
            | PermissionRiskLevel::Critical => PromptDecision::PromptUser,
        },
    }
}

pub fn build_permission_fingerprint(kind: &str, title: &str, detail: &str) -> String {
    let raw = if !detail.trim().is_empty() {
        detail.trim()
    } else {
        title.trim()
    };
    let head = raw
        .split_whitespace()
        .take(2)
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    format!("{}:{}", kind.trim().to_ascii_lowercase(), head)
}

#[derive(Default)]
pub struct PermissionGate {
    pending: Mutex<FxHashMap<String, (PendingPermissionRequest, oneshot::Sender<PermissionResolution>)>>,
    session_grants: Mutex<FxHashSet<String>>,
}

impl PermissionGate {
    pub fn new() -> Self {
        Self::default()
    }

    fn grant_key(scope: &str, kind: &str, fingerprint: &str) -> String {
        format!("{scope}::{kind}::{fingerprint}")
    }

    pub fn is_session_granted(&self, scope: &str, kind: &str, fingerprint: &str) -> bool {
        let key = Self::grant_key(scope, kind, fingerprint);
        self.session_grants.lock().contains(&key)
    }

    pub fn register_request(
        &self,
        req: PendingPermissionRequest,
    ) -> oneshot::Receiver<PermissionResolution> {
        let (tx, rx) = oneshot::channel();
        self.pending.lock().insert(req.request_id.clone(), (req, tx));
        rx
    }

    pub fn resolve(
        &self,
        request_id: &str,
        scope: Option<&str>,
        resolution: PermissionResolution,
    ) -> Result<PendingPermissionRequest, String> {
        let entry = self
            .pending
            .lock()
            .remove(request_id)
            .ok_or_else(|| format!("Permission request '{request_id}' not found or expired"))?;
        let (req, tx) = entry;
        if resolution.decision == PermissionDecision::AllowSession {
            let eff_scope = scope
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or(req.session_id.as_deref())
                .unwrap_or(&req.turn_id);
            let fp = build_permission_fingerprint(&req.kind, &req.title, &req.detail);
            self.session_grants
                .lock()
                .insert(Self::grant_key(eff_scope, &req.kind, &fp));
        }
        let _ = tx.send(resolution);
        Ok(req)
    }

    pub fn list_pending(&self, turn_id: Option<&str>) -> Vec<PendingPermissionRequest> {
        let map = self.pending.lock();
        let mut out: Vec<PendingPermissionRequest> = map
            .values()
            .filter(|(req, _)| turn_id.is_none_or(|tid| req.turn_id == tid))
            .map(|(req, _)| req.clone())
            .collect();
        out.sort_by_key(|r| r.created_at_ms);
        out
    }

    pub fn pending_count(&self) -> usize {
        self.pending.lock().len()
    }

    pub fn cancel_for_turn(&self, turn_id: &str) -> usize {
        let mut map = self.pending.lock();
        let ids: Vec<String> = map
            .iter()
            .filter(|(_, (req, _))| req.turn_id == turn_id)
            .map(|(id, _)| id.clone())
            .collect();
        let mut count = 0usize;
        for id in ids {
            if let Some((_, tx)) = map.remove(&id) {
                let _ = tx.send(PermissionResolution {
                    decision: PermissionDecision::Reject,
                    option_id: None,
                });
                count += 1;
            }
        }
        count
    }
}

pub fn now_millis() -> i64 {
    Utc::now().timestamp_millis()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_risk_levels_accurately() {
        let (low, _) = assess_permission_risk("read_file", "Read Cargo.toml", "Cargo.toml");
        assert_eq!(low, PermissionRiskLevel::Low);

        let (med, _) = assess_permission_risk("command", "Run tests", "cargo test -p mateone");
        assert_eq!(med, PermissionRiskLevel::Medium);

        let (high, reasons) = assess_permission_risk("write", "Edit .env", "write .env.local");
        assert_eq!(high, PermissionRiskLevel::High);
        assert!(!reasons.is_empty());

        let (crit, _) = assess_permission_risk("command", "Clean", "rm -rf /tmp/demo");
        assert_eq!(crit, PermissionRiskLevel::Critical);
    }

    #[test]
    fn evaluates_permission_prompt_matrix() {
        assert_eq!(
            should_prompt_interactively("default", PermissionRiskLevel::Low, true),
            PromptDecision::AutoAllow
        );
        assert_eq!(
            should_prompt_interactively("default", PermissionRiskLevel::Medium, true),
            PromptDecision::PromptUser
        );
        assert_eq!(
            should_prompt_interactively("acceptEdits", PermissionRiskLevel::Medium, true),
            PromptDecision::AutoAllow
        );
        assert_eq!(
            should_prompt_interactively("acceptEdits", PermissionRiskLevel::High, true),
            PromptDecision::PromptUser
        );
        assert_eq!(
            should_prompt_interactively("bypassPermissions", PermissionRiskLevel::Critical, true),
            PromptDecision::AutoAllow
        );
        assert_eq!(
            should_prompt_interactively("auto", PermissionRiskLevel::Low, true),
            PromptDecision::AutoAllow
        );
        assert_eq!(
            should_prompt_interactively("auto", PermissionRiskLevel::Medium, true),
            PromptDecision::AiReview
        );
        assert_eq!(
            should_prompt_interactively("auto", PermissionRiskLevel::High, true),
            PromptDecision::AiReview
        );
        assert_eq!(
            should_prompt_interactively("auto", PermissionRiskLevel::Critical, true),
            PromptDecision::PromptUser
        );
        assert_eq!(
            should_prompt_interactively("plan", PermissionRiskLevel::Medium, true),
            PromptDecision::AutoReject
        );
        assert_eq!(
            should_prompt_interactively("default", PermissionRiskLevel::Critical, false),
            PromptDecision::AutoAllow
        );
    }

    #[test]
    fn treats_read_only_worker_inspection_as_low_risk() {
        for (kind, title) in [
            ("list_workers", "List team workers"),
            ("tool", "worker_status check"),
            ("get_worker", "Inspect worker output"),
            ("list_subagents", "List active subagents"),
            ("list_tasks", "List tasks"),
            ("list_teams", "List teams"),
            ("read_worker", "Read worker report"),
        ] {
            let (risk, _) = assess_permission_risk(kind, title, "{}");
            assert_eq!(risk, PermissionRiskLevel::Low, "expected Low for {kind} / {title}");
            assert_eq!(
                should_prompt_interactively("auto", risk, true),
                PromptDecision::AutoAllow
            );
        }
    }

    #[tokio::test]
    async fn gate_registers_resolves_caches_session_grant_and_cancels() {
        let gate = PermissionGate::new();
        let req = PendingPermissionRequest {
            request_id: "perm_1".into(),
            turn_id: "turn_1".into(),
            session_id: Some("sess_1".into()),
            harness: "codex".into(),
            kind: "command".into(),
            title: "Run cargo test".into(),
            detail: "cargo test --workspace".into(),
            risk_level: PermissionRiskLevel::Medium,
            risk_reasons: vec!["Shell command".into()],
            options: vec![],
            created_at_ms: now_millis(),
        };
        let fp = build_permission_fingerprint(&req.kind, &req.title, &req.detail);
        assert!(!gate.is_session_granted("sess_1", &req.kind, &fp));

        let rx = gate.register_request(req.clone());
        assert_eq!(gate.pending_count(), 1);
        assert_eq!(gate.list_pending(Some("turn_1")).len(), 1);

        gate.resolve(
            "perm_1",
            Some("sess_1"),
            PermissionResolution {
                decision: PermissionDecision::AllowSession,
                option_id: Some("allow_always".into()),
            },
        )
        .unwrap();

        let res = rx.await.unwrap();
        assert_eq!(res.decision, PermissionDecision::AllowSession);
        assert!(gate.is_session_granted("sess_1", &req.kind, &fp));
        assert_eq!(gate.pending_count(), 0);

        let req2 = PendingPermissionRequest {
            request_id: "perm_2".into(),
            turn_id: "turn_2".into(),
            ..req
        };
        let rx2 = gate.register_request(req2);
        assert_eq!(gate.cancel_for_turn("turn_2"), 1);
        assert_eq!(rx2.await.unwrap().decision, PermissionDecision::Reject);
    }
}
