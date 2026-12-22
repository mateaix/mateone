import type { I18nParams } from '../../i18n';

export type SchedulerTranslate = (key: string, params?: I18nParams) => string;

export type VisualCadenceKind = 'delay' | 'daily' | 'weekly' | 'interval' | 'custom';

export interface VisualCadenceState {
  kind: VisualCadenceKind;
  delayMinutes: number;
  timeHHMM: string;
  weekdays: number[];
  intervalMinutes: number;
  customCron: string;
}

export const DEFAULT_VISUAL_CADENCE: VisualCadenceState = {
  kind: 'daily',
  delayMinutes: 2,
  timeHHMM: '09:00',
  weekdays: [1, 2, 3, 4, 5],
  intervalMinutes: 15,
  customCron: '0 9 * * 1-5',
};

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

function parseTimeHHMM(raw: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim());
  if (!m) return { hour: 9, minute: 0 };
  const hour = Math.max(0, Math.min(23, Number(m[1])));
  const minute = Math.max(0, Math.min(59, Number(m[2])));
  return { hour, minute };
}

function collapseWeekdayRanges(days: number[]): string {
  const unique = Array.from(new Set(days.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b);
  if (unique.length === 0) return '1-5';
  const parts: string[] = [];
  let start = unique[0];
  let end = unique[0];
  for (let i = 1; i < unique.length; i += 1) {
    if (unique[i] === end + 1) {
      end = unique[i];
    } else {
      parts.push(start === end ? `${start}` : `${start}-${end}`);
      start = unique[i];
      end = unique[i];
    }
  }
  parts.push(start === end ? `${start}` : `${start}-${end}`);
  return parts.join(',');
}

function expandWeekdayField(raw: string): number[] | null {
  const out = new Set<number>();
  for (const seg of raw.split(',')) {
    const clean = seg.trim();
    if (!clean) return null;
    if (/^\d+$/.test(clean)) {
      const n = Number(clean);
      if (n < 0 || n > 7) return null;
      out.add(n === 7 ? 0 : n);
      continue;
    }
    const range = /^(\d+)-(\d+)$/.exec(clean);
    if (!range) return null;
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (a < 0 || b > 7 || a > b) return null;
    for (let i = a; i <= b; i += 1) {
      out.add(i === 7 ? 0 : i);
    }
  }
  return out.size > 0 ? Array.from(out).sort((x, y) => x - y) : null;
}

export function buildCronFromVisual(state: VisualCadenceState, now = new Date()): string {
  switch (state.kind) {
    case 'delay': {
      const mins = Math.max(1, Math.min(1440, Math.round(state.delayMinutes || 2)));
      const target = new Date(now.getTime() + mins * 60_000);
      return `${target.getMinutes()} ${target.getHours()} ${target.getDate()} ${target.getMonth() + 1} *`;
    }
    case 'daily': {
      const { hour, minute } = parseTimeHHMM(state.timeHHMM);
      return `${minute} ${hour} * * *`;
    }
    case 'weekly': {
      const { hour, minute } = parseTimeHHMM(state.timeHHMM);
      const dow = collapseWeekdayRanges(state.weekdays);
      return `${minute} ${hour} * * ${dow}`;
    }
    case 'interval': {
      const mins = Math.max(1, Math.min(60, Math.round(state.intervalMinutes || 15)));
      if (mins === 60) return '0 * * * *';
      return `*/${mins} * * * *`;
    }
    case 'custom':
    default:
      return state.customCron.trim();
  }
}

export function parseCronToVisual(cronExpr: string): VisualCadenceState {
  const expr = cronExpr.trim();
  const base: VisualCadenceState = { ...DEFAULT_VISUAL_CADENCE, customCron: expr };
  const fields = expr.split(/\s+/);
  if (fields.length !== 5) return { ...base, kind: 'custom' };
  const [minF, hourF, domF, monF, dowF] = fields;

  if (expr === '0 * * * *') {
    return { ...base, kind: 'interval', intervalMinutes: 60 };
  }
  const everyMatch = /^\*\/(\d+)$/.exec(minF);
  if (everyMatch && hourF === '*' && domF === '*' && monF === '*' && dowF === '*') {
    return { ...base, kind: 'interval', intervalMinutes: Number(everyMatch[1]) };
  }
  if (/^\d+$/.test(minF) && /^\d+$/.test(hourF) && domF === '*' && monF === '*') {
    const timeHHMM = `${pad2(Number(hourF))}:${pad2(Number(minF))}`;
    if (dowF === '*') {
      return { ...base, kind: 'daily', timeHHMM };
    }
    const expanded = expandWeekdayField(dowF);
    if (expanded) {
      return { ...base, kind: 'weekly', timeHHMM, weekdays: expanded };
    }
  }
  return { ...base, kind: 'custom' };
}

export function humanizeCron(
  cronExpr: string,
  _locale: string,
  t: SchedulerTranslate,
): string {
  const expr = cronExpr.trim();
  if (expr === '*/15 * * * *') return t('scheduler.cron.15m');
  if (expr === '*/5 * * * *') return t('scheduler.cron.5m');
  if (expr === '0 * * * *') return t('scheduler.cron.hourly');

  const fields = expr.split(/\s+/);
  if (fields.length !== 5) return expr;
  const [minF, hourF, domF, monF, dowF] = fields;

  const everyMatch = /^\*\/(\d+)$/.exec(minF);
  if (everyMatch && hourF === '*' && domF === '*' && monF === '*' && dowF === '*') {
    return t('scheduler.human.everyNMin', { n: everyMatch[1] });
  }

  if (/^\d+$/.test(minF) && /^\d+$/.test(hourF)) {
    const time = `${pad2(Number(hourF))}:${pad2(Number(minF))}`;
    if (domF === '*' && monF === '*') {
      if (dowF === '*') {
        return t('scheduler.human.dailyAt', { time });
      }
      if (dowF === '1-5') {
        return t('scheduler.human.weekdaysAt', { time });
      }
      const days = expandWeekdayField(dowF);
      if (days) {
        const labels = days.map((d) => t(`scheduler.weekday.${d}`));
        return t('scheduler.human.weeklyAt', { days: labels.join(' / '), time });
      }
    }
    if (/^\d+$/.test(domF) && /^\d+$/.test(monF) && dowF === '*') {
      return t('scheduler.human.onceAt', {
        date: `${pad2(Number(monF))}/${pad2(Number(domF))}`,
        time,
      });
    }
  }

  return expr;
}

export function isOneShotCron(cronExpr: string): boolean {
  const fields = cronExpr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = fields;
  return (
    /^\d+$/.test(minF) &&
    /^\d+$/.test(hourF) &&
    /^\d+$/.test(domF) &&
    /^\d+$/.test(monF) &&
    dowF === '*'
  );
}

export function isOneShotScheduleCompleted(
  schedule: {
    cronExpr: string;
    status: string;
    lastRunAt?: number | null;
    lastRunStatus?: string | null;
    nextRunAt?: number | null;
  },
  nowMs = Date.now(),
): boolean {
  if (!isOneShotCron(schedule.cronExpr)) return false;
  const hasRun =
    Boolean(schedule.lastRunAt) ||
    schedule.lastRunStatus === 'succeeded' ||
    schedule.lastRunStatus === 'completed';
  if (!hasRun) return false;
  return schedule.nextRunAt == null || schedule.nextRunAt - nowMs > 300 * 86_400_000;
}

export function isScheduleEffectivelyActive(
  schedule: {
    cronExpr: string;
    status: string;
    lastRunAt?: number | null;
    lastRunStatus?: string | null;
    nextRunAt?: number | null;
  },
  nowMs = Date.now(),
): boolean {
  return schedule.status === 'active' && !isOneShotScheduleCompleted(schedule, nowMs);
}

export function formatDurationLabel(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return '';
  }
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  const secs = durationMs / 1000;
  if (secs < 60) return `${secs.toFixed(secs < 10 ? 1 : 0)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

export function formatRunClock(
  epochMs: number | null | undefined,
  _locale: string,
): string {
  if (!epochMs) return '';
  const d = new Date(epochMs);
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatRelativeTime(
  epochMs: number | null | undefined,
  nowMs: number,
  _locale: string,
  t: SchedulerTranslate,
): string {
  if (!epochMs) return '';
  const diffSec = Math.round((epochMs - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) {
    return diffSec >= 0 ? t('scheduler.rel.soon') : t('scheduler.rel.justNow');
  }
  const mins = Math.round(abs / 60);
  if (mins < 60) {
    return diffSec >= 0
      ? t('scheduler.rel.inMin', { n: mins })
      : t('scheduler.rel.minAgo', { n: mins });
  }
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    return diffSec >= 0
      ? t('scheduler.rel.inHour', { n: hours })
      : t('scheduler.rel.hourAgo', { n: hours });
  }
  const days = Math.round(hours / 24);
  return diffSec >= 0
    ? t('scheduler.rel.inDay', { n: days })
    : t('scheduler.rel.dayAgo', { n: days });
}
