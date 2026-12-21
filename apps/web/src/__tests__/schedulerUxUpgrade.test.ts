import { describe, expect, it } from 'vitest';
import {
  buildCronFromVisual,
  DEFAULT_VISUAL_CADENCE,
  formatDurationLabel,
  formatRelativeTime,
  humanizeCron,
  parseCronToVisual,
} from '../features/scheduler/schedulerCronHumanizer';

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
