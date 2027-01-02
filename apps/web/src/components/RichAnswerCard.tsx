import {
  Children,
  Component,
  createContext,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { highlightCodeBlockHtml } from '../features/git-studio/syntaxHighlight';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  openArtifactInStudio,
  openExternalUrl,
  parseMateOneArtifactLink,
} from '../lib/externalLink';
import { splitThinkingSegments } from '../features/workspace/workspaceTypes';
import {
  normalizeBareLatexMath,
  normalizeCodexFileCitations,
  normalizeInlineMarkdownHeadings,
  protectCurrencyAndShellDollars,
  repairStreamingMarkdown,
  splitStreamingMarkdownChunks,
  unwrapWholeMarkdownDocumentFence,
} from '../lib/streamingMarkdown';
import {
  BarChart3,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  GitCompare,
  Layers,
  Maximize2,
  Network,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import {
  computeMarkdownTableColumnLayout,
  extractTableGridFromChildren,
} from './markdownTableLayout';
import { useI18n } from '../i18n';
import { parseLocalFileReference } from '../lib/localPathLinks';
import { remarkTableBreakTags } from './markdownTableBreaks';
import { getDiffLineTone } from '../features/workspace/diffTheme';
import { parseMarkdownDiffLines } from '../features/workspace/diffViewHelpers';
import { CodeBlockCard } from './CodeBlockCard';
import { ChatPrLinkChip } from './ChatPrLinkChip';
import { LocalFileLinkChip } from './LocalFileLinkChip';
import { parsePrUrlClient } from '../features/git-studio/gitStudioApi';
import { MarkdownHtmlPreviewBlock } from './MarkdownHtmlPreviewBlock';
import { MarkdownSvgBlock } from './MarkdownSvgBlock';
import { MermaidLightboxModal } from './MermaidLightboxModal';
import { AppDraftChatCard } from '../features/apps/AppDraftChatCard';
import {
  isPreviewableHtmlSnippet,
  sanitizeMermaidNodeLabels,
} from '../features/workspace/deliverableArtifacts';
import { stripGoalVerdictBlock } from '../features/workspace/goalProtocol';

const FencedCodeContext = createContext(false);

function extractNodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return extractNodeText(props?.children);
  }
  return '';
}

function useDocumentTheme(): 'dark' | 'light' {
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light'
      ? 'light'
      : 'dark',
  );

  useEffect(() => {
    const el = document.documentElement;
    const sync = () => {
      setTheme(el.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  return theme;
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        void copyTextToClipboard(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      {copied ? (
        <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
      ) : (
        <Copy className="h-3 w-3" />
      )}
      <span>{copied ? t('chat.copied') : (label ?? t('chat.copy'))}</span>
    </button>
  );
}

interface ParsedAnswerSegments {
  thinkingBlocks: Array<{ text: string; closed: boolean }>;
  body: string;
}

function extractThinkingBlocks(raw: string): ParsedAnswerSegments {
  return splitThinkingSegments(raw);
}

export function formatThinkingDisplayText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\*\*([^\n*]{2,120})\*\*(?=\*\*)/g, '**$1**\n\n')
    .replace(/(^|\n)[ \t]*\*\*([^\n*]{2,120})\*\*[ \t]*(?=\n|$)/g, '$1• $2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function ThinkingBlockCard({
  text,
  closed,
  isStreaming,
  elapsedSec,
}: {
  text: string;
  closed: boolean;
  isStreaming: boolean;
  elapsedSec?: number;
}) {
  const { t } = useI18n();
  const activeThinking = isStreaming && !closed;
  const [expanded, setExpanded] = useState(activeThinking);

  useEffect(() => {
    if (activeThinking) {
      setExpanded(true);
    }
  }, [activeThinking]);

  const title = activeThinking ? t('richCard.thinkingActive') : t('richCard.thoughtProcess');
  const displayText = useMemo(() => formatThinkingDisplayText(text), [text]);

  return (
    <div
      className="mb-3 rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs"
      >
        <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          <Sparkles
            className={`h-3.5 w-3.5 ${activeThinking ? 'animate-pulse' : ''}`}
            style={{ color: activeThinking ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)' }}
          />
          <span>{title}</span>
          {elapsedSec != null && activeThinking && (
            <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
              {elapsedSec.toFixed(1)}s
            </span>
          )}
        </span>
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-90' : ''}`}
          style={{ color: 'var(--mo-fg-muted)' }}
        />
      </button>
      {expanded && (
        <div
          className="mx-3 mb-2.5 border-l-2 pl-3 text-xs leading-relaxed whitespace-pre-wrap"
          style={{
            borderColor: 'var(--mo-composer-border-focus)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {displayText}
        </div>
      )}
    </div>
  );
}

function MermaidDiagramBlock({ code, isStreaming }: { code: string; isStreaming: boolean }) {
  const { t } = useI18n();
  const theme = useDocumentTheme();
  const rawId = useId();
  const renderId = useMemo(() => `mo_mermaid_${rawId.replace(/[^a-zA-Z0-9_]/g, '')}`, [rawId]);
  const [svg, setSvg] = useState<string | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (isStreaming || !code.trim()) return;
    let cancelled = false;
    void (async () => {
      try {
        const mod = await import('mermaid');
        const mermaid = mod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: theme === 'light' ? 'default' : 'dark',
        });
        let out: { svg: string };
        try {
          out = await mermaid.render(renderId, code);
        } catch {
          const sanitized = sanitizeMermaidNodeLabels(code);
          if (sanitized === code) throw new Error('mermaid parse failed');
          out = await mermaid.render(`${renderId}_sanitized`, sanitized);
        }
        if (!cancelled) {
          setSvg(out.svg);
          setRenderFailed(false);
        }
      } catch {
        if (!cancelled) {
          setRenderFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, theme, isStreaming, renderId]);

  const toggleLabel = showSource ? t('richCard.diagramView') : t('richCard.sourceView');

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-code-bg)' }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Network className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
          <span>Mermaid</span>
        </span>
        <div className="flex items-center gap-1">
          {svg && !renderFailed && (
            <>
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
                title={t('richCard.fullscreen')}
                aria-label={t('richCard.fullscreen')}
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setShowSource((v) => !v)}
                className="mo-hover cursor-pointer rounded px-2 py-0.5 text-[11px]"
              >
                {toggleLabel}
              </button>
            </>
          )}
          <CopyButton text={code} />
        </div>
      </div>
      {svg && !renderFailed && !showSource ? (
        <div
          onClick={() => setLightboxOpen(true)}
          title={t('richCard.fullscreen')}
          className="cursor-zoom-in overflow-x-auto p-4 [&_svg]:mx-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">{code}</pre>
      )}
      <MermaidLightboxModal
        svg={lightboxOpen ? svg : null}
        source={code}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}

function UnifiedDiffBlock({ code }: { code: string }) {
  const parsed = useMemo(() => parseMarkdownDiffLines(code), [code]);
  const maxLineNum = parsed.lines.reduce(
    (mx, l) => (l.lineNum != null && l.lineNum > mx ? l.lineNum : mx),
    0,
  );
  const gutterCh = Math.max(3, String(maxLineNum || 1).length + 1);

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border font-mono text-[12px]"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-diff-surface)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 font-sans text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-diff-header-bg)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <GitCompare className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
          <span style={{ color: 'var(--mo-fg-primary)' }}>Unified Diff</span>
          {parsed.additions > 0 && (
            <span className="font-mono text-[10.5px] tabular-nums" style={{ color: 'var(--mo-diff-add-fg)' }}>
              +{parsed.additions}
            </span>
          )}
          {parsed.deletions > 0 && (
            <span className="font-mono text-[10.5px] tabular-nums" style={{ color: 'var(--mo-diff-del-fg)' }}>
              -{parsed.deletions}
            </span>
          )}
        </span>
        <CopyButton text={code} />
      </div>
      <div className="overflow-x-auto leading-[1.55]">
        {parsed.lines.map((line, idx) => {
          if (line.kind === 'hunk') {
            return (
              <div
                key={idx}
                className="border-y px-3 py-0.5 text-[11px] font-medium whitespace-pre"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-diff-hunk-bg)',
                  color: 'var(--mo-diff-hunk-fg)',
                }}
              >
                {line.text}
              </div>
            );
          }
          const tone = getDiffLineTone(
            line.kind === 'add'
              ? 'added'
              : line.kind === 'del'
                ? 'removed'
                : line.kind === 'meta'
                  ? 'meta'
                  : 'context',
          );
          return (
            <div
              key={idx}
              className="flex min-w-max items-stretch"
              style={{ backgroundColor: tone.rowBg }}
            >
              <span
                className="shrink-0 select-none px-2 text-right text-[10.5px] tabular-nums"
                style={{
                  minWidth: `${gutterCh + 1}ch`,
                  backgroundColor: tone.gutterBg,
                  color: tone.accentFg,
                }}
              >
                {line.lineNum ?? ''}
              </span>
              <span
                className="w-5 shrink-0 select-none text-center font-semibold"
                style={{ color: tone.accentFg }}
              >
                {tone.prefix}
              </span>
              <span
                className="flex-1 whitespace-pre pr-3"
                style={{ color: tone.textFg }}
              >
                {line.text || ' '}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BarChartBlock({ title, data }: { title?: string; data: Array<{ label: string; value: number }> }) {
  const maxVal = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  return (
    <div
      className="my-3 rounded-xl border p-3.5"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
    >
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
        <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
        <span>{title ?? 'Chart'}</span>
      </div>
      <svg
        viewBox={`0 0 360 ${data.length * 24 + 8}`}
        className="w-full"
        role="img"
        aria-label={title ?? 'Bar chart'}
      >
        {data.map((item, dIdx) => {
          const y = dIdx * 24 + 4;
          const barWidth = Math.max(2, (Math.abs(item.value) / maxVal) * 190);
          return (
            <g key={dIdx}>
              <text x={2} y={y + 13} fill="currentColor" fontSize="10">
                {item.label.slice(0, 16)}
              </text>
              <rect
                x={110}
                y={y + 3}
                width={barWidth}
                height={12}
                rx={3}
                fill="var(--mo-fg-secondary)"
              />
              <text x={116 + barWidth} y={y + 13} fill="currentColor" fontSize="10">
                {item.value}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function MarkdownTableCard({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const tableRef = useRef<HTMLTableElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(720);
  const [scrollFade, setScrollFade] = useState({ left: false, right: false });

  const grid = useMemo(() => extractTableGridFromChildren(children), [children]);
  const layout = useMemo(
    () => computeMarkdownTableColumnLayout(grid, containerWidth),
    [grid, containerWidth],
  );
  const lightboxLayout = useMemo(
    () => computeMarkdownTableColumnLayout(grid, 1120),
    [grid],
  );

  const syncScrollFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setScrollFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 120) {
        setContainerWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
      }
      syncScrollFade();
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScrollFade]);

  useEffect(() => {
    syncScrollFade();
  }, [layout, syncScrollFade]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const handleCopyTsv = () => {
    const tbl = tableRef.current;
    if (!tbl) return;
    const rows = Array.from(tbl.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th, td'))
        .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
        .join('\t'),
    );
    void copyTextToClipboard(rows.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const tableStyle =
    layout.columnCount > 0
      ? {
          tableLayout: 'fixed' as const,
          minWidth: layout.minTableWidthPx > 0 ? `${layout.minTableWidthPx}px` : undefined,
        }
      : undefined;

  const colgroup =
    layout.columnCount > 0 ? (
      <colgroup>
        {layout.widthsPct.map((pct, idx) => (
          <col key={idx} style={{ width: `${pct.toFixed(3)}%` }} />
        ))}
      </colgroup>
    ) : null;

  const lightboxTableStyle =
    lightboxLayout.columnCount > 0
      ? {
          tableLayout: 'fixed' as const,
          minWidth:
            lightboxLayout.minTableWidthPx > 0
              ? `${lightboxLayout.minTableWidthPx}px`
              : undefined,
        }
      : undefined;

  const lightboxColgroup =
    lightboxLayout.columnCount > 0 ? (
      <colgroup>
        {lightboxLayout.widthsPct.map((pct, idx) => (
          <col key={idx} style={{ width: `${pct.toFixed(3)}%` }} />
        ))}
      </colgroup>
    ) : null;

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Table2 className="h-3 w-3" />
          <span>{t('richCard.tableTitle')}</span>
          {grid.rows.length > 0 && layout.columnCount > 0 && (
            <span className="font-mono text-[10px] opacity-65 tabular-nums">
              {grid.rows.length}×{layout.columnCount}
            </span>
          )}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
            title={t('richCard.fullscreen')}
            aria-label={t('richCard.fullscreen')}
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleCopyTsv}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
          >
            {copied ? (
              <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? t('richCard.copiedTsv') : 'TSV'}</span>
          </button>
        </div>
      </div>
      <div className="relative">
        <div ref={scrollRef} onScroll={syncScrollFade} className="overflow-x-auto">
          <table
            ref={tableRef}
            data-testid="markdown-table"
            className="mo-md-table w-full border-collapse text-left text-[0.9em]"
            style={tableStyle}
          >
            {colgroup}
            {children}
          </table>
        </div>
        {scrollFade.left && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-5"
            style={{
              background: 'linear-gradient(to right, var(--mo-bg-canvas), transparent)',
            }}
          />
        )}
        {scrollFade.right && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-6"
            style={{
              background: 'linear-gradient(to left, var(--mo-bg-canvas), transparent)',
            }}
          />
        )}
      </div>

      {lightboxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-6 backdrop-blur-[2px]"
            onClick={() => setLightboxOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('richCard.tableTitle')}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[86vh] w-[min(1180px,92vw)] flex-col overflow-hidden rounded-2xl border shadow-2xl"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <div
                className="flex shrink-0 items-center justify-between border-b px-4 py-2.5 text-xs"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <Table2 className="h-3.5 w-3.5" />
                  <span style={{ color: 'var(--mo-fg-primary)' }}>{t('richCard.tableTitle')}</span>
                  {grid.rows.length > 0 && layout.columnCount > 0 && (
                    <span className="font-mono text-[11px] opacity-70 tabular-nums">
                      {grid.rows.length}×{layout.columnCount}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyTsv}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                  >
                    {copied ? (
                      <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copied ? t('richCard.copiedTsv') : 'TSV'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(false)}
                    className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-4">
                <table
                  className="mo-md-table w-full border-collapse text-left text-[0.92em]"
                  style={lightboxTableStyle}
                >
                  {lightboxColgroup}
                  {children}
                </table>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

class MarkdownErrorBoundary extends Component<
  { fallbackText: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { fallbackText: string }) {
    if (prevProps.fallbackText !== this.props.fallbackText && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Markdown render fallback:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return <div className="whitespace-pre-wrap text-sm leading-relaxed">{this.props.fallbackText}</div>;
    }
    return this.props.children;
  }
}

const BASE_REMARK_PLUGINS = [remarkGfm, remarkCjkFriendly, remarkTableBreakTags];
const MATH_REMARK_PLUGINS = [remarkGfm, remarkCjkFriendly, remarkTableBreakTags, remarkMath];
const EMPTY_REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]['rehypePlugins'] = [];
const MATH_REHYPE_PLUGINS: Parameters<typeof ReactMarkdown>[0]['rehypePlugins'] = [rehypeKatex];

const MarkdownChunkView = memo(function MarkdownChunkView({
  chunk,
  isTailStreaming,
}: {
  chunk: string;
  isTailStreaming: boolean;
}) {
  const { t } = useI18n();
  const effective = useMemo(() => {
    const base = isTailStreaming ? repairStreamingMarkdown(chunk) : chunk;
    return normalizeBareLatexMath(
      protectCurrencyAndShellDollars(
        normalizeInlineMarkdownHeadings(normalizeCodexFileCitations(base)),
      ),
    );
  }, [chunk, isTailStreaming]);
  const hasMath = useMemo(() => /\$|\\\(|\\\[/.test(effective), [effective]);

  return (
    <div className={isTailStreaming ? 'mo-md-chunk mo-stream-tail' : 'mo-md-chunk'}>
      <ReactMarkdown
        remarkPlugins={hasMath ? MATH_REMARK_PLUGINS : BASE_REMARK_PLUGINS}
        rehypePlugins={hasMath ? MATH_REHYPE_PLUGINS : EMPTY_REHYPE_PLUGINS}
        components={{
          pre({ children }) {
            const arr = Children.toArray(children);
            const first = arr[0];
            let lang = 'text';
            let rawText = '';

            if (isValidElement(first)) {
              const childProps = first.props as { className?: string; children?: ReactNode };
              const cls = String(childProps.className ?? '');
              const match = /language-([^\s]+)/.exec(cls);
              if (match?.[1]) {
                lang = match[1].toLowerCase();
              }
              rawText = extractNodeText(childProps.children).replace(/\n$/, '');
            } else {
              rawText = extractNodeText(children).replace(/\n$/, '');
            }

            if (lang === 'mermaid') {
              return <MermaidDiagramBlock code={rawText} isStreaming={isTailStreaming} />;
            }
            if (lang === 'svg' || lang === 'xml+svg') {
              return <MarkdownSvgBlock code={rawText} isStreaming={isTailStreaming} />;
            }
            if ((lang === 'html' || lang === 'htm') && isPreviewableHtmlSnippet(rawText)) {
              return <MarkdownHtmlPreviewBlock code={rawText} isStreaming={isTailStreaming} />;
            }
            if (
              lang === 'mateone-app' ||
              lang === 'mateone-app-json' ||
              (lang === 'json' &&
                rawText.includes('"deliverables"') &&
                rawText.includes('"playbook"') &&
                rawText.includes('"workflow"'))
            ) {
              return <AppDraftChatCard code={rawText} isStreaming={isTailStreaming} />;
            }
            if (lang === 'ask-user' || lang === 'questions') {
              return (
                <div
                  className="my-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <Sparkles className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('askCard.structuredBadge')}</span>
                </div>
              );
            }
            if (lang === 'diff') {
              return <UnifiedDiffBlock code={rawText} />;
            }
            if (lang === 'chart') {
              try {
                const parsed = JSON.parse(rawText) as {
                  title?: unknown;
                  data?: Array<{ label?: unknown; value?: unknown }>;
                };
                if (Array.isArray(parsed.data) && parsed.data.length > 0) {
                  const valid = parsed.data
                    .filter(
                      (d) =>
                        typeof d.label === 'string' &&
                        typeof d.value === 'number' &&
                        Number.isFinite(d.value),
                    )
                    .map((d) => ({ label: String(d.label), value: Number(d.value) }));
                  if (valid.length > 0) {
                    return (
                      <BarChartBlock
                        title={typeof parsed.title === 'string' ? parsed.title : undefined}
                        data={valid}
                      />
                    );
                  }
                }
              } catch {
                // fallback to regular syntax-highlighted code block
              }
            }

            const highlightedHtml =
              isTailStreaming && rawText.length > 8_000
                ? null
                : highlightCodeBlockHtml(rawText, lang);
            return (
              <CodeBlockCard
                lang={lang}
                rawText={rawText}
                isStreaming={isTailStreaming}
                copyButton={<CopyButton text={rawText} />}
              >
                <FencedCodeContext.Provider value={true}>
                  {highlightedHtml !== null ? (
                    <code
                      className={lang && lang !== 'text' ? `hljs language-${lang}` : 'hljs'}
                      dangerouslySetInnerHTML={{ __html: highlightedHtml }}
                    />
                  ) : (
                    children
                  )}
                </FencedCodeContext.Provider>
              </CodeBlockCard>
            );
          },
          code({ className, children, ...props }) {
            const inPre = useContext(FencedCodeContext);
            if (inPre) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            const plain = extractNodeText(children);
            if (plain && !plain.includes('\n')) {
              const fileRef = parseLocalFileReference(plain);
              if (fileRef) {
                return <LocalFileLinkChip fileRef={fileRef} />;
              }
            }
            return (
              <code
                className="rounded border px-1.5 py-0.5 font-mono text-[0.89em]"
                style={{
                  backgroundColor: 'var(--mo-code-bg)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
                {...props}
              >
                {children}
              </code>
            );
          },
          a({ href, children, ...props }) {
            if (href) {
              const artifactRef = parseMateOneArtifactLink(href);
              if (artifactRef) {
                const label = extractNodeText(children).trim() || artifactRef.id;
                return (
                  <span className="mo-chip-artifact my-0.5 inline-flex max-w-full items-center align-middle text-[12.5px] font-medium">
                    <button
                      type="button"
                      data-testid="markdown-artifact-link-btn"
                      onClick={() => openArtifactInStudio(artifactRef.id, artifactRef.version)}
                      className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 py-[3px] pl-1 pr-2 text-left"
                    >
                      <span className="mo-chip-artifact-icon-well">
                        <Layers className="h-3.5 w-3.5 shrink-0" />
                      </span>
                      <span className="truncate">{label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(href)}
                      className="mo-chip-artifact-ext cursor-pointer"
                      title="在浏览器打开"
                      aria-label="在浏览器打开"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </span>
                );
              }
            }
            if (href) {
              const prRef = parsePrUrlClient(href);
              if (prRef) {
                const label = extractNodeText(children).trim();
                return <ChatPrLinkChip prRef={prRef} label={label || undefined} />;
              }
            }
            if (
              href &&
              (href.startsWith('file://') || !/^(https?:|mailto:|#|javascript:)/i.test(href))
            ) {
              const fileRef = parseLocalFileReference(href);
              if (fileRef) {
                const label = extractNodeText(children).trim();
                return <LocalFileLinkChip fileRef={fileRef} label={label || undefined} />;
              }
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                {...props}
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return <MarkdownTableCard>{children}</MarkdownTableCard>;
          },
          thead({ children }) {
            return (
              <thead style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
                {children}
              </thead>
            );
          },
          tr({ children }) {
            return (
              <tr
                className="mo-md-table-row border-b last:border-b-0"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {children}
              </tr>
            );
          },
          th({ children }) {
            return (
              <th
                className="border-b px-3 py-2 align-bottom font-semibold break-words [overflow-wrap:anywhere]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                {children}
              </th>
            );
          },
          td({ children }) {
            return (
              <td className="px-3 py-2.5 align-top leading-relaxed break-words [overflow-wrap:anywhere]">
                {children}
              </td>
            );
          },
        }}
      >
        {effective}
      </ReactMarkdown>
    </div>
  );
});

export const RichAnswerCard = memo(function RichAnswerCard({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const { thinkingBlocks, body } = useMemo(() => extractThinkingBlocks(content), [content]);
  const normalizedBody = useMemo(
    () =>
      body
        ? stripGoalVerdictBlock(
            normalizeInlineMarkdownHeadings(unwrapWholeMarkdownDocumentFence(body)),
            { isStreaming },
          )
        : '',
    [body, isStreaming],
  );
  const streamedChunks = useMemo(
    () => (isStreaming && normalizedBody ? splitStreamingMarkdownChunks(normalizedBody) : null),
    [normalizedBody, isStreaming],
  );

  return (
    <div className="min-w-0">
      {thinkingBlocks.map((tb, idx) => (
        <ThinkingBlockCard
          key={idx}
          text={tb.text}
          closed={tb.closed}
          isStreaming={isStreaming}
        />
      ))}

      {normalizedBody && (
        <MarkdownErrorBoundary fallbackText={normalizedBody}>
          <div className="mo-markdown">
            {streamedChunks ? (
              <>
                {streamedChunks.stableChunks.map((chunk, idx) => (
                  <MarkdownChunkView key={idx} chunk={chunk} isTailStreaming={false} />
                ))}
                {streamedChunks.activeTail && (
                  <MarkdownChunkView
                    key={`tail-${streamedChunks.stableChunks.length}`}
                    chunk={streamedChunks.activeTail}
                    isTailStreaming
                  />
                )}
              </>
            ) : (
              <MarkdownChunkView chunk={normalizedBody} isTailStreaming={false} />
            )}
          </div>
        </MarkdownErrorBoundary>
      )}
    </div>
  );
});
