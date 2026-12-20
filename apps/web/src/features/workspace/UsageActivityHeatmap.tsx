import { useEffect, useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import { useI18n } from '../../i18n';
import { formatCompactTokens } from './sessionTelemetry';
import {
  USAGE_ACTIVITY_CHANGED_EVENT,
  buildHeatmapCells,
  readDailyUsageMap,
  summarizeUsageActivity,
  type DailyUsageBucket,
  type HeatmapCell,
} from './usageActivityStore';

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'var(--mo-bg-elevated)',
  1: 'rgba(16, 185, 129, 0.25)',
  2: 'rgba(16, 185, 129, 0.48)',
  3: 'rgba(16, 185, 129, 0.72)',
  4: '#10b981',
};

export function UsageActivityHeatmap({ days = 84 }: { days?: number }) {
  const { t } = useI18n();
  const [usageMap, setUsageMap] = useState<Record<string, DailyUsageBucket>>(() =>
    readDailyUsageMap(),
  );
  const [hovered, setHovered] = useState<HeatmapCell | null>(null);

  useEffect(() => {
    const sync = () => setUsageMap(readDailyUsageMap());
    window.addEventListener(USAGE_ACTIVITY_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(USAGE_ACTIVITY_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const cells = useMemo(() => buildHeatmapCells(usageMap, days), [usageMap, days]);
  const summary = useMemo(() => summarizeUsageActivity(cells), [cells]);
  const weeks = useMemo(() => {
    const out: HeatmapCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      out.push(cells.slice(i, i + 7));
    }
    return out;
  }, [cells]);
  const max7Turns = Math.max(1, ...summary.last7Days.map((c) => c.turns));

  return (
    <div
      data-testid="usage-activity-heatmap"
      className="rounded-xl border p-2.5"
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
          {t('usageHeatmap.title')}
        </span>
        <div className="flex items-center gap-2 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <span>
            {summary.activeDays} {t('usageHeatmap.activeDays')}
          </span>
          <span className="inline-flex items-center gap-0.5" style={{ color: summary.currentStreak > 0 ? '#10b981' : 'var(--mo-fg-muted)' }}>
            <Flame className="h-3 w-3" />
            {summary.currentStreak}
          </span>
        </div>
      </div>

      {/* 12-week contribution grid */}
      <div className="mt-2 flex items-center gap-[3px] overflow-x-auto pb-0.5">
        {weeks.map((week, wIdx) => (
          <div key={`w-${wIdx}`} className="flex flex-col gap-[3px]">
            {week.map((cell) => (
              <div
                key={cell.dateKey}
                onMouseEnter={() => setHovered(cell)}
                onMouseLeave={() => setHovered((cur) => (cur?.dateKey === cell.dateKey ? null : cur))}
                title={`${cell.dateKey} · ${cell.turns} ${t('usageHeatmap.turns')} · ${formatCompactTokens(cell.tokens)} ${t('usageHeatmap.tokens')}`}
                className="h-[10px] w-[10px] rounded-[2px] transition-transform hover:scale-125"
                style={{ backgroundColor: LEVEL_COLORS[cell.level] }}
              />
            ))}
          </div>
        ))}
      </div>

      {/* Hover / summary line */}
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
        <span className="truncate font-mono">
          {hovered
            ? `${hovered.dateKey} · ${hovered.turns} ${t('usageHeatmap.turns')} · ${formatCompactTokens(hovered.tokens)}`
            : summary.totalTurns > 0
              ? `${summary.totalTurns} ${t('usageHeatmap.turns')} · ${formatCompactTokens(summary.totalTokens)} ${t('usageHeatmap.tokens')}`
              : t('usageHeatmap.emptyHint')}
        </span>
        <div className="flex shrink-0 items-center gap-[2px]">
          <span className="mr-0.5">{t('usageHeatmap.less')}</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className="inline-block h-[7px] w-[7px] rounded-[1.5px]"
              style={{ backgroundColor: LEVEL_COLORS[lvl] }}
            />
          ))}
          <span className="ml-0.5">{t('usageHeatmap.more')}</span>
        </div>
      </div>

      {/* 7-day cadence mini bars */}
      <div
        className="mt-2 flex items-end justify-between gap-2 border-t pt-2"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('usageHeatmap.last7Days')}
        </span>
        <div className="flex h-5 items-end gap-1">
          {summary.last7Days.map((d) => {
            const pct = d.turns > 0 ? Math.max(18, Math.round((d.turns / max7Turns) * 100)) : 8;
            return (
              <div
                key={d.dateKey}
                title={`${d.dateKey}: ${d.turns} ${t('usageHeatmap.turns')}`}
                className="w-2 rounded-t-[2px] transition-all"
                style={{
                  height: `${pct}%`,
                  backgroundColor: d.turns > 0 ? '#10b981' : 'var(--mo-bg-elevated)',
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
