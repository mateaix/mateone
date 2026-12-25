import { useEffect, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal } from '../../components/ui';
import { getStoredWorkspaceRoot } from '../workspace/workspaceTypes';
import { AUTO_CHECKPOINT_EVENT } from './projectQualityLoop';
import {
  PROJECTS_UPDATED_EVENT,
  extractProjectWorktreeInfo,
  findProjectByRootPath,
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
  const { t } = useI18n();
  const [currentRoot, setCurrentRoot] = useState<string>(() => getStoredWorkspaceRoot());
  const [project, setProject] = useState<ManagedProject | null>(() =>
    findProjectByRootPath(getStoredWorkspaceRoot()),
  );
  const [open, setOpen] = useState(false);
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
    window.addEventListener('storage', sync);
    window.addEventListener(AUTO_CHECKPOINT_EVENT, onAutoCheckpoint);
    const timer = window.setInterval(sync, 2500);
    return () => {
      window.removeEventListener(PROJECTS_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener(AUTO_CHECKPOINT_EVENT, onAutoCheckpoint);
      window.clearInterval(timer);
    };
  }, [t]);

  if (!project) return null;

  const wtInfo = extractProjectWorktreeInfo(currentRoot);
  const effectiveRoot = wtInfo ? currentRoot : project.rootPath;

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
        onClose={() => setOpen(false)}
        title={wtInfo ? `${project.name} · ${t('projects.workspace.isolatedCopyShort')}` : project.name}
        subtitle={t('projects.workspace.versionModalSubtitle')}
        size="lg"
      >
        <ProjectVersionPanel rootPath={effectiveRoot} />
      </UiModal>
    </>
  );
}
