import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Box,
  Boxes,
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  Globe,
  Import,
  Layers,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { UiWorkbenchShell, type WorkbenchChromeProps } from '../../components/ui';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  BlenderSceneWizardModal,
  ImportShareModal,
  ShareArtifactModal,
  ShareServerConfigModal,
  TemplatePickerModal,
} from './ArtifactModals';
import { ArtifactStudioView } from './ArtifactStudioView';
import { CloudPublishedArtifactsPanel } from './CloudPublishedArtifactsPanel';
import {
  ARTIFACT_UPDATED_EVENT,
  deleteArtifactById,
  duplicateArtifactById,
  fetchArtifactTemplates,
  formatArtifactBytes,
  is3dKind,
  listArtifacts,
  patchArtifactMeta,
  resolveArtifactPreviewUrl,
  subscribeArtifactEvents,
  type ArtifactSummary,
  type ArtifactTemplate,
  type BlenderStatus,
  type Scene3dPresetInfo,
  type ShareConfig,
} from './artifactsApi';

type HubFilter = 'all' | 'pinned' | '3d' | 'web' | 'shared' | 'archived';

const STARTER_PROMPTS = [
  { key: 'gitWeekly', prompt: '把这周的 git 提交做成一页带图表和 KPI 卡片的交互式周报，并发布到 MateOne Artifacts' },
  { key: 'archDiagram', prompt: '把这个项目的核心架构画成一张可交互、支持缩放和点击展开详情的系统架构图 Artifact' },
  { key: 'pomodoro', prompt: '给我做一个带音效提醒、任务清单和本地数据持久化的番茄钟小工具 Artifact' },
  { key: 'blenderPavilion', prompt: '用 artifact_blender_compile 为我构建一座 3D 古典亭台楼阁场景（含琉璃瓦屋顶、朱红立柱、汉白玉台基），生成可交互 GLB 模型' },
] as const;

export function ArtifactsView({
  initialArtifactId,
  initialVersion,
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onLaunchInChat,
}: WorkbenchChromeProps & {
  initialArtifactId?: string | null;
  initialVersion?: number | null;
  onLaunchInChat: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<ArtifactSummary[]>([]);
  const [templates, setTemplates] = useState<ArtifactTemplate[]>([]);
  const [presets3d, setPresets3d] = useState<Scene3dPresetInfo[]>([]);
  const [blender, setBlender] = useState<BlenderStatus | null>(null);
  const [shareConfig, setShareConfig] = useState<ShareConfig>({ lanEnabled: false });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [selectedId, setSelectedIdState] = useState<string | null>(initialArtifactId || null);

  const setSelectedId = useCallback((id: string | null) => {
    setSelectedIdState(id);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set('id', id);
      else url.searchParams.delete('id');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HubFilter>('all');
  const [folderFilter, setFolderFilter] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [showTemplates, setShowTemplates] = useState(false);
  const [showBlenderWizard, setShowBlenderWizard] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showShareCfg, setShowShareCfg] = useState(false);
  const [sharingItem, setSharingItem] = useState<ArtifactSummary | null>(null);
  const [aiBarOpen, setAiBarOpen] = useState(false);

  useEffect(() => {
    if (initialArtifactId) setSelectedIdState(initialArtifactId);
  }, [initialArtifactId]);

  const loadAll = useCallback(async () => {
    try {
      const [listRes, tplRes] = await Promise.all([
        listArtifacts({ includeArchived: true }),
        fetchArtifactTemplates(),
      ]);
      setItems(listRes.items);
      setBlender(listRes.blender);
      setShareConfig(listRes.shareConfig);
      setTemplates(tplRes.templates);
      setPresets3d(tplRes.presets3d);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const unsub = subscribeArtifactEvents(() => void loadAll());
    const onLocal = () => void loadAll();
    window.addEventListener(ARTIFACT_UPDATED_EVENT, onLocal);
    return () => {
      unsub();
      window.removeEventListener(ARTIFACT_UPDATED_EVENT, onLocal);
    };
  }, [loadAll]);

  const folders = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.meta.folder && !it.meta.archived) set.add(it.meta.folder);
    }
    return Array.from(set).sort();
  }, [items]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === 'archived') {
        if (!it.meta.archived) return false;
      } else if (it.meta.archived) {
        return false;
      }
      if (filter === 'pinned' && !it.meta.pinned) return false;
      if (filter === '3d' && !is3dKind(it.meta.kind)) return false;
      if (filter === 'web' && is3dKind(it.meta.kind)) return false;
      if (filter === 'shared' && !it.share) return false;
      if (folderFilter && it.meta.folder !== folderFilter) return false;
      if (q) {
        const hay = `${it.meta.title} ${it.meta.description} ${it.meta.kind} ${it.meta.folder || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, folderFilter, search]);

  if (selectedId) {
    return (
      <>
        <ArtifactStudioView
          artifactId={selectedId}
          initialVersion={initialVersion}
          blenderAvailable={Boolean(blender?.available)}
          onOpenMobileMenu={onOpenMobileMenu}
          desktopSidebarCollapsed={desktopSidebarCollapsed}
          onToggleDesktopSidebar={onToggleDesktopSidebar}
          onBack={() => {
            setSelectedId(null);
            void loadAll();
          }}
          onShare={(summary) => setSharingItem(summary)}
          onLaunchInChat={onLaunchInChat}
        />
        <ShareArtifactModal
          item={sharingItem}
          onClose={() => setSharingItem(null)}
          onUpdated={() => void loadAll()}
        />
      </>
    );
  }

  const filterTabs: Array<{ id: HubFilter; label: string; count?: number }> = [
    { id: 'all', label: t('artifacts.filterAll'), count: items.filter((it) => !it.meta.archived).length },
    { id: 'pinned', label: t('artifacts.filterPinned') },
    { id: '3d', label: t('artifacts.filter3d') },
    { id: 'web', label: t('artifacts.filterWeb') },
    { id: 'shared', label: t('artifacts.filterShared') },
    { id: 'archived', label: t('artifacts.filterArchived') },
  ];

  return (
    <>
      <UiWorkbenchShell<HubFilter>
        testId="artifacts-workbench-view"
        headerTestId="artifacts-workbench-header"
        chrome={{ onOpenMobileMenu, desktopSidebarCollapsed, onToggleDesktopSidebar }}
        icon={<Layers className="h-3.5 w-3.5" />}
        title={t('nav.artifacts')}
        headerLeft={
          <>
            <span
              className="hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium xl:inline-flex"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {t('artifacts.mcpReadyBadge')}
            </span>
            {blender && (
              <span
                className="hidden shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium xl:inline-flex"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: blender.available ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Boxes
                  className="h-3 w-3"
                  style={blender.available ? { color: 'var(--mo-accent-primary)' } : undefined}
                />
                {blender.available ? blender.version || 'Blender' : t('artifacts.webgl3dMode')}
              </span>
            )}
          </>
        }
        headerRight={
          <>
            <button
              type="button"
              data-testid="artifacts-new-template-btn"
              onClick={() => setShowTemplates(true)}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('artifacts.newFromTemplate')}</span>
            </button>
            <button
              type="button"
              data-testid="artifacts-new-3d-btn"
              onClick={() => setShowBlenderWizard(true)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
              title={t('artifacts.new3dScene')}
            >
              <Boxes className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
              <span className="hidden md:inline">{t('artifacts.new3dScene')}</span>
            </button>
            <button
              type="button"
              data-testid="artifacts-import-btn"
              onClick={() => setShowImport(true)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('artifacts.importLink')}
            >
              <Import className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{t('artifacts.importLink')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowShareCfg(true)}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('artifacts.shareServer')}
              aria-label={t('artifacts.shareServer')}
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title="Refresh"
              aria-label="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
        tabs={filterTabs}
        activeTab={filter}
        tabListActiveCheck={(id) => filter === id && !folderFilter}
        onTabChange={(id) => {
          setFilter(id);
          setFolderFilter('');
        }}
        subNavLeftExtra={folders.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFolderFilter((cur) => (cur === f ? '' : f))}
            className="ml-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
            style={{
              backgroundColor: folderFilter === f ? 'color-mix(in srgb, var(--mo-accent-primary) 12%, transparent)' : 'var(--mo-bg-canvas)',
              borderColor: folderFilter === f ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              color: folderFilter === f ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            <FolderKanban className="h-3 w-3" />
            <span>{f}</span>
          </button>
        ))}
        subNavRight={
          <div className="relative shrink-0">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 opacity-50" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('artifacts.searchPlaceholder')}
              className="h-6.5 w-44 rounded-md border pl-7 pr-2.5 text-[11.5px] outline-none sm:w-52"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          </div>
        }
        aiBar={{
          open: aiBarOpen,
          onOpenChange: setAiBarOpen,
          toggleLabel: 'AI 创建',
          toggleTestId: 'artifacts-header-ai-ask',
          barTestId: 'artifacts-nl-ask-bar',
          placeholder: '描述想生成的网页、图表或 3D 场景，Enter 交给会话创建 Artifact...',
          presets: [
            { label: '交互式周报', prompt: STARTER_PROMPTS[0].prompt },
            { label: '系统架构图', prompt: STARTER_PROMPTS[1].prompt },
            { label: '3D 古典亭台', prompt: STARTER_PROMPTS[3].prompt },
          ],
          onSubmit: (q) => onLaunchInChat(q),
        }}
        bodyMode="scroll"
      >
        <div className="w-full space-y-4">

        {err && (
          <div
            className="rounded-xl border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-diff-error-bg)',
              borderColor: 'var(--mo-diff-error-border)',
              color: 'var(--mo-diff-error-fg)',
            }}
          >
            {err}
          </div>
        )}

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin opacity-60" />
          </div>
        ) : items.length === 0 ? (
          <div
            className="flex flex-col items-center rounded-2xl border px-6 py-12 text-center"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('artifacts.emptyTitle')}
            </h2>
            <p className="mt-1.5 max-w-xl text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('artifacts.emptyDesc')}
            </p>
            <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
              {STARTER_PROMPTS.map((sp) => (
                <div
                  key={sp.key}
                  className="flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-primary)' }}>
                    {sp.prompt}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => onLaunchInChat(sp.prompt)}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium hover:underline"
                      style={{ color: 'var(--mo-accent-primary)' }}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{t('artifacts.launchInChat')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyTextToClipboard(sp.prompt);
                        setCopiedKey(sp.key);
                        window.setTimeout(() => setCopiedKey(null), 1600);
                      }}
                      className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      title={t('artifacts.copy')}
                    >
                      {copiedKey === sp.key ? (
                        <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-diff-badge-add-fg)' }} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border py-12 text-center text-xs" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
            {t('artifacts.noMatch')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {visible.map((it) => {
              const latestVer = it.meta.versions.at(-1)?.version ?? 1;
              const is3d = is3dKind(it.meta.kind);
              return (
                <article
                  key={it.meta.id}
                  data-testid={`artifact-card-${it.meta.id}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border transition hover:border-[var(--mo-border-focus)] hover:shadow-md"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  {/* Visual header strip */}
                  <button
                    type="button"
                    onClick={() => setSelectedId(it.meta.id)}
                    className="relative flex h-28 w-full cursor-pointer items-center justify-center overflow-hidden border-b text-left"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      backgroundImage: is3d
                        ? 'radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--mo-accent-primary) 10%, transparent), transparent 65%), radial-gradient(color-mix(in srgb, var(--mo-fg-muted) 22%, transparent) 1px, transparent 1px)'
                        : 'radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--mo-fg-primary) 4%, transparent), transparent 65%), radial-gradient(color-mix(in srgb, var(--mo-fg-muted) 22%, transparent) 1px, transparent 1px)',
                      backgroundSize: '100% 100%, 14px 14px',
                    }}
                  >
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-2xl border shadow-xs transition group-hover:scale-105"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: is3d ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {is3d ? (
                        it.meta.kind === 'blender' ? (
                          <Boxes className="h-5 w-5" />
                        ) : (
                          <Box className="h-5 w-5" />
                        )
                      ) : (
                        <Globe className="h-5 w-5" />
                      )}
                    </div>
                    <span
                      className="absolute left-2.5 top-2.5 rounded-md border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: is3d ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {it.meta.kind}
                    </span>
                    <span
                      className="absolute right-2.5 top-2.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      v{latestVer}
                    </span>
                    {it.share && (
                      <span
                        className="absolute bottom-2 right-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--mo-diff-badge-add-bg)',
                          borderColor: 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 25%, transparent)',
                          color: 'var(--mo-diff-badge-add-fg)',
                        }}
                      >
                        <Globe className="h-2.5 w-2.5" />
                        {t('artifacts.sharedBadge')}
                      </span>
                    )}
                  </button>

                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedId(it.meta.id)}
                        className="cursor-pointer truncate text-left text-sm font-semibold hover:underline"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {it.meta.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => void patchArtifactMeta(it.meta.id, { pinned: !it.meta.pinned }).then(loadAll)}
                        className="mo-hover shrink-0 cursor-pointer rounded-md p-1"
                        style={{ color: it.meta.pinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)' }}
                      >
                        {it.meta.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                      </button>
                    </div>

                    {it.meta.description && (
                      <p className="line-clamp-2 text-[11.5px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                        {it.meta.description}
                      </p>
                    )}

                    <div className="mt-auto flex items-center justify-between pt-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span className="flex items-center gap-2">
                        <span>{formatArtifactBytes(it.stats.totalBytes)}</span>
                        {it.stats.openComments > 0 && (
                          <span className="inline-flex items-center gap-0.5" style={{ color: 'var(--mo-warning-icon)' }}>
                            <MessageSquare className="h-3 w-3" />
                            {it.stats.openComments}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setSharingItem(it)}
                          className="mo-hover cursor-pointer rounded-md p-1"
                          title={t('artifacts.share')}
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void duplicateArtifactById(it.meta.id).then(loadAll)}
                          className="mo-hover cursor-pointer rounded-md p-1"
                          title={t('artifacts.duplicate')}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={resolveArtifactPreviewUrl(it.meta.id)}
                          target="_blank"
                          rel="noreferrer"
                          data-open-external="true"
                          className="mo-hover rounded-md p-1"
                          title={t('artifacts.openInTab')}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void patchArtifactMeta(it.meta.id, { archived: !it.meta.archived }).then(loadAll)}
                          className="mo-hover cursor-pointer rounded-md p-1"
                          title={t('artifacts.archive')}
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(t('artifacts.confirmDelete', { name: it.meta.title }))) {
                              void deleteArtifactById(it.meta.id).then(loadAll);
                            }
                          }}
                          className="mo-hover cursor-pointer rounded-md p-1 transition-colors hover:text-red-600 dark:hover:text-red-400"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          title={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <CloudPublishedArtifactsPanel />
        </div>
      </UiWorkbenchShell>

      <TemplatePickerModal
        open={showTemplates}
        templates={templates}
        onClose={() => setShowTemplates(false)}
        onCreated={(id) => {
          void loadAll();
          setSelectedId(id);
        }}
      />

      <BlenderSceneWizardModal
        open={showBlenderWizard}
        blender={blender}
        presets={presets3d}
        onClose={() => setShowBlenderWizard(false)}
        onCreated={(id) => {
          void loadAll();
          setSelectedId(id);
        }}
      />

      <ImportShareModal
        open={showImport}
        onClose={() => setShowImport(false)}
        onImported={(id) => {
          void loadAll();
          setSelectedId(id);
        }}
      />

      <ShareServerConfigModal
        open={showShareCfg}
        initial={shareConfig}
        onClose={() => setShowShareCfg(false)}
        onSaved={(cfg) => setShareConfig(cfg)}
      />

      <ShareArtifactModal
        item={sharingItem}
        onClose={() => setSharingItem(null)}
        onUpdated={() => void loadAll()}
      />
    </>
  );
}
