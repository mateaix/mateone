import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Code2,
  Columns2,
  FileCode2,
  MinusCircle,
  PlusCircle,
  RotateCcw,
  Rows3,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiProcessLoader } from '../../components/ui';
import {
  changeKindShort,
  statusBadgeColor,
  type DiffHunk,
  type DiffResponse,
  type FileDiff,
  type SideBySideRow,
  type DiffLine,
  type WordSpan,
} from './gitStudioApi';
import { computeCodeContentMinWidthPx } from './gitStudioContextHelpers';
import { highlightCodeLine, inferLanguageFromPath } from './syntaxHighlight';
import { gpuTransformStyle, useVirtualRows } from './useVirtualRows';

export type DiffViewMode = 'split' | 'unified';

export interface GitDiffViewerProps {
  diff: DiffResponse | null;
  loading?: boolean;
  error?: string | null;
  emptyLabel?: string;
  mode?: DiffViewMode;
  onModeChange?: (mode: DiffViewMode) => void;
  contextLines?: number;
  onContextLinesChange?: (lines: number) => void;
  hunkActionKind?: 'stage' | 'unstage' | 'none';
  onHunkAction?: (file: FileDiff, hunk: DiffHunk, action: 'stage' | 'unstage' | 'discard') => void;
  busyHunkKey?: string | null;
  onOpenInReader?: (path: string) => void;
}

type FlatDiffItem =
  | { kind: 'truncated-banner' }
  | { kind: 'file-header'; file: FileDiff }
  | { kind: 'notice'; text: string }
  | { kind: 'hunk-header'; file: FileDiff; hunk: DiffHunk }
  | { kind: 'split-row'; lang?: string; row: SideBySideRow }
  | { kind: 'unified-row'; lang?: string; line: DiffLine };

const DIFF_ROW_HEIGHT = 24;

function renderSpansOrHighlight(
  text: string,
  spans: WordSpan[] | undefined,
  lang: string | undefined,
  tone: 'del' | 'add' | 'context',
) {
  if (spans && spans.length > 0) {
    const hlBg =
      tone === 'del'
        ? 'var(--mo-diff-del-gutter-bg)'
        : tone === 'add'
          ? 'var(--mo-diff-add-gutter-bg)'
          : 'transparent';
    return (
      <span>
        {spans.map((sp, i) => (
          <span
            key={i}
            style={sp.changed ? { backgroundColor: hlBg, borderRadius: '2px' } : undefined}
          >
            {sp.text}
          </span>
        ))}
      </span>
    );
  }
  const html = highlightCodeLine(text, lang);
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

export function GitDiffViewer({
  diff,
  loading = false,
  error = null,
  emptyLabel,
  mode: controlledMode,
  onModeChange,
  contextLines = 3,
  onContextLinesChange,
  hunkActionKind = 'none',
  onHunkAction,
  busyHunkKey = null,
  onOpenInReader,
}: GitDiffViewerProps) {
  const { t } = useI18n();
  const [internalMode, setInternalMode] = useState<DiffViewMode>('split');
  const [activeHunkPos, setActiveHunkPos] = useState(0);
  const mode = controlledMode ?? internalMode;
  const setMode = (next: DiffViewMode) => {
    setInternalMode(next);
    onModeChange?.(next);
  };

  const files = useMemo(() => diff?.files ?? [], [diff]);

  const { flatItems, hunkIndices } = useMemo<{
    flatItems: FlatDiffItem[];
    hunkIndices: number[];
  }>(() => {
    if (!diff || files.length === 0) return { flatItems: [], hunkIndices: [] };
    const items: FlatDiffItem[] = [];
    const hunks: number[] = [];
    if (diff.truncated) {
      items.push({ kind: 'truncated-banner' });
    }
    for (const file of files) {
      const lang = inferLanguageFromPath(file.path);
      if (files.length > 1) {
        items.push({ kind: 'file-header', file });
      }
      if (file.binary) {
        items.push({ kind: 'notice', text: t('gitStudio.diff.binaryFile') });
        continue;
      }
      if (file.hunks.length === 0) {
        items.push({ kind: 'notice', text: t('gitStudio.diff.noTextChanges') });
        continue;
      }
      for (const hunk of file.hunks) {
        hunks.push(items.length);
        items.push({ kind: 'hunk-header', file, hunk });
        if (mode === 'split') {
          for (const row of hunk.rows) {
            items.push({ kind: 'split-row', lang, row });
          }
        } else {
          for (const line of hunk.lines) {
            items.push({ kind: 'unified-row', lang, line });
          }
        }
      }
    }
    return { flatItems: items, hunkIndices: hunks };
  }, [diff, files, mode, t]);

  useEffect(() => {
    setActiveHunkPos(0);
  }, [diff]);

  const virtual = useVirtualRows(flatItems.length, DIFF_ROW_HEIGHT, 24);
  const visibleItems = useMemo(
    () => flatItems.slice(virtual.startIndex, virtual.endIndex),
    [flatItems, virtual.startIndex, virtual.endIndex],
  );

  const { unifiedMinWidthPx, splitLeftCodeWidthPx, splitRightCodeWidthPx } = useMemo(() => {
    if (mode === 'unified') {
      const unifiedLines: string[] = [];
      for (const item of flatItems) {
        if (item.kind === 'unified-row') unifiedLines.push(item.line.text);
      }
      return {
        unifiedMinWidthPx: computeCodeContentMinWidthPx(unifiedLines, {
          charWidthPx: 7.2,
          gutterWidthPx: 100,
          paddingPx: 56,
        }),
        splitLeftCodeWidthPx: 0,
        splitRightCodeWidthPx: 0,
      };
    }

    const leftLines: string[] = [];
    const rightLines: string[] = [];
    for (const item of flatItems) {
      if (item.kind === 'split-row') {
        if (item.row.left.kind !== 'empty') leftLines.push(item.row.left.text);
        if (item.row.right.kind !== 'empty') rightLines.push(item.row.right.text);
      }
    }
    return {
      unifiedMinWidthPx: 0,
      splitLeftCodeWidthPx: computeCodeContentMinWidthPx(leftLines, {
        charWidthPx: 7.2,
        gutterWidthPx: 0,
        paddingPx: 40,
      }),
      splitRightCodeWidthPx: computeCodeContentMinWidthPx(rightLines, {
        charWidthPx: 7.2,
        gutterWidthPx: 0,
        paddingPx: 40,
      }),
    };
  }, [flatItems, mode]);

  const halfCodeViewportPx = Math.max(80, Math.floor(virtual.viewportWidth / 2) - 40);
  const hasSplitHorizontalOverflow =
    mode === 'split' &&
    (splitLeftCodeWidthPx > halfCodeViewportPx || splitRightCodeWidthPx > halfCodeViewportPx);

  const leftHScrollRef = useRef<HTMLDivElement | null>(null);
  const rightHScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingSplitScrollRef = useRef(false);

  const syncSplitHorizontal = useCallback(
    (source: 'left' | 'right', nextScrollLeft: number) => {
      const containerEl = virtual.containerRef.current;
      const clampedLeft = Math.max(0, nextScrollLeft);
      if (source === 'left') {
        containerEl?.style.setProperty('--mo-split-x-left', `${clampedLeft}px`);
      } else {
        containerEl?.style.setProperty('--mo-split-x-right', `${clampedLeft}px`);
      }

      if (syncingSplitScrollRef.current) return;
      const otherEl = source === 'left' ? rightHScrollRef.current : leftHScrollRef.current;
      if (!otherEl) return;

      const otherMax = Math.max(0, otherEl.scrollWidth - otherEl.clientWidth);
      const targetOther = Math.min(clampedLeft, otherMax);
      syncingSplitScrollRef.current = true;
      otherEl.scrollLeft = targetOther;
      containerEl?.style.setProperty(
        source === 'left' ? '--mo-split-x-right' : '--mo-split-x-left',
        `${targetOther}px`,
      );
      syncingSplitScrollRef.current = false;
    },
    [virtual.containerRef],
  );

  useEffect(() => {
    const containerEl = virtual.containerRef.current;
    if (containerEl) {
      containerEl.scrollLeft = 0;
      containerEl.style.setProperty('--mo-split-x-left', '0px');
      containerEl.style.setProperty('--mo-split-x-right', '0px');
      containerEl.style.setProperty('--mo-unified-x', '0px');
    }
    if (leftHScrollRef.current) leftHScrollRef.current.scrollLeft = 0;
    if (rightHScrollRef.current) rightHScrollRef.current.scrollLeft = 0;
  }, [diff, mode, virtual.containerRef]);

  useEffect(() => {
    const el = virtual.containerRef.current;
    if (!el || mode !== 'split' || !hasSplitHorizontalOverflow) return;

    const handleWheel = (e: WheelEvent) => {
      const deltaX = Math.abs(e.deltaX) > 0 ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (deltaX === 0 || (Math.abs(deltaX) < Math.abs(e.deltaY) && !e.shiftKey)) {
        return;
      }

      const rect = el.getBoundingClientRect();
      const preferred: 'left' | 'right' =
        e.clientX >= rect.left + rect.width / 2 ? 'right' : 'left';
      const fallback: 'left' | 'right' = preferred === 'left' ? 'right' : 'left';
      const preferredEl = preferred === 'left' ? leftHScrollRef.current : rightHScrollRef.current;
      const fallbackEl = fallback === 'left' ? leftHScrollRef.current : rightHScrollRef.current;

      const canScroll = (rail: HTMLDivElement | null) =>
        Boolean(rail && rail.scrollWidth > rail.clientWidth + 1);

      const targetSide = canScroll(preferredEl)
        ? preferred
        : canScroll(fallbackEl)
          ? fallback
          : null;
      if (!targetSide) return;

      const targetEl = targetSide === 'left' ? leftHScrollRef.current : rightHScrollRef.current;
      if (!targetEl) return;

      const maxScroll = Math.max(0, targetEl.scrollWidth - targetEl.clientWidth);
      const nextScroll = Math.max(0, Math.min(maxScroll, targetEl.scrollLeft + deltaX));
      if (nextScroll === targetEl.scrollLeft && Math.abs(e.deltaX) > 0) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      targetEl.scrollLeft = nextScroll;
      syncSplitHorizontal(targetSide, nextScroll);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [hasSplitHorizontalOverflow, mode, syncSplitHorizontal, virtual.containerRef]);

  const unifiedPinnedStyle: React.CSSProperties | undefined =
    mode === 'unified'
      ? {
          width: virtual.viewportWidth > 0 ? `${virtual.viewportWidth}px` : '100%',
          transform: 'translate3d(var(--mo-unified-x, 0px), 0, 0)',
        }
      : undefined;

  const jumpToHunk = (delta: number) => {
    if (hunkIndices.length === 0) return;
    const nextPos = (activeHunkPos + delta + hunkIndices.length) % hunkIndices.length;
    setActiveHunkPos(nextPos);
    virtual.scrollToIndex(hunkIndices[nextPos], 'start');
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      style={{ backgroundColor: 'var(--mo-diff-surface)' }}
      data-testid="git-diff-viewer"
    >
      {/* Toolbar */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-diff-header-bg)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {diff && files.length > 0 ? (
            <>
              <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <span
                className="truncate font-mono text-[11px] font-medium"
                style={{ color: 'var(--mo-fg-primary)' }}
                title={files.length === 1 ? files[0].path : undefined}
              >
                {files.length === 1 ? files[0].path : t('gitStudio.diff.filesCount', { count: files.length })}
              </span>
              <span
                className="shrink-0 font-mono text-[10px] font-semibold"
                style={{ color: 'var(--mo-diff-add-fg)' }}
              >
                +{diff.totalAdditions}
              </span>
              <span
                className="shrink-0 font-mono text-[10px] font-semibold"
                style={{ color: 'var(--mo-diff-del-fg)' }}
              >
                -{diff.totalDeletions}
              </span>
              {files.length === 1 && onOpenInReader && (
                <button
                  type="button"
                  data-testid="diff-open-in-reader-btn"
                  onClick={() => onOpenInReader(files[0].path)}
                  className="mo-hover inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  title={t('gitStudio.action.openInReader')}
                >
                  <Code2 className="h-3 w-3" />
                  <span className="hidden md:inline">{t('gitStudio.action.openInReader')}</span>
                </button>
              )}
            </>
          ) : (
            <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('gitStudio.diff.title')}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hunkIndices.length > 1 && (
            <div
              className="inline-flex items-center rounded-md border px-0.5 py-0.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
              data-testid="diff-hunk-nav"
            >
              <button
                type="button"
                data-testid="diff-prev-hunk"
                onClick={() => jumpToHunk(-1)}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
                style={{ color: 'var(--mo-fg-secondary)' }}
                title={t('gitStudio.diff.prevHunk')}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <span
                className="min-w-[36px] text-center font-mono text-[10.5px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {activeHunkPos + 1} / {hunkIndices.length}
              </span>
              <button
                type="button"
                data-testid="diff-next-hunk"
                onClick={() => jumpToHunk(1)}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
                style={{ color: 'var(--mo-fg-secondary)' }}
                title={t('gitStudio.diff.nextHunk')}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {onContextLinesChange && (
            <div
              className="inline-flex items-center rounded-md border p-0.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
              role="group"
              aria-label={t('gitStudio.diff.contextLines')}
            >
              {[3, 8, 20].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onContextLinesChange(n)}
                  className="cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: contextLines === n ? 'var(--mo-bg-elevated)' : 'transparent',
                    color: contextLines === n ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                  title={t('gitStudio.diff.contextOption', { n })}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <div
            className="inline-flex rounded-md border p-0.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <button
              type="button"
              data-testid="diff-mode-split"
              onClick={() => setMode('split')}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: mode === 'split' ? 'var(--mo-bg-elevated)' : 'transparent',
                color: mode === 'split' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
              title={t('gitStudio.diff.sideBySide')}
            >
              <Columns2 className="h-3 w-3" />
              <span className="hidden sm:inline">{t('gitStudio.diff.sideBySide')}</span>
            </button>
            <button
              type="button"
              data-testid="diff-mode-unified"
              onClick={() => setMode('unified')}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: mode === 'unified' ? 'var(--mo-bg-elevated)' : 'transparent',
                color: mode === 'unified' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
              title={t('gitStudio.diff.unified')}
            >
              <Rows3 className="h-3 w-3" />
              <span className="hidden sm:inline">{t('gitStudio.diff.unified')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Virtualized GPU-composited diff viewport */}
      <div
        ref={virtual.containerRef}
        onScroll={() => {
          virtual.onScroll();
          if (mode === 'unified' && virtual.containerRef.current) {
            virtual.containerRef.current.style.setProperty(
              '--mo-unified-x',
              `${virtual.containerRef.current.scrollLeft}px`,
            );
          }
        }}
        className={
          mode === 'split'
            ? 'min-h-0 flex-1 overflow-y-auto overflow-x-hidden font-mono text-[11.5px]'
            : 'mo-code-hscroll min-h-0 flex-1 overflow-auto font-mono text-[11.5px]'
        }
      >
        {loading ? (
          <UiProcessLoader
            variant="panel"
            compactCard
            scene="diff"
            title={t('gitStudio.loading.diffTitle')}
            steps={[
              t('gitStudio.loading.stepComputeDiff'),
              t('gitStudio.loading.stepAlignHunks'),
            ]}
          />
        ) : error ? (
          <div
            className="flex h-full items-center justify-center p-8 text-xs"
            style={{ color: 'var(--mo-diff-error-fg)' }}
          >
            {error}
          </div>
        ) : !diff || flatItems.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {emptyLabel ?? t('gitStudio.diff.empty')}
          </div>
        ) : (
          <div
            className="relative min-w-full"
            style={{
              height: `${virtual.totalHeight}px`,
              minWidth: mode === 'unified' ? `${unifiedMinWidthPx}px` : undefined,
            }}
          >
            <div
              className="absolute inset-x-0 top-0"
              style={gpuTransformStyle(virtual.offsetY)}
            >
              {visibleItems.map((item, relIdx) => {
                const key = virtual.startIndex + relIdx;
                if (item.kind === 'truncated-banner') {
                  return (
                    <div
                      key={key}
                      className="text-[11px]"
                      style={{
                        height: `${DIFF_ROW_HEIGHT}px`,
                        backgroundColor: 'var(--mo-diff-badge-mod-bg)',
                        color: 'var(--mo-diff-badge-mod-fg)',
                      }}
                    >
                      <div
                        className="flex h-full items-center gap-1.5 px-3"
                        style={unifiedPinnedStyle}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t('gitStudio.diff.truncatedWarning')}</span>
                      </div>
                    </div>
                  );
                }

                if (item.kind === 'file-header') {
                  const badge = changeKindShort(item.file.kind);
                  const color = statusBadgeColor(badge);
                  return (
                    <div
                      key={key}
                      className="border-y text-[11px]"
                      style={{
                        height: `${DIFF_ROW_HEIGHT}px`,
                        backgroundColor: 'var(--mo-diff-header-bg)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div
                        className="flex h-full items-center justify-between gap-2 px-3"
                        style={unifiedPinnedStyle}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold"
                            style={{ color, backgroundColor: `${color}1f` }}
                          >
                            {badge}
                          </span>
                          <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                            {item.file.oldPath ? `${item.file.oldPath} → ${item.file.path}` : item.file.path}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-[10px]">
                          <span style={{ color: 'var(--mo-diff-add-fg)' }}>+{item.file.additions}</span>
                          <span style={{ color: 'var(--mo-diff-del-fg)' }}>-{item.file.deletions}</span>
                          {onOpenInReader && (
                            <button
                              type="button"
                              onClick={() => onOpenInReader(item.file.path)}
                              className="mo-hover inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded"
                              style={{ color: 'var(--mo-fg-muted)' }}
                              title={t('gitStudio.action.openInReader')}
                            >
                              <Code2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                if (item.kind === 'notice') {
                  return (
                    <div
                      key={key}
                      className="text-[11px]"
                      style={{ height: `${DIFF_ROW_HEIGHT}px`, color: 'var(--mo-fg-muted)' }}
                    >
                      <div
                        className="flex h-full items-center justify-center px-4"
                        style={unifiedPinnedStyle}
                      >
                        {item.text}
                      </div>
                    </div>
                  );
                }

                if (item.kind === 'hunk-header') {
                  const hunkKey = `${item.file.path}:${item.hunk.index}`;
                  const isBusy = busyHunkKey === hunkKey;
                  const canHunkOp = hunkActionKind !== 'none' && Boolean(item.file.fileHeader) && Boolean(onHunkAction);
                  return (
                    <div
                      key={key}
                      className="border-y text-[10.5px]"
                      style={{
                        height: `${DIFF_ROW_HEIGHT}px`,
                        backgroundColor: 'var(--mo-diff-hunk-bg)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-diff-hunk-fg)',
                      }}
                    >
                      <div
                        className="flex h-full items-center justify-between gap-2 px-3"
                        style={unifiedPinnedStyle}
                      >
                        <span className="truncate font-medium">{item.hunk.header}</span>
                        {canHunkOp && (
                          <div className="flex shrink-0 items-center gap-1">
                            {hunkActionKind === 'stage' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onHunkAction?.(item.file, item.hunk, 'stage')}
                                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0 text-[10px] font-medium disabled:opacity-50"
                                  style={{ color: 'var(--mo-diff-add-fg)' }}
                                >
                                  <PlusCircle className="h-3 w-3" />
                                  <span>{t('gitStudio.commit.stageHunk')}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onHunkAction?.(item.file, item.hunk, 'discard')}
                                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0 text-[10px] font-medium disabled:opacity-50"
                                  style={{ color: 'var(--mo-diff-del-fg)' }}
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>{t('gitStudio.commit.discardHunk')}</span>
                                </button>
                              </>
                            )}
                            {hunkActionKind === 'unstage' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onHunkAction?.(item.file, item.hunk, 'unstage')}
                                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0 text-[10px] font-medium disabled:opacity-50"
                                style={{ color: 'var(--mo-diff-badge-mod-fg)' }}
                              >
                                <MinusCircle className="h-3 w-3" />
                                <span>{t('gitStudio.commit.unstageHunk')}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                if (item.kind === 'split-row') {
                  const { row, lang } = item;
                  const leftBg =
                    row.left.kind === 'del'
                      ? 'var(--mo-diff-del-bg)'
                      : row.left.kind === 'empty'
                        ? 'var(--mo-diff-header-bg)'
                        : 'transparent';
                  const leftGutterBg =
                    row.left.kind === 'del' ? 'var(--mo-diff-del-gutter-bg)' : 'transparent';
                  const leftTextColor =
                    row.left.kind === 'del' ? 'var(--mo-diff-del-text)' : 'var(--mo-fg-primary)';

                  const rightBg =
                    row.right.kind === 'add'
                      ? 'var(--mo-diff-add-bg)'
                      : row.right.kind === 'empty'
                        ? 'var(--mo-diff-header-bg)'
                        : 'transparent';
                  const rightGutterBg =
                    row.right.kind === 'add' ? 'var(--mo-diff-add-gutter-bg)' : 'transparent';
                  const rightTextColor =
                    row.right.kind === 'add' ? 'var(--mo-diff-add-text)' : 'var(--mo-fg-primary)';

                  return (
                    <div
                      key={key}
                      className="grid grid-cols-2 items-center"
                      style={{ height: `${DIFF_ROW_HEIGHT}px`, lineHeight: `${DIFF_ROW_HEIGHT}px` }}
                    >
                      <div
                        className="flex h-full min-w-0 items-center border-r"
                        style={{ backgroundColor: leftBg, borderColor: 'var(--mo-border-default)' }}
                      >
                        <span
                          className="w-10 shrink-0 select-none border-r px-2 text-right text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: leftGutterBg,
                            color: row.left.kind === 'del' ? 'var(--mo-diff-del-fg)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          {row.left.lineNo ?? ''}
                        </span>
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <div
                            className="w-max whitespace-pre px-2"
                            style={{
                              color: leftTextColor,
                              transform: 'translate3d(calc(var(--mo-split-x-left, 0px) * -1), 0, 0)',
                            }}
                            title={row.left.text || undefined}
                          >
                            {row.left.kind !== 'empty'
                              ? renderSpansOrHighlight(
                                  row.left.text,
                                  row.left.spans,
                                  lang,
                                  row.left.kind === 'del' ? 'del' : 'context',
                                )
                              : ''}
                          </div>
                        </div>
                      </div>
                      <div
                        className="flex h-full min-w-0 items-center"
                        style={{ backgroundColor: rightBg }}
                      >
                        <span
                          className="w-10 shrink-0 select-none border-r px-2 text-right text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: rightGutterBg,
                            color: row.right.kind === 'add' ? 'var(--mo-diff-add-fg)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          {row.right.lineNo ?? ''}
                        </span>
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <div
                            className="w-max whitespace-pre px-2"
                            style={{
                              color: rightTextColor,
                              transform: 'translate3d(calc(var(--mo-split-x-right, 0px) * -1), 0, 0)',
                            }}
                            title={row.right.text || undefined}
                          >
                            {row.right.kind !== 'empty'
                              ? renderSpansOrHighlight(
                                  row.right.text,
                                  row.right.spans,
                                  lang,
                                  row.right.kind === 'add' ? 'add' : 'context',
                                )
                              : ''}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }

                // unified-row
                const { line, lang } = item;
                const bg =
                  line.kind === 'add'
                    ? 'var(--mo-diff-add-bg)'
                    : line.kind === 'del'
                      ? 'var(--mo-diff-del-bg)'
                      : 'transparent';
                const gutterBg =
                  line.kind === 'add'
                    ? 'var(--mo-diff-add-gutter-bg)'
                    : line.kind === 'del'
                      ? 'var(--mo-diff-del-gutter-bg)'
                      : 'transparent';
                const textColor =
                  line.kind === 'add'
                    ? 'var(--mo-diff-add-text)'
                    : line.kind === 'del'
                      ? 'var(--mo-diff-del-text)'
                      : 'var(--mo-fg-primary)';
                const marker = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';
                const markerColor =
                  line.kind === 'add'
                    ? 'var(--mo-diff-add-fg)'
                    : line.kind === 'del'
                      ? 'var(--mo-diff-del-fg)'
                      : 'var(--mo-fg-muted)';
                return (
                  <div
                    key={key}
                    className="flex items-center"
                    style={{
                      height: `${DIFF_ROW_HEIGHT}px`,
                      lineHeight: `${DIFF_ROW_HEIGHT}px`,
                      backgroundColor: bg,
                    }}
                  >
                    <span
                      className="w-10 shrink-0 select-none border-r px-2 text-right text-[10px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: gutterBg,
                        color: markerColor,
                      }}
                    >
                      {line.oldLine ?? ''}
                    </span>
                    <span
                      className="w-10 shrink-0 select-none border-r px-2 text-right text-[10px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: gutterBg,
                        color: markerColor,
                      }}
                    >
                      {line.newLine ?? ''}
                    </span>
                    <span
                      className="w-5 shrink-0 select-none text-center font-bold"
                      style={{ color: markerColor }}
                    >
                      {marker}
                    </span>
                    <div
                      className="flex-1 px-2 whitespace-pre"
                      style={{ color: textColor }}
                      title={line.text || undefined}
                    >
                      {renderSpansOrHighlight(
                        line.text,
                        line.spans,
                        lang,
                        line.kind === 'del' ? 'del' : line.kind === 'add' ? 'add' : 'context',
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Synchronized dual-pane horizontal scrollbar dock for split diff */}
      {mode === 'split' && !loading && !error && flatItems.length > 0 && hasSplitHorizontalOverflow && (
        <div
          data-testid="diff-split-hscroll-bar"
          className="grid shrink-0 grid-cols-2 border-t"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div
            className="flex min-w-0 items-center border-r"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <span
              className="h-3 w-10 shrink-0 border-r"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <div
              ref={leftHScrollRef}
              data-testid="diff-split-hscroll-left"
              onScroll={(e) => syncSplitHorizontal('left', e.currentTarget.scrollLeft)}
              className="mo-code-hscroll min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
              style={{ height: '12px' }}
            >
              <div style={{ width: `${Math.max(1, splitLeftCodeWidthPx)}px`, height: '1px' }} />
            </div>
          </div>
          <div className="flex min-w-0 items-center">
            <span
              className="h-3 w-10 shrink-0 border-r"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <div
              ref={rightHScrollRef}
              data-testid="diff-split-hscroll-right"
              onScroll={(e) => syncSplitHorizontal('right', e.currentTarget.scrollLeft)}
              className="mo-code-hscroll min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
              style={{ height: '12px' }}
            >
              <div style={{ width: `${Math.max(1, splitRightCodeWidthPx)}px`, height: '1px' }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
