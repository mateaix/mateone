import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiSegmentedControl, UiTextarea } from '../../components/ui';
import { AppIconBadge } from '../apps/AppIconBadge';
import {
  getAllScenarioApps,
  getAppDisplayName,
  type AppIconKey,
  type ProjectKind,
} from '../apps/appsCatalog';
import {
  ensureProjectGit,
  fetchDefaultProjectsRoot,
  scaffoldProject,
} from './projectsApi';
import {
  PROJECT_KIND_DEFAULT_APPS,
  setActiveProjectRoot,
  upsertManagedProject,
  type ManagedProject,
} from './projectsStore';
import { trustWorkspace } from '../workspace/workspaceTrust';

const KIND_OPTIONS: ReadonlyArray<{
  kind: ProjectKind;
  icon: AppIconKey;
}> = [
  { kind: 'code', icon: 'code' },
  { kind: 'product', icon: 'compass' },
  { kind: 'content', icon: 'clapperboard' },
  { kind: 'business', icon: 'briefcase' },
  { kind: 'data', icon: 'pieChart' },
];

export function CreateProjectModal({
  open,
  initialMode = 'create',
  initialName = '',
  initialKind = 'content',
  initialAppIds,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialMode?: 'create' | 'import';
  initialName?: string;
  initialKind?: ProjectKind;
  initialAppIds?: string[];
  onClose: () => void;
  onCreated: (project: ManagedProject, enterWorkspace: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [mode, setMode] = useState<'create' | 'import'>(initialMode);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectKind>(initialKind);
  const [summary, setSummary] = useState('');
  const [appIds, setAppIds] = useState<string[]>(PROJECT_KIND_DEFAULT_APPS[initialKind]);
  const [parentDir, setParentDir] = useState('');
  const [importPath, setImportPath] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setName(initialName);
    setKind(initialKind);
    setSummary('');
    setAppIds(initialAppIds?.length ? initialAppIds : PROJECT_KIND_DEFAULT_APPS[initialKind]);
    setImportPath('');
    setShowOptions(false);
    setError(null);
    void fetchDefaultProjectsRoot()
      .then((res) => setParentDir(res.defaultRoot))
      .catch(() => setParentDir(''));
  }, [open, initialMode, initialName, initialKind, initialAppIds]);

  const handleSelectKind = (next: ProjectKind) => {
    setKind(next);
    setAppIds(PROJECT_KIND_DEFAULT_APPS[next]);
  };

  const toggleApp = (appId: string) => {
    setAppIds((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId].slice(0, 6),
    );
  };

  const handleSubmit = async (enterNow: boolean) => {
    if (saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('projects.create.nameRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let project: ManagedProject;
      if (mode === 'create') {
        const res = await scaffoldProject({
          name: trimmedName,
          kind,
          parentDir: parentDir.trim() || undefined,
          summary: summary.trim() || undefined,
          appIds,
          locale,
        });
        project = upsertManagedProject({
          id: res.manifest.id,
          name: res.manifest.name,
          rootPath: res.manifest.rootPath,
          kind: res.manifest.kind,
          summary: res.manifest.summary,
          appIds: res.manifest.appIds,
          companionIds: [],
          tasks: [],
        });
      } else {
        const cleanPath = importPath.trim();
        if (!cleanPath) {
          setError(t('projects.create.pathRequired'));
          setSaving(false);
          return;
        }
        const git = await ensureProjectGit(cleanPath);
        project = upsertManagedProject({
          id: `prj_${Date.now().toString(36)}`,
          name: trimmedName,
          rootPath: git.repoRoot || cleanPath,
          kind,
          summary: summary.trim(),
          appIds,
          companionIds: [],
          tasks: [],
        });
      }
      trustWorkspace(project.rootPath);
      setActiveProjectRoot(project.rootPath);
      onClose();
      onCreated(project, enterNow);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const availableApps = getAllScenarioApps();

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('projects.create.title')}
      subtitle={t('projects.create.subtitle')}
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>{t('projects.create.autoProtectNote')}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(false)}
              className="mo-hover h-9 cursor-pointer rounded-full border px-4 text-xs font-medium disabled:opacity-50"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              {t('projects.create.createOnly')}
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid="project-create-submit-btn"
              onClick={() => void handleSubmit(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderPlus className="h-3.5 w-3.5" />}
              <span>{t('projects.create.createAndOpen')}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <UiSegmentedControl
          value={mode}
          onChange={(v) => {
            setMode(v);
            setError(null);
          }}
          options={[
            { id: 'create', label: t('projects.create.tabNew') },
            { id: 'import', label: t('projects.create.tabImport') },
          ]}
        />

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('projects.create.nameLabel')}
          </label>
          <UiInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('projects.create.namePlaceholder')}
          />
        </div>

        {mode === 'import' && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('projects.create.pathLabel')}
            </label>
            <UiInput
              value={importPath}
              onChange={(e) => setImportPath(e.target.value)}
              placeholder="/Users/you/Documents/my-project"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('projects.create.kindLabel')}
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
            {KIND_OPTIONS.map((opt) => {
              const active = kind === opt.kind;
              return (
                <button
                  key={opt.kind}
                  type="button"
                  onClick={() => handleSelectKind(opt.kind)}
                  className="mo-hover flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: active ? 'var(--mo-fg-primary)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  <AppIconBadge icon={opt.icon} size="sm" />
                  <span className="text-[11px] font-medium">{t(`projects.kind.${opt.kind}`)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('projects.create.goalLabel')}
          </label>
          <UiTextarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('projects.create.goalPlaceholder')}
          />
        </div>

        {/* Collapsible Linked Apps & Folder Options */}
        <div
          className="rounded-xl border"
          style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            data-testid="project-create-options-toggle"
            onClick={() => setShowOptions((v) => !v)}
            className="mo-hover flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-[11.5px] font-medium"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <span>{t('projects.create.optionsToggle', { count: appIds.length })}</span>
            {showOptions ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {showOptions && (
            <div className="space-y-3 border-t p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('projects.create.appsLabel')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {availableApps.map((app) => {
                    const active = appIds.includes(app.id);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => toggleApp(app.id)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-[11px] transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                          borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                          color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                        }}
                      >
                        <AppIconBadge icon={app.icon} color={app.color} size="xs" />
                        <span>{getAppDisplayName(app, isZh)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {mode === 'create' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('projects.create.locationToggle')}
                  </label>
                  <UiInput
                    value={parentDir}
                    onChange={(e) => setParentDir(e.target.value)}
                    placeholder="~/MateOneProjects"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </UiModal>
  );
}
