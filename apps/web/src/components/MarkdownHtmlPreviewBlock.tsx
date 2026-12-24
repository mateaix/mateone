import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  Globe,
  Maximize2,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  downloadTextFile,
  extractHtmlTitle,
  slugifyDeliverableFilename,
  wrapHtmlForSandboxPreview,
} from '../features/workspace/deliverableArtifacts';

export function HtmlPreviewLightboxModal({
  open,
  title,
  code,
  onClose,
}: {
  open: boolean;
  title: string;
  code: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const wrappedHtml = useMemo(() => wrapHtmlForSandboxPreview(code), [code]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleDownload = () => {
    downloadTextFile(
      slugifyDeliverableFilename(title, 'html'),
      wrappedHtml,
      'text/html;charset=utf-8',
    );
  };

  return createPortal(
    <div
      data-testid="html-preview-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[90] flex flex-col bg-black/70 p-3 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mx-auto flex h-full w-full max-w-[1280px] flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div
          className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
            <span className="truncate text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {title}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              className="inline-flex items-center rounded-lg border p-0.5"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                title={t('deliverable.desktopView')}
                aria-label={t('deliverable.desktopView')}
                className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-md"
                style={{
                  backgroundColor: viewport === 'desktop' ? 'var(--mo-send-bg)' : 'transparent',
                  color: viewport === 'desktop' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                title={t('deliverable.mobileView')}
                aria-label={t('deliverable.mobileView')}
                className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-md"
                style={{
                  backgroundColor: viewport === 'mobile' ? 'var(--mo-send-bg)' : 'transparent',
                  color: viewport === 'mobile' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownload}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('deliverable.downloadHtml')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div
          className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto p-4"
          style={{ backgroundColor: 'var(--mo-bg-canvas)' }}
        >
          <iframe
            title={title}
            sandbox="allow-scripts allow-forms"
            srcDoc={wrappedHtml}
            className={`h-full border bg-white transition-all duration-200 ${
              viewport === 'mobile'
                ? 'w-[390px] max-w-full rounded-2xl border-slate-300 shadow-lg'
                : 'w-full rounded-xl border-slate-200'
            }`}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function MarkdownHtmlPreviewBlock({
  code,
  isStreaming,
}: {
  code: string;
  isStreaming: boolean;
}) {
  const { t } = useI18n();
  const [showSource, setShowSource] = useState(false);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const title = useMemo(
    () => extractHtmlTitle(code, t('deliverable.htmlFallbackTitle')),
    [code, t],
  );
  const wrappedHtml = useMemo(
    () => (isStreaming ? '' : wrapHtmlForSandboxPreview(code)),
    [code, isStreaming],
  );

  const handleCopy = () => {
    void copyTextToClipboard(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    downloadTextFile(
      slugifyDeliverableFilename(title, 'html'),
      wrapHtmlForSandboxPreview(code),
      'text/html;charset=utf-8',
    );
  };

  return (
    <div
      data-testid="html-preview-block"
      className="my-3 overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-code-bg)' }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <span className="truncate" style={{ color: 'var(--mo-fg-primary)' }}>
            {title}
          </span>
          <span
            className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] leading-none"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            HTML
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!isStreaming && !showSource && (
            <>
              <button
                type="button"
                data-testid="html-preview-viewport-desktop"
                onClick={() => setViewport('desktop')}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                style={{
                  backgroundColor: viewport === 'desktop' ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: viewport === 'desktop' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
                title={t('deliverable.desktopView')}
                aria-label={t('deliverable.desktopView')}
              >
                <Monitor className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid="html-preview-viewport-mobile"
                onClick={() => setViewport('mobile')}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                style={{
                  backgroundColor: viewport === 'mobile' ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: viewport === 'mobile' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
                title={t('deliverable.mobileView')}
                aria-label={t('deliverable.mobileView')}
              >
                <Smartphone className="h-3 w-3" />
              </button>
            </>
          )}
          {!isStreaming && (
            <>
              <button
                type="button"
                data-testid="html-preview-fullscreen"
                onClick={() => setLightboxOpen(true)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                title={t('deliverable.fullscreenPreview')}
                aria-label={t('deliverable.fullscreenPreview')}
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid="html-preview-download"
                onClick={handleDownload}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                title={t('deliverable.downloadHtml')}
                aria-label={t('deliverable.downloadHtml')}
              >
                <Download className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid="html-preview-toggle-source"
                onClick={() => setShowSource((v) => !v)}
                className="mo-hover cursor-pointer rounded px-2 py-0.5 text-[11px]"
              >
                {showSource ? t('richCard.previewView') : t('richCard.sourceView')}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
          </button>
        </div>
      </div>

      {!isStreaming && !showSource ? (
        <div
          className="overflow-x-auto p-2.5"
          style={{ backgroundColor: 'var(--mo-bg-canvas)' }}
        >
          <iframe
            title={title}
            sandbox="allow-scripts allow-forms"
            srcDoc={wrappedHtml}
            className={`block h-[460px] border bg-white transition-all duration-200 ${
              viewport === 'mobile'
                ? 'mx-auto w-[390px] max-w-full rounded-2xl border-slate-300 shadow-md'
                : 'w-full rounded-lg border-slate-200'
            }`}
          />
        </div>
      ) : (
        <pre className="max-h-[420px] overflow-auto p-3 font-mono text-[12px] leading-relaxed">
          {code}
        </pre>
      )}

      <HtmlPreviewLightboxModal
        open={lightboxOpen}
        title={title}
        code={code}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}
