import { useCallback, useEffect, useState } from 'react';
import {
  GitBranchPlus,
  GitMerge,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiEmptyState, UiInput } from '../../components/ui';
import {
  cleanupWorktreeSafe,
  isolateSessionWorktree,
  listGitWorktrees,
  type GitWorktreeItem,
} from '../../lib/engineeringApi';
import { trustWorkspace } from '../workspace/workspaceTrust';
import { mergeProjectWorktreeSafe } from './projectsApi';
import {
  friendlyIsolatedCopyName,
  setActiveProjectRoot,
  type ManagedProject,
} from './projectsStore';

function defaultCopySlug(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `copy-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function ProjectIsolatedCopiesPanel({
  project,
  onOpenCopyInWorkspace,
  onMerged,
}: {
  project: ManagedProject;
  onOpenCopyInWorkspace: (copyPath: string) => void;
  onMerged?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [copies, setCopies] = useState<GitWorktreeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copyName, setCopyName] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCopies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listGitWorktrees(project.rootPath);
      const isolated = (Array.isArray(items) ? items : []).filter(
        (wt) => !wt.bare && wt.path.includes('.mateone-worktrees'),
      );
      setCopies(isolated);
    } catch (err) {
      setCopies([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [project.rootPath]);

  useEffect(() => {
    setNotice(null);
    setError(null);
    void loadCopies();
  }, [loadCopies]);

  const handleCreate = async () => {
    if (busyKey) return;
    const slug = copyName.trim() || defaultCopySlug();
    setBusyKey('create');
    setError(null);
    setNotice(null);
    try {
      const created = await isolateSessionWorktree(project.rootPath, slug);
      trustWorkspace(created.path);
      setCopyName('');
      await loadCopies();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleMerge = async (wt: GitWorktreeItem) => {
    if (busyKey) return;
    const label = friendlyIsolatedCopyName(wt.branch, wt.path);
    setBusyKey(`merge:${wt.path}`);
    setError(null);
    setNotice(null);
    try {
      const res = await mergeProjectWorktreeSafe({
        repoDir: project.rootPath,
        worktreePath: wt.path,
        summary: isZh ? `合入隔离副本：${label}` : `Merge isolated copy: ${label}`,
        cleanup: true,
      });
      if (res.merged) {
        setNotice({
          kind: 'ok',
          text: t('projects.copies.mergedNotice', { name: label }),
        });
        onMerged?.();
      } else if (res.conflict) {
        setNotice({
          kind: 'warn',
          text: t('projects.copies.conflictNotice', { name: label }),
        });
      }
      await loadCopies();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCleanup = async (wt: GitWorktreeItem) => {
    if (busyKey) return;
    const label = friendlyIsolatedCopyName(wt.branch, wt.path);
    setBusyKey(`clean:${wt.path}`);
    setError(null);
    setNotice(null);
    try {
      const res = await cleanupWorktreeSafe(project.rootPath, wt.path, false);
      if (res.cleaned) {
        setNotice({
          kind: 'ok',
          text: t('projects.copies.cleanedNotice', { name: label }),
        });
      } else if (res.reason === 'dirty_kept') {
        setNotice({
          kind: 'warn',
          text: t('projects.copies.dirtyKeptNotice', { name: label }),
        });
      }
      await loadCopies();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex items-center gap-2.5 text-xs" style={{ color: 'var(--mo-fg-primary)' }}>
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          <span>{t('projects.copies.hint')}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadCopies()}
          className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] whitespace-nowrap"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('common.refresh')}</span>
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <UiInput
          data-testid="project-new-copy-input"
          value={copyName}
          onChange={(e) => setCopyName(e.target.value)}
          placeholder={t('projects.copies.createPlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleCreate();
          }}
        />
        <button
          type="button"
          disabled={busyKey !== null}
          data-testid="project-new-copy-btn"
          onClick={() => void handleCreate()}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          {busyKey === 'create' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitBranchPlus className="h-3.5 w-3.5" />
          )}
          <span>{t('projects.copies.createBtn')}</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400'
          }`}
        >
          {notice.text}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {loading && copies.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : copies.length === 0 ? (
        <UiEmptyState
          icon={<GitBranchPlus className="h-6 w-6" />}
          title={t('projects.copies.emptyTitle')}
          description={t('projects.copies.emptyDesc')}
        />
      ) : (
        <div className="space-y-2.5">
          {copies.map((wt) => {
            const label = friendlyIsolatedCopyName(wt.branch, wt.path);
            const merging = busyKey === `merge:${wt.path}`;
            const cleaning = busyKey === `clean:${wt.path}`;
            return (
              <div
                key={wt.path}
                data-testid="project-copy-row"
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border p-3.5"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {label}
                    </span>
                    <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                      {t('projects.workspace.isolatedCopyShort')}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="project-copy-open-btn"
                    onClick={() => {
                      setActiveProjectRoot(wt.path);
                      onOpenCopyInWorkspace(wt.path);
                    }}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <Play className="h-3 w-3" />
                    <span>{t('projects.copies.openInChat')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    data-testid="project-copy-merge-btn"
                    onClick={() => void handleMerge(wt)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 text-[11px] font-medium text-emerald-700 disabled:opacity-50 dark:text-emerald-300"
                  >
                    {merging ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <GitMerge className="h-3 w-3" />
                    )}
                    <span>{t('projects.copies.mergeBtn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    data-testid="project-copy-cleanup-btn"
                    onClick={() => void handleCleanup(wt)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {cleaning ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                    <span>{t('projects.copies.cleanupBtn')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
