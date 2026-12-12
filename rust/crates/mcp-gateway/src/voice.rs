use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DictationState {
    Idle,
    Listening,
    Transcribing,
    Refining,
    Completed,
    Cancelled,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RefinementGuardResult {
    pub accepted: bool,
    pub final_text: String,
    pub reason: String,
    pub length_ratio: f64,
}

pub fn evaluate_refinement_guard(raw_transcript: &str, refined_transcript: &str) -> RefinementGuardResult {
    let raw = raw_transcript.trim();
    let refined = refined_transcript.trim();
    if raw.is_empty() {
        return RefinementGuardResult {
            accepted: false,
            final_text: String::new(),
            reason: "raw transcript is empty".to_string(),
            length_ratio: 0.0,
        };
    }
    if refined.is_empty() {
        return RefinementGuardResult {
            accepted: false,
            final_text: raw.to_string(),
            reason: "refinement produced empty output; keeping raw transcript".to_string(),
            length_ratio: 0.0,
        };
    }
    let ratio = refined.chars().count() as f64 / raw.chars().count() as f64;
    if !(0.35..=2.5).contains(&ratio) {
        return RefinementGuardResult {
            accepted: false,
            final_text: raw.to_string(),
            reason: format!(
                "refinement length ratio {:.2} outside safe bounds [0.35, 2.50]; keeping raw transcript",
                ratio
            ),
            length_ratio: ratio,
        };
    }
    RefinementGuardResult {
        accepted: true,
        final_text: refined.to_string(),
        reason: "accepted".to_string(),
        length_ratio: ratio,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictationSession {
    pub id: String,
    pub state: DictationState,
    pub raw_transcript: Option<String>,
    pub final_transcript: Option<String>,
    pub last_error: Option<String>,
}

impl DictationSession {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            state: DictationState::Idle,
            raw_transcript: None,
            final_transcript: None,
            last_error: None,
        }
    }

    pub fn start_listening(&mut self) -> Result<(), String> {
        match self.state {
            DictationState::Idle | DictationState::Completed | DictationState::Cancelled | DictationState::Error => {
                self.state = DictationState::Listening;
                self.raw_transcript = None;
                self.final_transcript = None;
                self.last_error = None;
                Ok(())
            }
            _ => Err(format!("Cannot start listening from state {:?}", self.state)),
        }
    }

    pub fn stop_and_transcribe(&mut self, raw: impl Into<String>) -> Result<(), String> {
        if self.state != DictationState::Listening {
            return Err(format!("Cannot transcribe from state {:?}", self.state));
        }
        self.raw_transcript = Some(raw.into());
        self.state = DictationState::Transcribing;
        Ok(())
    }

    pub fn enter_refining(&mut self) -> Result<(), String> {
        if self.state != DictationState::Transcribing {
            return Err(format!("Cannot enter refining from state {:?}", self.state));
        }
        self.state = DictationState::Refining;
        Ok(())
    }

    pub fn apply_refinement(&mut self, refined: &str) -> Result<RefinementGuardResult, String> {
        if self.state != DictationState::Transcribing && self.state != DictationState::Refining {
            return Err(format!("Cannot apply refinement from state {:?}", self.state));
        }
        let raw = self.raw_transcript.as_deref().unwrap_or("");
        let result = evaluate_refinement_guard(raw, refined);
        self.final_transcript = Some(result.final_text.clone());
        self.state = DictationState::Completed;
        Ok(result)
    }

    pub fn cancel(&mut self) {
        self.state = DictationState::Cancelled;
    }

    pub fn fail(&mut self, message: impl Into<String>) {
        self.last_error = Some(message.into());
        self.state = DictationState::Error;
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct VoiceCallPricingRequest {
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub audio_input_seconds: f64,
    #[serde(default)]
    pub audio_output_seconds: f64,
    #[serde(default)]
    pub text_input_tokens: u64,
    #[serde(default)]
    pub text_output_tokens: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VoiceCallCostEstimate {
    pub model: String,
    pub audio_input_usd: f64,
    pub audio_output_usd: f64,
    pub text_usd: f64,
    pub total_usd: f64,
}

fn round6(value: f64) -> f64 {
    (value * 1_000_000.0).round() / 1_000_000.0
}

pub fn estimate_voice_call_cost(req: &VoiceCallPricingRequest) -> VoiceCallCostEstimate {
    let model_norm = if req.model.trim().is_empty() {
        "gpt-realtime".to_string()
    } else {
        req.model.trim().to_string()
    };
    let lower = model_norm.to_ascii_lowercase();
    let (in_per_min, out_per_min, text_in_per_1m, text_out_per_1m) = if lower.contains("gemini-live") {
        (0.015, 0.06, 0.35, 1.50)
    } else if lower.contains("gpt-4o-realtime") || lower.contains("gpt-realtime") {
        (0.06, 0.24, 5.00, 20.00)
    } else {
        (0.04, 0.16, 2.50, 10.00)
    };

    let audio_in = (req.audio_input_seconds.max(0.0) / 60.0) * in_per_min;
    let audio_out = (req.audio_output_seconds.max(0.0) / 60.0) * out_per_min;
    let text = (req.text_input_tokens as f64 / 1_000_000.0) * text_in_per_1m
        + (req.text_output_tokens as f64 / 1_000_000.0) * text_out_per_1m;
    let total = audio_in + audio_out + text;

    VoiceCallCostEstimate {
        model: model_norm,
        audio_input_usd: round6(audio_in),
        audio_output_usd: round6(audio_out),
        text_usd: round6(text),
        total_usd: round6(total),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictation_state_machine_and_refinement_guard() {
        let mut sess = DictationSession::new("dict-1");
        assert!(sess.stop_and_transcribe("oops").is_err());

        sess.start_listening().expect("idle -> listening");
        sess.stop_and_transcribe("open the dashboard and show metrics")
            .expect("listening -> transcribing");
        sess.enter_refining().expect("transcribing -> refining");

        let rejected = sess.apply_refinement("ok").expect("guard runs cleanly");
        assert!(!rejected.accepted);
        assert_eq!(rejected.final_text, "open the dashboard and show metrics");
        assert_eq!(sess.state, DictationState::Completed);

        sess.start_listening().expect("completed -> listening");
        sess.stop_and_transcribe("open dashboard metrics now").unwrap();
        let accepted = sess
            .apply_refinement("Open dashboard metrics now.")
            .unwrap();
        assert!(accepted.accepted);
        assert_eq!(accepted.final_text, "Open dashboard metrics now.");
    }

    #[test]
    fn calculates_deterministic_voice_pricing() {
        let est = estimate_voice_call_cost(&VoiceCallPricingRequest {
            model: "gpt-4o-realtime".to_string(),
            audio_input_seconds: 60.0,
            audio_output_seconds: 30.0,
            text_input_tokens: 1_000,
            text_output_tokens: 500,
        });
        assert!((est.audio_input_usd - 0.06).abs() < 1e-6);
        assert!((est.audio_output_usd - 0.12).abs() < 1e-6);
        assert!(est.total_usd > 0.19);
    }
}
