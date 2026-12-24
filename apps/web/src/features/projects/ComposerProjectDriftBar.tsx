import { useEffect, useState } from 'react';
import { FolderPlus, GitCompareArrows, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { CreateProjectModal } from './CreateProjectModal';
import {
  detectCrossProjectDrift,
  type CrossProjectDriftSuggestion,
} from './crossProjectDrift';
import {
  PROJECTS_UPDATED_EVENT,
  findProjectByRootPath,
  readManagedProjects,
  setActiveProjectRoot,
} from './projectsStore';

export function ComposerProjectDriftBar({
  draft,
  workspaceRoot,
  onSwitchWorkspaceRoot,
}: {
  draft: string;
  workspaceRoot: string;
  onSwitchWorkspaceRoot: (next: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [suggestion, setSuggestion] = useState<CrossProjectDriftSuggestion | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [projectsVersion, setProjectsVersion] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    const sync = () => setProjectsVersion((v) => v + 1);
    window.addEventListener(PROJECTS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(PROJECTS_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const activeProject = findProjectByRootPath(workspaceRoot);
      const allProjects = readManagedProjects();
      const next = detectCrossProjectDrift({
        prompt: draft,
        activeProject,
        allProjects,
        isZh,
      });
      setSuggestion(next);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, workspaceRoot, isZh, projectsVersion]);

  if (!suggestion) return null;

  const key = `${suggestion.reason}:${suggestion.targetProject?.id ?? suggestion.suggestedTitle}`;
  if (dismissedKey === key && !createOpen) return null;

  return (
    <>
      <div
        data-testid="composer-drift-guard"
        className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px]"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FolderPlus className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span className="leading-snug">{suggestion.explanation}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {suggestion.reason === 'existing-project' && suggestion.targetProject ? (
            <button
              type="button"
              onClick={() => {
                const target = suggestion.targetProject!;
                setActiveProjectRoot(target.rootPath);
                onSwitchWorkspaceRoot(target.rootPath);
                setDismissedKey(key);
              }}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-amber-500 px-2.5 text-[11px] font-semibold text-white"
            >
              <GitCompareArrows className="h-3 w-3" />
              <span>{t('projects.drift.switchTo', { name: suggestion.targetProject.name })}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-amber-500 px-2.5 text-[11px] font-semibold text-white"
            >
              <FolderPlus className="h-3 w-3" />
              <span>{t('projects.drift.createNew')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissedKey(key)}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-full border px-2 text-[10.5px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <X className="h-3 w-3" />
            <span>{t('projects.drift.stayHere')}</span>
          </button>
        </div>
      </div>

      <CreateProjectModal
        open={createOpen}
        initialMode="create"
        initialName={suggestion.suggestedTitle}
        initialKind={suggestion.suggestedKind}
        initialAppIds={suggestion.suggestedAppIds}
        onClose={() => setCreateOpen(false)}
        onCreated={(project) => {
          onSwitchWorkspaceRoot(project.rootPath);
          setDismissedKey(key);
        }}
      />
    </>
  );
}
