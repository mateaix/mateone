import { useEffect, type MutableRefObject } from 'react';
import { Mic, MicOff, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { mapLocaleToSpeechLang, useVoiceDictation } from './useVoiceDictation';

export interface VoiceInputControlHandle {
  stop: () => void;
  cancel: () => void;
  flushInterimAndStop: () => string;
  isRecording: () => boolean;
}

export function ComposerRecordingBars({ active = true }: { active?: boolean }) {
  return (
    <span
      className={`mo-voice-bars inline-flex h-3 items-center gap-[2px] ${active ? 'is-active' : ''}`}
      aria-hidden="true"
    >
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

export interface VoiceInputButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
  compact?: boolean;
  onFocusTarget?: () => void;
  onRecordingChange?: (recording: boolean) => void;
  controlRef?: MutableRefObject<VoiceInputControlHandle | null>;
}

export function VoiceInputButton({
  onTranscript,
  disabled = false,
  compact = false,
  onFocusTarget,
  onRecordingChange,
  controlRef,
}: VoiceInputButtonProps) {
  const { locale, t } = useI18n();
  const {
    supported,
    recording,
    interimText,
    error,
    stop,
    cancel,
    flushInterimAndStop,
    toggle,
    dismissError,
  } = useVoiceDictation({
    lang: mapLocaleToSpeechLang(locale),
    onFinalTranscript: onTranscript,
  });

  useEffect(() => {
    onRecordingChange?.(recording);
  }, [recording, onRecordingChange]);

  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      stop,
      cancel,
      flushInterimAndStop,
      isRecording: () => recording,
    };
    return () => {
      controlRef.current = null;
    };
  }, [controlRef, stop, cancel, flushInterimAndStop, recording]);

  const errorLabel =
    error === 'unsupported'
      ? t('voice.unsupported')
      : error === 'permission-denied'
        ? t('voice.permissionDenied')
        : error === 'no-speech'
          ? t('voice.noSpeech')
          : error
            ? t('voice.error')
            : null;

  const title = recording
    ? t('voice.stopTitle')
    : !supported
      ? t('voice.unsupported')
      : t('voice.startTitle');

  return (
    <div className="relative inline-flex shrink-0 items-center">
      {(recording || errorLabel) && (
        <div
          className="mo-popover-panel absolute bottom-9 right-0 z-40 flex max-w-[260px] items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px] shadow-md"
          style={{
            color: errorLabel ? '#ef4444' : 'var(--mo-fg-primary)',
          }}
        >
          {recording ? (
            <>
              <ComposerRecordingBars active />
              <span className="truncate" style={{ color: interimText ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)' }}>
                {interimText || t('voice.listening')}
              </span>
            </>
          ) : (
            <>
              <span className="truncate">{errorLabel}</span>
              <button
                type="button"
                onClick={dismissError}
                className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
                aria-label={t('common.close')}
              >
                <X className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={disabled}
        data-testid={compact ? 'inline-voice-btn' : 'composer-voice-btn'}
        onClick={() => {
          toggle();
          onFocusTarget?.();
        }}
        aria-pressed={recording}
        aria-label={title}
        title={title}
        className={`mo-hover inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          recording ? 'h-7 px-2' : compact ? 'h-7 w-7' : 'h-7 w-7'
        }`}
        style={{
          backgroundColor: recording ? 'rgba(239, 68, 68, 0.14)' : 'var(--mo-pill-bg)',
          borderColor: recording ? 'rgba(239, 68, 68, 0.45)' : 'transparent',
          color: recording ? '#ef4444' : 'var(--mo-fg-secondary)',
        }}
      >
        {recording ? (
          <>
            <ComposerRecordingBars active />
            {!compact && <span className="text-[10px] font-medium">{t('common.stop')}</span>}
          </>
        ) : !supported ? (
          <MicOff className="h-3.5 w-3.5 opacity-60" />
        ) : (
          <Mic className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
