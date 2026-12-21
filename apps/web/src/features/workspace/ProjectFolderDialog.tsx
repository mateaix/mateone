import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderGit2,
  FolderOpen,
  History,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { UiButton, UiModal } from '../../components/ui';
import { useI18n } from '../../i18n';
import { isTauriDesktop } from '../../lib/connection';
import {
  listLocalDirectories,
  pickDesktopWorkspaceDirectory,
  type DirectoryBrowserListing,
} from '../../lib/localRuntime';

export const RECENT_WORKSPACE_ROOTS_KEY = 'mateone.workspace.recentRoots';
const MAX_RECENT_ROOTS = 8;

export interface RecentWorkspaceRoot {
  path: string;
  name: string;
  usedAt: number;
}

function basenameOfPath(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, '');
  if (!cleaned) return rawPath || '/';
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || cleaned;
}

export function getRecentWorkspaceRoots(): RecentWorkspaceRoot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_WORKSPACE_ROOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentWorkspaceRoot =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as RecentWorkspaceRoot).path === 'string' &&
          (item as RecentWorkspaceRoot).path.trim().length > 0,
      )
      .slice(0, MAX_RECENT_ROOTS);
  } catch {
    return [];
  }
}

export function addRecentWorkspaceRoot(folderPath: string): RecentWorkspaceRoot[] {
  const clean = folderPath.trim();
  if (!clean || clean === '.') return getRecentWorkspaceRoots();
  const next: RecentWorkspaceRoot[] = [
    { path: clean, name: basenameOfPath(clean), usedAt: Date.now() },
    ...getRecentWorkspaceRoots().filter((r) => r.path !== clean),
  ].slice(0, MAX_RECENT_ROOTS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_WORKSPACE_ROOTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function removeRecentWorkspaceRoot(folderPath: string): RecentWorkspaceRoot[] {
  const next = getRecentWorkspaceRoots().filter((r) => r.path !== folderPath);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_WORKSPACE_ROOTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function filterWorkspaceRoots<T extends { name: string; path: string }>(
  items: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q),
  );
}

function buildBreadcrumbs(fullPath: string): Array<{ label: string; path: string }> {
  const norm = fullPath.trim();
  if (!norm) return [];
  if (norm === '/') return [{ label: '/', path: '/' }];
  if (norm.startsWith('/')) {
    const parts = norm.split('/').filter(Boolean);
    const crumbs: Array<{ label: string; path: string }> = [{ label: '/', path: '/' }];
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs;
  }
  // Windows path fallback
  const parts = norm.split(/\\+/).filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [];
  let acc = '';
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    acc = i === 0 ? `${part}\\` : `${acc.replace(/\\$/, '')}\\${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

export interface ProjectFolderDialogProps {
  open: boolean;
  onClose: () => void;
  currentPath: string;
  onSelect: (nextPath: string) => void;
}

export function ProjectFolderDialog({
  open,
  onClose,
  currentPath,
  onSelect,
}: ProjectFolderDialogProps) {
  const { t } = useI18n();
  const [pathInput, setPathInput] = useState(currentPath);
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [recentRoots, setRecentRoots] = useState<RecentWorkspaceRoot[]>([]);
  const [listing, setListing] = useState<DirectoryBrowserListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [nativePicking, setNativePicking] = useState(false);
  const [browserPickNote, setBrowserPickNote] = useState<string | null>(null);

  const isDesktop = useMemo(() => isTauriDesktop(), []);
  const hasBrowserDirPicker = useMemo(
    () =>
      !isDesktop &&
      typeof window !== 'undefined' &&
      typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
        'function',
    [isDesktop],
  );

  const loadDirectory = useCallback(async (targetPath: string | undefined, hidden: boolean) => {
    setLoading(true);
    setBrowseError(null);
    try {
      const res = await listLocalDirectories(targetPath, hidden);
      setListing(res);
      setPathInput(res.current_path);
    } catch (err) {
      setListing(null);
      setBrowseError(err instanceof Error ? err.message : t('projectPicker.runtimeOffline'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    setFilterText('');
    setPathInput(currentPath);
    setRecentRoots(getRecentWorkspaceRoots());
    void loadDirectory(currentPath === '.' ? undefined : currentPath, showHidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentPath]);

  const handleConfirm = useCallback(
    (chosen: string) => {
      const clean = chosen.trim();
      if (!clean) return;
      const updated = addRecentWorkspaceRoot(clean);
      setRecentRoots(updated);
      onSelect(clean);
      onClose();
    },
    [onClose, onSelect],
  );

  const handleNativePick = async () => {
    if (nativePicking) return;
    setNativePicking(true);
    try {
      const picked = await pickDesktopWorkspaceDirectory(pathInput || currentPath);
      if (picked) {
        handleConfirm(picked);
      }
    } finally {
      setNativePicking(false);
    }
  };

  const handleBrowserPick = async () => {
    if (nativePicking || !hasBrowserDirPicker) return;
    setNativePicking(true);
    setBrowserPickNote(null);
    try {
      type BrowserDirEntry = { kind: 'file' | 'directory'; name: string };
      type BrowserDirHandle = {
        name: string;
        values: () => AsyncIterable<BrowserDirEntry>;
      };
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<BrowserDirHandle>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: 'read' });
      if (!handle?.name) return;

      const entries: DirectoryBrowserListing['entries'] = [];
      for await (const item of handle.values()) {
        if (item.kind === 'directory' && (showHidden || !item.name.startsWith('.'))) {
          entries.push({ name: item.name, path: item.name, is_git_repo: false });
        }
      }
      entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

      const recentMatch = recentRoots.find((r) => r.name === handle.name);
      const basePrefix = recentMatch
        ? recentMatch.path
        : (listing?.current_path && listing.current_path !== '.'
            ? listing.current_path.endsWith(`/${handle.name}`)
              ? listing.current_path
              : `${listing.current_path.replace(/\/+$/, '')}/${handle.name}`
            : handle.name);

      setListing({
        current_path: basePrefix,
        parent_path: null,
        quick_roots: [],
        entries: entries.map((e) => ({
          ...e,
          path: basePrefix.includes('/') ? `${basePrefix.replace(/\/+$/, '')}/${e.name}` : e.name,
        })),
      });
      setPathInput(basePrefix);
      setBrowseError(null);
      if (!recentMatch) {
        setBrowserPickNote(t('projectPicker.browserPickHint', { name: handle.name }));
      }
    } catch {
      // user cancelled or browser denied directory handle
    } finally {
      setNativePicking(false);
    }
  };

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDirectory(listing?.current_path ?? (pathInput || undefined), next);
  };

  const visibleEntries = useMemo(
    () => filterWorkspaceRoots(listing?.entries ?? [], filterText),
    [listing, filterText],
  );

  const visibleRecent = useMemo(
    () => filterWorkspaceRoots(recentRoots, filterText),
    [recentRoots, filterText],
  );

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(listing?.current_path ?? ''),
    [listing?.current_path],
  );

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('projectPicker.title')}
      subtitle={t('projectPicker.subtitle')}
      footer={
        <>
          <UiButton variant="ghost" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </UiButton>
          <UiButton
            variant="primary"
            size="sm"
            data-testid="project-picker-confirm"
            onClick={() => handleConfirm(listing?.current_path || pathInput || currentPath)}
            disabled={!(listing?.current_path || pathInput.trim())}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{t('projectPicker.selectCurrent')}</span>
          </UiButton>
        </>
      }
    >
      <div className="space-y-4">
        {/* Direct path bar + optional native OS picker */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            data-testid="project-picker-path-input"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void loadDirectory(pathInput.trim() || undefined, showHidden);
              }
            }}
            placeholder={t('projectPicker.pathPlaceholder')}
            className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <UiButton
            variant="secondary"
            size="sm"
            onClick={() => void loadDirectory(pathInput.trim() || undefined, showHidden)}
          >
            {t('projectPicker.applyPath')}
          </UiButton>
          {isDesktop && (
            <UiButton
              variant="secondary"
              size="sm"
              data-testid="project-picker-native-btn"
              onClick={() => void handleNativePick()}
              disabled={nativePicking}
            >
              {nativePicking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" />
              )}
              <span>
                {nativePicking
                  ? t('projectPicker.systemDialogBusy')
                  : t('projectPicker.systemDialogBtn')}
              </span>
            </UiButton>
          )}
          {hasBrowserDirPicker && (
            <UiButton
              variant="secondary"
              size="sm"
              data-testid="project-picker-browser-btn"
              onClick={() => void handleBrowserPick()}
              disabled={nativePicking}
            >
              {nativePicking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" />
              )}
              <span>{t('projectPicker.browserPickBtn')}</span>
            </UiButton>
          )}
        </div>
        {browserPickNote && (
          <div
            className="rounded-lg border px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {browserPickNote}
          </div>
        )}

        {/* Search / filter box */}
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t('projectPicker.filterPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText('')}
              className="mo-hover cursor-pointer rounded p-0.5"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label="Clear filter"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Recent projects */}
        {visibleRecent.length > 0 && (
          <div className="space-y-1.5">
            <div
              className="flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <History className="h-3 w-3" />
              <span>{t('projectPicker.recentTitle')}</span>
            </div>
            <div className="grid gap-1">
              {visibleRecent.map((item) => {
                const isActive = item.path === currentPath;
                return (
                  <div
                    key={item.path}
                    className="mo-hover group flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left"
                    style={{
                      backgroundColor: isActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                      borderColor: isActive ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleConfirm(item.path)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    >
                      <Folder
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--mo-fg-secondary)' }}
                      />
                      <span className="truncate text-xs font-medium">{item.name}</span>
                      <span
                        className="truncate font-mono text-[10.5px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {item.path}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecentRoots(removeRecentWorkspaceRoot(item.path))}
                      className="mo-hover shrink-0 cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      aria-label={t('projectPicker.removeRecent')}
                      title={t('projectPicker.removeRecent')}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Interactive directory browser */}
        <div
          className="overflow-hidden rounded-xl border"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          {/* Quick roots + toolbar */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex flex-wrap items-center gap-1">
              {(listing?.quick_roots ?? []).map((root) => (
                <button
                  key={root.path}
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    void loadDirectory(root.path, showHidden);
                  }}
                  className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor:
                      listing?.current_path === root.path
                        ? 'var(--mo-bg-elevated)'
                        : 'transparent',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {root.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {listing?.parent_path && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    void loadDirectory(listing.parent_path!, showHidden);
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  title={t('projectPicker.parentDir')}
                >
                  <ArrowUp className="h-3 w-3" />
                  <span>{t('projectPicker.parentDir')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleHidden}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={showHidden ? t('projectPicker.hideHidden') : t('projectPicker.showHidden')}
              >
                {showHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                <span>
                  {showHidden ? t('projectPicker.hideHidden') : t('projectPicker.showHidden')}
                </span>
              </button>
            </div>
          </div>

          {/* Breadcrumb path */}
          {breadcrumbs.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-0.5 border-b px-3 py-1.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {breadcrumbs.map((crumb, idx) => (
                <span key={crumb.path} className="inline-flex items-center gap-0.5">
                  {idx > 0 && (
                    <ChevronRight className="h-3 w-3 opacity-50" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFilterText('');
                      void loadDirectory(crumb.path, showHidden);
                    }}
                    className="mo-hover cursor-pointer rounded px-1 py-0.5"
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Directory list */}
          <div className="max-h-60 overflow-y-auto p-1.5">
            {loading ? (
              <div
                className="flex items-center justify-center gap-2 py-8 text-xs"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t('projectPicker.browseTitle')}</span>
              </div>
            ) : browseError ? (
              <div
                className="space-y-2.5 px-3 py-6 text-center text-xs"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <div className="font-medium" style={{ color: 'var(--mo-status-error)' }}>
                  {t('projectPicker.runtimeOffline')}
                </div>
                <div className="font-mono text-[10.5px] opacity-80">{browseError}</div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    data-testid="project-picker-retry"
                    onClick={() =>
                      void loadDirectory(currentPath === '.' ? undefined : currentPath, showHidden)
                    }
                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{t('errorBanner.retryBtn')}</span>
                  </button>
                  {hasBrowserDirPicker && (
                    <button
                      type="button"
                      onClick={() => void handleBrowserPick()}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>{t('projectPicker.browserPickBtn')}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : visibleEntries.length === 0 ? (
              <div
                className="py-8 text-center text-xs"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('projectPicker.emptyDirs')}
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleEntries.map((entry) => (
                  <div
                    key={entry.path}
                    className="mo-hover group flex items-center gap-2 rounded-lg px-2 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFilterText('');
                        void loadDirectory(entry.path, showHidden);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    >
                      {entry.is_git_repo ? (
                        <FolderGit2
                          className="h-4 w-4 shrink-0"
                          style={{ color: 'var(--mo-accent-primary)' }}
                        />
                      ) : (
                        <Folder
                          className="h-4 w-4 shrink-0"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                        />
                      )}
                      <span className="truncate text-xs font-medium">{entry.name}</span>
                      {entry.is_git_repo && (
                        <span
                          className="shrink-0 rounded px-1.5 py-px font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-accent-primary)',
                          }}
                        >
                          {t('projectPicker.gitBadge')}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirm(entry.path)}
                      className="mo-hover shrink-0 cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px] opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {t('projectPicker.selectThis')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </UiModal>
  );
}
