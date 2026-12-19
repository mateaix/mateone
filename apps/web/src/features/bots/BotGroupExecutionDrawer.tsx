import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Clock, Copy, Cpu, MessageSquareQuote, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { CompanionAvatar } from './CompanionAvatar';
import { parseGroupMessageMeta } from './companionUxStore';
import type { BotGroupMessage, NormalizedBotProfile } from './companionTypes';

export function BotGroupExecutionDrawer({
  open,
  message,
  botInfo,
  onClose,
}: {
  open: boolean;
  message: BotGroupMessage | null;
  botInfo: NormalizedBotProfile | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !message) return null;

  const meta = parseGroupMessageMeta(message.metadataJson);
  const durationLabel =
    typeof meta.durationMs === 'number'
      ? meta.durationMs >= 1000
        ? `${(meta.durationMs / 1000).toFixed(1)}s`
        : `${meta.durationMs}ms`
      : '—';

  const handleCopy = async () => {
    await copyTextToClipboard(message.contentText);
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        data-testid="group-exec-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('companionUx.group.traceTitle')}
        className="flex h-full w-full max-w-md flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <header
          className="flex h-14 shrink-0 items-center justify-between border-b px-4"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-8 w-8 shrink-0">
              <CompanionAvatar
                emoji={botInfo?.avatar.emoji}
                color={botInfo?.avatar.color}
                name={botInfo?.name ?? message.senderId}
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{botInfo?.name ?? message.senderId}</div>
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('companionUx.group.traceTitle')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label={t('common.cancel')}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <Cpu className="h-3 w-3" />
                <span>{t('companionUx.group.traceEngine')}</span>
              </div>
              <div className="mt-1 truncate font-mono text-[11px] font-semibold">
                {meta.engine ?? botInfo?.defaultHarness ?? '—'}
              </div>
            </div>
            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <Clock className="h-3 w-3" />
                <span>{t('companionUx.group.traceDuration')}</span>
              </div>
              <div className="mt-1 font-mono text-[11px] font-semibold">{durationLabel}</div>
            </div>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('companionUx.group.traceTokens')}
            </div>
            <div className="mt-1 font-mono text-[11px]">
              {t('companionUx.group.traceTokensDetail', {
                inTok: meta.inputTokens ?? 0,
                outTok: meta.outputTokens ?? 0,
              })}
            </div>
          </div>

          {meta.quote && (
            <div
              className="space-y-1 rounded-xl border p-3"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center gap-1 text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                <MessageSquareQuote className="h-3 w-3" />
                <span>{t('companionUx.group.traceQuote')}</span>
              </div>
              <div className="text-[11px] font-semibold">{meta.quote.senderName}</div>
              <div className="whitespace-pre-wrap text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {meta.quote.excerpt}
              </div>
            </div>
          )}

          {meta.promptPreview && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold">{t('companionUx.group.tracePrompt')}</div>
              <pre
                className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[10px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {meta.promptPreview}
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold">{t('companionUx.group.traceOutput')}</span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t('roi.copiedBtn') : t('companionUx.group.copyOutput')}</span>
              </button>
            </div>
            <pre
              className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[10px] leading-relaxed"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {message.contentText}
            </pre>
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
