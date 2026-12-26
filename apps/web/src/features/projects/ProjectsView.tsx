import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  FileText,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { fetchWorkspaceTree, readWorkspaceFile, type WorkspaceFileEntry } from '../../lib/localRuntime';
import { UiEmptyState, UiInput, UiPageHeader, UiSegmentedControl, UiTextarea } from '../../components/ui';
import { AppIconBadge } from '../apps/AppIconBadge';
import { getAppDisplayName, resolveScenarioApps, type AppIconKey, type ProjectKind } from '../apps/appsCatalog';
import { CreateProjectModal } from './CreateProjectModal';
import { listProjectDocs, writeProjectDoc, type ProjectDocItemDto } from './projectsApi';
import {
  PROJECTS_UPDATED_EVENT,
  addProjectTask,
  deleteManagedProject,
  deleteProjectTask,
  hydrateDiscoveredProjects,
  readManagedProjects,
  setActiveProjectRoot,
  toggleProjectTask,
  type ManagedProject,
} from './projectsStore';
import { ProjectIsolatedCopiesPanel } from './ProjectIsolatedCopiesPanel';
import { ProjectAppRunnerBar } from './ProjectAppRunnerBar';
import { ProjectScheduleCard } from './ProjectScheduleCard';
import { ProjectVersionPanel } from './ProjectVersionPanel';

const KIND_APP_ICON: Record<ProjectKind, AppIconKey> = {
  code: 'code',
  product: 'compass',
  content: 'clapperboard',
  business: 'briefcase',
  data: 'pieChart',
};

type DetailTab = 'overview' | 'docs' | 'files' | 'copies' | 'versions';

export function ProjectsView({
  onOpenProjectInWorkspace,
  onOpenScheduler,
}: {
  onOpenProjectInWorkspace: (
    project: ManagedProject,
    opts?: { appIds?: string[]; starterPrompt?: string },
  ) => void;
  onOpenScheduler?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [projects, setProjects] = useState<ManagedProject[]>(() => readManagedProjects());
  const [selectedId, setSelectedId] = useState<string | null>(() => readManagedProjects()[0]?.id ?? null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<DetailTab>('overview');
  const [createOpen, setCreateOpen] = useState(false);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  // Docs tab
  const [docs, setDocs] = useState<ProjectDocItemDto[]>([]);
  const [activeDocPath, setActiveDocPath] = useState<string | null>(null);
  const [docDraft, setDocDraft] = useState('');
  const [docsLoading, setDocsLoading] = useState(false);
  const [docSaving, setDocSaving] = useState(false);
  const [docNotice, setDocNotice] = useState<string | null>(null);

  // Files tab
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState('');

  useEffect(() => {
    const sync = () => {
      const next = readManagedProjects();
      setProjects(next);
      setSelectedId((prev) => (prev && next.some((p) => p.id === prev) ? prev : next[0]?.id ?? null));
    };
    window.addEventListener(PROJECTS_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    void hydrateDiscoveredProjects({ force: true });
    return () => {
      window.removeEventListener(PROJECTS_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.rootPath.toLowerCase().includes(q),
    );
  }, [projects, search]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? filteredProjects[0] ?? null,
    [projects, selectedId, filteredProjects],
  );

  const loadDocs = useCallback(async (rootPath: string) => {
    setDocsLoading(true);
    setDocNotice(null);
    try {
      const list = await listProjectDocs(rootPath);
      setDocs(Array.isArray(list) ? list : []);
      if (list.length > 0) {
        setActiveDocPath(list[0].relPath);
        setDocDraft(list[0].content);
      } else {
        setActiveDocPath(null);
        setDocDraft('');
      }
    } catch {
      setDocs([]);
    } finally {
      setDocsLoading(false);
    }
  }, []);

  const loadFiles = useCallback(async (rootPath: string) => {
    setFilesLoading(true);
    setPreviewPath(null);
    setPreviewContent('');
    try {
      const res = await fetchWorkspaceTree(rootPath, 3, 120);
      const sorted = [...res.entries]
        .filter((e) => !e.isDir && !e.relativePath.startsWith('.git'))
        .sort((a, b) => {
          const aDel = a.relativePath.startsWith('deliverables/') ? 0 : 1;
          const bDel = b.relativePath.startsWith('deliverables/') ? 0 : 1;
          return aDel - bDel || a.relativePath.localeCompare(b.relativePath);
        });
      setFiles(sorted);
    } catch {
      setFiles([]);
    } finally {
      setFilesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeProject) return;
    if (tab === 'docs') void loadDocs(activeProject.rootPath);
    if (tab === 'files') void loadFiles(activeProject.rootPath);
  }, [activeProject, tab, loadDocs, loadFiles]);

  const handleSaveDoc = async () => {
    if (!activeProject || !activeDocPath || docSaving) return;
    setDocSaving(true);
    setDocNotice(null);
    try {
      await writeProjectDoc({
        root: activeProject.rootPath,
        relPath: activeDocPath,
        content: docDraft,
        autoCheckpoint: true,
      });
      setDocs((prev) =>
        prev.map((d) => (d.relPath === activeDocPath ? { ...d, content: docDraft } : d)),
      );
      setDocNotice(t('projects.docs.savedNotice'));
    } finally {
      setDocSaving(false);
    }
  };

  const handleOpenPreview = async (relPath: string) => {
    if (!activeProject) return;
    setPreviewPath(relPath);
    try {
      const res = await readWorkspaceFile(activeProject.rootPath, relPath, 64 * 1024);
      setPreviewContent(res.result.content);
    } catch {
      setPreviewContent(t('projects.files.previewUnavailable'));
    }
  };

  const handleAddTask = () => {
    if (!activeProject || !newTaskTitle.trim()) return;
    addProjectTask(activeProject.id, newTaskTitle);
    setNewTaskTitle('');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <UiPageHeader
        icon={<FolderKanban className="h-5 w-5 shrink-0" />}
        title={t('projects.title')}
        subtitle={t('projects.subtitle')}
        actions={
          <button
            type="button"
            data-testid="projects-new-btn"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t('projects.action.newProject')}</span>
          </button>
        }
      />

      {projects.length === 0 ? (
        <div
          className="rounded-2xl border p-8"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <UiEmptyState
            icon={<FolderKanban className="h-8 w-8" />}
            title={t('projects.emptyTitle')}
            description={t('projects.emptyDesc')}
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>{t('projects.action.newProject')}</span>
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          {/* Left list */}
          <aside
            className="space-y-2.5 rounded-2xl border p-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--mo-fg-muted)' }}
              />
              <UiInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('projects.searchPlaceholder')}
                className="pl-8"
              />
            </div>

            <div className="space-y-1">
              {filteredProjects.map((project) => {
                const active = activeProject?.id === project.id;
                const doneCount = project.tasks.filter((tk) => tk.done).length;
                return (
                  <button
                    key={project.id}
                    type="button"
                    data-testid={`project-item-${project.id}`}
                    onClick={() => {
                      setSelectedId(project.id);
                      setTab('overview');
                      setConfirmDeleteId(null);
                    }}
                    className="mo-hover flex w-full cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                      borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                    }}
                  >
                    <AppIconBadge icon={KIND_APP_ICON[project.kind] ?? 'compass'} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {project.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        <span>{t(`projects.kind.${project.kind}`)}</span>
                        {project.tasks.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              {doneCount}/{project.tasks.length}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right detail panel */}
          {activeProject && (
            <section
              className="min-w-0 space-y-4 rounded-2xl border p-5"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <AppIconBadge icon={KIND_APP_ICON[activeProject.kind] ?? 'compass'} size="md" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {activeProject.name}
                      </h2>
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>{t('projects.protectedBadge')}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <FolderOpen className="h-3 w-3 shrink-0" />
                      <span className="truncate">{activeProject.rootPath}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {confirmDeleteId === activeProject.id ? (
                    <button
                      type="button"
                      data-testid="project-confirm-delete-btn"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        deleteManagedProject(activeProject.id);
                      }}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-red-500/45 bg-red-500/10 px-3 text-xs font-semibold text-red-600 dark:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{t('projects.action.confirmRemove')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="project-delete-btn"
                      onClick={() => setConfirmDeleteId(activeProject.id)}
                      className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                      title={t('projects.action.removeProject')}
                      aria-label={t('projects.action.removeProject')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="project-enter-workspace-btn"
                    onClick={() => {
                      setActiveProjectRoot(activeProject.rootPath);
                      onOpenProjectInWorkspace(activeProject, {
                        appIds: activeProject.appIds,
                      });
                    }}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <Play className="h-3 w-3" />
                    <span>{t('projects.action.enterWorkspace')}</span>
                  </button>
                </div>
              </div>

              <UiSegmentedControl<DetailTab>
                value={tab}
                onChange={setTab}
                options={[
                  { id: 'overview', label: t('projects.tab.overview') },
                  { id: 'docs', label: t('projects.tab.docs') },
                  { id: 'files', label: t('projects.tab.files') },
                  { id: 'copies', label: t('projects.tab.copies') },
                  { id: 'versions', label: t('projects.tab.versions') },
                ]}
              />

              {tab === 'overview' && (
                <div className="space-y-5">
                  <ProjectAppRunnerBar
                    rootPath={activeProject.rootPath}
                    projectName={activeProject.name}
                    variant="card"
                  />
                  <ProjectScheduleCard
                    rootPath={activeProject.rootPath}
                    projectName={activeProject.name}
                    onOpenScheduler={onOpenScheduler}
                  />
                  {activeProject.summary && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {activeProject.summary}
                    </p>
                  )}

                  {/* Quick App Shortcuts */}
                  {activeProject.appIds.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {t('projects.overview.appsTitle')}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {resolveScenarioApps(activeProject.appIds).map((app) => (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => {
                              setActiveProjectRoot(activeProject.rootPath);
                              onOpenProjectInWorkspace(activeProject, { appIds: [app.id] });
                            }}
                            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border pl-2 pr-3 text-xs font-medium"
                            style={{
                              backgroundColor: 'var(--mo-bg-canvas)',
                              borderColor: 'var(--mo-border-default)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          >
                            <AppIconBadge icon={app.icon} color={app.color} size="xs" />
                            <span>{getAppDisplayName(app, isZh)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Tasks */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t('projects.overview.tasksTitle')}
                    </div>
                    <div className="flex gap-2">
                      <UiInput
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder={t('projects.overview.taskPlaceholder')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddTask();
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddTask}
                        className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3.5 text-xs font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{t('projects.overview.addTask')}</span>
                      </button>
                    </div>
                    {activeProject.tasks.length === 0 ? (
                      <div
                        className="rounded-xl border px-3.5 py-4 text-center text-xs"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                      >
                        {t('projects.overview.noTasks')}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {activeProject.tasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                            style={{
                              backgroundColor: 'var(--mo-bg-canvas)',
                              borderColor: 'var(--mo-border-default)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => toggleProjectTask(activeProject.id, task.id)}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-xs"
                              style={{
                                color: task.done ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)',
                                textDecoration: task.done ? 'line-through' : 'none',
                              }}
                            >
                              {task.done ? (
                                <CheckSquare className="h-4 w-4 shrink-0 text-emerald-500" />
                              ) : (
                                <Square className="h-4 w-4 shrink-0 opacity-60" />
                              )}
                              <span className="truncate">{task.title}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProjectTask(activeProject.id, task.id)}
                              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
                              style={{ color: 'var(--mo-fg-muted)' }}
                              aria-label={t('common.delete')}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'docs' && (
                <div className="space-y-3">
                  {docsLoading ? (
                    <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      <span>{t('common.loading')}</span>
                    </div>
                  ) : docs.length === 0 ? (
                    <UiEmptyState
                      icon={<FileText className="h-6 w-6" />}
                      title={t('projects.docs.emptyTitle')}
                      description={t('projects.docs.emptyDesc')}
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {docs.map((doc) => {
                          const active = doc.relPath === activeDocPath;
                          return (
                            <button
                              key={doc.relPath}
                              type="button"
                              onClick={() => {
                                setActiveDocPath(doc.relPath);
                                setDocDraft(doc.content);
                                setDocNotice(null);
                              }}
                              className="mo-hover h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                              style={{
                                backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                                borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                                color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                              }}
                            >
                              {doc.title}
                            </button>
                          );
                        })}
                      </div>
                      <UiTextarea
                        rows={12}
                        value={docDraft}
                        onChange={(e) => setDocDraft(e.target.value)}
                        className="font-mono text-xs"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          {docNotice ?? ''}
                        </span>
                        <button
                          type="button"
                          disabled={docSaving}
                          onClick={() => void handleSaveDoc()}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          {docSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                          <span>{t('projects.docs.saveAndSnapshot')}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === 'files' && (
                <div className="space-y-3">
                  {filesLoading ? (
                    <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      <span>{t('common.loading')}</span>
                    </div>
                  ) : files.length === 0 ? (
                    <UiEmptyState
                      icon={<FolderOpen className="h-6 w-6" />}
                      title={t('projects.files.emptyTitle')}
                      description={t('projects.files.emptyDesc')}
                    />
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
                        {files.map((f) => {
                          const isDeliverable = f.relativePath.startsWith('deliverables/');
                          const active = previewPath === f.relativePath;
                          return (
                            <button
                              key={f.relativePath}
                              type="button"
                              onClick={() => void handleOpenPreview(f.relativePath)}
                              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs"
                              style={{
                                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                                borderColor: active ? 'var(--mo-fg-primary)' : 'var(--mo-border-default)',
                              }}
                            >
                              <span className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                                {f.relativePath}
                              </span>
                              {isDeliverable && (
                                <span className="shrink-0 rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[9px] text-indigo-600 dark:text-indigo-400">
                                  {t('projects.files.deliverableTag')}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      <pre
                        className="max-h-80 overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed"
                        style={{
                          backgroundColor: 'var(--mo-bg-canvas)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {previewPath ? previewContent : t('projects.files.selectHint')}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {tab === 'copies' && (
                <ProjectIsolatedCopiesPanel
                  key={activeProject.id}
                  project={activeProject}
                  onOpenCopyInWorkspace={(copyPath) => {
                    onOpenProjectInWorkspace(
                      { ...activeProject, rootPath: copyPath },
                      { appIds: activeProject.appIds },
                    );
                  }}
                />
              )}

              {tab === 'versions' && (
                <ProjectVersionPanel
                  key={activeProject.id}
                  rootPath={activeProject.rootPath}
                />
              )}
            </section>
          )}
        </div>
      )}

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(project, enterNow) => {
          setSelectedId(project.id);
          if (enterNow) {
            onOpenProjectInWorkspace(project, { appIds: project.appIds });
          }
        }}
      />
    </div>
  );
}
