import { useEffect, useRef, useState } from 'react';
import { SendHorizontal, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { mergeDictationTranscript } from './useVoiceDictation';
import { VoiceInputButton } from './VoiceInputButton';

export interface InlineUserMessageEditorProps {
  initialText: string;
  subsequentCount: number;
  busy?: boolean;
  onCancel: () => void;
  onSaveAndResend: (nextText: string) => Promise<void> | void;
}

export function InlineUserMessageEditor({
  initialText,
  subsequentCount,
  busy = false,
  onCancel,
  onSaveAndResend,
}: InlineUserMessageEditorProps) {
  const { t } = useI18n();
  const [text, setText] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.style.height = 'auto';
    el.style.height = `${Math.min(320, el.scrollHeight)}px`;
  }, []);

  const canSave = Boolean(text.trim()) && !busy;

  const submit = () => {
    if (!canSave) return;
    void onSaveAndResend(text.trim());
  };

  return (
    <div
      data-testid="inline-user-msg-editor"
      className="w-full min-w-[260px] max-w-[82%] space-y-2 rounded-2xl border p-3 sm:min-w-[420px]"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border-focus)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <textarea
        ref={textareaRef}
        value={text}
        disabled={busy}
        onChange={(e) => {
          setText(e.target.value);
          e.target.style.height = 'auto';
          e.target.style.height = `${Math.min(320, e.target.scrollHeight)}px`;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onCancel();
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={t('chat.inlineEditPlaceholder')}
        rows={2}
        className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {subsequentCount > 0
            ? t('chat.inlineEditReplaceHint', { count: subsequentCount })
            : t('chat.inlineEditShortcutHint')}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <VoiceInputButton
            compact
            disabled={busy}
            onTranscript={(chunk) => {
              const caret = textareaRef.current?.selectionStart ?? text.length;
              const merged = mergeDictationTranscript(text, caret, chunk);
              setText(merged.text);
              setTimeout(() => {
                const el = textareaRef.current;
                if (!el) return;
                el.focus();
                el.setSelectionRange(merged.nextCaret, merged.nextCaret);
                el.style.height = 'auto';
                el.style.height = `${Math.min(320, el.scrollHeight)}px`;
              }, 0);
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <X className="h-3 w-3" />
            <span>{t('common.cancel')}</span>
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={submit}
            data-testid="inline-user-msg-save"
            className="mo-send-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-45"
          >
            <SendHorizontal className="h-3 w-3" />
            <span>{t('chat.inlineEditSave')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
