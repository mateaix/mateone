import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Boxes,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  History,
  Loader2,
  Menu,
  MessageSquare,
  Monitor,
  PanelLeft,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  Trash2,
  Code2,
} from 'lucide-react';
import { DesktopWindowControls } from '../../components/DesktopWindowControls';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { useI18n } from '../../i18n';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';
import { Artifact3dStudioViewer } from './Artifact3dStudioViewer';
import { ArtifactCommentsPanel } from './ArtifactCommentsPanel';
import { ArtifactSourceDiffPanel } from './ArtifactSourceDiffPanel';
import {
  clearArtifactStorage,
  deleteArtifactAsset,
  dumpArtifactDb,
  formatArtifactBytes,
  getArtifactDetail,
  is3dKind,
  patchArtifactMeta,
  resolveArtifactPreviewUrl,
  resolveBlobUrl,
  resolveExportUrl,
  rollbackArtifactVersion,
  runArtifactAudit,
  type ArtifactDetailResponse,
  type ArtifactSummary,
  type AuditReport,
  type CommentAnchor,
  type CommentThreadView,
} from './artifactsApi';

type InspectorTab = 'source' | 'versions' | 'comments' | 'data';
type ViewportPreset = 'full' | 'desktop' | 'tablet' | 'mobile';

interface RuntimeLogEntry {
  ts: number;
  level: 'error' | 'warn' | 'info';
  message: string;
}

export function ArtifactStudioView({
  artifactId,
  initialVersion,
  blenderAvailable,
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onBack,
  onShare,
  onLaunchInChat,
}: {
  artifactId: string;
  initialVersion?: number | null;
  blenderAvailable: boolean;
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onBack: () => void;
  onShare: (summary: ArtifactSummary) => void;
  onLaunchInChat: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [detail, setDetail] = useState<ArtifactDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewedVersion, setViewedVersion] = useState<number>(0);
  const [mainMode, setMainMode] = useState<'3d' | 'web'>('web');
  const [viewport, setViewport] = useState<ViewportPreset>('full');
  const [previewTheme, setPreviewTheme] = useState<'auto' | 'light' | 'dark'>('auto');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('source');
  const [showInspector, setShowInspector] = useState(true);
  const [showConsole, setShowConsole] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [runtimeLogs, setRuntimeLogs] = useState<RuntimeLogEntry[]>([]);
  const [focusAnchor, setFocusAnchor] = useState<Extract<CommentAnchor, { type: 'spatial3d' }> | null>(null);
  const [dbDump, setDbDump] = useState<Record<string, { value: unknown; version: number }> | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const load = useCallback(
    async (preferVersion?: number) => {
      try {
        const res = await getArtifactDetail(artifactId);
        setDetail(res);
        setAuditReport(res.audit);
        const latest = res.summary.meta.versions.at(-1)?.version ?? 1;
        setViewedVersion((cur) => {
          if (preferVersion && preferVersion > 0) return preferVersion;
          if (cur > 0 && res.summary.meta.versions.some((v) => v.version === cur)) return cur;
          return latest;
        });
        setMainMode((prev) => {
          if (preferVersion) return prev;
          return is3dKind(res.summary.meta.kind) ? '3d' : 'web';
        });
        setTitleDraft(res.summary.meta.title);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [artifactId],
  );

  useEffect(() => {
    setLoading(true);
    setViewedVersion(initialVersion && initialVersion > 0 ? initialVersion : 0);
    setRuntimeLogs([]);
    void load(initialVersion && initialVersion > 0 ? initialVersion : undefined);
  }, [load, initialVersion]);

  // Listen to live sandbox runtime telemetry messages (errors / open-comment requests)
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || data.source !== 'mateone-artifact' || data.artifactId !== artifactId) return;
      if (data.type === 'runtime-error') {
        const msg = String(data.payload?.message || 'Runtime error');
        setRuntimeLogs((prev) => [...prev.slice(-49), { ts: Date.now(), level: 'error', message: msg }]);
        setShowConsole(true);
      } else if (data.type === 'open-comment') {
        setInspectorTab('comments');
        setShowInspector(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [artifactId]);

  // Sync theme override into sandboxed iframe
  useEffect(() => {
    if (previewTheme === 'auto') return;
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { target: 'mateone-artifact', type: 'theme', theme: previewTheme },
        '*',
      );
    } catch {
      // ignore cross-origin postMessage restrictions
    }
  }, [previewTheme, reloadNonce]);

  useEffect(() => {
    if (inspectorTab !== 'data') return;
    void dumpArtifactDb(artifactId)
      .then((res) => setDbDump(res.docs))
      .catch(() => setDbDump({}));
  }, [inspectorTab, artifactId, reloadNonce]);

  const meta = detail?.summary.meta;
  const latestVersion = meta?.versions.at(-1)?.version ?? 1;
  const previewUrl = useMemo(() => {
    if (!meta) return '';
    return resolveArtifactPreviewUrl(meta.id, viewedVersion || latestVersion);
  }, [meta, viewedVersion, latestVersion]);

  const handleRenameCommit = async () => {
    setEditingTitle(false);
    if (!meta) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === meta.title) {
      setTitleDraft(meta.title);
      return;
    }
    await patchArtifactMeta(meta.id, { title: trimmed });
    await load();
  };

  const handleTogglePin = async () => {
    if (!meta) return;
    await patchArtifactMeta(meta.id, { pinned: !meta.pinned });
    await load();
  };

  const handleRollback = async (ver: number) => {
    if (!meta) return;
    const res = await rollbackArtifactVersion(meta.id, ver);
    await load(res.version.version);
    setReloadNonce((n) => n + 1);
  };

  const handleRunAudit = async () => {
    if (!meta) return;
    const rep = await runArtifactAudit(meta.id, viewedVersion || latestVersion);
    setAuditReport(rep);
    setShowAuditModal(true);
  };

  const handleSendToAgent = (openThreads?: CommentThreadView[]) => {
    if (!meta) return;
    const base = is3dKind(meta.kind)
      ? `请使用 MCP 工具 artifact_read / artifact_blender_compile / artifact_publish 迭代优化我的 3D Artifact「${meta.title}」(id: ${meta.id}, 当前版本 v${viewedVersion || latestVersion})。`
      : `请使用 MCP 工具 artifact_read / artifact_publish 迭代优化我的 Artifact「${meta.title}」(id: ${meta.id}, 当前版本 v${viewedVersion || latestVersion})。`;
    if (openThreads && openThreads.length > 0) {
      const list = openThreads
        .slice(0, 8)
        .map((th, i) => {
          const anchorTxt =
            th.anchor?.type === 'spatial3d'
              ? ` [3D 锚点: ${th.anchor.meshName || 'Mesh'} @ (${th.anchor.position.join(', ')})]`
              : '';
          const firstBody = th.comments[0]?.body || '';
          return `${i + 1}. (v${th.version})${anchorTxt} ${firstBody}`;
        })
        .join('\n');
      onLaunchInChat(`${base}\n\n请优先解决以下未处理批注：\n${list}`);
    } else {
      onLaunchInChat(`${base}\n\n请先读取当前版本源码，并给出优化方案后发布新版本。`);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin opacity-60" />
      </div>
    );
  }

  if (error || !detail || !meta) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-400" />
        <div className="text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
          {error || t('artifacts.notFound')}
        </div>
        <button
          type="button"
          onClick={onBack}
          className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t('artifacts.studio.backToHub')}</span>
        </button>
      </div>
    );
  }

  const is3d = is3dKind(meta.kind);
  const frameWidth =
    viewport === 'mobile'
      ? 'w-[390px] shrink-0 max-w-full'
      : viewport === 'tablet'
        ? 'w-[768px] shrink-0 max-w-full'
        : viewport === 'desktop'
          ? 'w-[1280px] shrink-0 max-w-full'
          : 'w-full';

  const openCommentCount = detail.comments.filter((c) => !c.resolved).length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" style={{ backgroundColor: 'var(--mo-bg-canvas)' }}>
      {/* Studio Top Bar */}
      <header
        data-tauri-drag-region={chrome.dragRegion}
        data-testid="artifact-studio-header"
        className={`flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-4 ${getMainHeaderLeftPaddingClass(chrome.isMacOverlay, Boolean(desktopSidebarCollapsed))}`}
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {onOpenMobileMenu && (
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={onOpenMobileMenu}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:hidden"
              style={{ borderColor: 'var(--mo-border-default)' }}
              aria-label={t('headerBar.openNav')}
            >
              <Menu className="h-4 w-4" />
            </button>
          )}
          {desktopSidebarCollapsed && onToggleDesktopSidebar && (
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={onToggleDesktopSidebar}
              className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title={t('sidebar.expand')}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          <div data-tauri-drag-region="false" className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            title={t('artifacts.studio.backToHub')}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>

          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void handleRenameCommit()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRenameCommit();
                if (e.key === 'Escape') {
                  setTitleDraft(meta.title);
                  setEditingTitle(false);
                }
              }}
              className="rounded-lg border px-2 py-1 text-xs font-semibold outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-accent-primary)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="truncate text-left text-sm font-semibold hover:underline"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              {meta.title}
            </button>
          )}

          <span
            className="hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase sm:inline-flex items-center gap-1"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: is3d ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            {is3d && (meta.kind === 'blender' ? <Boxes className="h-3 w-3" /> : <Box className="h-3 w-3" />)}
            {meta.kind}
          </span>

          <select
            value={viewedVersion || latestVersion}
            onChange={(e) => setViewedVersion(Number(e.target.value))}
            className="rounded-lg border px-2 py-1 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {[...meta.versions].reverse().map((v) => (
              <option key={v.version} value={v.version}>
                v{v.version}
                {v.version === latestVersion ? ` (${t('artifacts.latest')})` : ''}
              </option>
            ))}
          </select>

          {viewedVersion !== latestVersion && (
            <button
              type="button"
              onClick={() => void handleRollback(viewedVersion)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-warning-bg)',
                borderColor: 'var(--mo-warning-border)',
                color: 'var(--mo-warning-fg)',
              }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t('artifacts.studio.rollback')}</span>
            </button>
          )}
          </div>
        </div>

        <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1.5">
          {is3d && (
            <div className="flex items-center rounded-lg border p-0.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              <button
                type="button"
                onClick={() => setMainMode('3d')}
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: mainMode === '3d' ? 'var(--mo-send-bg)' : 'transparent',
                  color: mainMode === '3d' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                3D Studio
              </button>
              <button
                type="button"
                onClick={() => setMainMode('web')}
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: mainMode === 'web' ? 'var(--mo-send-bg)' : 'transparent',
                  color: mainMode === 'web' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                HTML
              </button>
            </div>
          )}

          {mainMode === 'web' && (
            <div className="hidden items-center gap-0.5 rounded-lg border p-0.5 md:flex" style={{ borderColor: 'var(--mo-border-default)' }}>
              {(
                [
                  { id: 'full', label: 'Full', icon: Monitor },
                  { id: 'desktop', label: '1280', icon: Monitor },
                  { id: 'tablet', label: '768', icon: Tablet },
                  { id: 'mobile', label: '390', icon: Smartphone },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewport(id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px]"
                  style={{
                    backgroundColor: viewport === id ? 'var(--mo-bg-elevated)' : 'transparent',
                    color: viewport === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                  title={label}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}

          {mainMode === 'web' && (
            <select
              value={previewTheme}
              onChange={(e) => setPreviewTheme(e.target.value as 'auto' | 'light' | 'dark')}
              className="hidden rounded-lg border px-1.5 py-1 text-[11px] sm:block"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              <option value="auto">{t('artifacts.studio.themeAuto')}</option>
              <option value="light">{t('artifacts.studio.themeLight')}</option>
              <option value="dark">{t('artifacts.studio.themeDark')}</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => void handleRunAudit()}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium"
            style={{
              borderColor: auditReport?.hasErrors
                ? 'var(--mo-diff-error-border)'
                : 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 25%, transparent)',
              color: auditReport?.hasErrors ? 'var(--mo-diff-error-fg)' : 'var(--mo-diff-badge-add-fg)',
              backgroundColor: auditReport?.hasErrors ? 'var(--mo-diff-error-bg)' : 'var(--mo-diff-badge-add-bg)',
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{auditReport?.score ?? 100}/100</span>
          </button>

          <button
            type="button"
            onClick={() => handleSendToAgent()}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--mo-accent-primary) 10%, var(--mo-bg-surface))',
              borderColor: 'color-mix(in srgb, var(--mo-accent-primary) 30%, var(--mo-border-default))',
              color: 'var(--mo-accent-primary)',
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span className="hidden lg:inline">{t('artifacts.studio.iterateWithAgent')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePin()}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: meta.pinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            {meta.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => onShare(detail.summary)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Share2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('artifacts.share')}</span>
          </button>

          <a
            href={previewUrl}
            target="_blank"
            rel="noreferrer"
            data-open-external="true"
            className="mo-hover inline-flex h-7 w-7 items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            title={t('artifacts.openInTab')}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            title="Reload"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: showInspector ? 'var(--mo-bg-elevated)' : 'transparent',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('artifacts.studio.inspector')}</span>
          </button>
          <ThemeLanguageControls variant="icon" />
          <DesktopWindowControls chrome={chrome} />
        </div>
      </header>

      {/* Main Split Stage */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left/Center Preview Stage */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto"
            style={{ backgroundColor: is3d && mainMode === '3d' ? '#0b0e14' : 'var(--mo-bg-canvas)' }}
          >
            {is3d && mainMode === '3d' ? (
              <Artifact3dStudioViewer
                meta={meta}
                viewedVersion={viewedVersion || latestVersion}
                comments={detail.comments}
                focusAnchor={focusAnchor}
                blenderAvailable={blenderAvailable}
                onCompiledNewVersion={(v) => {
                  void load(v);
                  setReloadNonce((n) => n + 1);
                }}
                onCommentCreated={() => {
                  void load();
                  setInspectorTab('comments');
                  setShowInspector(true);
                }}
              />
            ) : (
              <div
                className={`h-full transition-all duration-200 ${frameWidth} ${viewport !== 'full' ? 'my-3 h-[calc(100%-24px)] overflow-hidden rounded-xl border shadow-lg' : ''}`}
                style={viewport !== 'full' ? { borderColor: 'var(--mo-border-default)' } : undefined}
              >
                <iframe
                  key={`${previewUrl}-${reloadNonce}`}
                  ref={iframeRef}
                  src={previewUrl}
                  title={meta.title}
                  // Strict opaque-origin sandbox: intentionally NEVER includes allow-same-origin
                  sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
                  className="h-full w-full border-0 bg-white"
                />
              </div>
            )}
          </div>

          {/* Collapsible Live Runtime Console */}
          {showConsole && (
            <div
              className="flex h-36 shrink-0 flex-col border-t"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center justify-between border-b px-3 py-1 text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
                <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--mo-diff-error-fg)' }}>
                  <Terminal className="h-3 w-3" />
                  Runtime Console ({runtimeLogs.length})
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setRuntimeLogs([])} className="cursor-pointer text-[11px] opacity-70 hover:opacity-100">
                    Clear
                  </button>
                  <button type="button" onClick={() => setShowConsole(false)} className="cursor-pointer text-[11px] opacity-70 hover:opacity-100">
                    ×
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2 font-mono text-[11px]" style={{ color: 'var(--mo-diff-error-fg)' }}>
                {runtimeLogs.map((log, i) => (
                  <div key={i} className="border-b py-0.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                    {log.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Tabbed Inspector Drawer */}
        {showInspector && (
          <aside
            className="flex w-[340px] shrink-0 flex-col border-l lg:w-[390px]"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div
              className="grid grid-cols-4 border-b text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {(
                [
                  { id: 'source', label: t('artifacts.studio.tabSource'), icon: Code2 },
                  { id: 'versions', label: `${t('artifacts.studio.tabVersions')} (${meta.versions.length})`, icon: History },
                  { id: 'comments', label: `${t('artifacts.studio.tabComments')}${openCommentCount ? ` (${openCommentCount})` : ''}`, icon: MessageSquare },
                  { id: 'data', label: t('artifacts.studio.tabData'), icon: Database },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setInspectorTab(id)}
                  className="flex cursor-pointer flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-2 font-medium transition"
                  style={{
                    borderColor: inspectorTab === id ? 'var(--mo-accent-primary)' : 'transparent',
                    color: inspectorTab === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {inspectorTab === 'source' && (
                <ArtifactSourceDiffPanel
                  meta={meta}
                  viewedVersion={viewedVersion || latestVersion}
                  onVersionSaved={(nv) => {
                    void load(nv);
                    setReloadNonce((n) => n + 1);
                  }}
                />
              )}

              {inspectorTab === 'versions' && (
                <div className="h-full space-y-2 overflow-y-auto p-3">
                  {[...meta.versions].reverse().map((v) => {
                    const isCurrent = v.version === (viewedVersion || latestVersion);
                    return (
                      <div
                        key={v.version}
                        className="space-y-1.5 rounded-xl border p-3 text-xs"
                        style={{
                          backgroundColor: isCurrent
                            ? 'color-mix(in srgb, var(--mo-accent-primary) 8%, var(--mo-bg-canvas))'
                            : 'var(--mo-bg-canvas)',
                          borderColor: isCurrent ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                            v{v.version}
                            {v.version === latestVersion && (
                              <span
                                className="ml-1.5 rounded px-1.5 py-0.5 font-sans text-[10px]"
                                style={{
                                  backgroundColor: 'var(--mo-diff-badge-add-bg)',
                                  color: 'var(--mo-diff-badge-add-fg)',
                                }}
                              >
                                {t('artifacts.latest')}
                              </span>
                            )}
                          </span>
                          <span className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {formatArtifactBytes(v.totalBytes)}
                          </span>
                        </div>
                        {v.label && (
                          <div className="text-[11.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
                            {v.label}
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          <span>
                            {v.agent} · {new Date(v.createdAtMs).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setViewedVersion(v.version)}
                            className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                          >
                            {t('artifacts.studio.preview')}
                          </button>
                          {v.version !== latestVersion && (
                            <button
                              type="button"
                              onClick={() => void handleRollback(v.version)}
                              className="cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                backgroundColor: 'var(--mo-warning-bg)',
                                borderColor: 'var(--mo-warning-border)',
                                color: 'var(--mo-warning-fg)',
                              }}
                            >
                              {t('artifacts.studio.rollback')}
                            </button>
                          )}
                          <a
                            href={resolveExportUrl(meta.id, 'zip', v.version)}
                            className="mo-hover ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px]"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                          >
                            <Download className="h-2.5 w-2.5" />
                            ZIP
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {inspectorTab === 'comments' && (
                <ArtifactCommentsPanel
                  artifactId={meta.id}
                  viewedVersion={viewedVersion || latestVersion}
                  threads={detail.comments}
                  onReload={() => void load()}
                  onSelectVersion={(v) => setViewedVersion(v)}
                  onFocus3dAnchor={(anchor) => {
                    setMainMode('3d');
                    setFocusAnchor({ ...anchor });
                  }}
                  onSendToAgent={(open) => handleSendToAgent(open)}
                />
              )}

              {inspectorTab === 'data' && (
                <div className="h-full space-y-4 overflow-y-auto p-3 text-xs">
                  <section className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        Uploaded Assets ({detail.assets.length})
                      </span>
                      {detail.assets.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void clearArtifactStorage(meta.id, 'assets').then(() => load())}
                          className="cursor-pointer text-[11px] hover:underline"
                          style={{ color: 'var(--mo-diff-error-fg)' }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {detail.assets.length === 0 ? (
                      <div className="rounded-lg border p-3 text-[11px]" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                        {t('artifacts.studio.noAssets')}
                      </div>
                    ) : (
                      detail.assets.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                              {a.filename}
                            </div>
                            <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {a.contentType} · {formatArtifactBytes(a.sizeBytes)}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <a
                              href={resolveBlobUrl(a.id)}
                              target="_blank"
                              rel="noreferrer"
                              data-open-external="true"
                              className="mo-hover inline-flex h-6 w-6 items-center justify-center rounded border"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                            >
                              <Download className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void deleteArtifactAsset(meta.id, a.id).then(() => load())}
                              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:text-red-600 dark:hover:text-red-400"
                              style={{ color: 'var(--mo-fg-muted)' }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </section>

                  <section className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        Database Docs ({dbDump ? Object.keys(dbDump).length : 0})
                      </span>
                      {dbDump && Object.keys(dbDump).length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void clearArtifactStorage(meta.id, 'db').then(() => {
                              setDbDump({});
                              void load();
                            })
                          }
                          className="cursor-pointer text-[11px] hover:underline"
                          style={{ color: 'var(--mo-diff-error-fg)' }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <pre
                      className="max-h-60 overflow-auto rounded-lg border p-2.5 font-mono text-[10.5px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                        color: 'var(--mo-fg-muted)',
                      }}
                    >
                      {JSON.stringify(dbDump ?? {}, null, 2)}
                    </pre>
                  </section>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Static Audit Report Modal */}
      {showAuditModal && auditReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAuditModal(false);
          }}
        >
          <div
            className="w-full max-w-md space-y-3 rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('artifacts.studio.auditTitle')} · {auditReport.score}/100
              </h3>
              <button type="button" onClick={() => setShowAuditModal(false)} className="cursor-pointer text-sm opacity-60 hover:opacity-100">
                ×
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {auditReport.checks.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  {c.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-diff-badge-add-fg)' }} />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" style={{ color: 'var(--mo-warning-icon)' }} />
                  )}
                  <span style={{ color: 'var(--mo-fg-primary)' }}>{c.label}</span>
                </div>
              ))}
            </div>
            {auditReport.issues.length > 0 && (
              <div className="space-y-1.5 border-t pt-2.5 text-xs" style={{ borderColor: 'var(--mo-border-default)' }}>
                {auditReport.issues.map((iss, i) => (
                  <div
                    key={i}
                    className="rounded-lg border px-2.5 py-1.5 text-[11px]"
                    style={{
                      backgroundColor: iss.severity === 'error' ? 'var(--mo-diff-error-bg)' : 'var(--mo-warning-bg)',
                      borderColor: iss.severity === 'error' ? 'var(--mo-diff-error-border)' : 'var(--mo-warning-border)',
                      color: iss.severity === 'error' ? 'var(--mo-diff-error-fg)' : 'var(--mo-warning-fg)',
                    }}
                  >
                    {iss.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
