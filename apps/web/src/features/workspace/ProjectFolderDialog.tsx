import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { UiButton, UiModal } from '../../components/ui';
import { useI18n } from '../../i18n';
import { isTauriDesktop } from '../../lib/connection';
import type { DirectoryBrowserListing } from '../../lib/localRuntime';
import {
  compactParentHint,
  createLocalDirectoryAdapter,
  setExplicitPureChatMode,
  type DirectoryBrowseAdapter,
} from './directoryBrowseAdapter';
import { normalizeExtraDirPath } from './extraDirsStore';
import {
  FAVORITE_ROOTS_CHANGED_EVENT,
  getFavoriteWorkspaceRoots,
  toggleFavoriteWorkspaceRoot,
  type FavoriteWorkspaceRoot,
} from './workspaceProjectsStore';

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
  mode?: 'root' | 'extra-dir';
  adapter?: DirectoryBrowseAdapter;
}

export function ProjectFolderDialog({
  open,
  onClose,
  currentPath,
  onSelect,
  mode = 'root',
  adapter: adapterProp,
}: ProjectFolderDialogProps) {
  const { t } = useI18n();
  const defaultAdapter = useMemo(() => createLocalDirectoryAdapter(), []);
  const adapter = adapterProp ?? defaultAdapter;

  const [pathInput, setPathInput] = useState(currentPath);
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [recentRoots, setRecentRoots] = useState<RecentWorkspaceRoot[]>([]);
  const [favoriteRoots, setFavoriteRoots] = useState<FavoriteWorkspaceRoot[]>([]);
  const [listing, setListing] = useState<DirectoryBrowserListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [nativePicking, setNativePicking] = useState(false);
  const [browserPickNote, setBrowserPickNote] = useState<string | null>(null);

  const [showMkdir, setShowMkdir] = useState(false);
  const [mkdirName, setMkdirName] = useState('');
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [mkdirError, setMkdirError] = useState<string | null>(null);

  const [activeIndex, setActiveIndex] = useState(-1);
  const pathInputRef = useRef<HTMLInputElement | null>(null);
  const mkdirInputRef = useRef<HTMLInputElement | null>(null);
  const dirListRef = useRef<HTMLDivElement | null>(null);

  const isDesktop = useMemo(() => isTauriDesktop(), []);
  const hasBrowserDirPicker = useMemo(
    () =>
      !isDesktop &&
      adapter.kind === 'local' &&
      typeof window !== 'undefined' &&
      typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
        'function',
    [isDesktop, adapter.kind],
  );

  const loadDirectory = useCallback(
    async (targetPath: string | undefined, hidden: boolean) => {
      setLoading(true);
      setBrowseError(null);
      try {
        const res = await adapter.listDir(targetPath, hidden);
        setListing(res);
        setPathInput(res.current_path);
        setActiveIndex(-1);
      } catch (err) {
        setListing(null);
        setBrowseError(err instanceof Error ? err.message : t('projectPicker.runtimeOffline'));
      } finally {
        setLoading(false);
      }
    },
    [adapter, t],
  );

  useEffect(() => {
    if (!open) return;
    setFilterText('');
    setShowMkdir(false);
    setMkdirName('');
    setMkdirError(null);
    setBrowserPickNote(null);
    setPathInput(currentPath);
    setRecentRoots(getRecentWorkspaceRoots());
    setFavoriteRoots(getFavoriteWorkspaceRoots());
    void loadDirectory(currentPath === '.' ? undefined : currentPath, showHidden);
    const onFavChange = () => setFavoriteRoots(getFavoriteWorkspaceRoots());
    window.addEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
    return () => window.removeEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentPath, adapter]);

  useEffect(() => {
    if (showMkdir) {
      requestAnimationFrame(() => mkdirInputRef.current?.focus());
    }
  }, [showMkdir]);

  const handleConfirm = useCallback(
    (chosen: string) => {
      const clean = chosen.trim();
      if (!clean) return;
      if (mode === 'root' && clean !== '.') {
        setExplicitPureChatMode(false);
      }
      const updated = addRecentWorkspaceRoot(clean);
      setRecentRoots(updated);
      onSelect(clean);
      onClose();
    },
    [mode, onClose, onSelect],
  );

  const handleNativePick = async () => {
    if (nativePicking || !adapter.pickNative) return;
    setNativePicking(true);
    try {
      const picked = await adapter.pickNative(pathInput || currentPath);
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
        : listing?.current_path && listing.current_path !== '.'
          ? listing.current_path.endsWith(`/${handle.name}`)
            ? listing.current_path
            : `${listing.current_path.replace(/\/+$/, '')}/${handle.name}`
          : handle.name;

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

  const handleCreateFolder = async () => {
    if (!adapter.createDir || !listing?.current_path) return;
    const trimmed = mkdirName.trim();
    if (!trimmed) return;
    setMkdirBusy(true);
    setMkdirError(null);
    try {
      const created = await adapter.createDir(listing.current_path, trimmed);
      setShowMkdir(false);
      setMkdirName('');
      setFilterText('');
      await loadDirectory(created.path, showHidden);
    } catch (err) {
      setMkdirError(err instanceof Error ? err.message : t('projectPicker.newFolderFailed'));
    } finally {
      setMkdirBusy(false);
    }
  };

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDirectory(listing?.current_path ?? (pathInput || undefined), next);
  };

  const handleTogglePin = (folderPath: string) => {
    setFavoriteRoots(toggleFavoriteWorkspaceRoot(folderPath));
  };

  const favoriteSet = useMemo(
    () => new Set(favoriteRoots.map((f) => normalizeExtraDirPath(f.path))),
    [favoriteRoots],
  );

  const visibleEntries = useMemo(
    () => filterWorkspaceRoots(listing?.entries ?? [], filterText),
    [listing, filterText],
  );

  const visibleFavorites = useMemo(
    () => filterWorkspaceRoots(favoriteRoots, filterText),
    [favoriteRoots, filterText],
  );

  const visibleRecent = useMemo(
    () =>
      filterWorkspaceRoots(
        recentRoots.filter((r) => !favoriteSet.has(normalizeExtraDirPath(r.path))),
        filterText,
      ),
    [recentRoots, favoriteSet, filterText],
  );

  useEffect(() => {
    setActiveIndex(-1);
  }, [filterText]);

  useEffect(() => {
    if (activeIndex < 0) return;
    const el = dirListRef.current?.querySelector(`[data-entry-idx="${activeIndex}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const isPathFocused = target === pathInputRef.current;
    const isMkdirFocused = target === mkdirInputRef.current;
    if (isPathFocused || isMkdirFocused) return;

    if (e.key === 'ArrowDown') {
      if (visibleEntries.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleEntries.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      if (visibleEntries.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleEntries.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < visibleEntries.length) {
      e.preventDefault();
      const entry = visibleEntries[activeIndex];
      if (e.metaKey || e.ctrlKey) {
        handleConfirm(entry.path);
      } else {
        setFilterText('');
        void loadDirectory(entry.path, showHidden);
      }
      return;
    }
    if (
      e.key === 'Backspace' &&
      !filterText &&
      listing?.parent_path &&
      target.tagName !== 'INPUT'
    ) {
      e.preventDefault();
      void loadDirectory(listing.parent_path, showHidden);
    }
  };

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(listing?.current_path ?? ''),
    [listing?.current_path],
  );

  const isExtraDir = mode === 'extra-dir';
  const dialogTitle = isExtraDir ? t('projectPicker.extraDirTitle') : t('projectPicker.title');
  const dialogSubtitle = isExtraDir
    ? t('projectPicker.extraDirSubtitle')
    : t('projectPicker.subtitle');
  const confirmLabel = isExtraDir ? t('projectPicker.addThisDir') : t('projectPicker.selectCurrent');

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="lg"
      mobileSheet
      title={dialogTitle}
      subtitle={dialogSubtitle}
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
            <span>{confirmLabel}</span>
          </UiButton>
        </>
      }
    >
      <div className="space-y-4" onKeyDown={handleDialogKeyDown}>
        {/* Direct path bar + optional native OS picker */}
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <input
            ref={pathInputRef}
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
            className="min-h-[38px] min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none sm:min-h-0"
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
          {adapter.pickNative && (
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
          className="flex min-h-[38px] items-center gap-2 rounded-lg border px-2.5 py-1.5 sm:min-h-0"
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
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !filterText && listing?.parent_path) {
                e.preventDefault();
                void loadDirectory(listing.parent_path, showHidden);
              }
            }}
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

        {/* Pinned favorites */}
        {visibleFavorites.length > 0 && (
          <div className="space-y-1.5" data-testid="project-picker-favorites">
            <div
              className="flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <Star className="h-3 w-3 fill-current" style={{ color: 'var(--mo-accent-primary)' }} />
              <span>{t('projectPicker.favoritesTitle')}</span>
            </div>
            <div className="grid gap-1">
              {visibleFavorites.map((item) => {
                const isActive = item.path === currentPath;
                const hint = compactParentHint(item.path);
                return (
                  <div
                    key={item.path}
                    className="mo-hover group flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left sm:min-h-0"
                    style={{
                      backgroundColor: isActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                      borderColor: isActive ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleConfirm(item.path)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      title={item.path}
                    >
                      <Folder
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--mo-accent-primary)' }}
                      />
                      <span className="truncate text-xs font-medium">{item.name}</span>
                      {hint && (
                        <span
                          className="truncate font-mono text-[10.5px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {hint}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="project-picker-pin-btn"
                      onClick={() => handleTogglePin(item.path)}
                      className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded sm:h-6 sm:w-6"
                      style={{ color: 'var(--mo-accent-primary)' }}
                      aria-label={t('projectPicker.unpinFavorite')}
                      title={t('projectPicker.unpinFavorite')}
                    >
                      <Star className="h-3.5 w-3.5 fill-current" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
                const hint = compactParentHint(item.path);
                return (
                  <div
                    key={item.path}
                    className="mo-hover group flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left sm:min-h-0"
                    style={{
                      backgroundColor: isActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                      borderColor: isActive ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleConfirm(item.path)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      title={item.path}
                    >
                      <Folder
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--mo-fg-secondary)' }}
                      />
                      <span className="truncate text-xs font-medium">{item.name}</span>
                      {hint && (
                        <span
                          className="truncate font-mono text-[10.5px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {hint}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="project-picker-pin-btn"
                      onClick={() => handleTogglePin(item.path)}
                      className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded opacity-100 transition-opacity sm:h-6 sm:w-6 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      aria-label={t('projectPicker.pinFavorite')}
                      title={t('projectPicker.pinFavorite')}
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecentRoots(removeRecentWorkspaceRoot(item.path))}
                      className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded opacity-100 sm:h-6 sm:w-6 sm:opacity-60 sm:hover:opacity-100"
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
          {/* Quick roots + drives + toolbar */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex flex-wrap items-center gap-1">
              {(listing?.drives ?? []).length > 0 && (
                <div className="mr-1 inline-flex items-center gap-1">
                  <HardDrive className="h-3 w-3 opacity-60" style={{ color: 'var(--mo-fg-muted)' }} />
                  {(listing?.drives ?? []).map((drive) => (
                    <button
                      key={drive.path}
                      type="button"
                      onClick={() => {
                        setFilterText('');
                        void loadDirectory(drive.path, showHidden);
                      }}
                      className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[11px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: listing?.current_path?.startsWith(drive.path)
                          ? 'var(--mo-bg-elevated)'
                          : 'transparent',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      {drive.label}
                    </button>
                  ))}
                </div>
              )}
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
            <div className="flex flex-wrap items-center gap-1">
              {adapter.createDir && !browseError && listing?.current_path && (
                <button
                  type="button"
                  data-testid="project-picker-new-folder-btn"
                  onClick={() => {
                    setMkdirError(null);
                    setShowMkdir((v) => !v);
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: showMkdir ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: showMkdir ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                  }}
                  title={t('projectPicker.newFolderBtn')}
                >
                  <FolderPlus className="h-3 w-3" />
                  <span>{t('projectPicker.newFolderBtn')}</span>
                </button>
              )}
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

          {/* Inline New Folder bar */}
          {showMkdir && (
            <div
              className="space-y-1.5 border-b px-3 py-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              <div className="flex items-center gap-2">
                <input
                  ref={mkdirInputRef}
                  type="text"
                  data-testid="project-picker-mkdir-input"
                  value={mkdirName}
                  onChange={(e) => {
                    setMkdirName(e.target.value);
                    if (mkdirError) setMkdirError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateFolder();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowMkdir(false);
                      setMkdirError(null);
                    }
                  }}
                  placeholder={t('projectPicker.newFolderPlaceholder')}
                  className="min-w-0 flex-1 rounded-md border px-2 py-1 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: mkdirError ? 'var(--mo-status-error)' : 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                />
                <UiButton
                  variant="primary"
                  size="sm"
                  data-testid="project-picker-mkdir-submit"
                  disabled={!mkdirName.trim() || mkdirBusy}
                  onClick={() => void handleCreateFolder()}
                >
                  {mkdirBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{t('projectPicker.newFolderCreate')}</span>
                </UiButton>
                <UiButton
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowMkdir(false);
                    setMkdirError(null);
                  }}
                >
                  {t('common.cancel')}
                </UiButton>
              </div>
              {mkdirError && (
                <div className="text-[11px]" style={{ color: 'var(--mo-status-error)' }}>
                  {mkdirError}
                </div>
              )}
            </div>
          )}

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
                  {idx > 0 && <ChevronRight className="h-3 w-3 opacity-50" />}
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
          <div ref={dirListRef} className="max-h-60 overflow-y-auto overscroll-contain p-1.5">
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
                {visibleEntries.map((entry, idx) => {
                  const isPinned = favoriteSet.has(normalizeExtraDirPath(entry.path));
                  const isHighlighted = idx === activeIndex;
                  return (
                    <div
                      key={entry.path}
                      data-entry-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className="mo-hover group flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 py-1.5 sm:min-h-0"
                      style={{
                        backgroundColor: isHighlighted ? 'var(--mo-bg-elevated)' : undefined,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFilterText('');
                          void loadDirectory(entry.path, showHidden);
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        {entry.is_symlink ? (
                          <FolderSymlink
                            className="h-4 w-4 shrink-0"
                            style={{ color: 'var(--mo-accent-primary)' }}
                          />
                        ) : entry.is_git_repo ? (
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
                        {entry.is_symlink && (
                          <span
                            className="shrink-0 rounded px-1.5 py-px font-mono text-[10px]"
                            style={{
                              backgroundColor: 'var(--mo-bg-canvas)',
                              color: 'var(--mo-fg-muted)',
                            }}
                          >
                            {t('projectPicker.symlinkBadge')}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        data-testid="project-picker-entry-pin"
                        onClick={() => handleTogglePin(entry.path)}
                        className={`mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity sm:h-6 sm:w-6 ${
                          isPinned
                            ? 'opacity-100'
                            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                        }`}
                        style={{
                          color: isPinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                        }}
                        aria-label={isPinned ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')}
                        title={isPinned ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')}
                      >
                        <Star className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirm(entry.path)}
                        className="mo-hover shrink-0 cursor-pointer rounded-md border px-2.5 py-1 text-[10.5px] opacity-100 transition-opacity sm:px-2 sm:py-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-canvas)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {t('projectPicker.selectThis')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </UiModal>
  );
}
