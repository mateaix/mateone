import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Expand, FileText, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { countPasteLines } from './composerLongPaste';

export interface PastedTextPreviewModalProps {
  open: boolean;
  title: string;
  content: string;
  lineCount?: number;
  onClose: () => void;
  onExpandToInput?: () => void;
  onRemove?: () => void;
}

export function PastedTextPreviewModal({
  open,
  title,
  content,
  lineCount,
  onClose,
  onExpandToInput,
  onRemove,
}: PastedTextPreviewModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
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

  if (!open) return null;

  const lines = lineCount ?? countPasteLines(content);

  const handleCopy = () => {
    void copyTextToClipboard(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('composer.pastedTextPreviewTitle')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mo-popover-panel flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
            <span className="truncate text-sm font-medium">{title}</span>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('composer.pastedTextLines', { lines })} · {content.length.toLocaleString()} chars
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleCopy}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
            </button>
            {onExpandToInput && (
              <button
                type="button"
                onClick={onExpandToInput}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Expand className="h-3 w-3" />
                <span>{t('composer.pastedTextExpandBtn')}</span>
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                style={{
                  borderColor: 'rgba(239, 68, 68, 0.3)',
                  color: 'var(--mo-status-error)',
                }}
                aria-label={`${t('common.remove')} ${title}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div
          className="min-h-0 flex-1 overflow-auto p-4"
          style={{ backgroundColor: 'var(--mo-code-bg)' }}
        >
          <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
            {content}
          </pre>
        </div>
      </div>
    </div>,
    document.body,
  );
}
