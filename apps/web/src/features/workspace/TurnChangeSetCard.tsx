import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FileDiff,
  GitBranch,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import { openGitStudio, prefetchGitStatus } from '../git-studio/gitStudioApi';
import { getDiffFileBadgeTokens, getDiffLineTone } from './diffTheme';
import { getStoredWorkspaceRoot } from './workspaceTypes';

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
      className="mt-2 overflow-hidden rounded-xl border text-xs"
      style={{
        backgroundColor: 'var(--mo-diff-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        style={{ backgroundColor: 'var(--mo-diff-header-bg)' }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
          )}
          <FileDiff
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: 'var(--mo-fg-secondary)' }}
          />
          <span className="font-medium">
            {t('eng.changeset.filesChanged').replace('{count}', String(changeSet.files.length))}
          </span>
          <span
            className={`font-mono text-[11px] font-medium tabular-nums ${
              changeSet.totalAdded === 0 ? 'opacity-45' : ''
            }`}
            style={{ color: 'var(--mo-diff-add-fg)' }}
          >
            +{changeSet.totalAdded}
          </span>
          <span
            className={`font-mono text-[11px] font-medium tabular-nums ${
              changeSet.totalRemoved === 0 ? 'opacity-45' : ''
            }`}
            style={{ color: 'var(--mo-diff-del-fg)' }}
          >
            -{changeSet.totalRemoved}
          </span>
          {changeSet.worktreeBranch && (() => {
            const rawBr = changeSet.worktreeBranch;
            const friendlyBr =
              rawBr === 'main' || rawBr === 'master'
                ? t('projects.copies.mainVersionBadge')
                : rawBr.startsWith('mateone/')
                  ? `${t('projects.workspace.isolatedCopyShort')} · ${rawBr.slice(8)}`
                  : rawBr;
            return (
              <span
                className="hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] sm:inline-flex"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <GitBranch className="h-2.5 w-2.5" />
                {friendlyBr}
              </span>
            );
          })()}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onInspectDiff}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)]"
            style={{
              backgroundColor: 'var(--mo-diff-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {t('eng.changeset.openDiff')}
          </button>
          <button
            type="button"
            data-testid="changeset-open-workbench-btn"
            onMouseEnter={() => {
              prefetchGitStatus(getStoredWorkspaceRoot() || '');
              void import('../git-studio/GitStudioView');
            }}
            onFocus={() => {
              prefetchGitStatus(getStoredWorkspaceRoot() || '');
              void import('../git-studio/GitStudioView');
            }}
            onClick={() =>
              openGitStudio({
                rootPath: getStoredWorkspaceRoot() || '',
                tab: 'commit',
                preferredFilePath: changeSet.files[0]?.path,
              })
            }
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)]"
            style={{
              backgroundColor: 'var(--mo-diff-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <GitBranch className="h-3 w-3" />
            <span>{t('eng.changeset.openWorkbench')}</span>
          </button>

          {onRevert && !allReverted && !confirmingTurnRevert && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => setConfirmingTurnRevert(true)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--mo-diff-surface)',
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
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--mo-status-error)' }}
              >
                {t('eng.changeset.confirmRevert')}
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => setConfirmingTurnRevert(false)}
                className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-lg border px-2 text-[11px]"
                style={{
                  backgroundColor: 'var(--mo-diff-surface)',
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
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.03)] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--mo-diff-surface)',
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
              className="inline-flex h-6 items-center rounded-lg px-2 text-[10px] font-medium"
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
        <div
          className="border-t px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-diff-error-bg)',
            borderColor: 'var(--mo-diff-error-border)',
            color: 'var(--mo-diff-error-fg)',
          }}
        >
          {revertError}
        </div>
      )}

      {expanded && (
        <div
          className="divide-y border-t"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {changeSet.files.map((file) => {
            const isOpen = Boolean(expandedPaths[file.path]);
            const isReverted = revertedSet.has(file.path);
            const badge = getDiffFileBadgeTokens(file.kind);
            return (
              <div
                key={file.path}
                style={{
                  backgroundColor: 'var(--mo-diff-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="mo-hover flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPaths((prev) => ({ ...prev, [file.path]: !prev[file.path] }))
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left font-mono text-[11px]"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
                    )}
                    <span
                      className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded text-[10px] font-bold"
                      style={{
                        backgroundColor: badge.backgroundColor,
                        color: badge.color,
                      }}
                    >
                      {badge.tag}
                    </span>
                    <span
                      className="truncate font-medium"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {file.path}
                    </span>
                    <span
                      className={`shrink-0 text-[10.5px] font-medium tabular-nums ${
                        file.addedLines === 0 ? 'opacity-45' : ''
                      }`}
                      style={{ color: 'var(--mo-diff-add-fg)' }}
                    >
                      +{file.addedLines}
                    </span>
                    <span
                      className={`shrink-0 text-[10.5px] font-medium tabular-nums ${
                        file.removedLines === 0 ? 'opacity-45' : ''
                      }`}
                      style={{ color: 'var(--mo-diff-del-fg)' }}
                    >
                      -{file.removedLines}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="changeset-open-reader-btn"
                    onClick={() =>
                      openGitStudio({
                        rootPath: getStoredWorkspaceRoot() || '',
                        tab: 'reader',
                        path: file.path,
                      })
                    }
                    className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('gitStudio.action.openInReader')}
                  >
                    <Code2 className="h-3 w-3" />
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
                          className="mo-hover shrink-0 cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--mo-diff-surface)',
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
                        className="mo-hover shrink-0 cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--mo-diff-surface)',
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
                    className="max-h-64 overflow-auto border-t font-mono text-[11px] leading-[1.55]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-diff-surface)',
                    }}
                  >
                    {file.hunks.map((hunk, hIdx) => (
                      <div key={hIdx}>
                        <div
                          className={`px-3 py-1 text-[10.5px] font-medium ${
                            hIdx === 0 ? 'border-b' : 'border-y'
                          }`}
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-diff-hunk-bg)',
                            color: 'var(--mo-diff-hunk-fg)',
                          }}
                        >
                          @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
                        </div>
                        {hunk.lines.map((ln, lIdx) => {
                          const tone = getDiffLineTone(ln.kind);
                          const lineNo = ln.newLine ?? ln.oldLine ?? '';
                          return (
                            <div
                              key={lIdx}
                              className="flex min-w-max items-stretch"
                              style={{ backgroundColor: tone.rowBg }}
                            >
                              <span
                                className="w-10 shrink-0 select-none py-0.5 pr-2 text-right text-[10.5px] tabular-nums"
                                style={{
                                  backgroundColor: tone.gutterBg,
                                  color: tone.accentFg,
                                }}
                              >
                                {lineNo}
                              </span>
                              <span
                                className="w-5 shrink-0 select-none py-0.5 text-center font-semibold"
                                style={{ color: tone.accentFg }}
                              >
                                {tone.prefix}
                              </span>
                              <span
                                className="flex-1 whitespace-pre py-0.5 pr-3"
                                style={{ color: tone.textFg }}
                              >
                                {ln.content || ' '}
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
