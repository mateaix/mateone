import { describe, expect, it } from 'vitest';
import {
  buildCronFromVisual,
  DEFAULT_VISUAL_CADENCE,
  formatDurationLabel,
  formatRelativeTime,
  humanizeCron,
  parseCronToVisual,
} from '../features/scheduler/schedulerCronHumanizer';
import {
  filterRunsByStatus,
  foldConsecutiveSkippedRuns,
  isRunUnread,
  loadReadRunIds,
  markRunRead,
  markRunsRead,
} from '../features/scheduler/schedulerRunHelpers';
import { isStaleRunResponse } from '../features/scheduler/schedulerRunGuard';

const tMock = (key: string, params?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'scheduler.cron.15m': '每 15 分钟',
    'scheduler.cron.5m': '每 5 分钟',
    'scheduler.cron.hourly': '每小时',
    'scheduler.human.everyNMin': '每 {n} 分钟',
    'scheduler.human.dailyAt': '每天 {time}',
    'scheduler.human.weekdaysAt': '工作日 {time}',
    'scheduler.human.weeklyAt': '每 {days} {time}',
    'scheduler.human.onceAt': '{date} {time}（单次）',
    'scheduler.rel.soon': '即将触发',
    'scheduler.rel.justNow': '刚刚',
    'scheduler.rel.inMin': '{n} 分钟后',
    'scheduler.rel.minAgo': '{n} 分钟前',
    'scheduler.rel.inHour': '{n} 小时后',
    'scheduler.rel.hourAgo': '{n} 小时前',
    'scheduler.rel.inDay': '{n} 天后',
    'scheduler.rel.dayAgo': '{n} 天前',
    'scheduler.weekday.0': '日',
    'scheduler.weekday.1': '一',
    'scheduler.weekday.2': '二',
    'scheduler.weekday.3': '三',
    'scheduler.weekday.4': '四',
    'scheduler.weekday.5': '五',
    'scheduler.weekday.6': '六',
  };
  let out = table[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
};

describe('schedulerCronHumanizer', () => {
  it('builds cron expressions from all visual cadence modes', () => {
    const fixedNow = new Date(2026, 11, 21, 4, 33, 0);
    expect(buildCronFromVisual({ ...DEFAULT_VISUAL_CADENCE, kind: 'delay', delayMinutes: 2 }, fixedNow)).toBe(
      '35 4 21 12 *',
    );
    expect(buildCronFromVisual({ ...DEFAULT_VISUAL_CADENCE, kind: 'daily', timeHHMM: '09:15' })).toBe(
      '15 9 * * *',
    );
    expect(
      buildCronFromVisual({
        ...DEFAULT_VISUAL_CADENCE,
        kind: 'weekly',
        timeHHMM: '08:30',
        weekdays: [1, 2, 3, 4, 5],
      }),
    ).toBe('30 8 * * 1-5');
    expect(
      buildCronFromVisual({
        ...DEFAULT_VISUAL_CADENCE,
        kind: 'weekly',
        timeHHMM: '10:00',
        weekdays: [1, 3, 5],
      }),
    ).toBe('0 10 * * 1,3,5');
    expect(
      buildCronFromVisual({ ...DEFAULT_VISUAL_CADENCE, kind: 'interval', intervalMinutes: 60 }),
    ).toBe('0 * * * *');
    expect(
      buildCronFromVisual({ ...DEFAULT_VISUAL_CADENCE, kind: 'interval', intervalMinutes: 10 }),
    ).toBe('*/10 * * * *');
    expect(
      buildCronFromVisual({ ...DEFAULT_VISUAL_CADENCE, kind: 'custom', customCron: '5 0 * * 1' }),
    ).toBe('5 0 * * 1');
  });

  it('round-trips cron strings into visual cadence states', () => {
    expect(parseCronToVisual('0 * * * *').kind).toBe('interval');
    expect(parseCronToVisual('*/10 * * * *')).toMatchObject({ kind: 'interval', intervalMinutes: 10 });
    expect(parseCronToVisual('30 9 * * *')).toMatchObject({ kind: 'daily', timeHHMM: '09:30' });
    expect(parseCronToVisual('0 9 * * 1-5')).toMatchObject({
      kind: 'weekly',
      timeHHMM: '09:00',
      weekdays: [1, 2, 3, 4, 5],
    });
    expect(parseCronToVisual('35 4 21 12 *').kind).toBe('custom');
  });

  it('humanizes standard and one-shot cron strings cleanly', () => {
    expect(humanizeCron('*/15 * * * *', 'zh-CN', tMock)).toBe('每 15 分钟');
    expect(humanizeCron('0 * * * *', 'zh-CN', tMock)).toBe('每小时');
    expect(humanizeCron('30 9 * * *', 'zh-CN', tMock)).toBe('每天 09:30');
    expect(humanizeCron('0 9 * * 1-5', 'zh-CN', tMock)).toBe('工作日 09:00');
    expect(humanizeCron('0 10 * * 1,3,5', 'zh-CN', tMock)).toBe('每 一 / 三 / 五 10:00');
    expect(humanizeCron('38 4 21 12 *', 'zh-CN', tMock)).toBe('12/21 04:38（单次）');
  });

  it('formats durations and relative times', () => {
    expect(formatDurationLabel(54)).toBe('54ms');
    expect(formatDurationLabel(2430)).toBe('2.4s');
    expect(formatDurationLabel(72000)).toBe('1m 12s');
    const now = 1_000_000_000;
    expect(formatRelativeTime(now + 20_000, now, 'zh-CN', tMock)).toBe('即将触发');
    expect(formatRelativeTime(now - 20_000, now, 'zh-CN', tMock)).toBe('刚刚');
    expect(formatRelativeTime(now + 120_000, now, 'zh-CN', tMock)).toBe('2 分钟后');
    expect(formatRelativeTime(now - 180_000, now, 'zh-CN', tMock)).toBe('3 分钟前');
    expect(formatRelativeTime(now + 7200_000, now, 'zh-CN', tMock)).toBe('2 小时后');
  });
});

describe('schedulerRunHelpers', () => {
  const sampleRuns = [
    { id: 'r1', status: 'succeeded', startedAt: 5000, finishedAt: 5100 },
    { id: 'r2', status: 'skipped_precheck', startedAt: 4000, finishedAt: 4000 },
    { id: 'r3', status: 'hibernated', startedAt: 3000, finishedAt: 3000 },
    { id: 'r4', status: 'failed', startedAt: 2000, finishedAt: 2200 },
    { id: 'r5', status: 'deferred', startedAt: 1000, finishedAt: 1000 },
  ];

  it('filters runs by all, actionable, and failed', () => {
    expect(filterRunsByStatus(sampleRuns, 'all').map((r) => r.id)).toEqual([
      'r1',
      'r2',
      'r3',
      'r4',
      'r5',
    ]);
    expect(filterRunsByStatus(sampleRuns, 'actionable').map((r) => r.id)).toEqual(['r1', 'r4']);
    expect(filterRunsByStatus(sampleRuns, 'failed').map((r) => r.id)).toEqual(['r4']);
  });

  it('folds consecutive skipped runs while keeping single skipped entries ungrouped', () => {
    const entries = foldConsecutiveSkippedRuns(sampleRuns);
    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({ kind: 'run', key: 'r1' });
    expect(entries[1]).toMatchObject({ kind: 'skipped-group' });
    if (entries[1].kind === 'skipped-group') {
      expect(entries[1].runs.map((r) => r.id)).toEqual(['r2', 'r3']);
    }
    expect(entries[2]).toMatchObject({ kind: 'run', key: 'r4' });
    expect(entries[3]).toMatchObject({ kind: 'run', key: 'r5' });
  });

  it('persists unread/read run IDs in localStorage', () => {
    const store = new Map<string, string>();
    const orig = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      expect(loadReadRunIds().size).toBe(0);
      expect(isRunUnread(sampleRuns[0], loadReadRunIds())).toBe(true);
      expect(isRunUnread(sampleRuns[1], loadReadRunIds())).toBe(false);
      const afterOne = markRunRead('r1');
      expect(isRunUnread(sampleRuns[0], afterOne)).toBe(false);
      expect(isRunUnread(sampleRuns[3], afterOne)).toBe(true);
      const afterAll = markRunsRead(['r1', 'r4']);
      expect(isRunUnread(sampleRuns[3], afterAll)).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: orig,
      });
    }
  });

  it('treats skipped_idle as skipped and folds consecutive skipped_idle entries', () => {
    const runs = [
      { id: 'i1', status: 'skipped_idle', startedAt: 3000, finishedAt: 3010 },
      { id: 'i2', status: 'skipped_precheck', startedAt: 2000, finishedAt: 2010 },
      { id: 'i3', status: 'succeeded', startedAt: 1000, finishedAt: 1100 },
    ];
    expect(filterRunsByStatus(runs, 'actionable').map((r) => r.id)).toEqual(['i3']);
    const folded = foldConsecutiveSkippedRuns(runs);
    expect(folded).toHaveLength(2);
    expect(folded[0]).toMatchObject({ kind: 'skipped-group' });
  });

  it('detects stale out-of-order run responses when switching automations', () => {
    expect(isStaleRunResponse(3, 3, 'sch_b', 'sch_b')).toBe(false);
    expect(isStaleRunResponse(2, 3, 'sch_a', 'sch_b')).toBe(true);
    expect(isStaleRunResponse(3, 3, 'sch_a', 'sch_b')).toBe(true);
    expect(isStaleRunResponse(2, 3, 'sch_b', 'sch_b')).toBe(true);
    expect(isStaleRunResponse(1, 2, 'sch_a', null)).toBe(true);
  });
});
