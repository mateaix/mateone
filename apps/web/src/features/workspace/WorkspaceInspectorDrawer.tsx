import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Code2,
  ExternalLink,
  Eye,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCompare,
  HardDrive,
  History,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  GitWorktreeItem,
  RuntimeResourceSnapshot,
  TurnChangeSetItem,
} from '../../lib/engineeringApi';
import { openWorkspaceFileNative, type ExecutionPlane } from '../../lib/localRuntime';
import { getWorkspaceFilePreviewKind, isBinaryPreviewKind } from './filePreviewKind';
import { openGitStudio } from '../git-studio/gitStudioApi';
import { resolveRootAndRelForLocalFile, WorkspaceMediaPreview } from './WorkspaceMediaPreview';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { UiModal } from '../../components/ui';
import { sanitizeSvgMarkup } from '../../lib/svgSanitizer';
import {
  inspectProjectVersionDiff,
  listProjectVersionHistory,
} from '../projects/projectsApi';
import {
  PROJECTS_UPDATED_EVENT,
  findProjectByRootPath,
  readManagedProjects,
} from '../projects/projectsStore';
import { EXTRA_DIRS_CHANGED_EVENT, readExtraDirs } from './extraDirsStore';
import { buildDiffRepoOptions, normalizeRepoPath } from './diffRepoSwitcher';
import { ProjectVersionPanel } from '../projects/ProjectVersionPanel';
import { ProjectAppRunnerBar } from '../projects/ProjectAppRunnerBar';
import { wrapHtmlForSandboxPreview } from './deliverableArtifacts';
import { turnChangeSetToUnifiedDiff } from './diffViewHelpers';
import { InteractiveDiffReviewer } from './InteractiveDiffReviewer';
import { ProjectFolderDialog } from './ProjectFolderDialog';
import { ResourceMonitorPanel } from './ResourceMonitorPanel';
import { TerminalQuickCommandsBar } from './TerminalQuickCommandsBar';
import { WorkspaceCleanupModal } from './WorkspaceCleanupModal';
import { WorkspacePortsSection } from './WorkspacePortsSection';
import type { SessionTelemetrySummary } from './sessionTelemetry';
import type {
  FileEntry,
  FileReadResult,
  GitContextInfo,
  GitDiffResult,
  ShellExecResult,
} from './workspaceTypes';

const INSPECTOR_WIDTHS_KEY = 'mateone.inspector.widths.v1';
type InspectorTabId = 'files' | 'diff' | 'terminal' | 'monitor';
const DEFAULT_INSPECTOR_WIDTHS: Record<InspectorTabId, number> = {
  files: 384,
  diff: 460,
  terminal: 384,
  monitor: 384,
};

function readInspectorWidths(): Record<InspectorTabId, number> {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_INSPECTOR_WIDTHS };
  try {
    const raw = localStorage.getItem(INSPECTOR_WIDTHS_KEY);
    if (!raw) return { ...DEFAULT_INSPECTOR_WIDTHS };
    const parsed = JSON.parse(raw) as Partial<Record<InspectorTabId, unknown>>;
    const out = { ...DEFAULT_INSPECTOR_WIDTHS };
    for (const k of ['files', 'diff', 'terminal', 'monitor'] as const) {
      const v = parsed?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = Math.max(320, Math.min(760, Math.round(v)));
      }
    }
    return out;
  } catch {
    return { ...DEFAULT_INSPECTOR_WIDTHS };
  }
}

function writeInspectorWidths(widths: Record<InspectorTabId, number>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(INSPECTOR_WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    // ignore storage errors
  }
}

const getFilePreviewKind = getWorkspaceFilePreviewKind;

export interface WorkspaceInspectorDrawerProps {
  t?: (key: string) => string;
  isZh?: boolean;
  inspectorTab: 'files' | 'diff' | 'terminal' | 'monitor';
  onTabChange: (tab: 'files' | 'diff' | 'terminal' | 'monitor') => void;
  execPlane: ExecutionPlane;
  workspaceRoot: string;
  onWorkspaceRootChange: (next: string) => void;
  fileFilter: string;
  onFileFilterChange: (next: string) => void;
  onRefreshFiles: () => void;
  filesError: string | null;
  filteredFiles: FileEntry[];
  selectedFile: FileReadResult | null;
  onOpenFile: (relPath: string) => void;
  diffStaged: boolean;
  onSetDiffStaged: (staged: boolean) => void;
  onRefreshDiff: () => void;
  gitContext: GitContextInfo | null;
  diffError: string | null;
  diffResult: GitDiffResult | null;
  inspectedChangeSet?: TurnChangeSetItem | null;
  onClearInspectedChangeSet?: () => void;
  termCmd: string;
  onTermCmdChange: (next: string) => void;
  termRunning: boolean;
  onRunCommand: (cmdOverride?: string) => void;
  termError: string | null;
  termOutput: ShellExecResult | null;
  worktrees?: GitWorktreeItem[];
  worktreeBusy?: boolean;
  worktreeError?: string | null;
  pendingForceCleanup?: { path: string; branch: string; reason: string } | null;
  onCancelForceCleanup?: () => void;
  onCleanupWorktree?: (path: string, force?: boolean) => void;
  onIsolateWorktree?: () => void;
  telemetry?: SessionTelemetrySummary;
  resourceSnapshot?: RuntimeResourceSnapshot | null;
  resourceLoading?: boolean;
  resourceError?: string | null;
  evictNotice?: string | null;
  onRefreshResources?: () => void;
  onEvictPools?: () => void;
  onStopTurn?: (turnId: string) => void;
  streaming?: boolean;
  onSendDiffFeedback?: (prompt: string, autoSend: boolean) => void;
}

export function WorkspaceInspectorDrawer(props: WorkspaceInspectorDrawerProps) {
  const { t, locale } = useI18n();
  const preferZh = locale.startsWith('zh');
  const {
    inspectorTab,
    onTabChange,
    execPlane,
    workspaceRoot,
    onWorkspaceRootChange,
    fileFilter,
    onFileFilterChange,
    onRefreshFiles,
    filesError,
    filteredFiles,
    selectedFile,
    onOpenFile,
    diffStaged,
    onSetDiffStaged,
    onRefreshDiff,
    gitContext,
    diffError,
    diffResult,
    inspectedChangeSet = null,
    onClearInspectedChangeSet,
    termCmd,
    onTermCmdChange,
    termRunning,
    onRunCommand,
    termError,
    termOutput,
    worktrees = [],
    worktreeBusy = false,
    worktreeError = null,
    pendingForceCleanup = null,
    onCancelForceCleanup,
    onCleanupWorktree,
    onIsolateWorktree,
    telemetry,
    resourceSnapshot = null,
    resourceLoading = false,
    resourceError = null,
    evictNotice = null,
    onRefreshResources,
    onEvictPools,
    onStopTurn,
    streaming = false,
    onSendDiffFeedback,
  } = props;

  const [tabWidths, setTabWidths] = useState<Record<InspectorTabId, number>>(() =>
    readInspectorWidths(),
  );
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [worktreesExpanded, setWorktreesExpanded] = useState(false);
  const [worktreeQuery, setWorktreeQuery] = useState('');
  const [repoTick, setRepoTick] = useState(0);
  const [latestSnapshot, setLatestSnapshot] = useState<{ title: string; diffText: string } | null>(null);
  const managedProject = findProjectByRootPath(workspaceRoot);
  const liveDiffText = diffResult?.diffText ?? '';

  useEffect(() => {
    const bump = () => setRepoTick((n) => n + 1);
    window.addEventListener(EXTRA_DIRS_CHANGED_EVENT, bump);
    window.addEventListener(PROJECTS_UPDATED_EVENT, bump);
    return () => {
      window.removeEventListener(EXTRA_DIRS_CHANGED_EVENT, bump);
      window.removeEventListener(PROJECTS_UPDATED_EVENT, bump);
    };
  }, []);

  const diffRepoOptions = useMemo(() => {
    void repoTick;
    return buildDiffRepoOptions({
      workspaceRoot,
      extraDirs: readExtraDirs(workspaceRoot),
      managedProjects: readManagedProjects(),
    });
  }, [workspaceRoot, repoTick]);

  useEffect(() => {
    setLatestSnapshot(null);
    if (inspectorTab !== 'diff' || inspectedChangeSet || liveDiffText.trim() || !managedProject) {
      return;
    }
    let cancelled = false;
    void listProjectVersionHistory(workspaceRoot, 1)
      .then(async (entries) => {
        if (cancelled) return;
        const head = Array.isArray(entries) ? entries[0] : undefined;
        if (!head?.commitHash) return;
        const diff = await inspectProjectVersionDiff(workspaceRoot, head.commitHash);
        if (!cancelled) {
          setLatestSnapshot({
            title: diff.title || head.title,
            diffText: diff.diffText || '',
          });
        }
      })
      .catch(() => {
        if (!cancelled) setLatestSnapshot(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectorTab, inspectedChangeSet, liveDiffText, managedProject?.id, workspaceRoot, gitContext?.headCommit]);
  const [highlightedLine, setHighlightedLine] = useState<{ path: string; line: number | null } | null>(
    () => {
      if (typeof window === 'undefined') return null;
      const w = window as unknown as { __mateoneHighlightLine?: { path: string; line: number | null } };
      return w.__mateoneHighlightLine ?? null;
    },
  );
  const fileViewerRef = useRef<HTMLDivElement | null>(null);
  const selectedPreviewKind = getFilePreviewKind(selectedFile?.relativePath);
  const [fileViewMode, setFileViewMode] = useState<'preview' | 'source'>('source');
  const [editingRoot, setEditingRoot] = useState(false);

  useEffect(() => {
    if (!selectedFile) return;
    const isHighlighted =
      Boolean(highlightedLine?.line) &&
      (selectedFile.relativePath === highlightedLine?.path ||
        selectedFile.relativePath.endsWith(`/${highlightedLine?.path}`));
    setFileViewMode(selectedPreviewKind && !isHighlighted ? 'preview' : 'source');
  }, [selectedFile?.relativePath, selectedPreviewKind, highlightedLine]);

  useEffect(() => {
    const onHighlight = (ev: Event) => {
      const detail = (ev as CustomEvent<{ path: string; line: number | null }>).detail;
      if (detail?.path) {
        setHighlightedLine({ path: detail.path, line: detail.line ?? null });
        if (detail.line) setFileViewMode('source');
      }
    };
    window.addEventListener('mateone:highlight-file-line', onHighlight);
    return () => window.removeEventListener('mateone:highlight-file-line', onHighlight);
  }, []);

  useEffect(() => {
    if (!selectedFile || !highlightedLine?.line) return;
    if (
      selectedFile.relativePath !== highlightedLine.path &&
      !selectedFile.relativePath.endsWith(`/${highlightedLine.path}`)
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const row = fileViewerRef.current?.querySelector(`[data-file-line="${highlightedLine.line}"]`);
      if (row instanceof HTMLElement) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [selectedFile, highlightedLine]);
  const draggingRef = useRef<{ startX: number; startWidth: number; tab: InspectorTabId } | null>(
    null,
  );
  const activeWidth = tabWidths[inspectorTab] ?? DEFAULT_INSPECTOR_WIDTHS[inspectorTab];

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = draggingRef.current;
      if (!drag) return;
      const delta = drag.startX - e.clientX;
      const nextWidth = Math.max(320, Math.min(760, Math.round(drag.startWidth + delta)));
      setTabWidths((prev) => ({ ...prev, [drag.tab]: nextWidth }));
    };
    const onMouseUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = null;
      setTabWidths((prev) => {
        writeInspectorWidths(prev);
        return prev;
      });
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  return (
    <aside
      data-testid="workspace-inspector-drawer"
      className="relative flex shrink-0 flex-col border-l"
      style={{
        width: `${activeWidth}px`,
        maxWidth: '58vw',
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        title={t('inspector.resizeHandleTitle')}
        onMouseDown={(e) => {
          e.preventDefault();
          draggingRef.current = {
            startX: e.clientX,
            startWidth: activeWidth,
            tab: inspectorTab,
          };
        }}
        onDoubleClick={() => {
          const defW = DEFAULT_INSPECTOR_WIDTHS[inspectorTab];
          setTabWidths((prev) => {
            const next = { ...prev, [inspectorTab]: defW };
            writeInspectorWidths(next);
            return next;
          });
        }}
        className="absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize hover:bg-blue-500/20"
      />
      <div
        className="flex h-10 shrink-0 items-center gap-1 border-b px-2.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        {(
          [
            { id: 'files', label: t('workspace.tab.files'), icon: FolderOpen },
            { id: 'diff', label: t('workspace.tab.diff'), icon: GitCompare },
            { id: 'terminal', label: t('workspace.tab.terminal'), icon: Terminal },
            { id: 'monitor', label: t('workspace.tab.monitor'), icon: Activity },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = inspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`inspector-tab-${tab.id}`}
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap ${
                active ? '' : 'mo-hover'
              }`}
              style={{
                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                borderColor: active
                  ? 'var(--mo-composer-border-focus)'
                  : 'var(--mo-border-default)',
                color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-composer-bg)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={
              execPlane === 'local'
                ? 'Local Rust Engine (:8082)'
                : 'Remote Java Backend'
            }
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  execPlane === 'local'
                    ? 'var(--mo-fg-secondary)'
                    : 'var(--mo-fg-muted)',
              }}
            />
            <span>
              {execPlane === 'local'
                ? t('inspector.planeLocal')
                : t('inspector.routeRemote')}
            </span>
          </span>
          <input
            value={workspaceRoot}
            onChange={(e) => onWorkspaceRootChange(e.target.value)}
            placeholder={t('workspace.filesRootPlaceholder')}
            title={workspaceRoot}
            className="hidden"
          />
          {editingRoot ? (
            <input
              autoFocus
              value={workspaceRoot}
              onChange={(e) => onWorkspaceRootChange(e.target.value)}
              onBlur={() => setEditingRoot(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditingRoot(false);
              }}
              placeholder={t('workspace.filesRootPlaceholder')}
              className="h-7 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-composer-border-focus)',
              }}
            />
          ) : (
            <button
              type="button"
              data-testid="inspector-project-root-pill"
              onClick={() => setEditingRoot(true)}
              title={workspaceRoot}
              className="mo-hover h-7 min-w-0 flex-1 cursor-pointer truncate rounded-lg border px-2.5 text-left text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {workspaceRoot.split('/').filter(Boolean).pop() || workspaceRoot}
            </button>
          )}
          <button
            type="button"
            data-testid="inspector-pick-folder-btn"
            onClick={() => setPickerOpen(true)}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            title={t('inspector.pickFolderBtn')}
            aria-label={t('inspector.pickFolderBtn')}
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (inspectorTab === 'files') onRefreshFiles();
              if (inspectorTab === 'diff') {
                onClearInspectedChangeSet?.();
                onRefreshDiff();
              }
              if (inspectorTab === 'monitor') onRefreshResources?.();
            }}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)' }}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {inspectorTab === 'files' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <input
              value={fileFilter}
              onChange={(e) => onFileFilterChange(e.target.value)}
              placeholder={t('workspace.filesFilterPlaceholder')}
              className="rounded-lg border px-2.5 py-1 text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
            />
            {filesError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                {filesError}
              </div>
            )}
            <div
              className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {filteredFiles.map((f) => (
                <button
                  key={f.relativePath}
                  type="button"
                  onClick={() => {
                    setHighlightedLine(null);
                    onOpenFile(f.relativePath);
                  }}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px]"
                  style={{
                    color:
                      selectedFile?.relativePath === f.relativePath
                        ? 'var(--mo-fg-primary)'
                        : 'var(--mo-fg-secondary)',
                  }}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="h-3 w-3 shrink-0 opacity-70" />
                    <span className="truncate">{f.relativePath}</span>
                  </span>
                  <span
                    className="ml-2 shrink-0 text-[10px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {f.sizeBytes}B
                  </span>
                </button>
              ))}
            </div>
            <div
              ref={fileViewerRef}
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {selectedFile ? (
                <>
                  <div
                    className="mb-2 flex items-center justify-between gap-2 border-b pb-1.5 text-[10px]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    <span className="truncate">{selectedFile.relativePath}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const target = resolveRootAndRelForLocalFile(
                            workspaceRoot,
                            selectedFile.relativePath,
                          );
                          void openWorkspaceFileNative(target.root, target.relPath, false);
                        }}
                        className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        title={t('inspector.openNative')}
                        aria-label={t('inspector.openNative')}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const target = resolveRootAndRelForLocalFile(
                            workspaceRoot,
                            selectedFile.relativePath,
                          );
                          void openWorkspaceFileNative(target.root, target.relPath, true);
                        }}
                        className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        title={t('inspector.revealNative')}
                        aria-label={t('inspector.revealNative')}
                      >
                        <FolderOpen className="h-3 w-3" />
                      </button>
                      {selectedPreviewKind && !isBinaryPreviewKind(selectedPreviewKind) && (
                        <button
                          type="button"
                          data-testid="inspector-file-preview-toggle"
                          onClick={() =>
                            setFileViewMode((m) => (m === 'preview' ? 'source' : 'preview'))
                          }
                          className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 font-sans text-[10px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }}
                        >
                          {fileViewMode === 'preview' ? (
                            <>
                              <Code2 className="h-3 w-3" />
                              <span>{t('inspector.fileSource')}</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3 w-3" />
                              <span>{t('inspector.filePreview')}</span>
                            </>
                          )}
                        </button>
                      )}
                      {!(selectedFile.mediaKind === 'binary' || isBinaryPreviewKind(selectedPreviewKind)) && (
                        <button
                          type="button"
                          onClick={() =>
                            openGitStudio({
                              rootPath: workspaceRoot && workspaceRoot !== '.' ? workspaceRoot : '',
                              tab: 'reader',
                              path: selectedFile.relativePath,
                            })
                          }
                          className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 font-sans text-[10px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }}
                          title={t('gitStudio.action.openInReader')}
                        >
                          <Code2 className="h-3 w-3" />
                          <span>{t('gitStudio.tab.reader')}</span>
                        </button>
                      )}
                      <span className="shrink-0">
                        {selectedFile.sizeBytes} bytes{' '}
                        {selectedFile.truncated ? '(truncated)' : ''}
                      </span>
                    </div>
                  </div>
                  {(selectedFile.mediaKind === 'binary' || (selectedPreviewKind && isBinaryPreviewKind(selectedPreviewKind))) ? (
                    <WorkspaceMediaPreview
                      workspaceRoot={workspaceRoot}
                      relativePath={selectedFile.relativePath}
                      sizeBytes={selectedFile.sizeBytes}
                      kind={(selectedFile.mediaKind ?? selectedPreviewKind ?? 'binary') as 'image' | 'model3d' | 'binary'}
                      revision={selectedFile.revision}
                    />
                  ) : selectedPreviewKind && fileViewMode === 'preview' ? (
                    selectedPreviewKind === 'html' ? (
                      <iframe
                        title={selectedFile.relativePath}
                        sandbox="allow-scripts allow-forms"
                        srcDoc={wrapHtmlForSandboxPreview(selectedFile.content)}
                        className="h-full min-h-[360px] w-full rounded-md border-0 bg-white"
                      />
                    ) : selectedPreviewKind === 'svg' ? (
                      <div
                        className="overflow-auto p-3 [&_svg]:mx-auto [&_svg]:max-h-[420px] [&_svg]:max-w-full"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeSvgMarkup(selectedFile.content) ?? '',
                        }}
                      />
                    ) : (
                      <div className="p-1 font-sans text-xs">
                        <RichAnswerCard content={selectedFile.content} />
                      </div>
                    )
                  ) : (
                    <div className="leading-5">
                      {selectedFile.content.split(/\r?\n/).map((lineText, idx) => {
                        const lineNum = idx + 1;
                        const isTarget =
                          highlightedLine?.line === lineNum &&
                          (selectedFile.relativePath === highlightedLine.path ||
                            selectedFile.relativePath.endsWith(`/${highlightedLine.path}`));
                        return (
                          <div
                            key={lineNum}
                            data-file-line={lineNum}
                            className="flex gap-2 rounded-sm px-1 whitespace-pre-wrap break-words"
                            style={
                              isTarget
                                ? {
                                    backgroundColor: 'rgba(245, 158, 11, 0.22)',
                                    boxShadow: 'inset 2px 0 0 #f59e0b',
                                  }
                                : undefined
                            }
                          >
                            <span
                              className="w-8 shrink-0 select-none text-right tabular-nums opacity-45"
                              style={isTarget ? { opacity: 1, color: '#f59e0b' } : undefined}
                            >
                              {lineNum}
                            </span>
                            <span className="min-w-0 flex-1">{lineText || ' '}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {t('workspace.selectFileHint')}
                </div>
              )}
            </div>
          </div>
        )}

        {inspectorTab === 'diff' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {diffError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                {diffError}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                <GitBranch
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                />
                <span className="truncate">{gitContext?.branch ?? 'main'}</span>
                <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                  ({gitContext?.headCommit?.slice(0, 7) ?? 'HEAD'})
                </span>
                {diffRepoOptions.length > 1 && (
                  <select
                    data-testid="diff-subrepo-switcher"
                    aria-label={t('diff.repoSwitcherLabel')}
                    value={normalizeRepoPath(workspaceRoot)}
                    onChange={(e) => {
                      onClearInspectedChangeSet?.();
                      onWorkspaceRootChange(e.target.value);
                    }}
                    className="ml-1 max-w-[140px] cursor-pointer truncate rounded border px-1.5 py-0.5 font-sans text-[10.5px] outline-none"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {diffRepoOptions.map((opt) => (
                      <option key={opt.path} value={opt.path}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onIsolateWorktree && (
                  <button
                    type="button"
                    disabled={worktreeBusy}
                    onClick={onIsolateWorktree}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap disabled:opacity-50"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <Plus className="h-3 w-3 shrink-0" />
                    <span>{worktreeBusy ? t('eng.worktree.isolating') : t('eng.worktree.isolate')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClearInspectedChangeSet?.();
                    onSetDiffStaged(false);
                  }}
                  className="inline-flex h-6 cursor-pointer items-center rounded border px-2 text-[11px] whitespace-nowrap"
                  style={{
                    borderColor: !diffStaged && !inspectedChangeSet
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                  }}
                >
                  {t('workspace.diffUnstaged')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearInspectedChangeSet?.();
                    onSetDiffStaged(true);
                  }}
                  className="inline-flex h-6 cursor-pointer items-center rounded border px-2 text-[11px] whitespace-nowrap"
                  style={{
                    borderColor: diffStaged && !inspectedChangeSet
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                  }}
                >
                  {t('workspace.diffStaged')}
                </button>
              </div>
            </div>
            {worktreeError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] text-red-400">
                {worktreeError}
              </div>
            )}
            {worktrees.length > 1 && (() => {
              const activeWtObj = worktrees.find((wt) => workspaceRoot.trim() === wt.path) ?? worktrees[0];
              const activeLabel = activeWtObj?.branch || activeWtObj?.path.split('/').pop() || 'main';
              const isCollapsible = worktrees.length > 4;
              const q = worktreeQuery.trim().toLowerCase();
              const visibleWorktrees = q
                ? worktrees.filter((wt) => {
                    const label = (wt.branch || wt.path.split('/').pop() || '').toLowerCase();
                    return label.includes(q) || wt.path.toLowerCase().includes(q);
                  })
                : worktrees;

              const renderWtChip = (wt: GitWorktreeItem) => {
                const idx = worktrees.indexOf(wt);
                const activeWt = workspaceRoot.trim() === wt.path;
                return (
                  <span
                    key={wt.path}
                    className="inline-flex max-w-full items-center gap-0.5 rounded-full border pl-2 pr-1 py-0.5 font-mono"
                    style={{
                      borderColor: activeWt
                        ? 'var(--mo-composer-border-focus)'
                        : 'var(--mo-border-default)',
                      backgroundColor: activeWt ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: activeWt ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onWorkspaceRootChange(wt.path);
                        if (isCollapsible) setWorktreesExpanded(false);
                      }}
                      className="cursor-pointer truncate pr-1"
                    >
                      {wt.branch || wt.path.split('/').pop()}
                    </button>
                    {idx > 0 && onCleanupWorktree && (
                      <button
                        type="button"
                        data-testid="worktree-cleanup-btn"
                        disabled={worktreeBusy}
                        title={t('eng.worktree.cleanupTitle')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCleanupWorktree(wt.path, false);
                        }}
                        className="cursor-pointer rounded-full p-0.5 opacity-65 hover:bg-red-500/15 hover:text-red-400 hover:opacity-100 disabled:opacity-40"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                );
              };

              if (!isCollapsible) {
                return (
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span style={{ color: 'var(--mo-fg-muted)' }}>{t('eng.worktree.active')}:</span>
                    {worktrees.map(renderWtChip)}
                  </div>
                );
              }

              return (
                <div className="space-y-1 text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                        {t('eng.worktree.active')}:
                      </span>
                      <span
                        className="truncate rounded-full border px-2 py-0.5 font-mono"
                        style={{
                          borderColor: 'var(--mo-composer-border-focus)',
                          backgroundColor: 'var(--mo-bg-elevated)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {activeLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid="worktrees-expand-toggle"
                      aria-expanded={worktreesExpanded}
                      onClick={() => setWorktreesExpanded((v) => !v)}
                      className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span>{preferZh ? `共 ${worktrees.length} 个` : `${worktrees.length} copies`}</span>
                      <span>{worktreesExpanded ? '▴' : '▾'}</span>
                    </button>
                  </div>
                  {worktreesExpanded && (
                    <div
                      className="space-y-1.5 rounded-lg border p-2"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                      }}
                    >
                      {worktrees.length > 8 && (
                        <input
                          type="text"
                          value={worktreeQuery}
                          onChange={(e) => setWorktreeQuery(e.target.value)}
                          placeholder={preferZh ? '筛选隔离副本分支…' : 'Filter worktree branches…'}
                          className="h-6 w-full rounded border px-2 font-mono text-[10.5px] outline-none"
                          style={{
                            backgroundColor: 'var(--mo-bg-surface)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        />
                      )}
                      <div className="flex max-h-48 flex-wrap items-center gap-1 overflow-y-auto pr-0.5">
                        {visibleWorktrees.length > 0 ? (
                          visibleWorktrees.map(renderWtChip)
                        ) : (
                          <span className="px-1 py-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                            {preferZh ? '无匹配副本' : 'No matching copies'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
            {pendingForceCleanup && onCleanupWorktree && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                <span className="min-w-0 flex-1 text-amber-500">
                  {t('eng.worktree.forceConfirm', {
                    branch: pendingForceCleanup.branch,
                    reason: pendingForceCleanup.reason,
                  })}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCancelForceCleanup?.()}
                    className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    data-testid="worktree-force-cleanup-btn"
                    disabled={worktreeBusy}
                    onClick={() => onCleanupWorktree(pendingForceCleanup.path, true)}
                    className="cursor-pointer rounded bg-red-600 px-2 py-0.5 text-[10px] font-medium text-white disabled:opacity-50"
                  >
                    {t('eng.worktree.forceBtn')}
                  </button>
                </div>
              </div>
            )}
            {(() => {
              const turnDiffText = inspectedChangeSet
                ? turnChangeSetToUnifiedDiff(inspectedChangeSet)
                : '';
              const showSnapshotFallback =
                !inspectedChangeSet &&
                !liveDiffText.trim() &&
                Boolean(managedProject && latestSnapshot?.diffText?.trim());
              const effectiveDiffText = inspectedChangeSet
                ? turnDiffText
                : liveDiffText.trim()
                  ? liveDiffText
                  : showSnapshotFallback
                    ? latestSnapshot!.diffText
                    : '';
              return (
                <>
                  {inspectedChangeSet && (
                    <div
                      data-testid="diff-turn-snapshot-banner"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <History className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span className="truncate">
                          {t('eng.diff.turnSnapshotBanner', { count: inspectedChangeSet.files.length })}
                        </span>
                      </span>
                      <button
                        type="button"
                        data-testid="diff-back-to-live-btn"
                        onClick={() => onClearInspectedChangeSet?.()}
                        className="mo-hover h-5 shrink-0 cursor-pointer rounded border px-2 text-[10.5px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {t('eng.diff.backToLive')}
                      </button>
                    </div>
                  )}
                  {showSnapshotFallback && (
                    <div
                      data-testid="diff-auto-saved-banner"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span className="truncate">
                          {t('eng.diff.autoSavedSnapshotBanner', { title: latestSnapshot!.title })}
                        </span>
                      </span>
                      <button
                        type="button"
                        data-testid="diff-view-all-versions-btn"
                        onClick={() => setVersionModalOpen(true)}
                        className="mo-hover h-5 shrink-0 cursor-pointer rounded border border-emerald-500/40 px-2 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300"
                      >
                        {t('eng.diff.viewAllVersions')}
                      </button>
                    </div>
                  )}
                  <InteractiveDiffReviewer
                    diffText={effectiveDiffText}
                    workspaceRoot={workspaceRoot}
                    branch={gitContext?.branch ?? 'main'}
                    scope={diffStaged ? 'staged' : 'unstaged'}
                    isZh={preferZh}
                    streaming={streaming}
                    emptyLabel={t('workspace.diffClean')}
                    onSendFeedback={onSendDiffFeedback}
                  />
                </>
              );
            })()}
          </div>
        )}

        {inspectorTab === 'terminal' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <ProjectAppRunnerBar rootPath={workspaceRoot} variant="compact" />
            <TerminalQuickCommandsBar
              workspaceRoot={workspaceRoot}
              onRunCommand={(cmd) => onRunCommand(cmd)}
              onPopulateCommand={(cmd) => onTermCmdChange(cmd)}
            />
            <div className="flex gap-1.5">
              <input
                value={termCmd}
                onChange={(e) => onTermCmdChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onRunCommand()}
                placeholder={t('workspace.terminalPlaceholder')}
                className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              />
              <button
                type="button"
                disabled={termRunning}
                onClick={() => onRunCommand()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Play className="h-3.5 w-3.5" />
                {t('workspace.terminalRun')}
              </button>
            </div>
            {termError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                {termError}
              </div>
            )}
            {termOutput?.blocked && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  {t('workspace.terminalBlocked')}: {termOutput.blockedReason}
                </span>
              </div>
            )}
            <div
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {termOutput ? (
                <>
                  <div
                    className="mb-2 flex items-center justify-between text-[10px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <span>exit {termOutput.exitCode}</span>
                    <span>{termOutput.durationMs}ms</span>
                  </div>
                  {termOutput.stdout && (
                    <pre className="whitespace-pre-wrap text-emerald-500">
                      {termOutput.stdout}
                    </pre>
                  )}
                  {termOutput.stderr && (
                    <pre className="mt-1 whitespace-pre-wrap text-red-500">
                      {termOutput.stderr}
                    </pre>
                  )}
                </>
              ) : (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  $ _
                </div>
              )}
            </div>
            <WorkspacePortsSection workspaceRoot={workspaceRoot} defaultCollapsed />
          </div>
        )}
        {inspectorTab === 'monitor' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
            {telemetry && (
              <ResourceMonitorPanel
                t={t}
                telemetry={telemetry}
                snapshot={resourceSnapshot}
                loading={resourceLoading}
                error={resourceError}
                evictNotice={evictNotice}
                onRefresh={() => onRefreshResources?.()}
                onEvictPools={() => onEvictPools?.()}
                onStopTurn={(tid) => onStopTurn?.(tid)}
              />
            )}
            <WorkspacePortsSection workspaceRoot={workspaceRoot} />
            <button
              type="button"
              data-testid="open-workspace-cleanup-btn"
              onClick={() => setCleanupOpen(true)}
              className="mo-hover flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>{t('workspace.cleanup.openBtn')}</span>
            </button>
          </div>
        )}
      </div>
      <WorkspaceCleanupModal
        open={cleanupOpen}
        workspaceRoot={workspaceRoot}
        onClose={() => setCleanupOpen(false)}
      />
      <ProjectFolderDialog
        open={pickerOpen}
        currentPath={workspaceRoot}
        onClose={() => setPickerOpen(false)}
        onSelect={(next) => {
          onWorkspaceRootChange(next);
          setPickerOpen(false);
        }}
      />
      {managedProject && (
        <UiModal
          open={versionModalOpen}
          onClose={() => setVersionModalOpen(false)}
          title={managedProject.name}
          subtitle={t('projects.workspace.versionModalSubtitle')}
          size="lg"
        >
          <ProjectVersionPanel rootPath={workspaceRoot} />
        </UiModal>
      )}
    </aside>
  );
}
