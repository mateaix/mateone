import { useEffect, useState } from 'react';
import { Check, GitMerge, Loader2, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal } from '../../components/ui';
import { getStoredWorkspaceRoot } from '../workspace/workspaceTypes';
import { AUTO_CHECKPOINT_EVENT } from './projectQualityLoop';
import { mergeProjectWorktreeSafe } from './projectsApi';
import {
  PROJECTS_UPDATED_EVENT,
  WORKSPACE_PURE_CHAT_RESET_EVENT,
  WORKSPACE_SWITCH_ROOT_EVENT,
  extractProjectWorktreeInfo,
  findProjectByRootPath,
  friendlyIsolatedCopyName,
  requestWorkspaceRootSwitch,
  type ManagedProject,
} from './projectsStore';
import { ProjectVersionPanel } from './ProjectVersionPanel';

interface AutoCheckpointDetail {
  projectId: string;
  rootPath: string;
  shortHash: string;
  changedFilesCount: number;
}

export function WorkspaceProjectPill() {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [currentRoot, setCurrentRoot] = useState<string>(() => getStoredWorkspaceRoot());
  const [project, setProject] = useState<ManagedProject | null>(() =>
    findProjectByRootPath(getStoredWorkspaceRoot()),
  );
  const [open, setOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeWarn, setMergeWarn] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const nextRoot = getStoredWorkspaceRoot();
      setCurrentRoot(nextRoot);
      setProject(findProjectByRootPath(nextRoot));
    };
    const onAutoCheckpoint = (ev: Event) => {
      const detail = (ev as CustomEvent<AutoCheckpointDetail>).detail;
      if (!detail) return;
      sync();
      setSavedFlash(t('projects.workspace.autoSavedFlash', { count: detail.changedFilesCount }));
      window.setTimeout(() => setSavedFlash(null), 4500);
    };
    window.addEventListener(PROJECTS_UPDATED_EVENT, sync);
    window.addEventListener(WORKSPACE_SWITCH_ROOT_EVENT, sync);
    window.addEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, sync);
    window.addEventListener('mateone:workspace-root-synced', sync);
    window.addEventListener('storage', sync);
    window.addEventListener(AUTO_CHECKPOINT_EVENT, onAutoCheckpoint);
    const timer = window.setInterval(sync, 2500);
    return () => {
      window.removeEventListener(PROJECTS_UPDATED_EVENT, sync);
      window.removeEventListener(WORKSPACE_SWITCH_ROOT_EVENT, sync);
      window.removeEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, sync);
      window.removeEventListener('mateone:workspace-root-synced', sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener(AUTO_CHECKPOINT_EVENT, onAutoCheckpoint);
      window.clearInterval(timer);
    };
  }, [t]);

  if (!project) return null;

  const wtInfo = extractProjectWorktreeInfo(currentRoot);
  const effectiveRoot = wtInfo ? currentRoot : project.rootPath;
  const copyDisplayName = wtInfo ? friendlyIsolatedCopyName(wtInfo.worktreeSlug, currentRoot) : '';

  const handleMergeCopy = async () => {
    if (!wtInfo || merging) return;
    setMerging(true);
    setMergeWarn(null);
    try {
      const res = await mergeProjectWorktreeSafe({
        repoDir: project.rootPath,
        worktreePath: effectiveRoot,
        summary: isZh ? `合入隔离副本：${copyDisplayName}` : `Merge isolated copy: ${copyDisplayName}`,
        cleanup: true,
      });
      if (res.merged) {
        requestWorkspaceRootSwitch(project.rootPath);
        setCurrentRoot(project.rootPath);
        setOpen(false);
        setSavedFlash(t('projects.copies.mergedNotice', { name: copyDisplayName }));
        window.setTimeout(() => setSavedFlash(null), 4500);
      } else if (res.conflict) {
        setMergeWarn(t('projects.copies.conflictNotice', { name: copyDisplayName }));
      }
    } catch (err) {
      setMergeWarn(err instanceof Error ? err.message : String(err));
    } finally {
      setMerging(false);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="workspace-project-pill"
        onClick={() => setOpen(true)}
        className="mo-hover hidden h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap transition-colors sm:inline-flex"
        style={{
          backgroundColor: savedFlash ? 'rgba(16, 185, 129, 0.12)' : 'var(--mo-bg-surface)',
          borderColor: savedFlash ? 'rgba(16, 185, 129, 0.35)' : 'var(--mo-border-default)',
          color: savedFlash ? '#10b981' : 'var(--mo-fg-secondary)',
        }}
        title={t('projects.workspace.pillTitle')}
      >
        {savedFlash ? (
          <>
            <Check className="h-3 w-3 shrink-0" />
            <span>{savedFlash}</span>
          </>
        ) : (
          <>
            <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
            <span className="max-w-[120px] truncate" style={{ color: 'var(--mo-fg-primary)' }}>
              {project.name}
            </span>
            {wtInfo ? (
              <span
                data-testid="workspace-project-isolated-badge"
                className="rounded-full bg-amber-500/12 px-1.5 py-px text-[10px] font-medium text-amber-600 dark:text-amber-400"
              >
                {t('projects.workspace.isolatedCopyShort')}
              </span>
            ) : (
              <span className="hidden text-[10px] opacity-70 lg:inline">
                {project.kind === 'code'
                  ? t('projects.workspace.qualityOn')
                  : t('projects.workspace.protectedShort')}
              </span>
            )}
          </>
        )}
      </button>

      <UiModal
        open={open}
        onClose={() => {
          setMergeWarn(null);
          setOpen(false);
        }}
        title={wtInfo ? `${project.name} · ${t('projects.workspace.isolatedCopyShort')}` : project.name}
        subtitle={t('projects.workspace.versionModalSubtitle')}
        size="lg"
      >
        <div className="space-y-4">
          {wtInfo && (
            <div className="space-y-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('projects.copies.isolatedModalBanner', { name: copyDisplayName })}
                </span>
                <button
                  type="button"
                  disabled={merging}
                  data-testid="pill-merge-copy-btn"
                  onClick={() => void handleMergeCopy()}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-3 text-[11px] font-semibold text-white disabled:opacity-50 hover:bg-emerald-500"
                >
                  {merging ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <GitMerge className="h-3 w-3" />
                  )}
                  <span>{t('projects.copies.mergeBtn')}</span>
                </button>
              </div>
              {mergeWarn && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">{mergeWarn}</div>
              )}
            </div>
          )}
          <ProjectVersionPanel rootPath={effectiveRoot} />
        </div>
      </UiModal>
    </>
  );
}
