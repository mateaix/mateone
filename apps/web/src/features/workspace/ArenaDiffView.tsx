import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { computeLineDiff, type ArenaDiffLine } from './arenaMetrics';

export interface ArenaDiffViewProps {
  leftText: string;
  rightText: string;
  leftLabel: string;
  rightLabel: string;
}

type DiffDisplayItem =
  | { type: 'line'; line: ArenaDiffLine; index: number }
  | { type: 'fold'; count: number; key: string; lines: Array<{ line: ArenaDiffLine; index: number }> };

function foldIdenticalRuns(lines: ArenaDiffLine[]): DiffDisplayItem[] {
  const out: DiffDisplayItem[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind !== 'same') {
      out.push({ type: 'line', line: lines[i], index: i });
      i += 1;
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j].kind === 'same') {
      j += 1;
    }
    const runLen = j - i;
    if (runLen <= 6) {
      for (let k = i; k < j; k++) {
        out.push({ type: 'line', line: lines[k], index: k });
      }
    } else {
      out.push({ type: 'line', line: lines[i], index: i });
      out.push({ type: 'line', line: lines[i + 1], index: i + 1 });
      const folded: Array<{ line: ArenaDiffLine; index: number }> = [];
      for (let k = i + 2; k < j - 2; k++) {
        folded.push({ line: lines[k], index: k });
      }
      out.push({ type: 'fold', count: runLen - 4, key: `fold-${i}`, lines: folded });
      out.push({ type: 'line', line: lines[j - 2], index: j - 2 });
      out.push({ type: 'line', line: lines[j - 1], index: j - 1 });
    }
    i = j;
  }
  return out;
}

export function ArenaDiffView({
  leftText,
  rightText,
  leftLabel,
  rightLabel,
}: ArenaDiffViewProps) {
  const { t } = useI18n();
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [expandedFolds, setExpandedFolds] = useState<Record<string, boolean>>({});
  const diff = useMemo(() => computeLineDiff(leftText, rightText), [leftText, rightText]);
  const displayItems = useMemo(() => {
    if (onlyChanges) {
      return diff.lines
        .map((line, index) => ({ type: 'line' as const, line, index }))
        .filter((item) => item.line.kind !== 'same');
    }
    return foldIdenticalRuns(diff.lines);
  }, [diff.lines, onlyChanges]);

  return (
    <div
      data-testid="arena-diff-view"
      className="space-y-2.5 rounded-xl border p-3"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="rounded-full px-2 py-0.5 font-semibold"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {t('arena.diffSimilarity', { pct: diff.similarityPct })}
          </span>
          <span
            className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
            style={{
              backgroundColor: 'var(--mo-diff-del-bg)',
              color: 'var(--mo-diff-del-fg)',
            }}
          >
            − {t('arena.diffLeftOnly', { count: diff.leftOnlyCount })}
          </span>
          <span
            className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
            style={{
              backgroundColor: 'var(--mo-diff-add-bg)',
              color: 'var(--mo-diff-add-fg)',
            }}
          >
            + {t('arena.diffRightOnly', { count: diff.rightOnlyCount })}
          </span>
          <span
            className="rounded-full px-2 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            = {t('arena.diffSame', { count: diff.sameCount })}
          </span>
          <button
            type="button"
            data-testid="arena-diff-only-toggle"
            onClick={() => setOnlyChanges((v) => !v)}
            className="mo-hover inline-flex h-5 cursor-pointer items-center rounded-full border px-2 text-[10px] font-medium transition-colors"
            style={{
              backgroundColor: onlyChanges ? 'var(--mo-send-bg)' : 'transparent',
              borderColor: onlyChanges ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
              color: onlyChanges ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
            }}
          >
            {t('arena.diffOnlyChanges')}
          </button>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <span style={{ color: 'var(--mo-diff-del-fg)' }}>A: {leftLabel}</span>
          <span>/</span>
          <span style={{ color: 'var(--mo-diff-add-fg)' }}>B: {rightLabel}</span>
        </div>
      </div>

      <div
        className="max-h-[420px] overflow-auto rounded-lg border font-mono text-xs leading-relaxed"
        style={{
          backgroundColor: 'var(--mo-diff-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        {displayItems.map((item) => {
          if (item.type === 'fold') {
            if (expandedFolds[item.key]) {
              return (
                <div key={item.key}>
                  {item.lines.map(({ line, index }) => (
                    <div
                      key={index}
                      className="flex gap-2 whitespace-pre-wrap break-words px-2.5 py-0.5"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                    >
                      <span className="w-3 shrink-0 select-none opacity-70"> </span>
                      <span className="min-w-0 flex-1">{line.text || ' '}</span>
                    </div>
                  ))}
                </div>
              );
            }
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`arena-diff-fold-${item.key}`}
                onClick={() =>
                  setExpandedFolds((prev) => ({ ...prev, [item.key]: true }))
                }
                className="mo-hover w-full cursor-pointer border-y px-3 py-1 text-center text-[10px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                ··· {t('arena.diffExpandFold', { count: item.count })} ···
              </button>
            );
          }
          const { line, index } = item;
          const isLeft = line.kind === 'left';
          const isRight = line.kind === 'right';
          return (
            <div
              key={index}
              className="flex gap-2 whitespace-pre-wrap break-words px-2.5 py-0.5"
              style={{
                backgroundColor: isLeft
                  ? 'var(--mo-diff-del-bg)'
                  : isRight
                    ? 'var(--mo-diff-add-bg)'
                    : 'transparent',
                color: isLeft
                  ? 'var(--mo-diff-del-text)'
                  : isRight
                    ? 'var(--mo-diff-add-text)'
                    : 'var(--mo-fg-secondary)',
              }}
            >
              <span
                className="w-3 shrink-0 select-none font-semibold"
                style={{
                  color: isLeft
                    ? 'var(--mo-diff-del-fg)'
                    : isRight
                      ? 'var(--mo-diff-add-fg)'
                      : 'var(--mo-fg-muted)',
                }}
              >
                {isLeft ? '−' : isRight ? '+' : ' '}
              </span>
              <span className="min-w-0 flex-1">{line.text || ' '}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
