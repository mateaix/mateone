import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileDiff,
  GitBranch,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';

export interface TurnChangeSetCardProps {
  changeSet: TurnChangeSetItem;
  t: (key: string) => string;
  onInspectDiff: () => void;
  onRevert?: (turnId: string, path?: string) => Promise<void>;
  onReapply?: (turnId: string, path?: string) => Promise<void>;
}

export function TurnChangeSetCard({
  changeSet,
  t,
  onInspectDiff,
  onRevert,
  onReapply,
}: TurnChangeSetCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});
  const [confirmingTurnRevert, setConfirmingTurnRevert] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);

  if (!changeSet.files.length) return null;

  const revertedSet = new Set(changeSet.revertedPaths ?? []);
  const hasAnyReverted = revertedSet.size > 0;
  const allReverted = changeSet.files.every((f) => revertedSet.has(f.path));

  const runTurnAction = async (kind: 'revert' | 'reapply', path?: string) => {
    const fn = kind === 'revert' ? onRevert : onReapply;
    if (!fn) return;
    const key = `${kind}:${path ?? '__all__'}`;
    setBusyKey(key);
    setRevertError(null);
    try {
      await fn(changeSet.turnId, path);
      if (kind === 'revert') setConfirmingTurnRevert(false);
    } catch (err) {
      const fallback =
        kind === 'revert'
          ? t('eng.changeset.revertFailed')
          : t('eng.changeset.reapplyFailed');
      setRevertError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="mt-2 rounded-2xl border px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          <FileDiff
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: 'var(--mo-fg-secondary)' }}
          />
          <span className="font-medium">
            {t('eng.changeset.filesChanged').replace('{count}', String(changeSet.files.length))}
          </span>
          <span className="font-mono text-[11px] text-emerald-500">
            +{changeSet.totalAdded}
          </span>
          <span className="font-mono text-[11px] text-red-400">
            -{changeSet.totalRemoved}
          </span>
          {changeSet.worktreeBranch && (
            <span
              className="hidden items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] sm:inline-flex"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <GitBranch className="h-2.5 w-2.5" />
              {changeSet.worktreeBranch}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onInspectDiff}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {t('eng.changeset.openDiff')}
          </button>

          {onRevert && !allReverted && !confirmingTurnRevert && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => setConfirmingTurnRevert(true)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] disabled:opacity-50"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t('eng.changeset.revertTurn')}</span>
            </button>
          )}

          {onRevert && !allReverted && confirmingTurnRevert && (
            <>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void runTurnAction('revert', undefined)}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-white disabled:opacity-50"
                style={{ backgroundColor: '#dc2626' }}
              >
                {t('eng.changeset.confirmRevert')}
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => setConfirmingTurnRevert(false)}
                className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-md border px-2 text-[11px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {t('eng.changeset.cancelRevert')}
              </button>
            </>
          )}

          {onReapply && hasAnyReverted && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void runTurnAction('reapply', undefined)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] disabled:opacity-50"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <RotateCw className="h-3 w-3" />
              <span>{t('eng.changeset.reapplyTurn')}</span>
            </button>
          )}

          {allReverted && (
            <span
              className="inline-flex h-6 items-center rounded-md px-2 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              {t('eng.changeset.reverted')}
            </span>
          )}
        </div>
      </div>

      {revertError && (
        <div className="mt-1.5 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] text-red-400">
          {revertError}
        </div>
      )}

      {expanded && (
        <div
          className="mt-2 space-y-1.5 border-t pt-2"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {changeSet.files.map((file) => {
            const isOpen = Boolean(expandedPaths[file.path]);
            const isReverted = revertedSet.has(file.path);
            const badgeChar =
              file.kind === 'created' ? 'A' : file.kind === 'deleted' ? 'D' : 'M';
            const badgeColor =
              file.kind === 'created'
                ? '#22c55e'
                : file.kind === 'deleted'
                  ? '#ef4444'
                  : '#eab308';
            return (
              <div
                key={file.path}
                className="rounded-lg border"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPaths((prev) => ({ ...prev, [file.path]: !prev[file.path] }))
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left font-mono text-[11px]"
                  >
                    <span className="font-bold" style={{ color: badgeColor }}>
                      {badgeChar}
                    </span>
                    <span className="truncate" style={{ color: 'var(--mo-fg-primary)' }}>
                      {file.path}
                    </span>
                    <span className="shrink-0 text-[10px] text-emerald-500">
                      +{file.addedLines}
                    </span>
                    <span className="shrink-0 text-[10px] text-red-400">
                      -{file.removedLines}
                    </span>
                  </button>
                  {isReverted ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className="text-[10px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {t('eng.changeset.reverted')}
                      </span>
                      {onReapply && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void runTurnAction('reapply', file.path)}
                          className="mo-hover shrink-0 cursor-pointer rounded border px-1.5 py-0.5 text-[10px] disabled:opacity-50"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {t('eng.changeset.reapplyFile')}
                        </button>
                      )}
                    </div>
                  ) : (
                    onRevert && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void runTurnAction('revert', file.path)}
                        className="mo-hover shrink-0 cursor-pointer rounded border px-1.5 py-0.5 text-[10px] disabled:opacity-50"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {t('eng.changeset.revertFile')}
                      </button>
                    )
                  )}
                </div>

                {isOpen && file.hunks.length > 0 && (
                  <div
                    className="max-h-56 overflow-auto border-t px-2 py-1.5 font-mono text-[10px] leading-4"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    {file.hunks.map((hunk, hIdx) => (
                      <div key={hIdx} className="mb-1.5 last:mb-0">
                        <div className="text-sky-400">
                          @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
                        </div>
                        {hunk.lines.map((ln, lIdx) => {
                          const prefix =
                            ln.kind === 'added' ? '+' : ln.kind === 'removed' ? '-' : ' ';
                          const color =
                            ln.kind === 'added'
                              ? '#4ade80'
                              : ln.kind === 'removed'
                                ? '#f87171'
                                : 'var(--mo-fg-secondary)';
                          const lineNo = ln.newLine ?? ln.oldLine ?? '';
                          return (
                            <div key={lIdx} className="flex gap-2 whitespace-pre" style={{ color }}>
                              <span
                                className="w-7 shrink-0 select-none text-right opacity-50"
                                style={{ color: 'var(--mo-fg-muted)' }}
                              >
                                {lineNo}
                              </span>
                              <span>
                                {prefix}
                                {ln.content}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
