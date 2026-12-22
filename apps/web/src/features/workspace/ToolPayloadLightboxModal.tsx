import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, Copy, Loader2, Wrench, X, XCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { formatToolCallDisplay, formatToolInputForModal } from './toolCallDisplay';
import { formatToolPayloadForDisplay } from './workGroupSummary';

export interface ToolPayloadPreview {
  name: string;
  rawName?: string;
  status: string;
  input?: string;
  output?: string;
}

function PayloadSection({
  title,
  raw,
  overrideFormatted,
}: {
  title: string;
  raw?: string;
  overrideFormatted?: { text: string; isJson: boolean };
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const formatted = overrideFormatted ?? formatToolPayloadForDisplay(raw);

  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-code-bg)' }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <div className="flex items-center gap-2 font-medium">
          <span>{title}</span>
          {formatted.isJson && (
            <span
              className="rounded px-1.5 py-px font-mono text-[10px]"
              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
            >
              JSON
            </span>
          )}
        </div>
        {formatted.text && (
          <button
            type="button"
            onClick={() => {
              void copyTextToClipboard(formatted.text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
          </button>
        )}
      </div>
      {formatted.text ? (
        <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
          {formatted.text}
        </pre>
      ) : (
        <div className="p-3 text-xs italic" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('tools.payloadEmpty')}
        </div>
      )}
    </div>
  );
}

export function ToolPayloadLightboxModal({
  payload,
  onClose,
}: {
  payload: ToolPayloadPreview | null;
  onClose: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [payload, onClose]);

  if (!payload) return null;

  const statusIsError = payload.status === 'error';
  const statusIsRunning = payload.status === 'running';
  const sourceName = payload.rawName ?? payload.name;
  const display = formatToolCallDisplay({
    name: sourceName,
    input: payload.input,
    output: payload.output,
  });
  const formattedInput = formatToolInputForModal(sourceName, payload.input);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('tools.payloadTitle')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mo-popover-panel flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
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
            <Wrench className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
            <span className="truncate font-mono text-sm font-semibold">{display.primary}</span>
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: statusIsError
                  ? 'rgba(239, 68, 68, 0.14)'
                  : statusIsRunning
                    ? 'rgba(59, 130, 246, 0.14)'
                    : 'rgba(16, 185, 129, 0.14)',
                color: statusIsError
                  ? 'var(--mo-status-error)'
                  : statusIsRunning
                    ? 'var(--mo-accent-primary)'
                    : 'var(--mo-diff-add-fg)',
              }}
            >
              {statusIsRunning ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : statusIsError ? (
                <XCircle className="h-3 w-3" />
              ) : (
                <CheckCircle2 className="h-3 w-3" />
              )}
              <span>
                {statusIsError
                  ? t('tools.statusError')
                  : statusIsRunning
                    ? t('tools.statusRunning')
                    : t('tools.statusDone')}
              </span>
            </span>
          </div>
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

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <PayloadSection
            title={t('tools.payloadInput')}
            raw={payload.input}
            overrideFormatted={formattedInput}
          />
          <PayloadSection title={t('tools.payloadOutput')} raw={payload.output} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
