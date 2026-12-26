import { ArrowDown, ArrowUp } from 'lucide-react';
import { useI18n } from '../../i18n';

export function PrevUserMessageJumpChip({
  previewText,
  onJump,
}: {
  previewText: string | null;
  onJump: () => void;
}) {
  const { t } = useI18n();
  if (!previewText) return null;

  return (
    <div className="pointer-events-none sticky top-0 z-20 h-0 overflow-visible">
      <div
        className="flex justify-center px-4 pb-3 pt-2"
        style={{
          background:
            'linear-gradient(to bottom, color-mix(in srgb, var(--mo-bg-canvas) 94%, transparent) 0%, color-mix(in srgb, var(--mo-bg-canvas) 55%, transparent) 65%, transparent 100%)',
        }}
      >
        <button
          type="button"
          data-testid="prev-prompt-jump-chip"
          onClick={onJump}
          className="mo-popover-panel pointer-events-auto inline-flex max-w-[340px] cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium shadow-sm backdrop-blur-md transition-transform hover:-translate-y-px"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            color: 'var(--mo-fg-secondary)',
          }}
          title={t('stream.prevPromptJump')}
        >
          <ArrowUp className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <span className="truncate">{previewText}</span>
        </button>
      </div>
    </div>
  );
}

export function JumpToBottomPill({
  visible,
  hasNewContent,
  streaming,
  onJumpToBottom,
}: {
  visible: boolean;
  hasNewContent: boolean;
  streaming: boolean;
  onJumpToBottom: () => void;
}) {
  const { t } = useI18n();
  if (!visible) return null;

  const showNewBadge = streaming || hasNewContent;

  return (
    <button
      type="button"
      data-testid="jump-to-bottom-pill"
      onClick={onJumpToBottom}
      className={`mo-hover absolute -top-9 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center justify-center gap-1.5 rounded-full border shadow-md ${
        showNewBadge ? 'h-8 px-3 text-[11px] font-medium' : 'h-8 w-8'
      }`}
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: showNewBadge ? 'var(--mo-accent-primary)' : 'var(--mo-composer-border)',
        color: showNewBadge ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
      }}
      aria-label={showNewBadge ? t('stream.newResponseJump') : t('chat.scrollToBottom')}
      title={showNewBadge ? t('stream.newResponseJump') : t('chat.scrollToBottom')}
    >
      {showNewBadge && (
        <>
          <span
            className="h-1.5 w-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          />
          <span>{t('stream.newResponseJump')}</span>
        </>
      )}
      <ArrowDown className="h-3.5 w-3.5 shrink-0" />
    </button>
  );
}
