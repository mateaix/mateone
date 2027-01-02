import { useEffect, useState } from 'react';
import {
  Check,
  HelpCircle,
  Loader2,
  Pencil,
  SendHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  formatClarificationAnswer,
  type ParsedClarificationCard,
} from './askUserQuestionParser';
import {
  beginDecisionInFlight,
  useDecisionInFlight,
} from './inFlightDecisionStore';

export function AskUserQuestionCard({
  card,
  streaming,
  onSendAnswer,
  onInsertIntoComposer,
  onDismiss,
}: {
  card: ParsedClarificationCard;
  streaming: boolean;
  onSendAnswer: (answer: string) => void | Promise<void | boolean>;
  onInsertIntoComposer: (answer: string) => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const decisionKey = `ask:${card.messageId}`;
  const inFlightAction = useDecisionInFlight(decisionKey);

  useEffect(() => {
    setSelections({});
    setCustomNotes({});
    setSubmitError(null);
  }, [card.messageId]);

  const toggleOption = (questionId: string, optionId: string, multiSelect: boolean) => {
    setSelections((prev) => {
      const current = prev[questionId] ?? [];
      if (!multiSelect) {
        return { ...prev, [questionId]: current.includes(optionId) ? [] : [optionId] };
      }
      return {
        ...prev,
        [questionId]: current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId],
      };
    });
  };

  const formatted = formatClarificationAnswer(card.questions, selections, customNotes);
  const isSubmitting = inFlightAction !== null;
  const canSubmit = Boolean(formatted.trim()) && !streaming && !isSubmitting;

  const handleSend = async () => {
    if (!canSubmit || inFlightAction) return;
    setSubmitError(null);
    const release = beginDecisionInFlight(decisionKey, 'send');
    try {
      const res = await onSendAnswer(formatted);
      if (res === false) {
        setSubmitError(t('askCard.submitFailed'));
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('askCard.submitFailed'));
    } finally {
      release();
    }
  };

  return (
    <div
      data-testid="ask-user-question-card"
      className="mt-3 overflow-hidden rounded-2xl border p-3.5 text-xs shadow-sm"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-composer-border-focus)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-semibold">
          <HelpCircle
            className="h-4 w-4 shrink-0"
            style={{ color: 'var(--mo-accent-primary)' }}
          />
          <span className="truncate">{t('askCard.title')}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss question card"
          className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3">
        {card.questions.map((q) => {
          const picked = selections[q.id] ?? [];
          return (
            <div key={q.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-medium leading-snug">{q.prompt}</span>
                {q.multiSelect && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {t('askCard.multiHint')}
                  </span>
                )}
              </div>

              <div className="grid gap-1.5 sm:grid-cols-2">
                {q.options.map((opt) => {
                  const selected = picked.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(q.id, opt.id, q.multiSelect)}
                      className="mo-hover flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-left transition-colors"
                      style={{
                        backgroundColor: selected
                          ? 'rgba(59, 130, 246, 0.12)'
                          : 'var(--mo-bg-canvas)',
                        borderColor: selected
                          ? 'var(--mo-accent-primary)'
                          : 'var(--mo-border-default)',
                      }}
                    >
                      <span
                        className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center border ${
                          q.multiSelect ? 'rounded-sm' : 'rounded-full'
                        }`}
                        style={{
                          borderColor: selected
                            ? 'var(--mo-accent-primary)'
                            : 'var(--mo-border-focus)',
                          backgroundColor: selected ? 'var(--mo-accent-primary)' : 'transparent',
                          color: '#ffffff',
                        }}
                      >
                        {selected && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium leading-snug">{opt.label}</span>
                          {opt.recommended && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px text-[9.5px] font-medium"
                              style={{
                                backgroundColor: 'var(--mo-tone-success-bg)',
                                borderColor: 'var(--mo-tone-success-border)',
                                color: 'var(--mo-tone-success-fg)',
                              }}
                            >
                              <Sparkles className="h-2.5 w-2.5" />
                              <span>{t('askCard.recommended')}</span>
                            </span>
                          )}
                        </div>
                        {opt.description && (
                          <div
                            className="mt-0.5 text-[11px] leading-snug"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={customNotes[q.id] ?? ''}
                onChange={(e) => setCustomNotes((prev) => ({ ...prev, [q.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && canSubmit) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={t('askCard.otherPlaceholder')}
                className="w-full rounded-xl border px-3 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
            </div>
          );
        })}
      </div>

      {submitError && (
        <div
          data-testid="ask-card-error"
          className="mt-2.5 rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: 'rgba(239, 68, 68, 0.35)',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            color: '#ef4444',
          }}
        >
          {submitError}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => onInsertIntoComposer(formatted)}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Pencil className="h-3 w-3" />
          <span>{t('askCard.insertBtn')}</span>
        </button>
        <button
          type="button"
          data-testid="ask-card-send-btn"
          disabled={!canSubmit}
          onClick={() => void handleSend()}
          className="mo-send-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-3 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>{t('askCard.submitting')}</span>
            </>
          ) : (
            <>
              <SendHorizontal className="h-3 w-3" />
              <span>{t('askCard.sendBtn')}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
