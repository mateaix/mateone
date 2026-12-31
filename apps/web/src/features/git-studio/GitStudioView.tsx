import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CloudDownload,
  Code2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  History,
  Menu,
  PanelLeft,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { DesktopWindowControls } from '../../components/DesktopWindowControls';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';
import { readManagedProjects, PROJECTS_UPDATED_EVENT } from '../projects/projectsStore';
import {
  addRecentWorkspaceRoot,
  ProjectFolderDialog,
} from '../workspace/ProjectFolderDialog';
import { WORKSPACE_ROOT_STORAGE_KEY } from '../workspace/workspaceTypes';
import { GitBranchPicker } from './GitBranchPicker';
import { GitCommitPanel } from './GitCommitPanel';
import { GitLogPanel } from './GitLogPanel';
import { GitCodeReaderPanel } from './GitCodeReaderPanel';
import { GitPrPanel } from './GitPrPanel';
import { GitProjectPicker } from './GitProjectPicker';
import { computeGitStatusSignature } from './gitStudioContextHelpers';
import {
  fetchGitRemote,
  fetchGitStatus,
  pullGitChanges,
  pushGitChanges,
  type CodeSnippetPayload,
  type GitStatusResponse,
  type GitStudioTab,
  type OpenGitStudioDetail,
} from './gitStudioApi';

const LAST_ROOT_STORAGE_KEY = 'mateone.gitStudio.lastRoot';

export interface GitStudioViewProps {
  initialTarget?: OpenGitStudioDetail | null;
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onSendToChat?: (prompt: string) => void;
  onBackToChat?: (sessionId?: string | null) => void;
}

function resolveDefaultRoot(): string {
  try {
    const last = window.localStorage.getItem(LAST_ROOT_STORAGE_KEY);
    if (last && last.trim() && last.trim() !== '.') return last.trim();
    const stored = window.localStorage.getItem(WORKSPACE_ROOT_STORAGE_KEY);
    if (stored && stored.trim() && stored.trim() !== '.') return stored.trim();
  } catch {
    // ignore
  }
  const projects = readManagedProjects();
  if (projects.length > 0 && projects[0].rootPath) {
    return projects[0].rootPath;
  }
  return '';
}

export function GitStudioView({
  initialTarget,
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onSendToChat,
  onBackToChat,
}: GitStudioViewProps) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const [projects, setProjects] = useState(() => readManagedProjects());
  const [rootPath, setRootPath] = useState<string>(() => initialTarget?.rootPath || resolveDefaultRoot());
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [tab, setTab] = useState<GitStudioTab>(() => initialTarget?.tab || 'commit');
  const [visitedTabs, setVisitedTabs] = useState<Set<GitStudioTab>>(() => new Set([initialTarget?.tab || 'commit']));
  const [focusCommitOid, setFocusCommitOid] = useState<string | null>(() => initialTarget?.commitOid ?? null);
  const [focusFilePath, setFocusFilePath] = useState<string | null>(() => initialTarget?.preferredFilePath ?? null);
  const [logPathFilter, setLogPathFilter] = useState<string | null>(null);
  const [readerFilePath, setReaderFilePath] = useState<string | null>(() => initialTarget?.path ?? null);
  const [readerExtraPaths, setReaderExtraPaths] = useState<string[]>(() => initialTarget?.paths ?? []);
  const [readerOpenNonce, setReaderOpenNonce] = useState<number>(() => initialTarget?.openNonce ?? 0);
  const [readerLine, setReaderLine] = useState<number | null>(() => initialTarget?.line ?? null);
  const [readerSnippet, setReaderSnippet] = useState<CodeSnippetPayload | null>(
    () => initialTarget?.snippet ?? null,
  );
  const [readerPreviewMode, setReaderPreviewMode] = useState<boolean>(
    () => Boolean(initialTarget?.previewMode || initialTarget?.previewMarkdown),
  );
  const [prNumber, setPrNumber] = useState<number | null>(() => initialTarget?.prNumber ?? null);
  const [prUrl, setPrUrl] = useState<string | null>(() => initialTarget?.prUrl ?? null);

  const [status, setStatus] = useState<GitStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const statusSigRef = useRef<string>('');
  const lastStatusRefreshAtRef = useRef<number>(0);
  const [busyNet, setBusyNet] = useState<'fetch' | 'pull' | 'push' | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3800);
  }, []);

  const refreshStatus = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      const targetRoot = rootPath.trim();
      if (!targetRoot) {
        statusSigRef.current = '';
        setStatus(null);
        return;
      }
      lastStatusRefreshAtRef.current = Date.now();
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const res = await fetchGitStatus(targetRoot, { force: options?.force });
        const nextSig = computeGitStatusSignature(res);
        if (options?.force || nextSig !== statusSigRef.current) {
          statusSigRef.current = nextSig;
          setRefreshRevision((v) => v + 1);
        }
        setStatus(res);
      } catch (err) {
        if (!options?.silent) {
          statusSigRef.current = '';
          setStatus(null);
          notify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [rootPath, notify],
  );

  const forceRefreshAll = useCallback(() => refreshStatus({ force: true }), [refreshStatus]);

  const switchTab = useCallback(
    (next: GitStudioTab) => {
      const changed = next !== tab;
      setTab(next);
      setVisitedTabs((prev) => {
        if (prev.has(next)) return prev;
        const copy = new Set(prev);
        copy.add(next);
        return copy;
      });
      if (changed && Date.now() - lastStatusRefreshAtRef.current >= 1500) {
        void refreshStatus({ silent: true });
      }
    },
    [tab, refreshStatus],
  );

  useEffect(() => {
    if (!rootPath.trim()) return;
    try {
      window.localStorage.setItem(LAST_ROOT_STORAGE_KEY, rootPath.trim());
    } catch {
      // ignore
    }
  }, [rootPath]);

  // ⌘1 / ⌘2 / ⌘3 / ⌘4 tab shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;
      if (e.key === '1') {
        e.preventDefault();
        switchTab('commit');
      } else if (e.key === '2') {
        e.preventDefault();
        switchTab('log');
      } else if (e.key === '3') {
        e.preventDefault();
        switchTab('reader');
      } else if (e.key === '4') {
        e.preventDefault();
        switchTab('pr');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [switchTab]);

  useEffect(() => {
    const sync = () => setProjects(readManagedProjects());
    window.addEventListener(PROJECTS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(PROJECTS_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget.rootPath && initialTarget.rootPath.trim() && initialTarget.rootPath.trim() !== '.') {
      const nextRoot = initialTarget.rootPath.trim();
      setRootPath(nextRoot);
      addRecentWorkspaceRoot(nextRoot);
    }
    if (initialTarget.tab) switchTab(initialTarget.tab);
    if (initialTarget.commitOid) setFocusCommitOid(initialTarget.commitOid);
    if (initialTarget.preferredFilePath) setFocusFilePath(initialTarget.preferredFilePath);
    if (initialTarget.path !== undefined) setReaderFilePath(initialTarget.path ?? null);
    setReaderExtraPaths(initialTarget.paths ?? []);
    if (initialTarget.openNonce !== undefined) setReaderOpenNonce(initialTarget.openNonce);
    if (initialTarget.line !== undefined) setReaderLine(initialTarget.line ?? null);
    if (initialTarget.snippet !== undefined) setReaderSnippet(initialTarget.snippet ?? null);
    setReaderPreviewMode(Boolean(initialTarget.previewMode || initialTarget.previewMarkdown));
    if (initialTarget.prNumber !== undefined) setPrNumber(initialTarget.prNumber ?? null);
    if (initialTarget.prUrl !== undefined) setPrUrl(initialTarget.prUrl ?? null);
  }, [initialTarget, switchTab]);

  useEffect(() => {
    statusSigRef.current = '';
    void refreshStatus();
  }, [refreshStatus]);

  // Passive auto-sync on window focus, tab visibility restore, or explicit refresh event
  useEffect(() => {
    if (!rootPath.trim()) return;
    const maybeRefresh = () => {
      if (document.hidden) return;
      if (Date.now() - lastStatusRefreshAtRef.current < 1500) return;
      void refreshStatus({ silent: true });
    };
    const onExternalRefresh = () => {
      void refreshStatus({ force: true, silent: true });
    };
    window.addEventListener('focus', maybeRefresh);
    document.addEventListener('visibilitychange', maybeRefresh);
    window.addEventListener('mateone:git-studio-refresh', onExternalRefresh);
    return () => {
      window.removeEventListener('focus', maybeRefresh);
      document.removeEventListener('visibilitychange', maybeRefresh);
      window.removeEventListener('mateone:git-studio-refresh', onExternalRefresh);
    };
  }, [rootPath, refreshStatus]);

  const handleFetch = async () => {
    if (!rootPath || busyNet) return;
    setBusyNet('fetch');
    try {
      await fetchGitRemote(rootPath);
      notify(t('gitStudio.toast.fetched'));
      await forceRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyNet(null);
    }
  };

  const handlePull = async () => {
    if (!rootPath || busyNet) return;
    setBusyNet('pull');
    try {
      await pullGitChanges(rootPath);
      notify(t('gitStudio.toast.pulled'));
      await forceRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyNet(null);
    }
  };

  const handlePush = async () => {
    if (!rootPath || busyNet) return;
    setBusyNet('push');
    try {
      await pushGitChanges(rootPath);
      notify(t('gitStudio.toast.pushed'));
      await forceRefreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyNet(null);
    }
  };

  const handleSelectRoot = useCallback((nextPath: string) => {
    const clean = nextPath.trim();
    if (!clean) return;
    addRecentWorkspaceRoot(clean);
    setStatus(null);
    setFocusCommitOid(null);
    setFocusFilePath(null);
    setLogPathFilter(null);
    setReaderFilePath(null);
    setRootPath(clean);
  }, []);

  const handleOpenInReader = useCallback(
    (filePath: string) => {
      setReaderFilePath(filePath);
      switchTab('reader');
    },
    [switchTab],
  );

  const tabs: { id: GitStudioTab; label: string; icon: typeof GitCommitHorizontal; badge?: number }[] = [
    {
      id: 'commit',
      label: t('gitStudio.tab.commit'),
      icon: GitCommitHorizontal,
      badge: status?.totalChanges || undefined,
    },
    { id: 'log', label: t('gitStudio.tab.log'), icon: History },
    { id: 'reader', label: t('gitStudio.tab.reader'), icon: Code2 },
    { id: 'pr', label: t('gitStudio.tab.pr'), icon: GitPullRequest },
  ];

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
      data-testid="git-studio-view"
    >
      {/* Top Header */}
      <header
        data-tauri-drag-region={chrome.dragRegion}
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
              onClick={onToggleDesktopSidebar}
              className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title={t('sidebar.expand')}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          {onBackToChat && initialTarget?.returnSessionId !== undefined && (
            <button
              type="button"
              data-testid="git-studio-back-to-chat-btn"
              onClick={() => onBackToChat(initialTarget.returnSessionId)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('gitStudio.backToChat')}</span>
            </button>
          )}
          <GitBranch className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-primary)' }} />
          <span className="truncate text-sm font-semibold">{t('gitStudio.title')}</span>

          <span
            className="mx-1 hidden h-4 w-px shrink-0 sm:inline-block"
            style={{ backgroundColor: 'var(--mo-border-default)' }}
          />

          <div data-tauri-drag-region="false" className="flex min-w-0 items-center gap-2">
            <GitProjectPicker
              rootPath={rootPath}
              isGitRepo={status?.isGitRepo}
              projects={projects}
              onSelectRoot={handleSelectRoot}
              onOpenFolderDialog={() => setFolderDialogOpen(true)}
            />

            {status?.isGitRepo && (
              <GitBranchPicker
                rootPath={rootPath}
                currentBranch={status.branch}
                headOid={status.headOid}
                detached={status.detached}
                ahead={status.ahead}
                behind={status.behind}
                onSwitched={forceRefreshAll}
                onNotify={notify}
              />
            )}
            {status?.inProgressOp && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                {status.inProgressOp}
              </span>
            )}
          </div>
        </div>

        <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1.5">
          {status?.isGitRepo && (
            <>
              <button
                type="button"
                data-testid="git-fetch-btn"
                disabled={Boolean(busyNet)}
                onClick={() => void handleFetch()}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title="git fetch --all --prune"
              >
                <CloudDownload className={`h-3.5 w-3.5 ${busyNet === 'fetch' ? 'animate-pulse' : ''}`} />
                <span className="hidden lg:inline">{t('gitStudio.action.fetch')}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyNet)}
                onClick={() => void handlePull()}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title="git pull"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t('gitStudio.action.pull')}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyNet)}
                onClick={() => void handlePush()}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title="git push"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t('gitStudio.action.push')}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void forceRefreshAll()}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            title={t('gitStudio.action.refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <ThemeLanguageControls variant="icon" />
          <DesktopWindowControls chrome={chrome} />
        </div>
      </header>

      {/* Sub-navigation Tabs */}
      <div
        className="flex shrink-0 items-center justify-between border-b px-3"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
        }}
      >
        <div className="flex items-center gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`git-studio-tab-${item.id}`}
                onClick={() => switchTab(item.id)}
                className="relative inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors"
                style={{
                  borderColor: active ? 'var(--mo-fg-primary)' : 'transparent',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className="rounded-full px-1.5 py-0 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'rgba(245, 158, 11, 0.16)',
                      color: '#d97706',
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {notice && (
          <div
            className={`truncate rounded-md px-2 py-0.5 text-[11px] font-medium ${
              notice.isError
                ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>

      {/* Main Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {!rootPath && tab !== 'pr' && !readerSnippet ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <FolderOpen className="h-10 w-10 opacity-35" />
            <p className="text-sm font-medium">{t('gitStudio.emptyNoProject')}</p>
            <button
              type="button"
              onClick={() => setFolderDialogOpen(true)}
              className="cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {t('gitStudio.picker.browseFolder')}
            </button>
          </div>
        ) : status && !status.isGitRepo && tab !== 'reader' && tab !== 'pr' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <GitBranch className="h-10 w-10 opacity-35" />
            <p className="text-sm font-medium">{t('gitStudio.notGitRepo')}</p>
            <p className="max-w-md font-mono text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {rootPath}
            </p>
            <button
              type="button"
              onClick={() => switchTab('reader')}
              className="cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {t('gitStudio.openCodeReaderInstead')}
            </button>
          </div>
        ) : (
          <>
            {visitedTabs.has('commit') && (
              <div className={tab === 'commit' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
                <GitCommitPanel
                  rootPath={rootPath}
                  status={status}
                  loadingStatus={loading && !status}
                  preferredFilePath={focusFilePath}
                  onRefresh={forceRefreshAll}
                  onNotify={notify}
                  onOpenInReader={handleOpenInReader}
                  onSendToChat={onSendToChat}
                />
              </div>
            )}
            {visitedTabs.has('log') && (
              <div className={tab === 'log' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
                <GitLogPanel
                  rootPath={rootPath}
                  refreshRevision={refreshRevision}
                  isActive={tab === 'log'}
                  focusCommitOid={focusCommitOid}
                  preferredFilePath={focusFilePath}
                  pathFilter={logPathFilter}
                  onClearPathFilter={() => setLogPathFilter(null)}
                  onOpenInReader={handleOpenInReader}
                  onRefreshParent={forceRefreshAll}
                  onNotify={notify}
                />
              </div>
            )}
            {visitedTabs.has('reader') && (
              <div className={tab === 'reader' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
                <GitCodeReaderPanel
                  rootPath={rootPath}
                  refreshRevision={refreshRevision}
                  isActive={tab === 'reader'}
                  onRepoMutated={forceRefreshAll}
                  initialFilePath={readerFilePath}
                  initialExtraPaths={readerExtraPaths}
                  initialOpenNonce={readerOpenNonce}
                  initialLine={readerLine}
                  initialSnippet={readerSnippet}
                  initialPreviewMode={readerPreviewMode}
                  initialPreviewMarkdown={readerPreviewMode}
                  onOpenFileHistory={(path) => {
                    setLogPathFilter(path);
                    setFocusCommitOid(null);
                    setFocusFilePath(path);
                    switchTab('log');
                  }}
                  onJumpToCommit={(oid, filePath) => {
                    setLogPathFilter(null);
                    setFocusCommitOid(oid);
                    setFocusFilePath(filePath ?? null);
                    switchTab('log');
                  }}
                  onSendToChat={onSendToChat}
                  onNotify={notify}
                />
              </div>
            )}
            {visitedTabs.has('pr') && (
              <div className={tab === 'pr' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
                <GitPrPanel
                  rootPath={rootPath}
                  refreshRevision={refreshRevision}
                  isActive={tab === 'pr'}
                  initialPrNumber={prNumber}
                  initialPrUrl={prUrl}
                  onRefreshParent={forceRefreshAll}
                  onOpenInReader={handleOpenInReader}
                  onSendToChat={onSendToChat}
                  onNotify={notify}
                />
              </div>
            )}
          </>
        )}
      </div>

      <ProjectFolderDialog
        open={folderDialogOpen}
        onClose={() => setFolderDialogOpen(false)}
        currentPath={rootPath || '.'}
        onSelect={(nextPath) => {
          handleSelectRoot(nextPath);
          setFolderDialogOpen(false);
        }}
      />
    </div>
  );
}
