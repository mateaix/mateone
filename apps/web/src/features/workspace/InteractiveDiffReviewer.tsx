import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  FilePlus2,
  GitCommitHorizontal,
  MessageSquarePlus,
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

export interface InteractiveDiffReviewerProps {
  diffText: string;
  workspaceRoot: string;
  branch: string;
  scope: 'unstaged' | 'staged';
  isZh: boolean;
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

function locationTag(comment: Pick<DiffReviewComment, 'lineNumber' | 'startLine'>, isZh: boolean): string {
  if (comment.lineNumber === 0) return isZh ? '文件级' : 'File';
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
  isZh,
  streaming,
  emptyLabel,
  onSendFeedback,
}: InteractiveDiffReviewerProps) {
  const files = useMemo(() => parseUnifiedGitDiff(diffText), [diffText]);
  const [comments, setComments] = useState<DiffReviewComment[]>(() =>
    readDiffComments(workspaceRoot),
  );
  const [reviewedMap, setReviewedMap] = useState<Record<string, boolean>>(() =>
    readReviewedFiles(workspaceRoot),
  );
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [activeDraft, setActiveDraft] = useState<ActiveLineDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');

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
    const prompt = formatDiffReviewFeedback(targets, isZh);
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
    return (
      <div
        key={c.id}
        data-testid={`diff-comment-card-${c.id}`}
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
              {locationTag(c, isZh)}
            </span>
            <span
              data-testid={`diff-comment-status-${c.id}`}
              className="rounded px-1.5 py-0.5 text-[10px]"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: c.sentAt ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)',
              }}
            >
              {c.sentAt ? (isZh ? '已发送' : 'Sent') : isZh ? '待发送' : 'Pending'}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {onSendFeedback && (
              <button
                type="button"
                disabled={streaming}
                onClick={() => handleDispatchComments([c], true)}
                title={isZh ? '仅发送此条批注给智能体' : 'Send this note to agent'}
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
              title={isZh ? '编辑批注' : 'Edit note'}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <Edit3 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => handleDeleteComment(c.id)}
              title={isZh ? '删除批注' : 'Delete note'}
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
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit(c.id)}
                className="cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                {isZh ? '保存' : 'Save'}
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
        ? isZh ? `${activeDraft.filePath} (文件批注)` : `${activeDraft.filePath} (File note)`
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
          <span>{isZh ? 'Cmd/Ctrl+Enter 保存' : 'Cmd/Ctrl+Enter to save'}</span>
        </div>
        <textarea
          value={activeDraft.body}
          onChange={(e) => setActiveDraft((prev) => (prev ? { ...prev, body: e.target.value } : prev))}
          placeholder={isZh ? '写下对这一行的修改意见或审查问题…' : 'Leave a review note on this line…'}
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
            {isZh ? 'Shift+点击另一行可选区段' : 'Shift+click another line for range'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveDraft(null)}
              className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="diff-comment-save-btn"
              disabled={!activeDraft.body.trim()}
              onClick={handleSaveDraft}
              className="cursor-pointer rounded px-2.5 py-0.5 text-[10px] font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '添加批注' : 'Add Note'}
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
            {files.length} {isZh ? '个文件' : files.length === 1 ? 'file' : 'files'}
          </span>
          <span className="font-mono text-[10.5px]" style={{ color: '#16a34a' }}>
            +{stats.additions}
          </span>
          <span className="font-mono text-[10.5px]" style={{ color: '#dc2626' }}>
            -{stats.deletions}
          </span>
          <span className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {stats.reviewed}/{files.length} {isZh ? '已审阅' : 'reviewed'}
          </span>
        </div>
        {onSendFeedback && (
          <button
            type="button"
            disabled={streaming}
            onClick={() => onSendFeedback(formatCommitDraftPrompt(files, branch, isZh), false)}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10.5px] font-medium disabled:opacity-45"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={isZh ? '将变更摘要填入输入框以草拟 Commit 说明' : 'Draft commit message in composer'}
          >
            <GitCommitHorizontal className="h-3 w-3" />
            <span>{isZh ? '草拟提交说明' : 'Draft Commit'}</span>
          </button>
        )}
      </div>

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
              ? isZh
                ? `待发送批注 ${pendingComments.length} 条`
                : `${pendingComments.length} pending review note(s)`
              : isZh
                ? `已发送批注 ${sentComments.length} 条`
                : `${sentComments.length} sent note(s)`}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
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
                  <span>{isZh ? '填入输入框' : 'Insert Prompt'}</span>
                </button>
                <button
                  type="button"
                  data-testid="diff-send-agent-btn"
                  disabled={streaming}
                  onClick={() => handleDispatchComments(pendingComments, true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] font-medium disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <Send className="h-3 w-3" />
                  <span>{isZh ? `发送 (${pendingComments.length})` : `Send (${pendingComments.length})`}</span>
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
                {isZh ? '清空已发送' : 'Clear sent'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Hint bar */}
      <div className="px-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
        {isZh
          ? '点击任意代码行添加行级审阅批注（Shift+点击可选区段），完成后一键发回智能体修改。'
          : 'Click any diff line to annotate (Shift+click for range), then hand feedback back to your agent.'}
      </div>

      {/* File Cards */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {files.map((file) => {
          const isReviewed = Boolean(reviewedMap[file.filePath]);
          const isCollapsed = collapsedMap[file.filePath] ?? isReviewed;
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
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {/* File Header */}
              <div
                className="flex items-center justify-between gap-1.5 border-b px-2 py-1.5 text-[11px]"
                style={{
                  borderColor: isCollapsed ? 'transparent' : 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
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
                  <span
                    className="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {statusShortTag(file.status)}
                  </span>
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
                  <span className="font-mono text-[10px]" style={{ color: '#16a34a' }}>
                    +{file.additions}
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: '#dc2626' }}>
                    -{file.deletions}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenFileDraft(file.filePath)}
                    title={isZh ? '添加文件级批注' : 'Add file-level note'}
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
                    <span>{isZh ? '已阅' : 'Reviewed'}</span>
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
                      {isZh ? '二进制文件变更（无文本 Diff）' : 'Binary file changed'}
                    </div>
                  ) : file.hunks.length === 0 ? (
                    <div className="px-3 py-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {isZh ? '仅文件模式或重命名变更' : 'Mode or rename change only'}
                    </div>
                  ) : (
                    file.hunks.map((hunk, hIdx) => (
                      <div key={`${file.filePath}-h-${hIdx}`}>
                        <div
                          className="border-y px-2 py-0.5 text-[10px] opacity-80"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-elevated)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {hunk.header}
                        </div>
                        {hunk.lines.map((line, lIdx) => {
                          const isAdd = line.kind === 'add';
                          const isDel = line.kind === 'del';
                          const isMeta = line.kind === 'meta';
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
                                    : isAdd
                                      ? 'rgba(34, 197, 94, 0.11)'
                                      : isDel
                                        ? 'rgba(239, 68, 68, 0.11)'
                                        : 'transparent',
                                }}
                              >
                                <span
                                  className="w-7 shrink-0 select-none text-right text-[10px] opacity-55"
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  {line.oldLine ?? ''}
                                </span>
                                <span
                                  className="w-7 shrink-0 select-none text-right text-[10px] opacity-55"
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  {line.newLine ?? ''}
                                </span>
                                <span
                                  className="w-3 shrink-0 select-none text-center font-semibold"
                                  style={{
                                    color: isAdd ? '#16a34a' : isDel ? '#dc2626' : 'var(--mo-fg-muted)',
                                  }}
                                >
                                  {isAdd ? '+' : isDel ? '-' : ' '}
                                </span>
                                <span
                                  className="min-w-0 flex-1 whitespace-pre-wrap break-all"
                                  style={{ color: 'var(--mo-fg-primary)' }}
                                >
                                  {line.text || ' '}
                                </span>
                                {!isMeta && anchorLine ? (
                                  <MessageSquarePlus
                                    className="mt-0.5 h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-75"
                                    style={{ color: 'var(--mo-fg-secondary)' }}
                                  />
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
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
