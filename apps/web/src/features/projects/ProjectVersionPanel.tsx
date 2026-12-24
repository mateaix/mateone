import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiEmptyState, UiInput } from '../../components/ui';
import {
  createProjectCheckpoint,
  inspectProjectVersionDiff,
  listProjectVersionHistory,
  rollbackProjectToVersion,
  type VersionDiffResultDto,
  type VersionHistoryEntryDto,
} from './projectsApi';

const FRIENDLY_DOC_LABELS: Record<string, { zh: string; en: string }> = {
  'REQUIREMENTS.md': { zh: '需求说明', en: 'Requirements' },
  'ARCHITECTURE.md': { zh: '架构设计', en: 'Architecture' },
  'CONVENTIONS.md': { zh: '开发规范', en: 'Conventions' },
  'BRIEF.md': { zh: '项目简报', en: 'Project Brief' },
  'PLAN.md': { zh: '执行计划', en: 'Action Plan' },
  'ACCEPTANCE.md': { zh: '验收标准', en: 'Acceptance Criteria' },
};

function friendlyFileLabel(relPath: string, isZh: boolean): string {
  const base = relPath.split('/').pop() ?? relPath;
  const mapped = FRIENDLY_DOC_LABELS[base];
  if (mapped) return isZh ? mapped.zh : mapped.en;
  if (relPath === '.mateone/project/manifest.json') return isZh ? '项目配置' : 'Project settings';
  if (relPath === 'deliverables/.gitkeep') return isZh ? '成果目录' : 'Deliverables folder';
  if (relPath.startsWith('deliverables/')) return `${isZh ? '成果' : 'Deliverable'} · ${base}`;
  return base;
}

function friendlyVersionTitle(title: string, isZh: boolean): string {
  let out = title.replace(/\s*\([0-9a-f]{6,12}\)\s*$/i, '').trim();
  for (const [file, labels] of Object.entries(FRIENDLY_DOC_LABELS)) {
    out = out.replaceAll(file, isZh ? labels.zh : labels.en);
  }
  return out;
}

interface CleanDiffLine {
  kind: 'file' | 'add' | 'remove' | 'context';
  text: string;
}

function parseCleanDiffLines(diffText: string, isZh: boolean): CleanDiffLine[] {
  const out: CleanDiffLine[] = [];
  for (const rawLine of diffText.split('\n')) {
    if (
      rawLine.startsWith('index ') ||
      rawLine.startsWith('new file mode') ||
      rawLine.startsWith('deleted file mode') ||
      rawLine.startsWith('@@ ') ||
      rawLine.startsWith('--- ') ||
      rawLine.startsWith('+++ ')
    ) {
      continue;
    }
    if (rawLine.startsWith('diff --git ')) {
      const m = rawLine.match(/b\/(.+)$/);
      const label = m ? friendlyFileLabel(m[1], isZh) : rawLine.slice(11);
      out.push({ kind: 'file', text: label });
    } else if (rawLine.startsWith('+')) {
      out.push({ kind: 'add', text: rawLine.slice(1) });
    } else if (rawLine.startsWith('-')) {
      out.push({ kind: 'remove', text: rawLine.slice(1) });
    } else if (rawLine.startsWith(' ')) {
      out.push({ kind: 'context', text: rawLine.slice(1) });
    }
  }
  return out.slice(0, 120);
}

function formatRelativeTime(tsMs: number, isZh: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return isZh ? '刚刚' : 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return isZh ? `${min} 分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return isZh ? `${hr} 小时前` : `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return isZh ? `${day} 天前` : `${day}d ago`;
}

export function ProjectVersionPanel({
  rootPath,
  onVersionMutated,
}: {
  rootPath: string;
  onVersionMutated?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [history, setHistory] = useState<VersionHistoryEntryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [diffMap, setDiffMap] = useState<Record<string, VersionDiffResultDto>>({});
  const [confirmRollbackHash, setConfirmRollbackHash] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const entries = await listProjectVersionHistory(rootPath, 30);
      setHistory(Array.isArray(entries) ? entries : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [rootPath]);

  useEffect(() => {
    setHistory([]);
    setNotice(null);
    setError(null);
    setExpandedHash(null);
    setDiffMap({});
    setConfirmRollbackHash(null);
    void loadHistory();
  }, [loadHistory, rootPath]);

  const handleSaveSnapshot = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createProjectCheckpoint(rootPath, snapshotNote.trim() || undefined);
      if (res.committed) {
        setSnapshotNote('');
        setNotice(t('projects.version.snapshotSaved', { count: res.changedFilesCount }));
        onVersionMutated?.();
      } else {
        setNotice(t('projects.version.noChanges'));
      }
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDiff = async (commitHash: string) => {
    if (expandedHash === commitHash) {
      setExpandedHash(null);
      return;
    }
    setExpandedHash(commitHash);
    if (diffMap[commitHash]) return;
    try {
      const diff = await inspectProjectVersionDiff(rootPath, commitHash);
      setDiffMap((prev) => ({ ...prev, [commitHash]: diff }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmRollback = async (targetHash: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await rollbackProjectToVersion(rootPath, targetHash);
      setConfirmRollbackHash(null);
      setNotice(
        res.safetySnapshotHash
          ? t('projects.version.rollbackDoneBackedUp')
          : t('projects.version.rollbackDone'),
      );
      await loadHistory();
      onVersionMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Reassurance Banner */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex items-center gap-2.5 text-xs" style={{ color: 'var(--mo-fg-primary)' }}>
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          <span>{t('projects.version.localProtectedHint')}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] whitespace-nowrap"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('common.refresh')}</span>
        </button>
      </div>

      {/* Save Snapshot Bar */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <UiInput
          value={snapshotNote}
          onChange={(e) => setSnapshotNote(e.target.value)}
          placeholder={t('projects.version.snapshotPlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleSaveSnapshot();
          }}
        />
        <button
          type="button"
          disabled={busy}
          data-testid="project-save-snapshot-btn"
          onClick={() => void handleSaveSnapshot()}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
          <span>{t('projects.version.saveSnapshot')}</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {/* Timeline */}
      {loading && history.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : history.length === 0 ? (
        <UiEmptyState
          icon={<History className="h-6 w-6" />}
          title={t('projects.version.emptyTitle')}
          description={t('projects.version.emptyDesc')}
        />
      ) : (
        <div className="space-y-2.5">
          {history.map((entry, idx) => {
            const isLatest = idx === 0;
            const expanded = expandedHash === entry.commitHash;
            const diff = diffMap[entry.commitHash];
            const confirming = confirmRollbackHash === entry.commitHash;
            return (
              <div
                key={entry.commitHash}
                data-testid={`project-version-${entry.shortHash}`}
                className="rounded-2xl border p-3.5"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {friendlyVersionTitle(entry.title, isZh)}
                      </span>
                      {isLatest && (
                        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          {t('projects.version.currentBadge')}
                        </span>
                      )}
                      {entry.isRollback && (
                        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                          {t('projects.version.restoredBadge')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>{formatRelativeTime(entry.timestampMs, isZh)}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {t('projects.version.filesChanged', { count: entry.filesCount })}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleDiff(entry.commitHash)}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      <span>{t('projects.version.viewChanges')}</span>
                    </button>
                    {!isLatest && (
                      <button
                        type="button"
                        onClick={() => setConfirmRollbackHash(confirming ? null : entry.commitHash)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{t('projects.version.restore')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {confirming && (
                  <div
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px]"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    <span>{t('projects.version.restoreConfirmHint')}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmRollbackHash(null)}
                        className="mo-hover h-6 cursor-pointer rounded-full border px-2.5 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleConfirmRollback(entry.commitHash)}
                        className="h-6 cursor-pointer rounded-full bg-amber-500 px-3 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        {t('projects.version.restoreConfirmBtn')}
                      </button>
                    </div>
                  </div>
                )}

                {expanded && (
                  <div
                    className="mt-3 space-y-2 border-t pt-3"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    {entry.changedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {entry.changedFiles
                          .filter((f) => f !== '.gitignore' && f !== '.mateone/project/manifest.json')
                          .map((file) => (
                            <span
                              key={file}
                              className="rounded-md px-1.5 py-0.5 text-[10px]"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                            >
                              {friendlyFileLabel(file, isZh)}
                            </span>
                          ))}
                      </div>
                    )}
                    {diff ? (() => {
                      const lines = parseCleanDiffLines(diff.diffText || '', isZh);
                      if (lines.length === 0) {
                        return (
                          <div className="rounded-xl border px-3 py-2 text-[11px]" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                            {t('projects.version.emptyDiff')}
                          </div>
                        );
                      }
                      return (
                        <div
                          className="max-h-60 space-y-0.5 overflow-auto rounded-xl border p-2.5 text-[11px] leading-relaxed"
                          style={{
                            backgroundColor: 'var(--mo-bg-canvas)',
                            borderColor: 'var(--mo-border-default)',
                          }}
                        >
                          {lines.map((ln, i) => {
                            if (ln.kind === 'file') {
                              return (
                                <div key={i} className="mt-1.5 first:mt-0 text-[10.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                                  {ln.text}
                                </div>
                              );
                            }
                            if (ln.kind === 'add') {
                              return (
                                <div key={i} className="rounded bg-emerald-500/10 px-1.5 font-mono text-emerald-700 dark:text-emerald-300">
                                  + {ln.text}
                                </div>
                              );
                            }
                            if (ln.kind === 'remove') {
                              return (
                                <div key={i} className="rounded bg-red-500/10 px-1.5 font-mono text-red-700 dark:text-red-300">
                                  − {ln.text}
                                </div>
                              );
                            }
                            return (
                              <div key={i} className="px-1.5 font-mono opacity-65" style={{ color: 'var(--mo-fg-secondary)' }}>
                                {ln.text}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })() : (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>{t('common.loading')}</span>
                      </div>
                    )}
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
