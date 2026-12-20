use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HarnessKind {
    ClaudeCode,
    Codex,
    Pi,
    Acp,
    AgentScope,
    Native,
}

impl HarnessKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude-code",
            Self::Codex => "codex",
            Self::Pi => "pi",
            Self::Acp => "acp",
            Self::AgentScope => "agentscope",
            Self::Native => "native",
        }
    }

    pub fn all() -> &'static [Self] {
        &[
            Self::ClaudeCode,
            Self::Codex,
            Self::Pi,
            Self::Acp,
            Self::AgentScope,
            Self::Native,
        ]
    }

    pub fn from_str_lossy(raw: &str) -> Option<Self> {
        match raw.trim().to_lowercase().as_str() {
            "claude" | "claude-code" => Some(Self::ClaudeCode),
            "codex" => Some(Self::Codex),
            "pi" => Some(Self::Pi),
            "acp" => Some(Self::Acp),
            "agentscope" => Some(Self::AgentScope),
            "native" => Some(Self::Native),
            other if !other.is_empty() => Some(Self::Acp),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HarnessDescriptor {
    pub kind: HarnessKind,
    pub id: String,
    pub display_name: String,
    pub supports_worktrees: bool,
    pub supports_cross_harness_handoff: bool,
    pub supports_streaming: bool,
    pub supports_tool_calling: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TurnRequest {
    pub prompt: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub system_prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TurnEvent {
    TurnStarted {
        turn_id: String,
        harness: HarnessKind,
    },
    TextDelta {
        turn_id: String,
        delta: String,
    },
    ToolCall {
        turn_id: String,
        tool_name: String,
        arguments_json: String,
    },
    ToolResult {
        turn_id: String,
        tool_name: String,
        output: String,
        is_error: bool,
    },
    TurnCompleted {
        turn_id: String,
        harness: HarnessKind,
        final_text: String,
        input_tokens: u64,
        output_tokens: u64,
    },
}

fn sanitize_prompt_preview(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len().min(512));
    let mut rest = raw;
    while let Some(start) = rest.find("<attached-image") {
        out.push_str(&rest[..start]);
        if let Some(end_rel) = rest[start..].find("</attached-image>") {
            out.push_str("[attached image] ");
            rest = &rest[start + end_rel + "</attached-image>".len()..];
        } else {
            out.push_str("[attached image]");
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    let trimmed = out.trim();
    if trimmed.chars().count() > 400 {
        let head: String = trimmed.chars().take(400).collect();
        format!("{head}...")
    } else {
        trimmed.to_string()
    }
}

pub trait HarnessAdapter: Send + Sync {
    fn descriptor(&self) -> HarnessDescriptor;

    fn execute_turn(&self, session_id: &str, cwd: &str, req: &TurnRequest) -> Vec<TurnEvent> {
        let desc = self.descriptor();
        let turn_id = format!("turn_{}", &Uuid::new_v4().simple().to_string()[..12]);
        let model = req.model.as_deref().unwrap_or("default");
        let preview = sanitize_prompt_preview(&req.prompt);
        let reply = format!(
            "[{}|{}|{}] Processed prompt in '{}': {}",
            desc.id,
            model,
            session_id,
            cwd,
            preview
        );
        let in_toks = (preview.len() / 4).max(1) as u64;
        let out_toks = (reply.len() / 4).max(1) as u64;
        vec![
            TurnEvent::TurnStarted {
                turn_id: turn_id.clone(),
                harness: desc.kind,
            },
            TurnEvent::TextDelta {
                turn_id: turn_id.clone(),
                delta: reply.clone(),
            },
            TurnEvent::TurnCompleted {
                turn_id,
                harness: desc.kind,
                final_text: reply,
                input_tokens: in_toks,
                output_tokens: out_toks,
            },
        ]
    }
}

pub struct BuiltinHarnessAdapter {
    descriptor: HarnessDescriptor,
}

impl BuiltinHarnessAdapter {
    pub fn for_kind(kind: HarnessKind) -> Self {
        let display_name = match kind {
            HarnessKind::ClaudeCode => "Claude Code",
            HarnessKind::Codex => "Codex",
            HarnessKind::Pi => "Pi Coding Agent",
            HarnessKind::Acp => "ACP Protocol",
            HarnessKind::AgentScope => "AgentScope Java",
            HarnessKind::Native => "MateOne Native",
        };
        Self {
            descriptor: HarnessDescriptor {
                kind,
                id: kind.as_str().to_string(),
                display_name: display_name.to_string(),
                supports_worktrees: true,
                supports_cross_harness_handoff: true,
                supports_streaming: true,
                supports_tool_calling: true,
            },
        }
    }
}

impl HarnessAdapter for BuiltinHarnessAdapter {
    fn descriptor(&self) -> HarnessDescriptor {
        self.descriptor.clone()
    }
}

pub struct HarnessRouter {
    adapters: Vec<Box<dyn HarnessAdapter>>,
}

impl Default for HarnessRouter {
    fn default() -> Self {
        Self::new()
    }
}

impl HarnessRouter {
    pub fn new() -> Self {
        let adapters: Vec<Box<dyn HarnessAdapter>> = HarnessKind::all()
            .iter()
            .map(|&k| Box::new(BuiltinHarnessAdapter::for_kind(k)) as Box<dyn HarnessAdapter>)
            .collect();
        Self { adapters }
    }

    pub fn descriptors(&self) -> Vec<HarnessDescriptor> {
        self.adapters.iter().map(|a| a.descriptor()).collect()
    }

    pub fn resolve(&self, kind: HarnessKind) -> &dyn HarnessAdapter {
        self.adapters
            .iter()
            .find(|a| a.descriptor().kind == kind)
            .map(AsRef::as_ref)
            .expect("all built-in HarnessKind variants are registered")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn router_registers_all_six_harnesses_and_executes_turn() {
        let router = HarnessRouter::new();
        assert_eq!(router.descriptors().len(), 6);
        let events = router.resolve(HarnessKind::ClaudeCode).execute_turn(
            "sess_1",
            "/tmp/workspace",
            &TurnRequest {
                prompt: "Analyze Cargo.toml".into(),
                model: Some("claude-sonnet-4-6".into()),
                system_prompt: None,
            },
        );
        assert_eq!(events.len(), 3);
        assert!(matches!(events[0], TurnEvent::TurnStarted { .. }));
        assert!(matches!(events[2], TurnEvent::TurnCompleted { .. }));
    }

    #[test]
    fn sanitize_prompt_preview_strips_attached_image_base64() {
        let raw = r#"<attached-image name="shot.png" mime="image/png" data-url="data:image/png;base64,iVBORw0KGgoAAAANS">[attached image]</attached-image> What is this?"#;
        let sanitized = sanitize_prompt_preview(raw);
        assert!(!sanitized.contains("<attached-image"));
        assert!(!sanitized.contains("iVBORw0KGgo"));
        assert!(sanitized.contains("[attached image]"));
        assert!(sanitized.contains("What is this?"));
    }
}
