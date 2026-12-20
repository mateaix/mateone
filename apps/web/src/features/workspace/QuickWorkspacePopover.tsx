import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  History,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { listGitWorktrees, type GitWorktreeItem } from '../../lib/engineeringApi';
import { basenameOfDir, normalizeExtraDirPath } from './extraDirsStore';
import { getRecentWorkspaceRoots } from './ProjectFolderDialog';

export interface QuickWorkspacePopoverProps {
  open: boolean;
  anchorRef?: RefObject<HTMLElement | null>;
  workspaceRoot: string;
  extraDirs: string[];
  onClose: () => void;
  onSelectWorkspace: (nextPath: string) => void;
  onOpenFolderPicker: () => void;
  onOpenAddExtraDirPicker: () => void;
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
  onOpenAddExtraDirPicker,
  onRemoveExtraDir,
}: QuickWorkspacePopoverProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [worktrees, setWorktrees] = useState<GitWorktreeItem[]>([]);
  const [loadingWt, setLoadingWt] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 120,
    left: 16,
    width: 300,
  });

  const normalizedRoot = normalizeExtraDirPath(workspaceRoot);
  const isBareRoot =
    !normalizedRoot ||
    normalizedRoot === '.' ||
    normalizedRoot === '/' ||
    /^[A-Za-z]:[\\/]?$/.test(normalizedRoot);

  const recentRoots = useMemo(() => {
    if (!open) return [];
    return getRecentWorkspaceRoots()
      .filter((r) => normalizeExtraDirPath(r.path) !== normalizedRoot)
      .slice(0, 5);
  }, [open, normalizedRoot]);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const anchor = anchorRef?.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(300, Math.max(220, vw - 24));
      if (!anchor) {
        setCoords({ top: Math.max(16, vh - 260), left: Math.max(12, vw - width - 12), width });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const popH = rootRef.current?.offsetHeight || 220;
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
  }, [open, anchorRef, extraDirs.length, worktrees.length, recentRoots.length]);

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
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorRef, onClose]);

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

  return createPortal(
    <div
      ref={rootRef}
      data-testid="quick-workspace-popover"
      role="dialog"
      aria-label={t('wsQuick.title')}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${coords.width}px`,
      }}
      className="mo-popover-panel z-[80] max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl p-2.5 text-xs shadow-xl"
    >
      {/* Primary Workspace */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('wsQuick.currentWorkspace')}
          </div>
          <div
            className="mt-0.5 truncate font-mono text-[11px] font-medium"
            style={{ color: 'var(--mo-fg-primary)' }}
            title={workspaceRoot}
          >
            {basenameOfDir(workspaceRoot)}
          </div>
          <div
            className="truncate font-mono text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={workspaceRoot}
          >
            {workspaceRoot}
          </div>
        </div>
        <button
          type="button"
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
            onClick={onOpenAddExtraDirPicker}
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
      {(loadingWt || worktrees.length > 1) && (
        <div
          className="border-t py-2"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
            <GitBranch className="h-3 w-3" />
            <span>{t('wsQuick.worktreesTitle')}</span>
          </div>
          {loadingWt && worktrees.length === 0 ? (
            <div className="py-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('common.loading')}
            </div>
          ) : (
            <div className="max-h-[120px] space-y-0.5 overflow-y-auto">
              {worktrees.map((wt) => {
                const active = normalizeExtraDirPath(wt.path) === normalizedRoot;
                const branchLabel = wt.branch
                  ? wt.branch.replace(/^refs\/heads\//, '')
                  : wt.head.slice(0, 7);
                return (
                  <button
                    key={wt.path}
                    type="button"
                    onClick={() => {
                      onSelectWorkspace(wt.path);
                      onClose();
                    }}
                    className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                    title={wt.path}
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{branchLabel}</span>
                      <span className="ml-1.5 font-mono text-[10px] opacity-70">
                        {basenameOfDir(wt.path)}
                      </span>
                    </span>
                    {active && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recent Projects */}
      {recentRoots.length > 0 && (
        <div
          className="border-t pt-2"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
            <History className="h-3 w-3" />
            <span>{t('wsQuick.recentTitle')}</span>
          </div>
          <div className="max-h-[128px] space-y-0.5 overflow-y-auto">
            {recentRoots.map((rec) => (
              <button
                key={rec.path}
                type="button"
                onClick={() => {
                  onSelectWorkspace(rec.path);
                  onClose();
                }}
                className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left"
                style={{ color: 'var(--mo-fg-secondary)' }}
                title={rec.path}
              >
                <Folder className="h-3 w-3 shrink-0 opacity-70" />
                <span className="min-w-0 flex-1 truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {rec.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
