import { translate } from '../../i18n';
import type { SessionMessage } from './workspaceTypes';

export interface SessionContextUsage {
  estimatedTokens: number;
  maxTokens: number;
  ratio: number;
  percent: number;
  level: 'ok' | 'warn' | 'high';
  messageCount: number;
}

export interface SessionCompactionRecord {
  sessionId: string;
  afterMessageId: string | null;
  messageCount: number;
  estimatedTokensBefore: number;
  estimatedTokensAfter?: number;
  focusInstruction: string | null;
  digest: string;
  compactedAtMs: number;
}

export const CONTEXT_COMPACTION_STORAGE_KEY = 'mateone.contextCompaction.v1';
export const CONTEXT_COMPACTION_UPDATED_EVENT = 'mateone:context-compaction-updated';
export const CONTEXT_USAGE_SNAPSHOT_EVENT = 'mateone:context-usage-snapshot';
export const CONTEXT_COMPACTING_EVENT = 'mateone:context-compacting-state';
export const TRIGGER_CONTEXT_COMPACT_EVENT = 'mateone:trigger-context-compact';

export interface CompactionSavingsSummary {
  estimatedTokensAfter: number;
  savedTokens: number;
  savedPercent: number;
}

export function computeCompactionSavings(
  beforeTokens: number,
  digestText: string,
  recordedAfterTokens?: number,
): CompactionSavingsSummary {
  const before = Math.max(0, Math.round(beforeTokens));
  const rawAfter =
    typeof recordedAfterTokens === 'number' &&
    Number.isFinite(recordedAfterTokens) &&
    recordedAfterTokens >= 0
      ? Math.round(recordedAfterTokens)
      : digestText.trim().length > 0
        ? Math.max(1, Math.ceil(digestText.trim().length / 4))
        : 0;
  const estimatedTokensAfter = Math.min(before, rawAfter);
  const savedTokens = Math.max(0, before - estimatedTokensAfter);
  const savedPercent = before > 0 ? Math.round((savedTokens / before) * 100) : 0;
  return {
    estimatedTokensAfter,
    savedTokens,
    savedPercent,
  };
}

export interface CompactionBudget {
  maxTokens: number;
  reserveTokens: number;
  usableInputTokens: number;
  compactTriggerTokens: number;
}

export function computeCompactionBudget(
  contextWindowTokens: number,
  thresholdPct = 85,
): CompactionBudget {
  const maxTokens = Math.max(4_096, Math.floor(contextWindowTokens));
  const reserveTokens = Math.min(16_384, Math.max(1_024, Math.floor(maxTokens * 0.2)));
  const usableInputTokens = Math.max(2_048, maxTokens - reserveTokens);
  const clampedPct = Math.min(95, Math.max(50, thresholdPct));
  const compactTriggerTokens = Math.min(
    usableInputTokens,
    Math.max(1_024, Math.floor(maxTokens * (clampedPct / 100))),
  );
  return {
    maxTokens,
    reserveTokens,
    usableInputTokens,
    compactTriggerTokens,
  };
}

export function applySessionCompactionToHistory(
  messages: SessionMessage[],
  compaction: SessionCompactionRecord | null | undefined,
  targetContextWindowTokens?: number,
): SessionMessage[] {
  let working = messages;
  let syntheticPrefix: SessionMessage | null = null;

  if (compaction?.afterMessageId && compaction.digest?.trim()) {
    const idx = messages.findIndex((m) => m.id === compaction.afterMessageId);
    if (idx >= 0) {
      const digestText = compaction.digest.trim().slice(0, 2_400);
      syntheticPrefix = {
        id: '__compaction_digest__',
        sessionId: compaction.sessionId,
        seq: messages[idx].seq,
        role: 'assistant',
        harnessKind: null,
        senderName: 'System',
        contentText: `[Compacted earlier context]\n${digestText}`,
        usageJson: null,
        createdAt: compaction.compactedAtMs,
      };
      working = messages.slice(idx + 1);
    }
  }

  if (typeof targetContextWindowTokens === 'number' && Number.isFinite(targetContextWindowTokens)) {
    const budget = computeCompactionBudget(targetContextWindowTokens);
    const historyCeiling = Math.max(1_024, Math.floor(budget.usableInputTokens * 0.75));
    const prefixTokens = syntheticPrefix ? estimateTextTokens(syntheticPrefix.contentText ?? '') + 8 : 0;
    let used = prefixTokens;
    const keptRev: SessionMessage[] = [];
    for (let i = working.length - 1; i >= 0; i -= 1) {
      const msg = working[i];
      const msgTokens = estimateTextTokens(msg.contentText ?? '') + 8;
      if (keptRev.length > 0 && used + msgTokens > historyCeiling) {
        break;
      }
      keptRev.push(msg);
      used += msgTokens;
    }
    working = keptRev.reverse();
  }

  return syntheticPrefix ? [syntheticPrefix, ...working] : working;
}

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 128_000;

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjkCount += 1;
  }
  const nonCjk = text.length - cjkCount;
  return Math.ceil(cjkCount * 0.65 + nonCjk / 4);
}

export function estimateSessionContextUsage(
  messages: Array<Pick<SessionMessage, 'contentText' | 'role'> & { usageJson?: string | null }>,
  contextWindowTokens = DEFAULT_CONTEXT_WINDOW_TOKENS,
): SessionContextUsage {
  const maxTokens = Math.max(1000, contextWindowTokens);
  const cumulativeTextTokens: number[] = [];
  let textEstimatedTokens = 0;

  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    textEstimatedTokens += estimateTextTokens(m.contentText ?? '') + 8;
    cumulativeTextTokens.push(textEstimatedTokens);
  }

  let peakEstimatedTokens = textEstimatedTokens;

  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    if (m.role === 'assistant' && m.usageJson) {
      try {
        const parsed = JSON.parse(m.usageJson) as {
          inputTokens?: unknown;
          outputTokens?: unknown;
        };
        const inp = typeof parsed.inputTokens === 'number' && parsed.inputTokens > 0 ? parsed.inputTokens : 0;
        const out = typeof parsed.outputTokens === 'number' && parsed.outputTokens > 0 ? parsed.outputTokens : 0;
        const reported = inp + out;
        if (reported > 0) {
          const trailingTextTokens = textEstimatedTokens - cumulativeTextTokens[i];
          const candidate = reported + trailingTextTokens;
          if (candidate > peakEstimatedTokens) {
            peakEstimatedTokens = candidate;
          }
        }
      } catch {
        // ignore malformed usageJson
      }
    }
  }

  const estimatedTokens = peakEstimatedTokens;
  const ratio = Math.min(1, estimatedTokens / maxTokens);
  const percent = estimatedTokens > 0 ? Math.max(1, Math.round(ratio * 100)) : 0;
  const level: 'ok' | 'warn' | 'high' = ratio >= 0.8 ? 'high' : ratio >= 0.55 ? 'warn' : 'ok';
  return {
    estimatedTokens,
    maxTokens,
    ratio,
    percent,
    level,
    messageCount: messages.length,
  };
}

export function stripReasoningTags(text: string): string {
  if (!text) return '';
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think(?:ing)?>[\s\S]*$/gi, '')
    .trim();
}

export function buildCompactedContextDigest(
  messages: Pick<SessionMessage, 'role' | 'contentText'>[],
  focusInstruction?: string,
  localeOrTranslator?:
    | string
    | ((key: string, params?: Record<string, string | number>) => string),
): string {
  const tr =
    typeof localeOrTranslator === 'function'
      ? localeOrTranslator
      : (key: string, params?: Record<string, string | number>) =>
          translate(localeOrTranslator ?? 'en', key, params);

  const userMsgs = messages.filter((m) => m.role === 'user');
  const assistantMsgs = messages.filter((m) => m.role === 'assistant');

  const pathSet = new Set<string>();
  const decisionSet = new Set<string>();
  const pathRegex = /(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+/g;

  for (const m of messages) {
    const text = stripReasoningTags(m.contentText ?? '');
    const foundPaths = text.match(pathRegex);
    if (foundPaths) {
      for (const p of foundPaths) {
        if (pathSet.size >= 8) break;
        if (!p.startsWith('http') && p.length <= 90) pathSet.add(p);
      }
    }
    if (m.role === 'assistant') {
      const headings = text.split(/\r?\n/).filter((line) => /^#{1,3}\s+\S/.test(line.trim()));
      for (const h of headings) {
        if (decisionSet.size >= 6) break;
        decisionSet.add(h.replace(/^#{1,3}\s+/, '').trim().slice(0, 80));
      }
    }
  }

  const lines: string[] = [];
  lines.push(
    tr('contextRing.digest.turnsSummarized', {
      user: userMsgs.length,
      assistant: assistantMsgs.length,
    }),
  );
  if (focusInstruction?.trim()) {
    lines.push(tr('contextRing.digest.focus', { focus: focusInstruction.trim() }));
  }

  if (decisionSet.size > 0) {
    lines.push('');
    lines.push(tr('contextRing.digest.keyTopics'));
    for (const topic of decisionSet) {
      lines.push(`- ${topic}`);
    }
  }

  if (pathSet.size > 0) {
    lines.push('');
    lines.push(tr('contextRing.digest.referencedFiles'));
    for (const p of pathSet) {
      lines.push(`- \`${p}\``);
    }
  }

  const lastUser = userMsgs[userMsgs.length - 1]?.contentText?.replace(/\s+/g, ' ').trim();
  const lastAssistant = stripReasoningTags(assistantMsgs[assistantMsgs.length - 1]?.contentText ?? '')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\s+/g, ' ')
    .trim();

  if (lastUser || lastAssistant) {
    lines.push('');
    lines.push(tr('contextRing.digest.latestExchange'));
    if (lastUser) {
      lines.push(
        `- ${tr('contextRing.digest.userRole')}: ${lastUser.slice(0, 160)}${lastUser.length > 160 ? '...' : ''}`,
      );
    }
    if (lastAssistant) {
      lines.push(
        `- ${tr('contextRing.digest.assistantRole')}: ${lastAssistant.slice(0, 200)}${lastAssistant.length > 200 ? '...' : ''}`,
      );
    }
  }

  return lines.join('\n').trim().slice(0, 2_400);
}

function readAllCompactions(): Record<string, SessionCompactionRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CONTEXT_COMPACTION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SessionCompactionRecord>;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function getSessionCompaction(
  sessionId: string | null | undefined,
): SessionCompactionRecord | null {
  if (!sessionId) return null;
  const all = readAllCompactions();
  return all[sessionId] ?? null;
}

export function saveSessionCompaction(
  sessionId: string,
  record: SessionCompactionRecord,
): void {
  const all = readAllCompactions();
  all[sessionId] = record;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CONTEXT_COMPACTION_STORAGE_KEY, JSON.stringify(all));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CONTEXT_COMPACTION_UPDATED_EVENT, { detail: { sessionId, record } }),
    );
  }
}

export function clearSessionCompaction(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  const all = readAllCompactions();
  if (!(sessionId in all)) return;
  delete all[sessionId];
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CONTEXT_COMPACTION_STORAGE_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CONTEXT_COMPACTION_UPDATED_EVENT, { detail: { sessionId, record: null } }),
    );
  }
}

// Anchored prefix without overlapping quantifiers to stay linear-time on pathological 413 strings.
const REQUEST_BODY_TOO_LARGE_STATUS_PREFIX_RE = /^(?:HTTP\s+)?413[\s:]+/i;
const REQUEST_BODY_TOO_LARGE_PHRASE_RE =
  /^(?:(?:request(?: body| entity)?|payload) too large|the upstream request is too large|(?:failed to buffer the request body:\s*)?length limit exceeded|upstream rejected this request as too large|request text exceeds the local 32 mib request budget)\.?$/i;

const STANDALONE_TOO_LARGE_PHRASES = [
  'request entity too large',
  'payload too large',
  'request body too large',
  'request_too_large',
];

const CONTEXT_OVERFLOW_PHRASES = [
  '[cli_context_overflow]',
  'context_length_exceeded',
  'maximum context length',
  'prompt is too long',
  'context window exceeded',
  'too many tokens',
  'input is too long',
  'exceeds the context',
];

export function isRequestBodyTooLargeRejection(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  const status = REQUEST_BODY_TOO_LARGE_STATUS_PREFIX_RE.exec(text);
  if (status) {
    const body = text.slice(status[0].length).trim();
    if (/^request_too_large\b/i.test(body) || REQUEST_BODY_TOO_LARGE_PHRASE_RE.test(body)) {
      return true;
    }
  }
  const lower = text.toLowerCase();
  return STANDALONE_TOO_LARGE_PHRASES.some((phrase) => lower.includes(phrase));
}

export function isContextOverflowErrorMessage(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (isRequestBodyTooLargeRejection(text)) return true;
  const lower = text.toLowerCase();
  return CONTEXT_OVERFLOW_PHRASES.some((phrase) => lower.includes(phrase));
}

export function extractContextOverflowDetail(raw: string): string | null {
  const text = raw.trim();
  if (!text || !isContextOverflowErrorMessage(text)) return null;
  const cleaned = text
    .replace(/^\[CLI_CONTEXT_OVERFLOW\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}...` : cleaned;
}
