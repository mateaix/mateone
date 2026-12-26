import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitBranchPlus,
  History,
  Loader2,
  MessageSquare,
  Star,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  isolateSessionWorktree,
  listGitWorktrees,
  type GitWorktreeItem,
} from '../../lib/engineeringApi';
import { mergeProjectWorktreeSafe } from '../projects/projectsApi';
import { statLocalPath } from '../../lib/localRuntime';
import { AddExtraDirSubpanel } from './AddExtraDirSubpanel';
import {
  compactParentHint,
  isPureChatRoot,
  setExplicitPureChatMode,
} from './directoryBrowseAdapter';
import { basenameOfDir, normalizeExtraDirPath } from './extraDirsStore';
import {
  getRecentWorkspaceRoots,
  removeRecentWorkspaceRoot,
  type RecentWorkspaceRoot,
} from './ProjectFolderDialog';
import {
  isPathStale,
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

export interface QuickWorkspacePopoverProps {
  open: boolean;
  anchorRef?: RefObject<HTMLElement | null>;
  workspaceRoot: string;
  extraDirs: string[];
  onClose: () => void;
  onSelectWorkspace: (nextPath: string) => void;
  onOpenFolderPicker: () => void;
  onOpenCreateProject?: () => void;
  onOpenAddExtraDirPicker: () => void;
  onAddExtraDir?: (dirPath: string) => void;
  onRemoveExtraDir: (dirPath: string) => void;
}

export function QuickWorkspacePopover({
  open,
  anchorRef,
  workspaceRoot,
  extraDirs,
  onClose,
  onSelectWorkspace,
  onOpenFolderPicker,
  onOpenCreateProject,
  onOpenAddExtraDirPicker,
  onAddExtraDir,
  onRemoveExtraDir,
}: QuickWorkspacePopoverProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<'main' | 'add-extra'>('main');
  const [favorites, setFavorites] = useState<FavoriteWorkspaceRoot[]>([]);
  const [recents, setRecents] = useState<RecentWorkspaceRoot[]>([]);
  const [healthMap, setHealthMap] = useState<Record<string, PathHealthStatus>>({});
  const [worktrees, setWorktrees] = useState<GitWorktreeItem[]>([]);
  const [loadingWt, setLoadingWt] = useState(false);
  const [showNewWt, setShowNewWt] = useState(false);
  const [newWtSlug, setNewWtSlug] = useState('');
  const [creatingWt, setCreatingWt] = useState(false);
  const [mergingWtPath, setMergingWtPath] = useState<string | null>(null);
  const [mergeNotice, setMergeNotice] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [newWtError, setNewWtError] = useState<string | null>(null);
  const newWtInputRef = useRef<HTMLInputElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 120,
    left: 16,
    width: 308,
  });

  const pureChat = isPureChatRoot(workspaceRoot);
  const normalizedRoot = normalizeExtraDirPath(workspaceRoot);
  const isBareRoot =
    pureChat ||
    !normalizedRoot ||
    normalizedRoot === '.' ||
    normalizedRoot === '/' ||
    /^[A-Za-z]:[\\/]?$/.test(normalizedRoot);

  useEffect(() => {
    if (!open) return;
    setView('main');
    setShowNewWt(false);
    setNewWtError(null);
    setFavorites(getFavoriteWorkspaceRoots());
    setRecents(getRecentWorkspaceRoots());
    const onFavChange = () => setFavorites(getFavoriteWorkspaceRoots());
    window.addEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
    return () => window.removeEventListener(FAVORITE_ROOTS_CHANGED_EVENT, onFavChange);
  }, [open]);

  useEffect(() => {
    if (showNewWt) {
      requestAnimationFrame(() => newWtInputRef.current?.focus());
    }
  }, [showNewWt]);

  const pinnedRoots = useMemo(() => {
    if (!open) return [];
    return favorites.filter((r) => normalizeExtraDirPath(r.path) !== normalizedRoot);
  }, [open, favorites, normalizedRoot]);

  const pinnedSet = useMemo(
    () => new Set(favorites.map((f) => normalizeExtraDirPath(f.path))),
    [favorites],
  );

  const recentRoots = useMemo(() => {
    if (!open) return [];
    return recents
      .filter((r) => {
        const norm = normalizeExtraDirPath(r.path);
        return norm !== normalizedRoot && !pinnedSet.has(norm);
      })
      .slice(0, 5);
  }, [open, recents, normalizedRoot, pinnedSet]);

  useEffect(() => {
    if (!open) return;
    const allPaths = [...pinnedRoots.map((r) => r.path), ...recentRoots.map((r) => r.path)];
    if (allPaths.length === 0) {
      setHealthMap({});
      return;
    }
    let cancelled = false;
    void probePathsExistence(allPaths, statLocalPath).then((map) => {
      if (!cancelled) setHealthMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, [open, pinnedRoots, recentRoots]);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const anchor = anchorRef?.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(312, Math.max(220, vw - 24));
      if (!anchor) {
        setCoords({ top: Math.max(16, vh - 260), left: Math.max(12, vw - width - 12), width });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const popH = rootRef.current?.offsetHeight || 240;
      const spaceAbove = rect.top - 12;
      const spaceBelow = vh - rect.bottom - 12;
      let top =
        spaceAbove >= popH || spaceAbove >= spaceBelow
          ? rect.top - popH - 8
          : rect.bottom + 8;
      top = Math.max(12, Math.min(vh - popH - 12, top));
      let left = rect.left;
      if (left + width > vw - 12) left = vw - width - 12;
      left = Math.max(12, left);
      setCoords({ top, left, width });
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, anchorRef, view, extraDirs.length, worktrees.length, pinnedRoots.length, recentRoots.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showNewWt) {
          setShowNewWt(false);
          setNewWtError(null);
        } else if (view === 'add-extra') {
          setView('main');
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorRef, onClose, view, showNewWt]);

  useEffect(() => {
    if (!open || isBareRoot) {
      setWorktrees([]);
      setLoadingWt(false);
      return;
    }
    let cancelled = false;
    setLoadingWt(true);
    void listGitWorktrees(normalizedRoot)
      .then((items) => {
        if (!cancelled) {
          setWorktrees(Array.isArray(items) ? items.filter((w) => !w.bare) : []);
        }
      })
      .catch(() => {
        if (!cancelled) setWorktrees([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingWt(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, normalizedRoot, isBareRoot]);

  if (!open || typeof document === 'undefined') return null;

  const handleTogglePin = (dirPath: string) => {
    setFavorites(toggleFavoriteWorkspaceRoot(dirPath));
  };

  const handleMergeSandbox = async (wtPath: string) => {
    const mainWt = worktrees.find((w) => !w.path.includes('.mateone-worktrees') && !w.bare);
    if (!mainWt || mergingWtPath) return;
    setMergingWtPath(wtPath);
    setMergeNotice(null);
    try {
      const res = await mergeProjectWorktreeSafe({
        repoDir: mainWt.path,
        worktreePath: wtPath,
        cleanup: true,
      });
      if (res.merged) {
        setMergeNotice({ kind: 'ok', text: t('wsQuick.mergeSuccess') });
        setExplicitPureChatMode(false);
        onSelectWorkspace(mainWt.path);
        const items = await listGitWorktrees(mainWt.path).catch(() => [] as GitWorktreeItem[]);
        setWorktrees(Array.isArray(items) ? items.filter((w) => !w.bare) : []);
      } else {
        setMergeNotice({ kind: 'warn', text: res.summary || t('wsQuick.mergeConflict') });
      }
    } catch (err) {
      setMergeNotice({ kind: 'warn', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMergingWtPath(null);
    }
  };

  const handleCreateQuickWorktree = async () => {
    const slug = newWtSlug.trim();
    if (!slug || creatingWt || isBareRoot) return;
    setCreatingWt(true);
    setNewWtError(null);
    try {
      const wt = await isolateSessionWorktree(normalizedRoot, slug);
      setExplicitPureChatMode(false);
      onSelectWorkspace(wt.path);
      onClose();
    } catch (err) {
      setNewWtError(err instanceof Error ? err.message : t('wsQuick.newWorktreeFailed'));
    } finally {
      setCreatingWt(false);
    }
  };

  return createPortal(
    <div
      ref={rootRef}
      data-testid="quick-workspace-popover"
      role="dialog"
      aria-label={t('wsQuick.title')}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${coords.width}px`,
      }}
      className="mo-popover-panel z-[80] max-h-[calc(100vh-24px)] overflow-y-auto overscroll-contain rounded-2xl p-2.5 text-xs shadow-xl"
    >
      {view === 'add-extra' && onAddExtraDir ? (
        <AddExtraDirSubpanel
          workspaceRoot={workspaceRoot}
          extraDirs={extraDirs}
          onBack={() => setView('main')}
          onSelectDir={(dirPath) => {
            onAddExtraDir(dirPath);
            setView('main');
          }}
          onBrowseMore={() => {
            setView('main');
            onOpenAddExtraDirPicker();
          }}
        />
      ) : (
        <>
          {/* Pure Chat Mode option */}
          <button
            type="button"
            data-testid="quick-ws-pure-chat"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setExplicitPureChatMode(true);
              onSelectWorkspace('.');
              onClose();
            }}
            className="mo-hover mb-2 flex w-full cursor-pointer items-center gap-2 rounded-xl border px-2 py-1.5 text-left"
            style={{
              backgroundColor: pureChat ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
              borderColor: pureChat ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <MessageSquare
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: pureChat ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)' }}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-medium">
                {t('wsQuick.pureChatTitle')}
              </span>
              <span
                className="block truncate text-[10px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('wsQuick.pureChatDesc')}
              </span>
            </span>
            {pureChat && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />}
          </button>

          {/* Primary Workspace */}
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('wsQuick.currentWorkspace')}
              </div>
              <div
                className="mt-0.5 truncate font-mono text-[11px] font-medium"
                style={{ color: 'var(--mo-fg-primary)' }}
                title={pureChat ? t('wsQuick.pureChatTitle') : workspaceRoot}
              >
                {pureChat ? t('wsQuick.pureChatTitle') : basenameOfDir(workspaceRoot)}
              </div>
              <div
                className="truncate font-mono text-[10px]"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={pureChat ? t('wsQuick.pureChatDesc') : workspaceRoot}
              >
                {pureChat ? t('wsQuick.pureChatDesc') : compactParentHint(workspaceRoot) || workspaceRoot}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {onOpenCreateProject && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onOpenCreateProject}
                  data-testid="quick-ws-create-project-btn"
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <FolderPlus className="h-3 w-3 shrink-0" />
                  <span>{t('wsQuick.newProject')}</span>
                </button>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onOpenFolderPicker}
                data-testid="quick-ws-browse-btn"
                className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <FolderOpen className="h-3 w-3 shrink-0" />
                <span>{t('wsQuick.browse')}</span>
              </button>
            </div>
          </div>

          {/* Extra Directories (Multi-Dir) */}
          <div
            className="border-t py-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('wsQuick.extraDirsTitle')}
              </span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (onAddExtraDir) {
                    setView('add-extra');
                  } else {
                    onOpenAddExtraDirPicker();
                  }
                }}
                data-testid="quick-ws-add-extra-dir-btn"
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"
                style={{ color: 'var(--mo-accent-primary)' }}
              >
                <FolderPlus className="h-3 w-3 shrink-0" />
                <span>{t('wsQuick.addExtraDir')}</span>
              </button>
            </div>
            {extraDirs.length === 0 ? (
              <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('wsQuick.extraDirsEmpty')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {extraDirs.map((dir) => (
                  <span
                    key={dir}
                    className="inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                    title={dir}
                  >
                    <Folder className="h-2.5 w-2.5 shrink-0 opacity-75" />
                    <span className="max-w-[160px] truncate">{basenameOfDir(dir)}</span>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onRemoveExtraDir(dir)}
                      className="mo-hover inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-sm"
                      aria-label={t('wsQuick.removeExtraDir')}
                      title={t('wsQuick.removeExtraDir')}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Git Worktrees */}
          {(loadingWt || worktrees.length >= 1) && (
            <div
              className="border-t py-2"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                  <GitBranch className="h-3 w-3" />
                  <span>{t('wsQuick.worktreesTitle')}</span>
                </div>
                {!isBareRoot && (
                  <button
                    type="button"
                    data-testid="quick-ws-new-worktree-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setNewWtError(null);
                      if (!showNewWt) {
                        const now = new Date();
                        const pad = (n: number) => String(n).padStart(2, '0');
                        setNewWtSlug(
                          `wt-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`,
                        );
                      }
                      setShowNewWt((v) => !v);
                    }}
                    className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  >
                    <GitBranchPlus className="h-3 w-3 shrink-0" />
                    <span>{t('wsQuick.newWorktreeBtn')}</span>
                  </button>
                )}
              </div>
              {showNewWt && (
                <div className="mb-1.5 space-y-1">
                  <div className="flex items-center gap-1">
                    <input
                      ref={newWtInputRef}
                      type="text"
                      data-testid="quick-ws-worktree-input"
                      value={newWtSlug}
                      onChange={(e) => {
                        setNewWtSlug(e.target.value);
                        if (newWtError) setNewWtError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleCreateQuickWorktree();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setShowNewWt(false);
                        }
                      }}
                      placeholder={t('wsQuick.newWorktreePlaceholder')}
                      className="min-w-0 flex-1 rounded-md border px-1.5 py-1 font-mono text-[10.5px] outline-none"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: newWtError ? 'var(--mo-status-error)' : 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    />
                    <button
                      type="button"
                      data-testid="quick-ws-worktree-submit"
                      onMouseDown={(e) => e.preventDefault()}
                      disabled={!newWtSlug.trim() || creatingWt}
                      onClick={() => void handleCreateQuickWorktree()}
                      className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[10.5px] font-medium disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      {creatingWt && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                      <span>{t('wsQuick.newWorktreeCreate')}</span>
                    </button>
                  </div>
                  {newWtError && (
                    <div className="text-[10px]" style={{ color: 'var(--mo-status-error)' }}>
                      {newWtError}
                    </div>
                  )}
                </div>
              )}
              {mergeNotice && (
                <div
                  className={`mb-1.5 rounded-lg border px-2 py-1 text-[10px] ${
                    mergeNotice.kind === 'ok'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {mergeNotice.text}
                </div>
              )}
              {loadingWt && worktrees.length === 0 ? (
                <div className="py-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('common.loading')}
                </div>
              ) : (
                <div className="max-h-[120px] space-y-0.5 overflow-y-auto overscroll-contain">
                  {worktrees.map((wt) => {
                    const active = normalizeExtraDirPath(wt.path) === normalizedRoot;
                    const isSandbox = wt.path.includes('.mateone-worktrees');
                    const rawBranch = wt.branch
                      ? wt.branch.replace(/^refs\/heads\//, '')
                      : wt.head.slice(0, 7);
                    const branchLabel = isSandbox
                      ? rawBranch.replace(/^mateone\//, '')
                      : rawBranch === 'main' || rawBranch === 'master'
                        ? t('projects.copies.mainLabel')
                        : rawBranch;
                    return (
                      <div key={wt.path} className="flex items-center gap-1">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setExplicitPureChatMode(false);
                            onSelectWorkspace(wt.path);
                            onClose();
                          }}
                          className="mo-hover flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left"
                          style={{
                            backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                            color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                          }}
                          title={wt.path}
                        >
                          <span className="min-w-0 truncate">
                            <span className="font-medium">{branchLabel}</span>
                            {(!isSandbox || basenameOfDir(wt.path) !== branchLabel) && (
                              <span className="ml-1.5 font-mono text-[10px] opacity-70">
                                {basenameOfDir(wt.path)}
                              </span>
                            )}
                          </span>
                          {active && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                        {isSandbox && (
                          <button
                            type="button"
                            disabled={mergingWtPath === wt.path}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => void handleMergeSandbox(wt.path)}
                            className="mo-hover inline-flex h-5 shrink-0 cursor-pointer items-center rounded-md border px-1.5 text-[9.5px] font-medium disabled:opacity-50"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          >
                            {mergingWtPath === wt.path ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              t('wsQuick.mergeSandbox')
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Pinned Favorites */}
          {pinnedRoots.length > 0 && (
            <div
              className="border-t py-2"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                <span className="inline-flex items-center gap-1">
                  <Star className="h-3 w-3 fill-current" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('wsQuick.favoritesTitle')}</span>
                </span>
                {pinnedRoots.some((f) => isPathStale(healthMap[normalizeExtraDirPath(f.path)])) && (
                  <button
                    type="button"
                    data-testid="quick-ws-clean-stale-fav"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      let next = favorites;
                      for (const f of pinnedRoots) {
                        if (isPathStale(healthMap[normalizeExtraDirPath(f.path)])) {
                          next = removeFavoriteWorkspaceRoot(f.path);
                        }
                      }
                      setFavorites(next);
                    }}
                    className="cursor-pointer rounded px-1 py-px text-[9.5px] font-medium normal-case hover:underline"
                    style={{ color: 'var(--mo-status-error)' }}
                  >
                    {t('wsQuick.cleanStale')}
                  </button>
                )}
              </div>
              <div className="max-h-[120px] space-y-0.5 overflow-y-auto overscroll-contain">
                {pinnedRoots.map((fav) => {
                  const hint = compactParentHint(fav.path);
                  const stale = isPathStale(healthMap[normalizeExtraDirPath(fav.path)]);
                  return (
                    <div
                      key={fav.path}
                      className="mo-hover group flex w-full items-center gap-1.5 rounded-lg px-2 py-1"
                    >
                      <button
                        type="button"
                        disabled={stale}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (stale) return;
                          setExplicitPureChatMode(false);
                          onSelectWorkspace(fav.path);
                          onClose();
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-2 text-left ${stale ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
                        title={fav.path}
                      >
                        {stale ? (
                          <AlertTriangle className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-status-error)' }} />
                        ) : (
                          <Folder className="h-3 w-3 shrink-0 opacity-75" style={{ color: 'var(--mo-accent-primary)' }} />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1">
                            <span className={`truncate font-medium ${stale ? 'line-through' : ''}`} style={{ color: 'var(--mo-fg-primary)' }}>
                              {fav.name}
                            </span>
                            {stale && (
                              <span
                                data-testid="quick-ws-stale-badge"
                                className="shrink-0 rounded px-1 py-px text-[9px] font-medium"
                                style={{ color: 'var(--mo-status-error)' }}
                              >
                                {t('wsQuick.staleBadge')}
                              </span>
                            )}
                          </span>
                          {hint && (
                            <span className="block truncate font-mono text-[9.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {hint}
                            </span>
                          )}
                        </span>
                      </button>
                      {stale ? (
                        <button
                          type="button"
                          data-testid="quick-ws-remove-stale"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setFavorites(removeFavoriteWorkspaceRoot(fav.path))}
                          className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
                          style={{ color: 'var(--mo-status-error)' }}
                          title={t('wsQuick.removeStale')}
                          aria-label={t('wsQuick.removeStale')}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleTogglePin(fav.path)}
                          className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-100 sm:opacity-70 sm:hover:opacity-100"
                          style={{ color: 'var(--mo-accent-primary)' }}
                          title={t('wsQuick.unpinFavorite')}
                          aria-label={t('wsQuick.unpinFavorite')}
                        >
                          <Star className="h-3 w-3 fill-current" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recent Projects */}
          {recentRoots.length > 0 && (
            <div
              className="border-t pt-2"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                <span className="inline-flex items-center gap-1">
                  <History className="h-3 w-3" />
                  <span>{t('wsQuick.recentTitle')}</span>
                </span>
                {recentRoots.some((r) => isPathStale(healthMap[normalizeExtraDirPath(r.path)])) && (
                  <button
                    type="button"
                    data-testid="quick-ws-clean-stale-recent"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      let next = recents;
                      for (const r of recentRoots) {
                        if (isPathStale(healthMap[normalizeExtraDirPath(r.path)])) {
                          next = removeRecentWorkspaceRoot(r.path);
                        }
                      }
                      setRecents(next);
                    }}
                    className="cursor-pointer rounded px-1 py-px text-[9.5px] font-medium normal-case hover:underline"
                    style={{ color: 'var(--mo-status-error)' }}
                  >
                    {t('wsQuick.cleanStale')}
                  </button>
                )}
              </div>
              <div className="max-h-[128px] space-y-0.5 overflow-y-auto overscroll-contain">
                {recentRoots.map((rec) => {
                  const hint = compactParentHint(rec.path);
                  const stale = isPathStale(healthMap[normalizeExtraDirPath(rec.path)]);
                  return (
                    <div
                      key={rec.path}
                      className="mo-hover group flex w-full items-center gap-1.5 rounded-lg px-2 py-1"
                    >
                      <button
                        type="button"
                        disabled={stale}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (stale) return;
                          setExplicitPureChatMode(false);
                          onSelectWorkspace(rec.path);
                          onClose();
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-2 text-left ${stale ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
                        style={{ color: 'var(--mo-fg-secondary)' }}
                        title={rec.path}
                      >
                        {stale ? (
                          <AlertTriangle className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-status-error)' }} />
                        ) : (
                          <Folder className="h-3 w-3 shrink-0 opacity-70" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1">
                            <span className={`truncate font-medium ${stale ? 'line-through' : ''}`} style={{ color: 'var(--mo-fg-primary)' }}>
                              {rec.name}
                            </span>
                            {stale && (
                              <span
                                data-testid="quick-ws-stale-badge"
                                className="shrink-0 rounded px-1 py-px text-[9px] font-medium"
                                style={{ color: 'var(--mo-status-error)' }}
                              >
                                {t('wsQuick.staleBadge')}
                              </span>
                            )}
                          </span>
                          {hint && (
                            <span className="block truncate font-mono text-[9.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {hint}
                            </span>
                          )}
                        </span>
                      </button>
                      {stale ? (
                        <button
                          type="button"
                          data-testid="quick-ws-remove-stale"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setRecents(removeRecentWorkspaceRoot(rec.path))}
                          className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
                          style={{ color: 'var(--mo-status-error)' }}
                          title={t('wsQuick.removeStale')}
                          aria-label={t('wsQuick.removeStale')}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleTogglePin(rec.path)}
                          className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          title={t('wsQuick.pinFavorite')}
                          aria-label={t('wsQuick.pinFavorite')}
                        >
                          <Star className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
