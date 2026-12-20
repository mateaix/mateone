import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, ChevronDown, Keyboard, ListPlus, Zap } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  DELIVERY_PREFS_UPDATED_EVENT,
  saveComposerDeliveryPrefs,
  type ComposerDeliveryPrefs,
  type StreamingFollowUpMode,
} from './composerDeliveryPrefs';

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');
}

export function SendDeliveryControls({
  streaming,
  hasPayload,
  prefs,
  onPrefsChange,
  onQueue,
  onSteer,
}: {
  streaming: boolean;
  hasPayload: boolean;
  prefs: ComposerDeliveryPrefs;
  onPrefsChange: (next: ComposerDeliveryPrefs) => void;
  onQueue: () => void;
  onSteer: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const modLabel = isMacPlatform() ? '⌘↵' : 'Ctrl+↵';

  useEffect(() => {
    const sync = (ev: Event) => {
      const next = (ev as CustomEvent<ComposerDeliveryPrefs>).detail;
      if (next) onPrefsChange(next);
    };
    window.addEventListener(DELIVERY_PREFS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(DELIVERY_PREFS_UPDATED_EVENT, sync);
  }, [onPrefsChange]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const primaryMode = prefs.streamingFollowUpMode;
  const altMode: StreamingFollowUpMode = primaryMode === 'steer' ? 'queue' : 'steer';

  const triggerMode = (mode: StreamingFollowUpMode) => {
    setOpen(false);
    if (mode === 'steer') onSteer();
    else onQueue();
  };

  const swapDefaultFollowUp = () => {
    const next = saveComposerDeliveryPrefs({ streamingFollowUpMode: altMode });
    onPrefsChange(next);
  };

  const toggleSendKeyMode = () => {
    const next = saveComposerDeliveryPrefs({
      sendKeyMode: prefs.sendKeyMode === 'enter' ? 'mod-enter' : 'enter',
    });
    onPrefsChange(next);
  };

  if (streaming && hasPayload) {
    const isSteerPrimary = primaryMode === 'steer';
    return (
      <div ref={rootRef} className="relative flex shrink-0 items-center">
        <div
          className="inline-flex h-7 items-center overflow-hidden rounded-full border"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <button
            type="button"
            data-testid="composer-delivery-primary"
            onClick={() => triggerMode(primaryMode)}
            className="mo-hover inline-flex h-full cursor-pointer items-center gap-1 pl-2.5 pr-1.5 text-[11px] font-medium leading-none whitespace-nowrap"
            style={{ color: 'var(--mo-fg-primary)' }}
            title={isSteerPrimary ? t('delivery.steerTitle') : t('composer.queueTitle')}
          >
            {isSteerPrimary ? (
              <Zap className="h-3 w-3 shrink-0" />
            ) : (
              <ListPlus className="h-3 w-3 shrink-0" />
            )}
            <span className="hidden @[440px]:inline">
              {isSteerPrimary ? t('delivery.steerShort') : t('composer.queueShort')}
            </span>
          </button>
          <button
            type="button"
            data-testid="composer-delivery-menu-btn"
            aria-label={t('delivery.menuAria')}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mo-hover inline-flex h-full w-5 cursor-pointer items-center justify-center border-l"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>

        {open && (
          <div
            data-testid="composer-delivery-popover"
            className="absolute right-0 bottom-9 z-40 w-60 rounded-xl border p-1.5 text-xs shadow-lg"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <button
              type="button"
              data-testid="delivery-action-queue"
              onClick={() => triggerMode('queue')}
              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ListPlus className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
                <span>{t('delivery.queueNow')}</span>
              </span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {primaryMode === 'queue'
                  ? prefs.sendKeyMode === 'enter'
                    ? '↵'
                    : modLabel
                  : prefs.sendKeyMode === 'enter'
                    ? modLabel
                    : '—'}
              </span>
            </button>
            <button
              type="button"
              data-testid="delivery-action-steer"
              onClick={() => triggerMode('steer')}
              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Zap className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                <span>{t('delivery.steerNow')}</span>
              </span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {primaryMode === 'steer'
                  ? prefs.sendKeyMode === 'enter'
                    ? '↵'
                    : modLabel
                  : prefs.sendKeyMode === 'enter'
                    ? modLabel
                    : '—'}
              </span>
            </button>
            <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
            <button
              type="button"
              data-testid="delivery-swap-default"
              onClick={swapDefaultFollowUp}
              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px]"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <ArrowUpDown className="h-3 w-3" />
                <span>
                  {t('delivery.swapDefault', {
                    mode: altMode === 'steer' ? t('delivery.steerShort') : t('composer.queueShort'),
                  })}
                </span>
              </span>
            </button>
            <button
              type="button"
              data-testid="delivery-toggle-send-key"
              onClick={toggleSendKeyMode}
              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px]"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Keyboard className="h-3 w-3" />
                <span>{t('delivery.sendKeyLabel')}</span>
              </span>
              <span className="font-mono text-[10px]">
                {prefs.sendKeyMode === 'enter' ? 'Enter' : modLabel}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      data-testid="composer-send-key-toggle"
      onClick={toggleSendKeyMode}
      title={t('delivery.sendKeyToggleTitle', {
        current: prefs.sendKeyMode === 'enter' ? 'Enter' : modLabel,
      })}
      aria-label={t('delivery.sendKeyLabel')}
      className="mo-hover hidden h-7 shrink-0 cursor-pointer items-center rounded-full px-1.5 font-mono text-[10px] leading-none transition-colors @[460px]:inline-flex"
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      {prefs.sendKeyMode === 'enter' ? '↵' : modLabel}
    </button>
  );
}
