import { useEffect, useState } from 'react';
import { PauseCircle, Play, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  clearSessionInterrupted,
  INTERRUPTED_SESSIONS_EVENT,
  isSessionInterrupted,
} from './useStreamBuffer';

export function InterruptedTurnBanner({
  sessionId,
  streaming,
  hasMessages,
  persistedInterrupted = false,
  interruptedMessageId = null,
  onContinue,
}: {
  sessionId: string | null;
  streaming: boolean;
  hasMessages: boolean;
  persistedInterrupted?: boolean;
  interruptedMessageId?: string | null;
  onContinue: () => void;
}) {
  const { t } = useI18n();
  const [interrupted, setInterrupted] = useState(() => isSessionInterrupted(sessionId));
  const [dismissedMsgId, setDismissedMsgId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setInterrupted(isSessionInterrupted(sessionId));
    sync();
    window.addEventListener(INTERRUPTED_SESSIONS_EVENT, sync);
    return () => window.removeEventListener(INTERRUPTED_SESSIONS_EVENT, sync);
  }, [sessionId]);

  useEffect(() => {
    setDismissedMsgId(null);
  }, [sessionId]);

  const showPersisted =
    persistedInterrupted &&
    (!interruptedMessageId || dismissedMsgId !== interruptedMessageId);

  if (streaming || (!interrupted && !showPersisted) || !hasMessages || !sessionId) {
    return null;
  }

  const dismissBanner = () => {
    clearSessionInterrupted(sessionId);
    if (interruptedMessageId) {
      setDismissedMsgId(interruptedMessageId);
    }
  };

  return (
    <div
      data-testid="interrupted-turn-banner"
      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'rgba(245, 158, 11, 0.35)',
        color: 'var(--mo-fg-secondary)',
      }}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <PauseCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span className="truncate">{t('stream.interruptedHint')}</span>
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-testid="interrupted-continue-btn"
          onClick={() => {
            dismissBanner();
            onContinue();
          }}
          className="mo-send-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
        >
          <Play className="h-3 w-3 fill-current" />
          <span>{t('stream.continueBtn')}</span>
        </button>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss"
          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
