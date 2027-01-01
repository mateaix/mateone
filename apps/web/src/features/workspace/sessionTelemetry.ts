import type { SessionMessage } from './workspaceTypes';

export interface ContextBreakdown {
  userTokens: number;
  assistantTokens: number;
  thinkingTokens: number;
  attachmentTokens: number;
  systemTokens: number;
}

export interface SessionTelemetrySummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latestContextTokens: number;
  turnCount: number;
  costUsd: number;
  baselineCostUsd: number;
  savedUsd: number;
  contextLimit: number;
  contextPct: number;
  tokensPerSec: number | null;
  contextBreakdown: ContextBreakdown;
}

interface ParsedUsageFields {
  inputTokens?: number;
  outputTokens?: number;
  costUsdMicros?: number;
  engine?: string;
}

function estimateTokenRatePer1k(modelHint: string, engineHint: string): { inUsd: number; outUsd: number } {
  const lower = `${modelHint} ${engineHint}`.toLowerCase();
  if (
    lower.includes('ollama') ||
    lower.includes('lmstudio') ||
    lower.includes('llamacpp') ||
    lower.includes('rust-llm-bridge/local')
  ) {
    return { inUsd: 0, outUsd: 0 };
  }
  if (lower.includes('opus')) return { inUsd: 0.015, outUsd: 0.075 };
  if (lower.includes('claude') || lower.includes('sonnet')) return { inUsd: 0.003, outUsd: 0.015 };
  if (lower.includes('haiku')) return { inUsd: 0.0008, outUsd: 0.004 };
  if (lower.includes('gpt-5') || lower.includes('codex') || lower.includes('o3')) {
    return { inUsd: 0.0025, outUsd: 0.01 };
  }
  if (lower.includes('gpt-4o') || lower.includes('openai')) return { inUsd: 0.0025, outUsd: 0.01 };
  if (lower.includes('gemini')) return { inUsd: 0.00125, outUsd: 0.005 };
  if (lower.includes('kimi')) return { inUsd: 0.0006, outUsd: 0.0025 };
  if (lower.includes('deepseek') || lower.includes('qwen')) return { inUsd: 0.0003, outUsd: 0.0011 };
  return { inUsd: 0.001, outUsd: 0.004 };
}

export function resolveContextLimit(modelHint?: string | null): number {
  const lower = (modelHint ?? '').toLowerCase();
  const explicitMatch = /(?:^|[\s/:_-])(8|16|32|64)k(?:$|[\s/:_.-])|context[_-]?(\d+)k/i.exec(lower);
  if (explicitMatch) {
    const kVal = Number(explicitMatch[1] ?? explicitMatch[2]);
    if (Number.isFinite(kVal) && kVal > 0) {
      return kVal * 1024;
    }
  }
  if (lower.includes('gemini-2') || lower.includes('gemini-1.5')) return 1_000_000;
  if (lower.includes('deepseek') || lower.includes('gpt-4o') || lower.includes('kimi-k2')) {
    return 128_000;
  }
  if (
    lower.includes('local::ollama') ||
    lower.includes('local::lm-studio') ||
    lower.includes('local::llama-cpp') ||
    lower.includes('ollama') ||
    lower.includes('lm-studio') ||
    lower.includes('lmstudio') ||
    lower.includes('llama-cpp') ||
    lower.includes('llamacpp')
  ) {
    return 32_768;
  }
  return 200_000;
}

export function computeSessionTelemetry(
  messages: SessionMessage[],
  live?: {
    inputTokens: number;
    outputTokens: number;
    elapsedSec: number;
    activeModelId?: string | null;
  },
): SessionTelemetrySummary {
  let inputTokens = 0;
  let outputTokens = 0;
  let turnCount = 0;
  let costUsd = 0;
  let latestContextTokens = 0;
  let lastModelHint = live?.activeModelId ?? '';

  let userChars = 0;
  let assistantChars = 0;
  let thinkingChars = 0;
  let attachmentChars = 0;

  for (const m of messages) {
    const raw = m.contentText ?? '';
    if (m.role === 'user') {
      const attMatches = raw.match(/<(?:file|git-diff|attached-file|memory|quote)\b[^>]*>[\s\S]*?<\/(?:file|git-diff|attached-file|memory|quote)>/g) ?? [];
      const attLen = attMatches.reduce((acc, seg) => acc + seg.length, 0);
      attachmentChars += attLen;
      userChars += Math.max(0, raw.length - attLen);
      continue;
    }
    if (m.role !== 'assistant') continue;
    turnCount += 1;
    const thinkMatches = raw.match(/<think>[\s\S]*?<\/think>/g) ?? [];
    const thinkLen = thinkMatches.reduce((acc, seg) => acc + seg.length, 0);
    thinkingChars += thinkLen;
    assistantChars += Math.max(0, raw.length - thinkLen);
    if (m.senderName) lastModelHint = m.senderName;
    if (!m.usageJson) continue;
    try {
      const parsed = JSON.parse(m.usageJson) as ParsedUsageFields;
      const inTok = typeof parsed.inputTokens === 'number' ? Math.max(0, parsed.inputTokens) : 0;
      const outTok = typeof parsed.outputTokens === 'number' ? Math.max(0, parsed.outputTokens) : 0;
      inputTokens += inTok;
      outputTokens += outTok;
      if (inTok + outTok > 0) {
        latestContextTokens = inTok + outTok;
      }
      if (typeof parsed.costUsdMicros === 'number' && parsed.costUsdMicros > 0) {
        costUsd += parsed.costUsdMicros / 1_000_000;
      } else if (inTok > 0 || outTok > 0) {
        const rates = estimateTokenRatePer1k(m.senderName ?? '', parsed.engine ?? '');
        costUsd += (inTok / 1000) * rates.inUsd + (outTok / 1000) * rates.outUsd;
      }
    } catch {
      // ignore malformed usage json
    }
  }

  if (live && (live.inputTokens > 0 || live.outputTokens > 0)) {
    inputTokens += live.inputTokens;
    outputTokens += live.outputTokens;
    latestContextTokens = live.inputTokens + live.outputTokens;
    const rates = estimateTokenRatePer1k(live.activeModelId ?? lastModelHint, '');
    costUsd += (live.inputTokens / 1000) * rates.inUsd + (live.outputTokens / 1000) * rates.outUsd;
  }

  const totalTokens = inputTokens + outputTokens;
  const baselineCostUsd = Math.max(
    costUsd,
    (inputTokens / 1000) * 0.003 + (outputTokens / 1000) * 0.015,
  );
  const savedUsd = Math.max(0, baselineCostUsd - costUsd);
  const contextLimit = resolveContextLimit(live?.activeModelId ?? lastModelHint);
  const tokensPerSec =
    live && live.elapsedSec > 0.3 && live.outputTokens > 0
      ? Math.round((live.outputTokens / live.elapsedSec) * 10) / 10
      : null;

  const estUser = userChars > 0 ? Math.max(1, Math.round(userChars / 4)) : 0;
  const estAssistant = assistantChars > 0 ? Math.max(1, Math.round(assistantChars / 4)) : 0;
  const estThinking = thinkingChars > 0 ? Math.max(1, Math.round(thinkingChars / 4)) : 0;
  const estAttachment = attachmentChars > 0 ? Math.max(1, Math.round(attachmentChars / 4)) : 0;
  const visibleSum = estUser + estAssistant + estThinking + estAttachment;
  const effectiveContextTokens = latestContextTokens > 0 ? latestContextTokens : visibleSum;
  const contextPct =
    effectiveContextTokens > 0
      ? Math.min(100, Math.round((effectiveContextTokens / contextLimit) * 1000) / 10)
      : 0;

  let contextBreakdown: ContextBreakdown;
  if (effectiveContextTokens > visibleSum) {
    contextBreakdown = {
      userTokens: estUser,
      assistantTokens: estAssistant,
      thinkingTokens: estThinking,
      attachmentTokens: estAttachment,
      systemTokens: effectiveContextTokens - visibleSum,
    };
  } else if (visibleSum > 0 && effectiveContextTokens > 0 && effectiveContextTokens < visibleSum) {
    const ratio = effectiveContextTokens / visibleSum;
    contextBreakdown = {
      userTokens: Math.round(estUser * ratio),
      assistantTokens: Math.round(estAssistant * ratio),
      thinkingTokens: Math.round(estThinking * ratio),
      attachmentTokens: Math.round(estAttachment * ratio),
      systemTokens: 0,
    };
  } else {
    contextBreakdown = {
      userTokens: estUser,
      assistantTokens: estAssistant,
      thinkingTokens: estThinking,
      attachmentTokens: estAttachment,
      systemTokens: 0,
    };
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    latestContextTokens: effectiveContextTokens,
    turnCount,
    costUsd,
    baselineCostUsd,
    savedUsd,
    contextLimit,
    contextPct,
    tokensPerSec,
    contextBreakdown,
  };
}

export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

export function formatUsdCost(usd: number): string {
  if (usd <= 0) return '$0.00';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}
