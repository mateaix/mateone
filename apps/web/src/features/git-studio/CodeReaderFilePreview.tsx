import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Download, ExternalLink, FileText, Maximize2, Minimize2 } from 'lucide-react';
import {
  computeMarkdownTableColumnLayout,
  extractTableGridFromChildren,
} from '../../components/markdownTableLayout';
import { useI18n } from '../../i18n';
import { formatAttachmentSize } from '../../lib/desktopDragDrop';
import { buildRawWorkspaceFileUrl, openWorkspaceFileNative } from '../../lib/localRuntime';
import { sanitizeSvgMarkup } from '../../lib/svgSanitizer';
import { JsonSyntaxHighlighter } from '../workbench/JsonSyntaxHighlighter';
import { wrapHtmlForSandboxPreview } from '../workspace/deliverableArtifacts';
import {
  WorkspaceMediaPreview,
  resolveRootAndRelForLocalFile,
} from '../workspace/WorkspaceMediaPreview';
import {
  formatJsonForPreview,
  parseDelimitedTable,
  type ReaderPreviewKind,
} from './codeReaderPreview';

export interface CodeReaderFilePreviewProps {
  rootPath: string;
  filePath: string;
  content: string;
  sizeBytes: number;
  binary: boolean;
  previewKind: ReaderPreviewKind;
  virtualDataUrl?: string;
  onContextMenu?: (e: React.MouseEvent) => void;
}

function ReaderMarkdownTable({ children }: { children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(760);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 120) {
        setContainerWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const grid = useMemo(() => extractTableGridFromChildren(children), [children]);
  const layout = useMemo(
    () => computeMarkdownTableColumnLayout(grid, containerWidth),
    [grid, containerWidth],
  );

  return (
    <div
      ref={scrollRef}
      className="my-3 overflow-x-auto rounded-lg border"
      style={{ borderColor: 'var(--mo-border-default)' }}
    >
      <table
        className="mo-md-table w-full border-collapse text-left text-[12.5px]"
        style={
          layout.columnCount > 0
            ? {
                tableLayout: 'fixed' as const,
                minWidth: layout.minTableWidthPx > 0 ? `${layout.minTableWidthPx}px` : undefined,
              }
            : undefined
        }
      >
        {layout.columnCount > 0 && (
          <colgroup>
            {layout.widthsPct.map((pct, idx) => (
              <col key={idx} style={{ width: `${pct.toFixed(3)}%` }} />
            ))}
          </colgroup>
        )}
        {children}
      </table>
    </div>
  );
}

export function CodeReaderFilePreview({
  rootPath,
  filePath,
  content,
  sizeBytes,
  previewKind,
  virtualDataUrl,
  onContextMenu,
}: CodeReaderFilePreviewProps) {
  const { t } = useI18n();
  const [imgZoomed, setImgZoomed] = useState(false);

  const resolved = useMemo(
    () => resolveRootAndRelForLocalFile(rootPath, filePath),
    [rootPath, filePath],
  );
  const isVirtual = !rootPath || rootPath === '.';

  const jsonResult = useMemo(
    () => (previewKind === 'json' ? formatJsonForPreview(content, filePath) : null),
    [previewKind, content, filePath],
  );

  const tableResult = useMemo(() => {
    if (previewKind !== 'csv') return null;
    const delimiter: ',' | '\t' = filePath.toLowerCase().endsWith('.tsv') ? '\t' : ',';
    return parseDelimitedTable(content, delimiter, 500);
  }, [previewKind, content, filePath]);

  const sanitizedSvg = useMemo(
    () => (previewKind === 'svg' ? sanitizeSvgMarkup(content) : null),
    [previewKind, content],
  );

  if (previewKind === 'markdown') {
    return (
      <div
        data-testid="reader-markdown-preview"
        onContextMenu={onContextMenu}
        className="mx-auto max-w-4xl px-6 py-5 font-sans text-[13.5px] leading-[1.7]"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h1
                className="mb-3 border-b pb-1.5 text-xl font-bold"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2
                className="mb-2 mt-5 border-b pb-1 text-lg font-semibold"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {children}
              </h2>
            ),
            h3: ({ children }) => <h3 className="mb-1.5 mt-4 text-base font-semibold">{children}</h3>,
            p: ({ children }) => <p className="my-2">{children}</p>,
            ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-6">{children}</ul>,
            ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-6">{children}</ol>,
            blockquote: ({ children }) => (
              <blockquote
                className="my-3 border-l-2 pl-3 italic"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {children}
              </blockquote>
            ),
            pre: ({ children }) => (
              <pre
                className="my-3 overflow-x-auto rounded-lg border p-3 font-mono text-[12px] leading-[1.55]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                }}
              >
                {children}
              </pre>
            ),
            code: ({ className, children }) =>
              className ? (
                <code className={className}>{children}</code>
              ) : (
                <code
                  className="rounded border px-1 py-0.5 font-mono text-[12px]"
                  style={{
                    backgroundColor: 'var(--mo-chip-file-bg)',
                    borderColor: 'var(--mo-chip-file-border)',
                    color: 'var(--mo-chip-file-fg)',
                  }}
                >
                  {children}
                </code>
              ),
            table: ({ children }) => <ReaderMarkdownTable>{children}</ReaderMarkdownTable>,
            thead: ({ children }) => (
              <thead style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>{children}</thead>
            ),
            th: ({ children }) => (
              <th
                className="border-b px-3 py-1.5 align-top font-semibold break-words [overflow-wrap:anywhere]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td
                className="border-b px-3 py-1.5 align-top break-words [overflow-wrap:anywhere]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {children}
              </td>
            ),
            a: ({ href, children }) => (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-dotted underline-offset-2"
                style={{ color: 'var(--mo-tone-accent-fg)' }}
              >
                {children}
              </a>
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    );
  }

  if (previewKind === 'html') {
    return (
      <div className="flex h-full min-h-[420px] flex-col">
        <iframe
          data-testid="reader-html-preview"
          title={filePath}
          sandbox="allow-scripts allow-forms"
          srcDoc={wrapHtmlForSandboxPreview(content)}
          className="h-full min-h-[420px] w-full flex-1 border-0 bg-white"
        />
      </div>
    );
  }

  if (previewKind === 'svg') {
    return (
      <div
        data-testid="reader-svg-preview"
        onContextMenu={onContextMenu}
        className="flex h-full min-h-[360px] items-center justify-center overflow-auto p-6 [&_svg]:max-h-[540px] [&_svg]:max-w-full"
        style={{
          backgroundImage:
            'linear-gradient(45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.08) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.08) 75%)',
          backgroundSize: '18px 18px',
          backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
        }}
        dangerouslySetInnerHTML={{ __html: sanitizedSvg ?? '' }}
      />
    );
  }

  if (previewKind === 'json' && jsonResult) {
    return (
      <div data-testid="reader-json-preview" onContextMenu={onContextMenu} className="flex h-full min-h-0 flex-col">
        {jsonResult.parseError && (
          <div
            className="mx-4 mt-3 rounded-lg border px-3 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--mo-tone-warning-bg)',
              borderColor: 'var(--mo-tone-warning-border)',
              color: 'var(--mo-tone-warning-fg)',
            }}
          >
            {t('gitStudio.reader.previewJsonError', { error: jsonResult.parseError })}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <JsonSyntaxHighlighter code={jsonResult.formatted} />
        </div>
      </div>
    );
  }

  if (previewKind === 'csv' && tableResult) {
    return (
      <div data-testid="reader-csv-preview" onContextMenu={onContextMenu} className="flex h-full min-h-0 flex-col">
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <span className="tabular-nums">
            {t('gitStudio.reader.previewCsvSummary', {
              rows: tableResult.totalRows,
              cols: tableResult.headers.length,
            })}
          </span>
          {tableResult.truncated && (
            <span
              className="rounded-full border px-2 py-0.5 text-[10px]"
              style={{
                backgroundColor: 'var(--mo-tone-warning-bg)',
                borderColor: 'var(--mo-tone-warning-border)',
                color: 'var(--mo-tone-warning-fg)',
              }}
            >
              {t('gitStudio.reader.previewTruncated', { shown: tableResult.rows.length })}
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
              <tr>
                <th
                  className="w-11 border-b border-r px-2.5 py-1.5 text-right font-mono text-[10.5px] font-medium tabular-nums"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  #
                </th>
                {tableResult.headers.map((header, idx) => (
                  <th
                    key={`${header}-${idx}`}
                    className="border-b border-r px-3 py-1.5 font-semibold whitespace-nowrap last:border-r-0"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableResult.rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--mo-bg-hover)]">
                  <td
                    className="border-b border-r px-2.5 py-1 text-right font-mono text-[10.5px] tabular-nums"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                  >
                    {rIdx + 1}
                  </td>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="max-w-[320px] truncate border-b border-r px-3 py-1 last:border-r-0"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      title={cell}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (previewKind === 'image') {
    if (virtualDataUrl) {
      return (
        <div className="flex h-full min-h-[360px] flex-col gap-2 p-4">
          <div
            className="flex min-h-[280px] flex-1 items-center justify-center overflow-auto rounded-lg border p-3"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundImage:
                'linear-gradient(45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.08) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.08) 75%)',
              backgroundSize: '18px 18px',
              backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
            }}
          >
            <img
              src={virtualDataUrl}
              alt={filePath}
              data-testid="reader-image-preview"
              onClick={() => setImgZoomed((z) => !z)}
              className={
                imgZoomed
                  ? 'max-w-none cursor-zoom-out rounded shadow-sm'
                  : 'max-h-[560px] max-w-full cursor-zoom-in rounded object-contain shadow-sm'
              }
            />
          </div>
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <button
              type="button"
              onClick={() => setImgZoomed((z) => !z)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {imgZoomed ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              <span>{imgZoomed ? t('inspector.fitScreen') : t('inspector.actualSize')}</span>
            </button>
            <span className="tabular-nums">{formatAttachmentSize(sizeBytes)}</span>
          </div>
        </div>
      );
    }
    return (
      <div className="h-full min-h-[360px] p-4">
        <WorkspaceMediaPreview
          workspaceRoot={rootPath}
          relativePath={filePath}
          sizeBytes={sizeBytes}
          kind="image"
        />
      </div>
    );
  }

  if (previewKind === 'model3d') {
    return (
      <div className="h-full min-h-[420px] p-4">
        <WorkspaceMediaPreview
          workspaceRoot={rootPath}
          relativePath={filePath}
          sizeBytes={sizeBytes}
          kind="model3d"
        />
      </div>
    );
  }

  // PDF preview
  const pdfSrc = virtualDataUrl || buildRawWorkspaceFileUrl(resolved.root, resolved.relPath);
  const pdfDownloadUrl =
    virtualDataUrl || buildRawWorkspaceFileUrl(resolved.root, resolved.relPath, 0, true);
  return (
    <div className="flex h-full min-h-[480px] flex-col">
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-elevated)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-danger-icon)' }} />
          <span className="truncate font-mono">{resolved.fileName}</span>
          <span className="shrink-0 tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
            {formatAttachmentSize(sizeBytes)}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isVirtual && (
            <button
              type="button"
              onClick={() => void openWorkspaceFileNative(resolved.root, resolved.relPath, false)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <ExternalLink className="h-3 w-3" />
              <span>{t('gitStudio.reader.openNative')}</span>
            </button>
          )}
          <a
            href={pdfDownloadUrl}
            download={resolved.fileName}
            className="mo-hover inline-flex h-6 items-center gap-1 rounded border px-2 font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Download className="h-3 w-3" />
            <span>{t('common.download')}</span>
          </a>
        </div>
      </div>
      <iframe
        data-testid="reader-pdf-preview"
        title={filePath}
        src={pdfSrc}
        className="h-full min-h-[460px] w-full flex-1 border-0 bg-white"
      />
    </div>
  );
}
