import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  FileCode2,
  MessageSquarePlus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  clampSelectionPopoverPosition,
  extractSingleLineSearchQuery,
  formatPathWithLine,
  type CodeSelectionAiAction,
} from './gitStudioContextHelpers';

export interface ActiveCodeTextSelection {
  text: string;
  startLine: number | null;
  endLine: number | null;
  selTop: number;
  selBottom: number;
  selCenterX: number;
}

export interface CodeSelectionPopoverProps {
  selection: ActiveCodeTextSelection;
  filePath: string;
  paneWidth: number;
  paneHeight: number;
  isZh: boolean;
  canAskAi: boolean;
  canSearch: boolean;
  customInputOpen: boolean;
  onOpenCustomInput: (open: boolean) => void;
  onTriggerAi: (action: CodeSelectionAiAction, customQuestion?: string) => void;
  onTriggerSearch: (query: string) => void;
  onCopyRef: () => void;
  onClose: () => void;
}

export function CodeSelectionPopover({
  selection,
  filePath,
  paneWidth,
  paneHeight,
  isZh,
  canAskAi,
  canSearch,
  customInputOpen,
  onOpenCustomInput,
  onTriggerAi,
  onTriggerSearch,
  onCopyRef,
  onClose,
}: CodeSelectionPopoverProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (customInputOpen) {
      const id = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
    setDraft('');
    return undefined;
  }, [customInputOpen, selection.text]);

  const searchQuery = useMemo(
    () => (canSearch ? extractSingleLineSearchQuery(selection.text) : null),
    [canSearch, selection.text],
  );

  const locationLabel = formatPathWithLine(filePath, selection.startLine, selection.endLine);
  const shortLoc = useMemo(() => {
    if (selection.startLine && selection.startLine > 0) {
      if (selection.endLine && selection.endLine > selection.startLine) {
        return `L${selection.startLine}-${selection.endLine}`;
      }
      return `L${selection.startLine}`;
    }
    return isZh ? `${selection.text.trim().length} 字` : `${selection.text.trim().length} ch`;
  }, [selection.startLine, selection.endLine, selection.text, isZh]);

  const popoverWidth = customInputOpen
    ? Math.min(436, Math.max(280, paneWidth - 24))
    : Math.min(searchQuery ? 448 : 376, Math.max(240, paneWidth - 24));
  const popoverHeight = customInputOpen ? 132 : 36;

  const pos = clampSelectionPopoverPosition({
    selTop: selection.selTop,
    selBottom: selection.selBottom,
    selCenterX: selection.selCenterX,
    paneWidth: Math.max(paneWidth, popoverWidth + 24),
    paneHeight: Math.max(paneHeight, 180),
    popoverWidth,
    popoverHeight,
    headerSafeTop: 52,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.trim();
    onTriggerAi(q ? 'custom' : 'explain', q || undefined);
    setDraft('');
  };

  if (customInputOpen) {
    return (
      <div
        data-testid="code-selection-popover"
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute z-40 overflow-hidden rounded-xl border shadow-2xl"
        style={{
          left: `${pos.left}px`,
          top: `${pos.top}px`,
          width: `${popoverWidth}px`,
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.24)',
        }}
      >
        <div
          className="flex items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenCustomInput(false)}
              className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={isZh ? '返回快捷菜单' : 'Back'}
            >
              <ArrowLeft className="h-3 w-3" />
            </button>
            <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
            <span
              className="truncate font-mono text-[10.5px] font-medium"
              style={{ color: 'var(--mo-fg-primary)' }}
              title={locationLabel}
            >
              {locationLabel}
            </span>
            <span
              className="shrink-0 rounded px-1 py-px font-mono text-[9.5px]"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
            >
              {shortLoc}
            </span>
          </div>
          <button
            type="button"
            data-testid="selection-action-close"
            onClick={onClose}
            className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={isZh ? '关闭 (Esc)' : 'Close (Esc)'}
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <form data-testid="code-selection-ask-form" onSubmit={handleSubmit} className="space-y-2 p-2.5">
          <div className="flex items-center gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenCustomInput(false);
                }
              }}
              placeholder={
                isZh
                  ? '针对这段代码向 AI 提问... (Enter 发送，Esc 取消)'
                  : 'Ask AI about this snippet... (Enter to send, Esc to cancel)'
              }
              className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] outline-none"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="submit"
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Send className="h-3 w-3" />
              <span>{isZh ? '发送至会话' : 'Send'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['explain', isZh ? '解释逻辑' : 'Explain'],
                ['review', isZh ? '排查 Bug' : 'Find bugs'],
                ['optimize', isZh ? '重构优化' : 'Optimize'],
                ['tests', isZh ? '生成单测' : 'Write tests'],
              ] as const
            ).map(([act, label]) => (
              <button
                key={act}
                type="button"
                onClick={() => onTriggerAi(act)}
                className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </form>
      </div>
    );
  }

  return (
    <div
      data-testid="code-selection-popover"
      onMouseDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
      className="absolute z-40 flex h-9 items-center gap-0.5 rounded-full border px-1.5 text-[11px] shadow-xl"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxWidth: `${popoverWidth}px`,
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.22)',
      }}
    >
      <span
        className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium"
        style={{ backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-muted)' }}
        title={locationLabel}
      >
        {shortLoc}
      </span>

      {canAskAi && (
        <>
          <button
            type="button"
            data-testid="selection-action-explain"
            onClick={() => onTriggerAi('explain')}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              color: 'var(--mo-send-fg)',
            }}
            title={isZh ? '发送至会话并分析代码' : 'Analyze snippet in chat'}
          >
            <Sparkles className="h-3 w-3" />
            <span>{isZh ? 'AI 分析' : 'Explain'}</span>
          </button>
          <button
            type="button"
            data-testid="selection-action-review"
            onClick={() => onTriggerAi('review')}
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[11px]"
            style={{ color: 'var(--mo-fg-secondary)' }}
            title={isZh ? '排查潜在 Bug 与风险' : 'Review for bugs & risks'}
          >
            <ShieldAlert className="h-3 w-3" />
            <span>{isZh ? '找问题' : 'Review'}</span>
          </button>
          <button
            type="button"
            data-testid="selection-action-optimize"
            onClick={() => onTriggerAi('optimize')}
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[11px]"
            style={{ color: 'var(--mo-fg-secondary)' }}
            title={isZh ? '重构与性能优化建议' : 'Suggest optimizations'}
          >
            <Wand2 className="h-3 w-3" />
            <span>{isZh ? '优化' : 'Optimize'}</span>
          </button>
          <button
            type="button"
            data-testid="selection-action-custom"
            onClick={() => onOpenCustomInput(true)}
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[11px]"
            style={{ color: 'var(--mo-accent-primary)' }}
            title={isZh ? '输入自定义问题 (⌘L)' : 'Ask custom question (⌘L)'}
          >
            <MessageSquarePlus className="h-3 w-3" />
            <span>{isZh ? '提问' : 'Ask'}</span>
          </button>
        </>
      )}

      <span className="mx-0.5 h-3.5 w-px shrink-0" style={{ backgroundColor: 'var(--mo-border-default)' }} />

      {searchQuery && (
        <button
          type="button"
          data-testid="selection-action-search"
          onClick={() => onTriggerSearch(searchQuery)}
          className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[11px]"
          style={{ color: 'var(--mo-fg-secondary)' }}
          title={isZh ? `全局搜索「${searchQuery}」` : `Search "${searchQuery}" globally`}
        >
          <Search className="h-3 w-3" />
          <span>{isZh ? '搜引用' : 'Search'}</span>
        </button>
      )}

      <button
        type="button"
        data-testid="selection-action-copy-ref"
        onClick={onCopyRef}
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
        style={{ color: 'var(--mo-fg-secondary)' }}
        title={isZh ? '复制路径引用与代码片段' : 'Copy path ref & snippet'}
      >
        <Copy className="h-3 w-3" />
      </button>
      <button
        type="button"
        data-testid="selection-action-close"
        onClick={onClose}
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
        style={{ color: 'var(--mo-fg-muted)' }}
        title={isZh ? '关闭 (Esc)' : 'Close (Esc)'}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
