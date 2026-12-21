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
  GitBranchPlus,
  HardDrive,
  Loader2,
  MonitorSmartphone,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { UiButton, UiModal } from '../../components/ui';
import { useI18n } from '../../i18n';
import { isTauriDesktop } from '../../lib/connection';
import { isolateSessionWorktree } from '../../lib/engineeringApi';
import type { DirectoryBrowserListing } from '../../lib/localRuntime';
import {
  createLocalDirectoryAdapter,
  setExplicitPureChatMode,
  type DirectoryBrowseAdapter,
} from './directoryBrowseAdapter';
import { normalizeExtraDirPath } from './extraDirsStore';
import { ProjectSavedRootsList } from './ProjectSavedRootsList';
import { ProjectTargetHeader } from './ProjectTargetHeader';
import {
  addRemoteSavedProject,
  discoverBrowseTargets,
  getRemoteSavedProjects,
  removeRemoteSavedProject,
  type BrowseTargetOption,
  type RemoteSavedProject,
} from './remoteBrowseAdapters';
import {
  probePathsExistence,
  type PathHealthStatus,
} from './workspacePathHealth';
import {
  FAVORITE_ROOTS_CHANGED_EVENT,
  getFavoriteWorkspaceRoots,
  removeFavoriteWorkspaceRoot,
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

function makeDefaultWorktreeSlug(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `wt-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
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
  const defaultLocalAdapter = useMemo(() => createLocalDirectoryAdapter(), []);

  const [targets, setTargets] = useState<BrowseTargetOption[]>(() => [
    {
      id: 'local',
      label: 'Local',
      kind: 'local',
      online: true,
      canBrowse: true,
      adapter: adapterProp ?? defaultLocalAdapter,
    },
  ]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState('local');
  const [activeTab, setActiveTab] = useState<'browse' | 'existing'>('browse');

  const [pathInput, setPathInput] = useState(currentPath);
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [recentRoots, setRecentRoots] = useState<RecentWorkspaceRoot[]>([]);
  const [favoriteRoots, setFavoriteRoots] = useState<FavoriteWorkspaceRoot[]>([]);
  const [remoteSaved, setRemoteSaved] = useState<RemoteSavedProject[]>([]);
  const [healthMap, setHealthMap] = useState<Record<string, PathHealthStatus>>({});
  const [listing, setListing] = useState<DirectoryBrowserListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [nativePicking, setNativePicking] = useState(false);
  const [browserPickNote, setBrowserPickNote] = useState<string | null>(null);

  const [showMkdir, setShowMkdir] = useState(false);
  const [mkdirName, setMkdirName] = useState('');
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [mkdirError, setMkdirError] = useState<string | null>(null);

  const [wtTargetRepo, setWtTargetRepo] = useState<{ path: string; name: string } | null>(null);
  const [wtSlug, setWtSlug] = useState('');
  const [wtBusy, setWtBusy] = useState(false);
  const [wtError, setWtError] = useState<string | null>(null);

  const [activeIndex, setActiveIndex] = useState(-1);
  const pathInputRef = useRef<HTMLInputElement | null>(null);
  const mkdirInputRef = useRef<HTMLInputElement | null>(null);
  const wtSlugRef = useRef<HTMLInputElement | null>(null);
  const dirListRef = useRef<HTMLDivElement | null>(null);

  const selectedTarget = useMemo(
    () => targets.find((tg) => tg.id === selectedTargetId) ?? targets[0],
    [targets, selectedTargetId],
  );
  const adapter = adapterProp ?? selectedTarget?.adapter ?? defaultLocalAdapter;
  const isLocalTarget = selectedTarget?.kind === 'local';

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
    async (targetPath: string | undefined, hidden: boolean, targetAdapter: DirectoryBrowseAdapter) => {
      setLoading(true);
      setBrowseError(null);
      try {
        const res = await targetAdapter.listDir(targetPath, hidden);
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
    [t],
  );

  useEffect(() => {
    if (!open) return;
    setFilterText('');
    setShowMkdir(false);
    setMkdirName('');
    setMkdirError(null);
    setWtTargetRepo(null);
    setWtError(null);
    setBrowserPickNote(null);
    setSelectedTargetId('local');
    setActiveTab('browse');
    setPathInput(currentPath);
    const localRecents = getRecentWorkspaceRoots();
    const localFavs = getFavoriteWorkspaceRoots();
    setRecentRoots(localRecents);
    setFavoriteRoots(localFavs);

    const activeAdapter = adapterProp ?? defaultLocalAdapter;
    void loadDirectory(currentPath === '.' ? undefined : currentPath, showHidden, activeAdapter);

    if (!adapterProp) {
      let cancelled = false;
      setLoadingTargets(true);
      void discoverBrowseTargets()
        .then((discovered) => {
          if (!cancelled) setTargets(discovered);
        })
        .catch(() => {
          // keep local target fallback
        })
        .finally(() => {
          if (!cancelled) setLoadingTargets(false);
        });
      return () => {
        cancelled = true;
      };
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentPath, adapterProp]);

  useEffect(() => {
    if (!open) return;
    const onFavChange = () => setFavoriteRoots(getFavoriteWorkspaceRoots());
    window.addEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
    return () => window.removeEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
  }, [open]);

  // Load saved remote projects when target changes
  useEffect(() => {
    if (!open || isLocalTarget) {
      setRemoteSaved([]);
      return;
    }
    setRemoteSaved(getRemoteSavedProjects(selectedTargetId));
  }, [open, isLocalTarget, selectedTargetId]);

  // Probe existence of saved directories for stale/missing detection
  useEffect(() => {
    if (!open || !adapter.statPath) {
      setHealthMap({});
      return;
    }
    const candidates = isLocalTarget
      ? [...favoriteRoots.map((f) => f.path), ...recentRoots.map((r) => r.path)]
      : remoteSaved.map((r) => r.path);
    if (candidates.length === 0) {
      setHealthMap({});
      return;
    }
    let cancelled = false;
    void probePathsExistence(candidates, adapter.statPath).then((map) => {
      if (!cancelled) setHealthMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, [open, adapter, isLocalTarget, favoriteRoots, recentRoots, remoteSaved]);

  useEffect(() => {
    if (showMkdir) requestAnimationFrame(() => mkdirInputRef.current?.focus());
  }, [showMkdir]);

  useEffect(() => {
    if (wtTargetRepo) requestAnimationFrame(() => wtSlugRef.current?.focus());
  }, [wtTargetRepo]);

  const handleSelectTarget = (targetId: string) => {
    if (targetId === selectedTargetId) return;
    const nextTarget = targets.find((tg) => tg.id === targetId);
    if (!nextTarget) return;
    setSelectedTargetId(targetId);
    setFilterText('');
    setShowMkdir(false);
    setMkdirError(null);
    setWtTargetRepo(null);
    setWtError(null);
    setListing(null);
    setBrowseError(null);
    setHealthMap({});
    if (nextTarget.canBrowse) {
      setActiveTab('browse');
      const startPath = nextTarget.kind === 'local' && currentPath !== '.' ? currentPath : undefined;
      setPathInput(startPath ?? '');
      void loadDirectory(startPath, showHidden, nextTarget.adapter);
    } else {
      setActiveTab('existing');
      setPathInput('');
    }
  };

  const handleConfirm = useCallback(
    (chosen: string) => {
      const clean = chosen.trim();
      if (!clean) return;
      if (isLocalTarget) {
        if (mode === 'root' && clean !== '.') {
          setExplicitPureChatMode(false);
        }
        setRecentRoots(addRecentWorkspaceRoot(clean));
      } else {
        setRemoteSaved(addRemoteSavedProject(selectedTargetId, clean));
      }
      onSelect(clean);
      onClose();
    },
    [isLocalTarget, mode, onClose, onSelect, selectedTargetId],
  );

  const handleNativePick = async () => {
    if (nativePicking || !adapter.pickNative) return;
    setNativePicking(true);
    try {
      const picked = await adapter.pickNative(pathInput || currentPath);
      if (picked) handleConfirm(picked);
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
      // user cancelled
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
      await loadDirectory(created.path, showHidden, adapter);
    } catch (err) {
      setMkdirError(err instanceof Error ? err.message : t('projectPicker.newFolderFailed'));
    } finally {
      setMkdirBusy(false);
    }
  };

  const handleCreateWorktree = async () => {
    if (!wtTargetRepo) return;
    const slug = wtSlug.trim();
    if (!slug) return;
    setWtBusy(true);
    setWtError(null);
    try {
      const wt = await isolateSessionWorktree(wtTargetRepo.path, slug);
      setWtTargetRepo(null);
      setWtSlug('');
      handleConfirm(wt.path);
    } catch (err) {
      setWtError(err instanceof Error ? err.message : t('projectPicker.newWorktreeFailed'));
    } finally {
      setWtBusy(false);
    }
  };

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDirectory(listing?.current_path ?? (pathInput || undefined), next, adapter);
  };

  const handleTogglePin = (folderPath: string) => {
    setFavoriteRoots(toggleFavoriteWorkspaceRoot(folderPath));
  };

  const handleCleanStaleFavorites = (stalePaths: string[]) => {
    let updated = favoriteRoots;
    for (const p of stalePaths) {
      updated = removeFavoriteWorkspaceRoot(p);
    }
    setFavoriteRoots(updated);
  };

  const handleCleanStaleRecents = (stalePaths: string[]) => {
    let updated = recentRoots;
    for (const p of stalePaths) {
      updated = removeRecentWorkspaceRoot(p);
    }
    setRecentRoots(updated);
  };

  const handleCleanStaleRemote = (stalePaths: string[]) => {
    let updated = remoteSaved;
    for (const p of stalePaths) {
      updated = removeRemoteSavedProject(selectedTargetId, p);
    }
    setRemoteSaved(updated);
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

  const visibleRemoteSaved = useMemo(
    () => filterWorkspaceRoots(remoteSaved, filterText),
    [remoteSaved, filterText],
  );

  const existingCount = isLocalTarget
    ? favoriteRoots.length + recentRoots.filter((r) => !favoriteSet.has(normalizeExtraDirPath(r.path))).length
    : remoteSaved.length;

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
    if (target === pathInputRef.current || target === mkdirInputRef.current || target === wtSlugRef.current) {
      return;
    }
    if (activeTab !== 'browse') return;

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
        void loadDirectory(entry.path, showHidden, adapter);
      }
      return;
    }
    if (e.key === 'Backspace' && !filterText && listing?.parent_path && target.tagName !== 'INPUT') {
      e.preventDefault();
      void loadDirectory(listing.parent_path, showHidden, adapter);
    }
  };

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(listing?.current_path ?? ''),
    [listing?.current_path],
  );

  const isExtraDir = mode === 'extra-dir';
  const dialogTitle = isExtraDir ? t('projectPicker.extraDirTitle') : t('projectPicker.title');
  const dialogSubtitle = isExtraDir ? t('projectPicker.extraDirSubtitle') : t('projectPicker.subtitle');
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
      <div className="space-y-3.5" onKeyDown={handleDialogKeyDown}>
        {/* Target machine switcher + Browse/Existing dual tabs */}
        <ProjectTargetHeader
          targets={targets}
          selectedTargetId={selectedTargetId}
          onSelectTarget={handleSelectTarget}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          existingCount={existingCount}
          loadingTargets={loadingTargets}
        />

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
                if (selectedTarget?.canBrowse) {
                  setActiveTab('browse');
                  void loadDirectory(pathInput.trim() || undefined, showHidden, adapter);
                } else {
                  handleConfirm(pathInput);
                }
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
            onClick={() => {
              if (selectedTarget?.canBrowse) {
                setActiveTab('browse');
                void loadDirectory(pathInput.trim() || undefined, showHidden, adapter);
              } else {
                handleConfirm(pathInput);
              }
            }}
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
              if (e.key === 'Backspace' && !filterText && activeTab === 'browse' && listing?.parent_path) {
                e.preventDefault();
                void loadDirectory(listing.parent_path, showHidden, adapter);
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

        {/* EXISTING PROJECTS TAB */}
        {activeTab === 'existing' ? (
          <div className="space-y-3">
            {isLocalTarget ? (
              <>
                <ProjectSavedRootsList
                  title={t('projectPicker.favoritesTitle')}
                  icon="star"
                  items={visibleFavorites}
                  currentPath={currentPath}
                  healthMap={healthMap}
                  testId="project-picker-favorites"
                  isPinnedList
                  onSelect={handleConfirm}
                  onTogglePin={handleTogglePin}
                  onRemove={(p) => setFavoriteRoots(removeFavoriteWorkspaceRoot(p))}
                  onCleanAllStale={handleCleanStaleFavorites}
                />
                <ProjectSavedRootsList
                  title={t('projectPicker.recentTitle')}
                  icon="history"
                  items={visibleRecent}
                  currentPath={currentPath}
                  healthMap={healthMap}
                  testId="project-picker-recent"
                  onSelect={handleConfirm}
                  onTogglePin={handleTogglePin}
                  onRemove={(p) => setRecentRoots(removeRecentWorkspaceRoot(p))}
                  onCleanAllStale={handleCleanStaleRecents}
                />
                {visibleFavorites.length === 0 && visibleRecent.length === 0 && (
                  <div
                    className="rounded-xl border py-10 text-center text-xs"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-surface)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {t('projectPicker.existingEmpty')}
                  </div>
                )}
              </>
            ) : (
              <>
                <ProjectSavedRootsList
                  title={t('projectPicker.existingRemoteTitle')}
                  icon="remote"
                  items={visibleRemoteSaved}
                  currentPath={currentPath}
                  healthMap={healthMap}
                  testId="project-picker-remote-saved"
                  onSelect={handleConfirm}
                  onRemove={(p) => setRemoteSaved(removeRemoteSavedProject(selectedTargetId, p))}
                  onCleanAllStale={handleCleanStaleRemote}
                />
                {visibleRemoteSaved.length === 0 && (
                  <div
                    className="rounded-xl border py-10 text-center text-xs"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-surface)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {selectedTarget?.canBrowse
                      ? t('projectPicker.existingEmpty')
                      : t('projectPicker.relayBrowseHint')}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          /* BROWSE TAB */
          <div className="space-y-3">
            {isLocalTarget && (
              <>
                <ProjectSavedRootsList
                  title={t('projectPicker.favoritesTitle')}
                  icon="star"
                  items={visibleFavorites}
                  currentPath={currentPath}
                  healthMap={healthMap}
                  testId="project-picker-favorites"
                  isPinnedList
                  onSelect={handleConfirm}
                  onTogglePin={handleTogglePin}
                  onRemove={(p) => setFavoriteRoots(removeFavoriteWorkspaceRoot(p))}
                  onCleanAllStale={handleCleanStaleFavorites}
                />
                <ProjectSavedRootsList
                  title={t('projectPicker.recentTitle')}
                  icon="history"
                  items={visibleRecent}
                  currentPath={currentPath}
                  healthMap={healthMap}
                  testId="project-picker-recent"
                  onSelect={handleConfirm}
                  onTogglePin={handleTogglePin}
                  onRemove={(p) => setRecentRoots(removeRecentWorkspaceRoot(p))}
                  onCleanAllStale={handleCleanStaleRecents}
                />
              </>
            )}

            {/* One-click isolated worktree inline bar */}
            {wtTargetRepo && (
              <div
                data-testid="project-picker-worktree-bar"
                className="space-y-1.5 rounded-xl border p-2.5"
                style={{
                  borderColor: 'var(--mo-accent-primary)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <GitBranchPlus className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                    <span>{t('projectPicker.newWorktreeTitle', { repo: wtTargetRepo.name })}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setWtTargetRepo(null);
                      setWtError(null);
                    }}
                    className="mo-hover cursor-pointer rounded p-0.5"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    aria-label={t('common.cancel')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={wtSlugRef}
                    type="text"
                    data-testid="project-picker-worktree-slug"
                    value={wtSlug}
                    onChange={(e) => {
                      setWtSlug(e.target.value);
                      if (wtError) setWtError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateWorktree();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setWtTargetRepo(null);
                        setWtError(null);
                      }
                    }}
                    placeholder={t('projectPicker.newWorktreePlaceholder')}
                    className="min-w-0 flex-1 rounded-md border px-2 py-1 font-mono text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: wtError ? 'var(--mo-status-error)' : 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  />
                  <UiButton
                    variant="primary"
                    size="sm"
                    data-testid="project-picker-worktree-submit"
                    disabled={!wtSlug.trim() || wtBusy}
                    onClick={() => void handleCreateWorktree()}
                  >
                    {wtBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>{t('projectPicker.newWorktreeCreate')}</span>
                  </UiButton>
                </div>
                {wtError && (
                  <div className="text-[11px]" style={{ color: 'var(--mo-status-error)' }}>
                    {wtError}
                  </div>
                )}
              </div>
            )}

            {!selectedTarget?.canBrowse ? (
              <div
                className="flex flex-col items-center gap-2 rounded-xl border px-4 py-8 text-center text-xs"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                <MonitorSmartphone className="h-5 w-5 opacity-70" />
                <p>{t('projectPicker.relayBrowseHint')}</p>
              </div>
            ) : (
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
                              void loadDirectory(drive.path, showHidden, adapter);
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
                          void loadDirectory(root.path, showHidden, adapter);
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
                          void loadDirectory(listing.parent_path!, showHidden, adapter);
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

                {/* Breadcrumbs */}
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
                            void loadDirectory(crumb.path, showHidden, adapter);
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
                            void loadDirectory(
                              isLocalTarget && currentPath !== '.' ? currentPath : undefined,
                              showHidden,
                              adapter,
                            )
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
                                void loadDirectory(entry.path, showHidden, adapter);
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
                            {isLocalTarget && mode === 'root' && entry.is_git_repo && (
                              <button
                                type="button"
                                data-testid="project-picker-new-worktree-btn"
                                onClick={() => {
                                  setWtError(null);
                                  setWtSlug(makeDefaultWorktreeSlug());
                                  setWtTargetRepo({ path: entry.path, name: entry.name });
                                }}
                                className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] opacity-100 transition-opacity sm:py-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                                style={{
                                  borderColor: 'var(--mo-border-default)',
                                  backgroundColor: 'var(--mo-bg-canvas)',
                                  color: 'var(--mo-accent-primary)',
                                }}
                                title={t('projectPicker.newWorktreeBtn')}
                              >
                                <GitBranchPlus className="h-3 w-3 shrink-0" />
                                <span>{t('projectPicker.newWorktreeBtn')}</span>
                              </button>
                            )}
                            {isLocalTarget && (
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
                                aria-label={
                                  isPinned ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')
                                }
                                title={
                                  isPinned ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')
                                }
                              >
                                <Star className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
                              </button>
                            )}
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
            )}
          </div>
        )}
      </div>
    </UiModal>
  );
}
