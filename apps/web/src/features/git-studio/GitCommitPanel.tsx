import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  EyeOff,
  FolderOpen,
  GitCommitHorizontal,
  MessageSquareCode,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiContextMenu, UiModal, UiProcessLoader, type UiContextMenuItem } from '../../components/ui';
import { copyTextToClipboard } from '../../lib/clipboard';
import { isTauriDesktop } from '../../lib/connection';
import { revealPathInFileManager } from '../../lib/localRuntime';
import { GitDiffViewer } from './GitDiffViewer';
import { GitStashPopover } from './GitStashPopover';
import { SplitResizer, readStoredSplitSize } from './SplitResizer';
import { gpuTransformStyle, useVirtualRows } from './useVirtualRows';
import { appendGitignoreEntry, joinWorkspacePath } from './gitStudioContextHelpers';
import {
  applyGitHunk,
  changeKindShort,
  commitGitChanges,
  discardGitFiles,
  fetchCodeFile,
  fetchGitDiff,
  isAbortError,
  saveCodeFile,
  stageGitFiles,
  statusBadgeColor,
  suggestCommitMessage,
  unstageGitFiles,
  type DiffHunk,
  type DiffResponse,
  type FileDiff,
  type GitStatusResponse,
  type StatusFileEntry,
} from './gitStudioApi';

type SelectedScope = 'staged' | 'unstaged' | 'untracked';

interface SelectedChange {
  path: string;
  scope: SelectedScope;
}

export interface GitCommitPanelProps {
  rootPath: string;
  status: GitStatusResponse | null;
  loadingStatus?: boolean;
  preferredFilePath?: string | null;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
  onOpenInReader?: (path: string) => void;
  onSendToChat?: (prompt: string) => void;
}

type CommitGroupKey = 'conflicted' | 'staged' | 'unstaged' | 'untracked';
type CommitFlatRow =
  | { kind: 'group'; key: CommitGroupKey; title: string; count: number; isOpen: boolean }
  | { kind: 'file'; key: CommitGroupKey; scope: SelectedScope; item: StatusFileEntry };

const LEFT_WIDTH_KEY = 'mateone.gitStudio.commitLeftWidth';
const CHANGE_ROW_HEIGHT = 38;

export function GitCommitPanel({
  rootPath,
  status,
  loadingStatus = false,
  preferredFilePath = null,
  onRefresh,
  onNotify,
  onOpenInReader,
  onSendToChat,
}: GitCommitPanelProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [leftWidth, setLeftWidth] = useState(() => readStoredSplitSize(LEFT_WIDTH_KEY, 320, 230, 520));
  const [fileFilter, setFileFilter] = useState('');
  const [selected, setSelected] = useState<SelectedChange | null>(null);
  const [diff, setDiff] = useState<DiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [contextLines, setContextLines] = useState(3);
  const [message, setMessage] = useState('');
  const [amend, setAmend] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyHunkKey, setBusyHunkKey] = useState<string | null>(null);
  const [confirmDiscardKey, setConfirmDiscardKey] = useState<string | null>(null);
  const [rowContextMenu, setRowContextMenu] = useState<{
    x: number;
    y: number;
    key: CommitGroupKey;
    scope: SelectedScope;
    item: StatusFileEntry;
  } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    action: 'delete' | 'discard';
    key: CommitGroupKey;
    scope: SelectedScope;
    item: StatusFileEntry;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [openGroups, setOpenGroups] = useState({
    conflicted: true,
    staged: true,
    unstaged: true,
    untracked: true,
  });
  const diffAbortRef = useRef<AbortController | null>(null);
  const appliedPreferredFileRef = useRef<string | null>(null);

  const allGroupsEmpty = useMemo(() => {
    if (!status) return true;
    return (
      status.conflicted.length === 0 &&
      status.staged.length === 0 &&
      status.unstaged.length === 0 &&
      status.untracked.length === 0
    );
  }, [status]);

  const filterEntry = useCallback(
    (items: StatusFileEntry[]) => {
      const q = fileFilter.trim().toLowerCase();
      if (!q) return items;
      return items.filter(
        (f) => f.path.toLowerCase().includes(q) || (f.oldPath?.toLowerCase().includes(q) ?? false),
      );
    },
    [fileFilter],
  );

  // Auto-select preferredFilePath when provided, otherwise first changed file when current selection vanished.
  useEffect(() => {
    if (!status) {
      setSelected(null);
      setDiff(null);
      return;
    }

    const pref = preferredFilePath?.trim() || null;
    if (pref && appliedPreferredFileRef.current !== pref) {
      const matchUnstaged = status.unstaged.find((f) => f.path === pref);
      const matchStaged = status.staged.find((f) => f.path === pref);
      const matchUntracked = status.untracked.find((f) => f.path === pref);
      if (matchUnstaged) {
        appliedPreferredFileRef.current = pref;
        setSelected({ path: matchUnstaged.path, scope: 'unstaged' });
        return;
      }
      if (matchStaged) {
        appliedPreferredFileRef.current = pref;
        setSelected({ path: matchStaged.path, scope: 'staged' });
        return;
      }
      if (matchUntracked) {
        appliedPreferredFileRef.current = pref;
        setSelected({ path: matchUntracked.path, scope: 'untracked' });
        return;
      }
      appliedPreferredFileRef.current = pref;
    }

    const stillExists =
      selected &&
      ((selected.scope === 'staged' && status.staged.some((f) => f.path === selected.path)) ||
        (selected.scope === 'unstaged' && status.unstaged.some((f) => f.path === selected.path)) ||
        (selected.scope === 'untracked' && status.untracked.some((f) => f.path === selected.path)));
    if (stillExists) return;

    if (status.unstaged.length > 0) {
      setSelected({ path: status.unstaged[0].path, scope: 'unstaged' });
    } else if (status.staged.length > 0) {
      setSelected({ path: status.staged[0].path, scope: 'staged' });
    } else if (status.untracked.length > 0) {
      setSelected({ path: status.untracked[0].path, scope: 'untracked' });
    } else {
      setSelected(null);
      setDiff(null);
    }
  }, [status, selected, preferredFilePath]);

  const loadDiff = useCallback(async () => {
    if (!rootPath || !selected) {
      diffAbortRef.current?.abort();
      setDiff(null);
      return;
    }
    diffAbortRef.current?.abort();
    const ctrl = new AbortController();
    diffAbortRef.current = ctrl;
    setDiffLoading(true);
    setDiffError(null);
    try {
      const res = await fetchGitDiff(
        {
          root: rootPath,
          scope: selected.scope,
          path: selected.path,
          contextLines,
        },
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) {
        setDiff(res);
      }
    } catch (err) {
      if (!ctrl.signal.aborted && !isAbortError(err)) {
        setDiffError(err instanceof Error ? err.message : String(err));
        setDiff(null);
      }
    } finally {
      if (diffAbortRef.current === ctrl) {
        setDiffLoading(false);
      }
    }
  }, [rootPath, selected, contextLines]);

  useEffect(() => {
    void loadDiff();
    return () => diffAbortRef.current?.abort();
  }, [loadDiff]);

  const handleStage = async (paths: string[], all = false) => {
    try {
      await stageGitFiles(rootPath, paths, all);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleUnstage = async (paths: string[], all = false) => {
    try {
      await unstageGitFiles(rootPath, paths, all);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDiscard = async (path: string, isUntracked: boolean) => {
    setConfirmDiscardKey(null);
    try {
      await discardGitFiles(rootPath, [path], isUntracked);
      onNotify(
        isUntracked
          ? t('gitStudio.commit.deletedToast', { path })
          : t('gitStudio.commit.discardedToast', { path }),
      );
      await onRefresh();
      await loadDiff();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm) return;
    const { action, scope, item } = pendingConfirm;
    setConfirmBusy(true);
    try {
      if (action === 'delete') {
        if (scope === 'staged') {
          await unstageGitFiles(rootPath, [item.path]);
        }
        await discardGitFiles(rootPath, [item.path], true);
        onNotify(t('gitStudio.commit.deletedToast', { path: item.path }));
      } else {
        if (scope === 'staged') {
          await unstageGitFiles(rootPath, [item.path]);
          await discardGitFiles(rootPath, [item.path], false);
        } else {
          await discardGitFiles(rootPath, [item.path], scope === 'untracked');
        }
        onNotify(t('gitStudio.commit.discardedToast', { path: item.path }));
      }
      setPendingConfirm(null);
      await onRefresh();
      await loadDiff();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleAddToGitignore = async (relPath: string) => {
    try {
      let existing = '';
      try {
        const res = await fetchCodeFile(rootPath, '.gitignore');
        existing = res.content;
      } catch {
        existing = '';
      }
      const { content, added, entry } = appendGitignoreEntry(existing, relPath);
      if (!added) {
        onNotify(t('gitStudio.commit.alreadyInGitignoreToast', { path: entry }));
        return;
      }
      await saveCodeFile(rootPath, '.gitignore', content);
      onNotify(t('gitStudio.commit.addedToGitignoreToast', { path: entry }));
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const rowContextMenuItems = useMemo<UiContextMenuItem[]>(() => {
    if (!rowContextMenu) return [];
    const { key, scope, item } = rowContextMenu;
    const isDeleted = item.kind === 'deleted';
    const isUntracked = key === 'untracked';
    const absPath = joinWorkspacePath(rootPath, item.path);
    const items: UiContextMenuItem[] = [];

    if (onOpenInReader && key !== 'conflicted' && !isDeleted) {
      items.push({
        id: 'open-reader',
        label: t('gitStudio.action.openInReader'),
        icon: <Code2 className="h-3.5 w-3.5" />,
        onSelect: () => onOpenInReader(item.path),
      });
    }

    if (key === 'staged') {
      items.push({
        id: 'unstage',
        label: t('gitStudio.commit.unstage'),
        icon: <Minus className="h-3.5 w-3.5" />,
        onSelect: () => void handleUnstage([item.path]),
      });
    } else {
      items.push({
        id: 'stage',
        label: t('gitStudio.commit.stage'),
        icon: <Plus className="h-3.5 w-3.5" />,
        onSelect: () => void handleStage([item.path]),
      });
    }

    const canDiscard = key === 'unstaged' || (key === 'staged' && item.kind !== 'added');
    const canDelete = !isDeleted;
    const canGitignore = isUntracked && item.path !== '.gitignore';

    if (canDiscard || canDelete || canGitignore) {
      items.push({ kind: 'divider', id: 'div-mutate' });
    }

    if (canDiscard) {
      items.push({
        id: 'discard',
        testId: 'commit-row-ctx-discard',
        label: t('gitStudio.commit.ctxDiscard'),
        icon: <RotateCcw className="h-3.5 w-3.5" />,
        onSelect: () => setPendingConfirm({ action: 'discard', key, scope, item }),
      });
    }

    if (canDelete) {
      items.push({
        id: 'delete',
        testId: 'commit-row-ctx-delete',
        label: t('gitStudio.commit.ctxDeleteFile'),
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => setPendingConfirm({ action: 'delete', key, scope, item }),
      });
    }

    if (canGitignore) {
      items.push({
        id: 'gitignore',
        testId: 'commit-row-ctx-gitignore',
        label: t('gitStudio.commit.ctxAddToGitignore'),
        icon: <EyeOff className="h-3.5 w-3.5" />,
        onSelect: () => void handleAddToGitignore(item.path),
      });
    }

    items.push({ kind: 'divider', id: 'div-path' });
    items.push({
      id: 'copy-rel',
      label: t('gitStudio.ctx.copyRelPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(item.path);
        onNotify(t('gitStudio.reader.copiedPath'));
      },
    });
    items.push({
      id: 'copy-abs',
      label: t('gitStudio.ctx.copyAbsPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(absPath);
        onNotify(t('gitStudio.ctx.copiedAbsPath'));
      },
    });
    if (isTauriDesktop() && !isDeleted) {
      items.push({
        id: 'reveal',
        label: t('gitStudio.ctx.revealInFinder'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          void revealPathInFileManager(absPath);
        },
      });
    }

    return items;
  }, [rowContextMenu, rootPath, onOpenInReader, t, onNotify]);

  const handleHunkAction = async (
    file: FileDiff,
    hunk: DiffHunk,
    action: 'stage' | 'unstage' | 'discard',
  ) => {
    if (!file.fileHeader) return;
    const key = `${file.path}:${hunk.index}`;
    setBusyHunkKey(key);
    try {
      await applyGitHunk({
        root: rootPath,
        path: file.path,
        action,
        fileHeader: file.fileHeader,
        rawPatch: hunk.rawPatch,
      });
      await onRefresh();
      await loadDiff();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyHunkKey(null);
    }
  };

  const handleCommit = async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      onNotify(t('gitStudio.commit.emptyMsgError'), true);
      return;
    }
    const stagedCount = status?.staged.length ?? 0;
    const shouldStageAll = !amend && stagedCount === 0 && !allGroupsEmpty;
    setSubmitting(true);
    try {
      const res = await commitGitChanges({
        root: rootPath,
        message: trimmed,
        amend,
        stageAll: shouldStageAll,
      });
      setMessage('');
      setAmend(false);
      onNotify(
        res.oid
          ? t('gitStudio.commit.committedToast', { oid: res.oid })
          : t('gitStudio.commit.committedPlain'),
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAutoDraft = () => {
    const draft = suggestCommitMessage(status);
    if (!draft) {
      onNotify(t('gitStudio.commit.cleanWorkingTree'), true);
      return;
    }
    setMessage(draft);
    onNotify(t('gitStudio.commit.draftGenerated'));
  };

  const handleAiReview = () => {
    if (!onSendToChat || !diff || diff.files.length === 0) return;
    const f = diff.files[0];
    const patchSnippet = f.hunks
      .map((h) => h.rawPatch)
      .join('\n')
      .slice(0, 6_000);
    const prompt = isZh
      ? `请以严谨的代码审查视角检查以下 Git 改动（\`${f.path}\`，+${f.additions} / -${f.deletions}），指出潜在 Bug、边界条件或可优化点：\n\n\`\`\`diff\n${patchSnippet}\n\`\`\``
      : `Please perform a strict code review on this Git diff for \`${f.path}\` (+${f.additions} / -${f.deletions}), highlighting bugs, edge cases, or improvements:\n\n\`\`\`diff\n${patchSnippet}\n\`\`\``;
    onSendToChat(prompt);
  };

  const flatRows = useMemo<CommitFlatRow[]>(() => {
    if (!status) return [];
    const groups: Array<{
      key: CommitGroupKey;
      title: string;
      rawItems: StatusFileEntry[];
      scope: SelectedScope;
    }> = [
      { key: 'conflicted', title: t('gitStudio.commit.groupConflicted'), rawItems: status.conflicted, scope: 'unstaged' },
      { key: 'staged', title: t('gitStudio.commit.groupStaged'), rawItems: status.staged, scope: 'staged' },
      { key: 'unstaged', title: t('gitStudio.commit.groupUnstaged'), rawItems: status.unstaged, scope: 'unstaged' },
      { key: 'untracked', title: t('gitStudio.commit.groupUntracked'), rawItems: status.untracked, scope: 'untracked' },
    ];
    const out: CommitFlatRow[] = [];
    for (const g of groups) {
      const items = filterEntry(g.rawItems);
      if (items.length === 0) continue;
      const isOpen = openGroups[g.key];
      out.push({ kind: 'group', key: g.key, title: g.title, count: items.length, isOpen });
      if (isOpen) {
        for (const item of items) {
          out.push({ kind: 'file', key: g.key, scope: g.scope, item });
        }
      }
    }
    return out;
  }, [status, filterEntry, openGroups, t]);

  const listVirtual = useVirtualRows(flatRows.length, CHANGE_ROW_HEIGHT, 20);
  const visibleRows = useMemo(
    () => flatRows.slice(listVirtual.startIndex, listVirtual.endIndex),
    [flatRows, listVirtual.startIndex, listVirtual.endIndex],
  );

  const renderFlatRow = (row: CommitFlatRow) => {
    if (row.kind === 'group') {
      return (
        <div
          key={`group:${row.key}`}
          className="flex items-center justify-between gap-1 border-b px-2.5 text-[11px] font-semibold"
          style={{
            height: `${CHANGE_ROW_HEIGHT}px`,
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <button
            type="button"
            onClick={() => setOpenGroups((prev) => ({ ...prev, [row.key]: !prev[row.key] }))}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1"
          >
            {row.isOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{row.title}</span>
            <span
              className="rounded-full px-1.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
            >
              {row.count}
            </span>
          </button>
        </div>
      );
    }

    const { item, key, scope } = row;
    const badge = changeKindShort(item.kind);
    const color = statusBadgeColor(badge);
    const isSelected = selected?.path === item.path && selected.scope === scope;
    const discardKey = `${key}:${item.path}`;
    const slashIdx = item.path.lastIndexOf('/');
    const fileName = slashIdx >= 0 ? item.path.slice(slashIdx + 1) : item.path;
    const dirPart = slashIdx >= 0 ? item.path.slice(0, slashIdx) : '';
    return (
      <div
        key={discardKey}
        data-testid="commit-file-row"
        data-file-path={item.path}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSelected({ path: item.path, scope });
          setRowContextMenu({ x: e.clientX, y: e.clientY, key, scope, item });
        }}
        className="group flex select-none items-center gap-1.5 px-2.5 text-xs transition-colors"
        style={{
          height: `${CHANGE_ROW_HEIGHT}px`,
          backgroundColor: isSelected ? 'var(--mo-bg-elevated)' : 'transparent',
        }}
      >
        <span
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold"
          style={{ color, backgroundColor: `${color}1f` }}
        >
          {badge}
        </span>
        <button
          type="button"
          onClick={() => setSelected({ path: item.path, scope })}
          className="min-w-0 flex-1 cursor-pointer text-left leading-tight"
          title={item.oldPath ? `${item.oldPath} → ${item.path}` : item.path}
        >
          <div className="truncate text-[11.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
            {fileName}
          </div>
          {dirPart && (
            <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {dirPart}
            </div>
          )}
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
          {onOpenInReader && key !== 'conflicted' && (
            <button
              type="button"
              onClick={() => onOpenInReader(item.path)}
              className="mo-hover hidden h-5 w-5 cursor-pointer items-center justify-center rounded group-hover:inline-flex"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('gitStudio.action.openInReader')}
            >
              <Code2 className="h-3 w-3" />
            </button>
          )}
          {key === 'staged' ? (
            <button
              type="button"
              onClick={() => void handleUnstage([item.path])}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('gitStudio.commit.unstage')}
            >
              <Minus className="h-3 w-3" />
            </button>
          ) : (
            <>
              {confirmDiscardKey === discardKey ? (
                <button
                  type="button"
                  onClick={() => void handleDiscard(item.path, key === 'untracked')}
                  className="inline-flex h-5 cursor-pointer items-center gap-0.5 rounded bg-red-500/15 px-1.5 text-[10px] font-medium text-red-600 dark:text-red-400"
                >
                  <Check className="h-2.5 w-2.5" />
                  <span>{t('gitStudio.commit.confirm')}</span>
                </button>
              ) : (
                key !== 'conflicted' && (
                  <button
                    type="button"
                    onClick={() => setConfirmDiscardKey(discardKey)}
                    className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded hover:text-red-500"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={key === 'untracked' ? t('gitStudio.commit.ctxDeleteFile') : t('gitStudio.commit.discard')}
                  >
                    {key === 'untracked' ? <Trash2 className="h-3 w-3" /> : <RotateCcw className="h-3 w-3" />}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => void handleStage([item.path])}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('gitStudio.commit.stage')}
              >
                <Plus className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const stagedCount = status?.staged.length ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden" data-testid="git-commit-panel">
      {/* Left: IDEA-style Changelist + Commit Box */}
      <div
        className="flex shrink-0 flex-col"
        style={{
          width: `${leftWidth}px`,
          backgroundColor: 'var(--mo-bg-surface)',
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-1 border-b px-3 py-2 text-[11px] font-semibold"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
        >
          <span className="truncate">{t('gitStudio.commit.changesTitle', { count: status?.totalChanges ?? 0 })}</span>
          <div className="flex shrink-0 items-center gap-1">
            {status?.isGitRepo && (
              <GitStashPopover
                rootPath={rootPath}
                hasChanges={!allGroupsEmpty}
                onChanged={onRefresh}
                onNotify={onNotify}
              />
            )}
            {stagedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleUnstage([], true)}
                className="mo-hover cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('gitStudio.commit.unstageAll')}
              </button>
            )}
            {(status?.unstaged.length ?? 0) + (status?.untracked.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => void handleStage([], true)}
                className="mo-hover cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400"
              >
                {t('gitStudio.commit.stageAll')}
              </button>
            )}
          </div>
        </div>

        {/* Changelist Filter */}
        {!allGroupsEmpty && (
          <div className="shrink-0 border-b px-2 py-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2 h-3 w-3" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder={t('gitStudio.commit.filterPlaceholder')}
                className="h-6 w-full rounded-md border bg-transparent pl-6 pr-6 text-[11px] outline-none"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              />
              {fileFilter && (
                <button
                  type="button"
                  onClick={() => setFileFilter('')}
                  className="absolute right-1.5 cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          ref={listVirtual.containerRef}
          onScroll={listVirtual.onScroll}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {loadingStatus && !status ? (
            <UiProcessLoader
              variant="panel"
              compactCard
              scene="repo"
              title={t('gitStudio.loading.repoStatusTitle')}
              steps={[
                t('gitStudio.loading.stepScanTree'),
                t('gitStudio.loading.stepAggregateStatus'),
                t('gitStudio.loading.stepRenderVirtual'),
              ]}
            />
          ) : allGroupsEmpty ? (
            <div className="px-4 py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('gitStudio.commit.cleanWorkingTree')}
            </div>
          ) : (
            <div className="relative" style={{ height: `${listVirtual.totalHeight}px` }}>
              <div className="absolute inset-x-0 top-0" style={gpuTransformStyle(listVirtual.offsetY)}>
                {visibleRows.map(renderFlatRow)}
              </div>
            </div>
          )}
        </div>

        {/* Commit Composer */}
        <div
          className="shrink-0 space-y-2 border-t p-3"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="commit-auto-draft-btn"
                disabled={allGroupsEmpty}
                onClick={handleAutoDraft}
                className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium disabled:opacity-40"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title={t('gitStudio.commit.autoDraftTooltip')}
              >
                <Sparkles className="h-3 w-3 text-emerald-500" />
                <span>{t('gitStudio.commit.autoDraft')}</span>
              </button>
              {onSendToChat && diff && diff.files.length > 0 && diff.files[0].hunks.length > 0 && (
                <button
                  type="button"
                  data-testid="commit-ai-review-btn"
                  onClick={handleAiReview}
                  className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title={t('gitStudio.commit.aiReviewTooltip')}
                >
                  <MessageSquareCode className="h-3 w-3" />
                  <span>{t('gitStudio.commit.aiReview')}</span>
                </button>
              )}
            </div>
            <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {message.length > 0 ? message.length : ''}
            </span>
          </div>

          <textarea
            data-testid="commit-message-input"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleCommit();
              }
            }}
            placeholder={t('gitStudio.commit.messagePlaceholder')}
            rows={3}
            className="w-full resize-none rounded-lg border bg-transparent px-2.5 py-2 text-xs outline-none focus:ring-1"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <label
              className="flex cursor-pointer items-center gap-1.5 text-[11px]"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => setAmend(e.target.checked)}
                className="h-3.5 w-3.5 rounded"
              />
              <span>{t('gitStudio.commit.amend')}</span>
            </label>
            <button
              type="button"
              disabled={submitting || !message.trim() || (!amend && allGroupsEmpty)}
              onClick={() => void handleCommit()}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              <span>
                {submitting
                  ? t('gitStudio.commit.committing')
                  : stagedCount > 0
                    ? t('gitStudio.commit.commitStagedBtn', { count: stagedCount })
                    : t('gitStudio.commit.commitAllBtn')}
              </span>
            </button>
          </div>
        </div>
      </div>

      <SplitResizer
        direction="vertical"
        size={leftWidth}
        min={230}
        max={520}
        defaultSize={320}
        storageKey={LEFT_WIDTH_KEY}
        onChange={setLeftWidth}
      />

      {/* Right: Dual Diff Viewer */}
      <div className="min-w-0 flex-1 overflow-hidden">
        <GitDiffViewer
          diff={diff}
          loading={diffLoading}
          error={diffError}
          contextLines={contextLines}
          onContextLinesChange={setContextLines}
          hunkActionKind={
            selected?.scope === 'staged'
              ? 'unstage'
              : selected?.scope === 'unstaged'
                ? 'stage'
                : 'none'
          }
          onHunkAction={(file, hunk, action) => void handleHunkAction(file, hunk, action)}
          busyHunkKey={busyHunkKey}
          onOpenInReader={onOpenInReader}
          emptyLabel={t('gitStudio.commit.selectFileHint')}
        />
      </div>

      <UiContextMenu
        open={Boolean(rowContextMenu)}
        position={rowContextMenu ? { x: rowContextMenu.x, y: rowContextMenu.y } : null}
        items={rowContextMenuItems}
        onClose={() => setRowContextMenu(null)}
        testId="commit-row-context-menu"
      />

      <UiModal
        open={Boolean(pendingConfirm)}
        onClose={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        title={
          pendingConfirm?.action === 'delete'
            ? t('gitStudio.commit.confirmDeleteTitle')
            : t('gitStudio.commit.confirmDiscardTitle')
        }
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={confirmBusy}
              onClick={() => setPendingConfirm(null)}
              className="mo-hover h-8 cursor-pointer rounded-lg border px-3 text-xs font-medium disabled:opacity-50"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={confirmBusy}
              data-testid="commit-confirm-action-btn"
              onClick={() => void handleConfirmAction()}
              className="h-8 cursor-pointer rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {pendingConfirm?.action === 'delete'
                ? t('gitStudio.commit.ctxDeleteFile')
                : t('gitStudio.commit.ctxDiscard')}
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
          {pendingConfirm?.action === 'delete'
            ? t('gitStudio.commit.confirmDeleteDesc')
            : t('gitStudio.commit.confirmDiscardDesc')}
        </p>
        {pendingConfirm && (
          <div
            className="mt-3 break-all rounded-lg border px-3 py-2 font-mono text-[11.5px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {pendingConfirm.item.path}
          </div>
        )}
      </UiModal>
    </div>
  );
}
