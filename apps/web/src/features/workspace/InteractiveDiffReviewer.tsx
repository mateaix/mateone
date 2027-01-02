import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Edit3,
  FilePlus2,
  GitCommitHorizontal,
  Rows2,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  formatCommitDraftPrompt,
  formatDiffReviewFeedback,
  parseUnifiedGitDiff,
  readDiffComments,
  readReviewedFiles,
  writeDiffComments,
  writeReviewedFiles,
  type DiffFileStatus,
  type DiffReviewComment,
  type ParsedDiffFile,
  type ParsedDiffLine,
} from './diffReviewModel';
import { getDiffFileBadgeTokens, getDiffLineTone } from './diffTheme';
import { buildSplitDiffRows } from './diffViewHelpers';

const DIFF_VIEW_MODE_STORAGE_KEY = 'mateone.diffReview.viewMode.v1';
const INITIAL_VISIBLE_LINES = 180;
const EXPAND_STEP_LINES = 300;

function readDiffViewMode(): 'unified' | 'split' {
  try {
    return localStorage.getItem(DIFF_VIEW_MODE_STORAGE_KEY) === 'split' ? 'split' : 'unified';
  } catch {
    return 'unified';
  }
}

export interface InteractiveDiffReviewerProps {
  diffText: string;
  workspaceRoot: string;
  branch: string;
  scope: 'unstaged' | 'staged';
  isZh?: boolean;
  streaming: boolean;
  emptyLabel: string;
  onSendFeedback?: (prompt: string, autoSend: boolean) => void;
}

interface ActiveLineDraft {
  filePath: string;
  side: 'modified' | 'original';
  startLine: number;
  lineNumber: number;
  hunkIndex: number;
  lineIndex: number;
  codeExcerpt: string;
  body: string;
}

function statusShortTag(status: DiffFileStatus): string {
  switch (status) {
    case 'added':
      return 'A';
    case 'deleted':
      return 'D';
    case 'renamed':
      return 'R';
    default:
      return 'M';
  }
}

function locationTag(
  comment: Pick<DiffReviewComment, 'lineNumber' | 'startLine'>,
  fileLabel: string,
): string {
  if (comment.lineNumber === 0) return fileLabel;
  if (comment.startLine !== undefined && comment.startLine !== comment.lineNumber) {
    return `L${Math.min(comment.startLine, comment.lineNumber)}-L${Math.max(comment.startLine, comment.lineNumber)}`;
  }
  return `L${comment.lineNumber}`;
}

export function InteractiveDiffReviewer({
  diffText,
  workspaceRoot,
  branch,
  scope,
  streaming,
  emptyLabel,
  onSendFeedback,
}: InteractiveDiffReviewerProps) {
  const { t, locale } = useI18n();
  const files = useMemo(() => parseUnifiedGitDiff(diffText), [diffText]);
  const [comments, setComments] = useState<DiffReviewComment[]>(() =>
    readDiffComments(workspaceRoot),
  );
  const [reviewedMap, setReviewedMap] = useState<Record<string, boolean>>(() =>
    readReviewedFiles(workspaceRoot),
  );
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [expandedLineLimits, setExpandedLineLimits] = useState<Record<string, number>>({});
  const [viewMode, setViewMode] = useState<'unified' | 'split'>(() => readDiffViewMode());
  const [fileQuery, setFileQuery] = useState('');
  const [activeDraft, setActiveDraft] = useState<ActiveLineDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const [compactComments, setCompactComments] = useState(false);
  const [expandedCommentIds, setExpandedCommentIds] = useState<Record<string, boolean>>({});
  const [commentsIndexOpen, setCommentsIndexOpen] = useState(false);

  useEffect(() => {
    setExpandedLineLimits({});
  }, [diffText]);

  const splitRowsByFile = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildSplitDiffRows>[]>();
    if (viewMode !== 'split') return map;
    for (const f of files) {
      map.set(
        f.filePath,
        f.hunks.map((h) => buildSplitDiffRows(h.lines)),
      );
    }
    return map;
  }, [files, viewMode]);

  const updateViewMode = (mode: 'unified' | 'split') => {
    setViewMode(mode);
    try {
      localStorage.setItem(DIFF_VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const visibleFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.filePath.toLowerCase().includes(q));
  }, [files, fileQuery]);

  const isFileCollapsedByDefault = (filePath: string, fileIndex: number) =>
    Boolean(reviewedMap[filePath]) || (files.length > 8 && fileIndex > 2);

  const allCollapsed =
    visibleFiles.length > 0 &&
    visibleFiles.every((f, idx) => collapsedMap[f.filePath] ?? isFileCollapsedByDefault(f.filePath, idx));

  const handleToggleAllFiles = () => {
    const nextCollapsed = !allCollapsed;
    setCollapsedMap((prev) => {
      const next = { ...prev };
      for (const f of visibleFiles) next[f.filePath] = nextCollapsed;
      return next;
    });
  };

  useEffect(() => {
    setComments(readDiffComments(workspaceRoot));
    setReviewedMap(readReviewedFiles(workspaceRoot));
    setActiveDraft(null);
    setEditingId(null);
  }, [workspaceRoot]);

  const updateComments = (updater: (prev: DiffReviewComment[]) => DiffReviewComment[]) => {
    setComments((prev) => {
      const next = updater(prev);
      writeDiffComments(workspaceRoot, next);
      return next;
    });
  };

  const toggleReviewed = (filePath: string) => {
    setReviewedMap((prev) => {
      const nextVal = !prev[filePath];
      const next = { ...prev, [filePath]: nextVal };
      writeReviewedFiles(workspaceRoot, next);
      setCollapsedMap((cPrev) => ({ ...cPrev, [filePath]: nextVal }));
      return next;
    });
  };

  const scopeComments = useMemo(
    () => comments.filter((c) => c.scope === scope),
    [comments, scope],
  );
  const pendingComments = useMemo(
    () => scopeComments.filter((c) => !c.sentAt),
    [scopeComments],
  );
  const sentComments = useMemo(
    () => scopeComments.filter((c) => Boolean(c.sentAt)),
    [scopeComments],
  );

  const stats = useMemo(() => {
    let additions = 0;
    let deletions = 0;
    let reviewed = 0;
    for (const f of files) {
      additions += f.additions;
      deletions += f.deletions;
      if (reviewedMap[f.filePath]) reviewed += 1;
    }
    return { additions, deletions, reviewed };
  }, [files, reviewedMap]);

  const handleOpenLineDraft = (
    file: ParsedDiffFile,
    hunkIndex: number,
    lineIndex: number,
    line: ParsedDiffLine,
    shiftKey: boolean,
  ) => {
    if (line.kind === 'meta') return;
    const isDeleted = line.kind === 'del';
    const side: 'modified' | 'original' = isDeleted ? 'original' : 'modified';
    const anchorLine = isDeleted ? (line.oldLine ?? 0) : (line.newLine ?? line.oldLine ?? 0);
    if (!anchorLine) return;

    if (
      shiftKey &&
      activeDraft &&
      activeDraft.filePath === file.filePath &&
      activeDraft.side === side
    ) {
      const lo = Math.min(activeDraft.startLine, anchorLine);
      const hi = Math.max(activeDraft.startLine, anchorLine);
      setActiveDraft({
        ...activeDraft,
        startLine: lo,
        lineNumber: hi,
        hunkIndex,
        lineIndex,
        codeExcerpt: `${activeDraft.codeExcerpt}\n${line.text}`.trim(),
      });
      return;
    }

    setActiveDraft({
      filePath: file.filePath,
      side,
      startLine: anchorLine,
      lineNumber: anchorLine,
      hunkIndex,
      lineIndex,
      codeExcerpt: line.text.trim(),
      body: '',
    });
  };

  const handleOpenFileDraft = (filePath: string) => {
    setCollapsedMap((prev) => ({ ...prev, [filePath]: false }));
    setActiveDraft({
      filePath,
      side: 'modified',
      startLine: 0,
      lineNumber: 0,
      hunkIndex: -1,
      lineIndex: -1,
      codeExcerpt: '',
      body: '',
    });
  };

  const handleSaveDraft = () => {
    if (!activeDraft || !activeDraft.body.trim()) return;
    const created: DiffReviewComment = {
      id: `drc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceRoot,
      filePath: activeDraft.filePath,
      scope,
      startLine: activeDraft.startLine,
      lineNumber: activeDraft.lineNumber,
      side: activeDraft.side,
      codeExcerpt: activeDraft.codeExcerpt || undefined,
      body: activeDraft.body.trim(),
      createdAt: Date.now(),
    };
    updateComments((prev) => [...prev, created]);
    setActiveDraft(null);
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editingBody.trim();
    if (!trimmed) return;
    updateComments((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, body: trimmed, updatedAt: Date.now(), sentAt: undefined } : c,
      ),
    );
    setEditingId(null);
    setEditingBody('');
  };

  const handleDeleteComment = (id: string) => {
    updateComments((prev) => prev.filter((c) => c.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setEditingBody('');
    }
  };

  const handleDispatchComments = (targets: DiffReviewComment[], autoSend: boolean) => {
    if (targets.length === 0 || !onSendFeedback) return;
    const prompt = formatDiffReviewFeedback(targets, locale);
    onSendFeedback(prompt, autoSend);
    const ids = new Set(targets.map((c) => c.id));
    const now = Date.now();
    updateComments((prev) =>
      prev.map((c) => (ids.has(c.id) ? { ...c, sentAt: now } : c)),
    );
  };

  const handleClearSent = () => {
    updateComments((prev) => prev.filter((c) => !(c.scope === scope && c.sentAt)));
  };

  const renderCommentCard = (c: DiffReviewComment) => {
    const isEditing = editingId === c.id;
    const isExpanded = !compactComments || Boolean(expandedCommentIds[c.id]) || isEditing;
    if (!isExpanded) {
      return (
        <div
          key={c.id}
          data-testid={`diff-comment-card-${c.id}`}
          data-compact="true"
          className="my-1 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: c.sentAt ? 'var(--mo-border-default)' : 'var(--mo-composer-border-focus)',
          }}
        >
          <span
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {locationTag(c, t('diff.locationFile'))}
          </span>
          <button
            type="button"
            onClick={() => setExpandedCommentIds((prev) => ({ ...prev, [c.id]: true }))}
            className="min-w-0 flex-1 cursor-pointer truncate text-left"
            style={{ color: c.sentAt ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)' }}
            title={c.body}
          >
            {c.body}
          </button>
          <span
            data-testid={`diff-comment-status-${c.id}`}
            className="shrink-0 rounded px-1 py-0.5 text-[9.5px]"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: c.sentAt ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)',
            }}
          >
            {c.sentAt ? t('diff.statusSent') : t('diff.statusPending')}
          </span>
          <button
            type="button"
            onClick={() => setExpandedCommentIds((prev) => ({ ...prev, [c.id]: true }))}
            className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label={t('diff.expandCommentsBtn')}
          >
            <ChevronRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => handleDeleteComment(c.id)}
            title={t('diff.deleteNoteTitle')}
            className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <Trash2 className="h-2.5 w-2.5" />
          </button>
        </div>
      );
    }
    return (
      <div
        key={c.id}
        data-testid={`diff-comment-card-${c.id}`}
        data-compact="false"
        className="my-1.5 rounded-lg border px-2.5 py-2 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: c.sentAt ? 'var(--mo-border-default)' : 'var(--mo-composer-border-focus)',
        }}
      >
        <div className="mb-1 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {locationTag(c, t('diff.locationFile'))}
            </span>
            <span
              data-testid={`diff-comment-status-${c.id}`}
              className="rounded px-1.5 py-0.5 text-[10px]"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: c.sentAt ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)',
              }}
            >
              {c.sentAt ? t('diff.statusSent') : t('diff.statusPending')}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {compactComments && !isEditing && (
              <button
                type="button"
                onClick={() => setExpandedCommentIds((prev) => ({ ...prev, [c.id]: false }))}
                title={t('diff.compactCommentsBtn')}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            )}
            {onSendFeedback && (
              <button
                type="button"
                disabled={streaming}
                onClick={() => handleDispatchComments([c], true)}
                title={t('diff.sendNoteTitle')}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded disabled:opacity-40"
                style={{ color: 'var(--mo-fg-secondary)' }}
              >
                <Send className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingId(c.id);
                setEditingBody(c.body);
              }}
              title={t('diff.editNoteTitle')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <Edit3 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => handleDeleteComment(c.id)}
              title={t('diff.deleteNoteTitle')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {isEditing ? (
          <div className="space-y-1.5">
            <textarea
              value={editingBody}
              onChange={(e) => setEditingBody(e.target.value)}
              rows={2}
              autoFocus
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveEdit(c.id);
                } else if (e.key === 'Escape') {
                  setEditingId(null);
                  setEditingBody('');
                }
              }}
              className="w-full rounded border px-2 py-1 text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-focus)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setEditingBody('');
                }}
                className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit(c.id)}
                className="cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words font-sans leading-relaxed" style={{ color: 'var(--mo-fg-primary)' }}>
            {c.body}
          </p>
        )}
      </div>
    );
  };

  const renderDraftBox = () => {
    if (!activeDraft) return null;
    const loc =
      activeDraft.lineNumber === 0
        ? t('diff.fileNoteLoc', { path: activeDraft.filePath })
        : activeDraft.startLine !== activeDraft.lineNumber
          ? `${activeDraft.filePath} · L${activeDraft.startLine}-L${activeDraft.lineNumber}`
          : `${activeDraft.filePath} · L${activeDraft.lineNumber}`;
    return (
      <div
        data-testid="diff-comment-draft-box"
        className="my-1.5 rounded-lg border p-2 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-focus)',
        }}
      >
        <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <span className="truncate font-mono">{loc}</span>
          <span>{t('diff.saveShortcut')}</span>
        </div>
        <textarea
          value={activeDraft.body}
          onChange={(e) => setActiveDraft((prev) => (prev ? { ...prev, body: e.target.value } : prev))}
          placeholder={t('diff.commentPlaceholder')}
          rows={2}
          autoFocus
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSaveDraft();
            } else if (e.key === 'Escape') {
              setActiveDraft(null);
            }
          }}
          className="w-full rounded border px-2 py-1 font-sans text-[11px] outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />
        <div className="mt-1.5 flex items-center justify-between gap-1.5">
          <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('diff.rangeHint')}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveDraft(null)}
              className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              data-testid="diff-comment-save-btn"
              disabled={!activeDraft.body.trim()}
              onClick={handleSaveDraft}
              className="cursor-pointer rounded px-2.5 py-0.5 text-[10px] font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {t('diff.addNoteBtn')}
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (files.length === 0) {
    return (
      <div
        className="flex min-h-0 flex-1 items-center justify-center rounded-lg border p-6 text-center text-xs"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* Review Progress & Commit Draft Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('diff.filesCount', { count: files.length })}
          </span>
          <span className="font-mono text-[10.5px]" style={{ color: 'var(--mo-diff-add-fg)' }}>
            +{stats.additions}
          </span>
          <span className="font-mono text-[10.5px]" style={{ color: 'var(--mo-diff-del-fg)' }}>
            -{stats.deletions}
          </span>
          <span className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('diff.reviewedCount', { reviewed: stats.reviewed, total: files.length })}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="inline-flex items-center rounded border p-0.5"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <button
              type="button"
              data-testid="diff-view-mode-unified"
              aria-pressed={viewMode === 'unified'}
              onClick={() => updateViewMode('unified')}
              title={t('diff.viewUnified')}
              className="inline-flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium"
              style={{
                backgroundColor: viewMode === 'unified' ? 'var(--mo-pill-bg)' : 'transparent',
                color: viewMode === 'unified' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              <Rows2 className="h-3 w-3" />
              <span>{t('diff.viewUnified')}</span>
            </button>
            <button
              type="button"
              data-testid="diff-view-mode-split"
              aria-pressed={viewMode === 'split'}
              onClick={() => updateViewMode('split')}
              title={t('diff.viewSplit')}
              className="inline-flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium"
              style={{
                backgroundColor: viewMode === 'split' ? 'var(--mo-pill-bg)' : 'transparent',
                color: viewMode === 'split' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              <Columns2 className="h-3 w-3" />
              <span>{t('diff.viewSplit')}</span>
            </button>
          </div>
          {files.length >= 2 && (
            <button
              type="button"
              data-testid="diff-toggle-all-files"
              onClick={handleToggleAllFiles}
              title={t(allCollapsed ? 'diff.expandAll' : 'diff.collapseAll')}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {allCollapsed ? (
                <ChevronsUpDown className="h-3 w-3" />
              ) : (
                <ChevronsDownUp className="h-3 w-3" />
              )}
              <span>{t(allCollapsed ? 'diff.expandAll' : 'diff.collapseAll')}</span>
            </button>
          )}
          {onSendFeedback && (
            <button
              type="button"
              disabled={streaming}
              onClick={() => onSendFeedback(formatCommitDraftPrompt(files, branch, locale), false)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10.5px] font-medium disabled:opacity-45"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('diff.draftCommitTitle')}
            >
              <GitCommitHorizontal className="h-3 w-3" />
              <span>{t('diff.draftCommitBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {files.length >= 2 && (
        <div
          className="flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            type="text"
            data-testid="diff-file-filter-input"
            value={fileQuery}
            onChange={(e) => setFileQuery(e.target.value)}
            placeholder={t('diff.filterFilesPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
        </div>
      )}

      {/* Inline Review Queue Actions */}
      {scopeComments.length > 0 && (
        <div
          data-testid="diff-review-queue-bar"
          className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: pendingComments.length > 0 ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-elevated)',
          }}
        >
          <span style={{ color: 'var(--mo-fg-primary)' }}>
            {pendingComments.length > 0
              ? t('diff.pendingNotesCount', { count: pendingComments.length })
              : t('diff.sentNotesCount', { count: sentComments.length })}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="diff-comments-compact-toggle"
              onClick={() => {
                setCompactComments((v) => {
                  const next = !v;
                  if (next) setExpandedCommentIds({});
                  return next;
                });
              }}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10.5px]"
              style={{
                borderColor: compactComments ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span>{compactComments ? t('diff.expandCommentsBtn') : t('diff.compactCommentsBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="diff-comments-index-toggle"
              onClick={() => setCommentsIndexOpen((v) => !v)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10.5px]"
              style={{
                borderColor: commentsIndexOpen ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span>{t('diff.commentsIndexBtn', { count: scopeComments.length })}</span>
            </button>
            {pendingComments.length > 0 && onSendFeedback && (
              <>
                <button
                  type="button"
                  data-testid="diff-insert-composer-btn"
                  onClick={() => handleDispatchComments(pendingComments, false)}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10.5px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span>{t('diff.insertPromptBtn')}</span>
                </button>
                <button
                  type="button"
                  data-testid="diff-send-agent-btn"
                  onClick={() => handleDispatchComments(pendingComments, true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <Send className="h-3 w-3" />
                  <span>
                    {streaming
                      ? t('diff.queueCountBtn', { count: pendingComments.length })
                      : t('diff.sendCountBtn', { count: pendingComments.length })}
                  </span>
                </button>
              </>
            )}
            {sentComments.length > 0 && (
              <button
                type="button"
                onClick={handleClearSent}
                className="mo-hover inline-flex h-6 cursor-pointer items-center rounded border px-2 text-[10.5px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('diff.clearSentBtn')}
              </button>
            )}
          </div>
        </div>
      )}

      {scopeComments.length > 0 && commentsIndexOpen && (
        <div
          data-testid="diff-comments-summary-list"
          className="max-h-36 space-y-1 overflow-y-auto rounded-lg border p-1.5 text-[10.5px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          {scopeComments.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCollapsedMap((prev) => ({ ...prev, [c.filePath]: false }));
                setExpandedCommentIds((prev) => ({ ...prev, [c.id]: true }));
                window.setTimeout(() => {
                  const target = document.querySelector<HTMLElement>(
                    `[data-testid="diff-comment-card-${c.id}"]`,
                  );
                  target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 30);
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-left"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              <span
                className="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                {locationTag(c, t('diff.locationFile'))}
              </span>
              <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {c.filePath.split('/').pop()}
              </span>
              <span className="min-w-0 flex-1 truncate">{c.body}</span>
            </button>
          ))}
        </div>
      )}

      {/* Hint bar */}
      <div className="px-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
        {t('diff.hintBar')}
      </div>

      {/* File Cards */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {visibleFiles.length === 0 ? (
          <div className="py-6 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('diff.noMatchingFiles')}
          </div>
        ) : (
        visibleFiles.map((file, fileIdx) => {
          const isReviewed = Boolean(reviewedMap[file.filePath]);
          const isCollapsed = collapsedMap[file.filePath] ?? isFileCollapsedByDefault(file.filePath, fileIdx);
          const totalFileLines = file.hunks.reduce((sum, h) => sum + h.lines.length, 0);
          const lineLimit = expandedLineLimits[file.filePath] ?? INITIAL_VISIBLE_LINES;
          let renderedLineBudget = lineLimit;
          const fileComments = scopeComments.filter((c) => c.filePath === file.filePath);
          const fileLevelComments = fileComments.filter((c) => c.lineNumber === 0);
          const lineCommentMap = new Map<string, DiffReviewComment[]>();
          const orphanComments: DiffReviewComment[] = [];

          for (const c of fileComments) {
            if (c.lineNumber === 0) continue;
            let matchedKey: string | null = null;
            for (const h of file.hunks) {
              for (const l of h.lines) {
                const ln = c.side === 'original' ? l.oldLine : (l.newLine ?? l.oldLine);
                if (ln === c.lineNumber && ((c.side === 'original' && l.kind === 'del') || (c.side === 'modified' && l.kind !== 'del'))) {
                  matchedKey = `${c.side}:${c.lineNumber}`;
                  break;
                }
              }
              if (matchedKey) break;
            }
            if (matchedKey) {
              const arr = lineCommentMap.get(matchedKey) ?? [];
              arr.push(c);
              lineCommentMap.set(matchedKey, arr);
            } else {
              orphanComments.push(c);
            }
          }

          return (
            <div
              key={file.filePath}
              data-testid={`diff-file-card-${file.filePath}`}
              className="overflow-hidden rounded-lg border"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-diff-surface)',
              }}
            >
              {/* File Header */}
              <div
                className="flex items-center justify-between gap-1.5 border-b px-2 py-1.5 text-[11px]"
                style={{
                  borderColor: isCollapsed ? 'transparent' : 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-diff-header-bg)',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedMap((prev) => ({ ...prev, [file.filePath]: !isCollapsed }))
                  }
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  )}
                  {(() => {
                    const badge = getDiffFileBadgeTokens(file.status);
                    return (
                      <span
                        className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded font-mono text-[9.5px] font-bold"
                        style={{
                          backgroundColor: badge.backgroundColor,
                          color: badge.color,
                        }}
                      >
                        {statusShortTag(file.status)}
                      </span>
                    );
                  })()}
                  <span
                    className="min-w-0 truncate font-mono text-[11px] font-medium"
                    style={{ color: 'var(--mo-fg-primary)' }}
                    title={file.oldPath ? `${file.oldPath} -> ${file.filePath}` : file.filePath}
                  >
                    {file.filePath}
                  </span>
                  {fileComments.length > 0 && (
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {fileComments.length}
                    </span>
                  )}
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className="font-mono text-[10px] font-medium tabular-nums"
                    style={{ color: 'var(--mo-diff-add-fg)' }}
                  >
                    +{file.additions}
                  </span>
                  <span
                    className="font-mono text-[10px] font-medium tabular-nums"
                    style={{ color: 'var(--mo-diff-del-fg)' }}
                  >
                    -{file.deletions}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenFileDraft(file.filePath)}
                    title={t('diff.addFileNoteTitle')}
                    className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    <FilePlus2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    data-testid={`diff-reviewed-toggle-${file.filePath}`}
                    aria-pressed={isReviewed}
                    onClick={() => toggleReviewed(file.filePath)}
                    className="inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors"
                    style={{
                      borderColor: isReviewed ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                      backgroundColor: isReviewed ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: isReviewed ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                    }}
                  >
                    <Check className="h-2.5 w-2.5" />
                    <span>{t('diff.reviewedBtn')}</span>
                  </button>
                </div>
              </div>

              {/* File Body */}
              {!isCollapsed && (
                <div className="font-mono text-[11px] leading-[1.45]">
                  {(fileLevelComments.length > 0 || orphanComments.length > 0 || (activeDraft?.filePath === file.filePath && activeDraft.lineNumber === 0)) && (
                    <div className="border-b px-2 py-1" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {fileLevelComments.map(renderCommentCard)}
                      {orphanComments.map(renderCommentCard)}
                      {activeDraft?.filePath === file.filePath && activeDraft.lineNumber === 0 && renderDraftBox()}
                    </div>
                  )}

                  {file.isBinary ? (
                    <div className="px-3 py-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('diff.binaryFile')}
                    </div>
                  ) : file.hunks.length === 0 ? (
                    <div className="px-3 py-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('diff.modeRenameOnly')}
                    </div>
                  ) : (
                    <>
                    {file.hunks.map((hunk, hIdx) => {
                      if (renderedLineBudget <= 0) return null;
                      const isSplit = viewMode === 'split';
                      const precomputedSplitRows = isSplit
                        ? (splitRowsByFile.get(file.filePath)?.[hIdx] ?? [])
                        : [];
                      const hunkRowsToRender = isSplit
                        ? precomputedSplitRows.slice(0, renderedLineBudget)
                        : [];
                      const hunkLinesToRender = isSplit
                        ? []
                        : hunk.lines.slice(0, renderedLineBudget);
                      const consumed = isSplit
                        ? Math.min(hunk.lines.length, hunkRowsToRender.length * 2)
                        : hunkLinesToRender.length;
                      renderedLineBudget -= isSplit ? hunkRowsToRender.length : consumed;
                      return (
                      <div key={`${file.filePath}-h-${hIdx}`}>
                        <div
                          className="border-y px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-diff-hunk-bg)',
                            color: 'var(--mo-diff-hunk-fg)',
                          }}
                        >
                          {hunk.header}
                        </div>
                        {isSplit ? (
                          <div>
                            {hunkRowsToRender.map((row, rIdx) => {
                              const renderSplitCell = (
                                sideLine: ParsedDiffLine | null,
                                sideIdx: number | null,
                                cellSide: 'original' | 'modified',
                              ) => {
                                if (!sideLine || sideIdx === null) {
                                  return (
                                    <div
                                      className="min-h-[20px] px-1.5 py-0.5"
                                      style={{ backgroundColor: 'var(--mo-bg-surface)', opacity: 0.45 }}
                                    />
                                  );
                                }
                                const isAddCell = sideLine.kind === 'add';
                                const isDelCell = sideLine.kind === 'del';
                                const isMetaCell = sideLine.kind === 'meta';
                                const tone = getDiffLineTone(
                                  isAddCell ? 'added' : isDelCell ? 'removed' : isMetaCell ? 'meta' : 'context',
                                );
                                const lineNo = cellSide === 'original' ? sideLine.oldLine : sideLine.newLine;
                                return (
                                  <div
                                    role={isMetaCell ? undefined : 'button'}
                                    tabIndex={isMetaCell ? undefined : 0}
                                    onClick={(e) => {
                                      if (!isMetaCell) handleOpenLineDraft(file, hIdx, sideIdx, sideLine, e.shiftKey);
                                    }}
                                    onKeyDown={(e) => {
                                      if (!isMetaCell && (e.key === 'Enter' || e.key === ' ')) {
                                        e.preventDefault();
                                        handleOpenLineDraft(file, hIdx, sideIdx, sideLine, e.shiftKey);
                                      }
                                    }}
                                    className={`flex min-w-0 items-start gap-1 px-1 py-0.5 ${
                                      isMetaCell ? 'opacity-60' : 'cursor-pointer hover:brightness-95'
                                    }`}
                                    style={{ backgroundColor: tone.rowBg }}
                                  >
                                    <span
                                      className="w-6 shrink-0 select-none text-right text-[10px] tabular-nums opacity-70"
                                      style={{ color: isAddCell || isDelCell ? tone.accentFg : 'var(--mo-fg-muted)' }}
                                    >
                                      {lineNo ?? ''}
                                    </span>
                                    <span className="w-2.5 shrink-0 select-none text-center font-semibold" style={{ color: tone.accentFg }}>
                                      {tone.prefix}
                                    </span>
                                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-all" style={{ color: tone.textFg }}>
                                      {sideLine.text || ' '}
                                    </span>
                                  </div>
                                );
                              };
                              const leftAnchor = row.left?.oldLine ?? null;
                              const rightAnchor = row.right?.newLine ?? row.right?.oldLine ?? null;
                              const splitComments = [
                                ...(leftAnchor && row.left?.kind === 'del' ? lineCommentMap.get(`original:${leftAnchor}`) ?? [] : []),
                                ...(rightAnchor && row.right && row.right.kind !== 'del' && row.right.kind !== 'meta' ? lineCommentMap.get(`modified:${rightAnchor}`) ?? [] : []),
                              ];
                              const splitHasDraft = Boolean(
                                activeDraft &&
                                  activeDraft.filePath === file.filePath &&
                                  activeDraft.hunkIndex === hIdx &&
                                  (activeDraft.lineIndex === row.leftIndex || activeDraft.lineIndex === row.rightIndex),
                              );
                              return (
                                <div key={`sp-${hIdx}-${rIdx}`}>
                                  <div
                                    className="grid grid-cols-2 divide-x"
                                    style={{ borderColor: 'var(--mo-border-default)' }}
                                  >
                                    {renderSplitCell(row.left, row.leftIndex, 'original')}
                                    {renderSplitCell(row.right, row.rightIndex, 'modified')}
                                  </div>
                                  {splitComments.length > 0 && (
                                    <div className="px-2">{splitComments.map(renderCommentCard)}</div>
                                  )}
                                  {splitHasDraft && <div className="px-2">{renderDraftBox()}</div>}
                                </div>
                              );
                            })}
                          </div>
                        ) : hunkLinesToRender.map((line, lIdx) => {
                          const isAdd = line.kind === 'add';
                          const isDel = line.kind === 'del';
                          const isMeta = line.kind === 'meta';
                          const tone = getDiffLineTone(
                            isAdd ? 'added' : isDel ? 'removed' : isMeta ? 'meta' : 'context',
                          );
                          const side: 'modified' | 'original' = isDel ? 'original' : 'modified';
                          const anchorLine = isDel ? line.oldLine : (line.newLine ?? line.oldLine);
                          const isDraftAnchor =
                            activeDraft?.filePath === file.filePath &&
                            activeDraft.hunkIndex === hIdx &&
                            activeDraft.lineIndex === lIdx;
                          const inDraftRange =
                            Boolean(
                              activeDraft &&
                                activeDraft.filePath === file.filePath &&
                                activeDraft.side === side &&
                                anchorLine &&
                                anchorLine >= Math.min(activeDraft.startLine, activeDraft.lineNumber) &&
                                anchorLine <= Math.max(activeDraft.startLine, activeDraft.lineNumber),
                            );
                          const anchoredComments =
                            anchorLine && !isMeta
                              ? lineCommentMap.get(`${side}:${anchorLine}`) ?? []
                              : [];

                          return (
                            <div key={`${hIdx}-${lIdx}`}>
                              <div
                                role={isMeta ? undefined : 'button'}
                                tabIndex={isMeta ? undefined : 0}
                                data-testid={anchorLine ? `diff-line-${file.filePath}-${anchorLine}` : undefined}
                                onClick={(e) => {
                                  if (!isMeta) {
                                    handleOpenLineDraft(file, hIdx, lIdx, line, e.shiftKey);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (!isMeta && (e.key === 'Enter' || e.key === ' ')) {
                                    e.preventDefault();
                                    handleOpenLineDraft(file, hIdx, lIdx, line, e.shiftKey);
                                  }
                                }}
                                className={`group flex items-start gap-1.5 px-1.5 py-0.5 ${
                                  isMeta ? 'opacity-60' : 'cursor-pointer hover:brightness-95'
                                }`}
                                style={{
                                  backgroundColor: inDraftRange
                                    ? 'var(--mo-bg-elevated)'
                                    : tone.rowBg,
                                }}
                              >
                                <span
                                  className="w-7 shrink-0 select-none text-right text-[10px] tabular-nums opacity-70"
                                  style={{ color: isAdd || isDel ? tone.accentFg : 'var(--mo-fg-muted)' }}
                                >
                                  {line.oldLine ?? ''}
                                </span>
                                <span
                                  className="w-7 shrink-0 select-none text-right text-[10px] tabular-nums opacity-70"
                                  style={{ color: isAdd || isDel ? tone.accentFg : 'var(--mo-fg-muted)' }}
                                >
                                  {line.newLine ?? ''}
                                </span>
                                <span
                                  className="w-3 shrink-0 select-none text-center font-semibold"
                                  style={{ color: tone.accentFg }}
                                >
                                  {tone.prefix}
                                </span>
                                <span
                                  className="min-w-0 flex-1 whitespace-pre-wrap break-all"
                                  style={{ color: tone.textFg }}
                                >
                                  {line.text || ' '}
                                </span>
                                {!isMeta && anchorLine ? (
                                  <span
                                    aria-hidden="true"
                                    className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 select-none items-center justify-center rounded font-sans text-[11px] font-medium leading-none opacity-0 transition-opacity group-hover:opacity-80"
                                    style={{ color: 'var(--mo-fg-secondary)' }}
                                  >
                                    +
                                  </span>
                                ) : null}
                              </div>
                              {anchoredComments.length > 0 && (
                                <div className="px-2">
                                  {anchoredComments.map(renderCommentCard)}
                                </div>
                              )}
                              {isDraftAnchor && (
                                <div className="px-2">{renderDraftBox()}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      );
                    })}
                    {totalFileLines > lineLimit && (
                      <div
                        data-testid="diff-show-more-lines"
                        className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 font-sans text-[11px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-diff-header-bg)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        <span>
                          {locale.startsWith('zh')
                            ? `已显示 ${lineLimit} / ${totalFileLines} 行（剩余 ${totalFileLines - lineLimit} 行）`
                            : `Showing ${lineLimit} / ${totalFileLines} lines (${totalFileLines - lineLimit} remaining)`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLineLimits((prev) => ({
                                ...prev,
                                [file.filePath]: (prev[file.filePath] ?? INITIAL_VISIBLE_LINES) + EXPAND_STEP_LINES,
                              }))
                            }
                            className="mo-hover h-6 cursor-pointer rounded border px-2 text-[10.5px] font-medium"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-diff-surface)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          >
                            {locale.startsWith('zh') ? `显示更多 (+${EXPAND_STEP_LINES} 行)` : `Show more (+${EXPAND_STEP_LINES})`}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLineLimits((prev) => ({
                                ...prev,
                                [file.filePath]: totalFileLines,
                              }))
                            }
                            className="mo-hover h-6 cursor-pointer rounded border px-2 text-[10.5px] font-medium"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-diff-surface)',
                              color: 'var(--mo-fg-secondary)',
                            }}
                          >
                            {locale.startsWith('zh') ? '展开全部' : 'Show all'}
                          </button>
                        </div>
                      </div>
                    )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })
        )}
      </div>
    </div>
  );
}
