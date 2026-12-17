import type { I18nParams } from '../../i18n';

export const INBOX_HARNESS_OPTIONS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'kimi-code', label: 'Kimi Code CLI' },
  { id: 'deepseek-harness', label: 'DeepSeek Harness' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'qoder', label: 'Qoder' },
  { id: 'qwen-code', label: 'Qwen Code CLI' },
  { id: 'codebuddy', label: 'CodeBuddy CLI' },
  { id: 'workbuddy', label: 'WorkBuddy (腾讯)' },
  { id: 'taiyi', label: '太一工作 (Taiyi)' },
  { id: 'cursor-agent', label: 'Cursor Agent' },
  { id: 'pi', label: 'Pi Coding Agent' },
  { id: 'acp', label: 'ACP Protocol' },
  { id: 'agentscope', label: 'AgentScope Java' },
] as const;

export type SnoozePresetId = '30m' | '2h' | 'tomorrow9' | 'indefinite';

export interface SnoozePresetOption {
  id: SnoozePresetId;
  labelKey: string;
  hintKey: string;
}

export const SNOOZE_PRESETS: SnoozePresetOption[] = [
  {
    id: '30m',
    labelKey: 'inbox.snooze30m',
    hintKey: 'inbox.snooze30mHint',
  },
  {
    id: '2h',
    labelKey: 'inbox.snooze2hLabel',
    hintKey: 'inbox.snooze2hHint',
  },
  {
    id: 'tomorrow9',
    labelKey: 'inbox.snoozeTomorrowLabel',
    hintKey: 'inbox.snoozeTomorrowHint2',
  },
  {
    id: 'indefinite',
    labelKey: 'inbox.snoozeWeekLabel',
    hintKey: 'inbox.snoozeWeekHint',
  },
];

export function computeSnoozePayload(presetId: SnoozePresetId): {
  snoozedUntil: string;
  minutes: number;
} {
  const now = new Date();
  let targetMs = now.getTime() + 120 * 60_000;
  let minutes = 120;

  if (presetId === '30m') {
    minutes = 30;
    targetMs = now.getTime() + 30 * 60_000;
  } else if (presetId === '2h') {
    minutes = 120;
    targetMs = now.getTime() + 120 * 60_000;
  } else if (presetId === 'tomorrow9') {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    targetMs = tomorrow.getTime();
    minutes = Math.max(60, Math.round((targetMs - now.getTime()) / 60_000));
  } else if (presetId === 'indefinite') {
    minutes = 7 * 24 * 60;
    targetMs = now.getTime() + minutes * 60_000;
  }

  return {
    snoozedUntil: new Date(targetMs).toISOString(),
    minutes,
  };
}

function parseTimestampMs(raw: number | string | null | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function formatRelativeTime(
  raw: number | string | null | undefined,
  t: (key: string, params?: I18nParams) => string,
  locale = 'en-US',
): string {
  const ms = parseTimestampMs(raw);
  if (!ms) return t('time.justNow');
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return t('time.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('time.minutesAgo', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('time.hoursAgo', { count: diffHr });
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return t('time.daysAgo', { count: diffDay });
  return new Date(ms).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatSnoozeLabel(
  snoozedUntil: number | string | null | undefined,
  t: (key: string, params?: I18nParams) => string,
  locale = 'en-US',
): string | null {
  const ms = parseTimestampMs(snoozedUntil);
  if (!ms) return null;
  const formatted = new Date(ms).toLocaleString(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return t('inbox.wakesAt', { time: formatted });
}

export function pickNextSessionId(
  items: ReadonlyArray<{ session: { id: string } }>,
  removedId: string,
): string | null {
  if (items.length <= 1) return null;
  const idx = items.findIndex((item) => item.session.id === removedId);
  if (idx < 0) return items[0]?.session.id ?? null;
  return items[idx + 1]?.session.id ?? items[idx - 1]?.session.id ?? null;
}
