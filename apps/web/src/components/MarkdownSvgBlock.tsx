import { useMemo, useState } from 'react';
import { Check, Copy, Download, Maximize2, Shapes } from 'lucide-react';
import { useI18n } from '../i18n';
import { copyTextToClipboard } from '../lib/clipboard';
import { sanitizeSvgMarkup } from '../lib/svgSanitizer';
import { MermaidLightboxModal } from './MermaidLightboxModal';

export function MarkdownSvgBlock({
  code,
  isStreaming,
}: {
  code: string;
  isStreaming: boolean;
}) {
  const { t } = useI18n();
  const [showSource, setShowSource] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const sanitized = useMemo(
    () => (isStreaming ? null : sanitizeSvgMarkup(code)),
    [code, isStreaming],
  );

  const handleCopy = () => {
    void copyTextToClipboard(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!sanitized) return;
    const blob = new Blob([sanitized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'diagram.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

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
          <Shapes className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
          <span>SVG</span>
        </span>
        <div className="flex items-center gap-1">
          {sanitized && (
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
                onClick={handleDownload}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
                title={t('richCard.downloadSvg')}
                aria-label={t('richCard.downloadSvg')}
              >
                <Download className="h-3 w-3" />
              </button>
              <button
                type="button"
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

      {sanitized && !showSource ? (
        <div
          onClick={() => setLightboxOpen(true)}
          title={t('richCard.fullscreen')}
          className="cursor-zoom-in overflow-x-auto p-4 [&_svg]:mx-auto [&_svg]:max-h-[420px] [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: sanitized }}
        />
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">{code}</pre>
      )}

      <MermaidLightboxModal
        svg={lightboxOpen ? sanitized : null}
        source={code}
        title={t('richCard.svgTitle')}
        downloadFilename="diagram.svg"
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}
