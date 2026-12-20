import { AlertCircle, CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiButton, UiInput } from '../../components/ui';
import { parseUserDisplayParts, type InlineSetupCardItem } from './workspaceTypes';

export interface WorkspaceInlineSetupCardProps {
  card: InlineSetupCardItem;
  isZh?: boolean;
  onDismiss: (cardId: string) => void;
  onEditField: (cardId: string, fieldKey: string, val: string) => void;
  onExecute: (cardId: string) => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onOpenSession?: (sessionId: string) => void;
}

export function WorkspaceInlineSetupCard({
  card,
  onDismiss,
  onEditField,
  onExecute,
  onStartCompanionChat,
  onOpenSession,
}: WorkspaceInlineSetupCardProps) {
  const { t } = useI18n();
  const isDestructive = Boolean(card.plan.destructive);
  const confirmKey = card.plan.confirmFieldKey;
  const expectedConfirm = card.plan.expectedConfirmValue;
  const confirmMismatch = Boolean(
    isDestructive &&
      confirmKey &&
      expectedConfirm &&
      (card.editedValues[confirmKey] ?? '').trim() !== expectedConfirm,
  );
  const isCompanionAction =
    card.plan.kind === 'bot_update' ||
    card.plan.kind === 'bot_toggle_status' ||
    card.plan.kind === 'bot_memory_add';
  const displayPrompt = parseUserDisplayParts(card.userPrompt).bodyText || card.userPrompt;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <div
          className="mo-user-bubble max-w-[82%] overflow-hidden rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {displayPrompt}
        </div>
      </div>

      <div className="flex items-start gap-3">
        <div
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
        </div>
        <div
          data-testid="inline-setup-card"
          data-plan-kind={card.plan.kind}
          className={`min-w-0 flex-1 space-y-3 rounded-2xl border p-4 text-xs ${
            isDestructive ? 'border-red-500/45 bg-red-500/5' : ''
          }`}
          style={{
            backgroundColor: isDestructive ? undefined : 'var(--mo-composer-bg)',
            borderColor: isDestructive ? undefined : 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {card.plan.title}
              </div>
              <div className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {card.plan.summary}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(card.id)}
              className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label={t('setupCard.closeCard')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {card.plan.fields.length > 0 && !card.result && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {card.plan.fields.map((field) => (
                <label key={field.key} className="space-y-1 text-[11px]">
                  <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {field.label}
                  </span>
                  <UiInput
                    data-testid={`inline-setup-field-${field.key}`}
                    type={field.masked ? 'password' : 'text'}
                    value={card.editedValues[field.key] ?? field.value}
                    placeholder={field.placeholder}
                    readOnly={field.editable === false}
                    onChange={(e) => {
                      if (field.editable !== false) {
                        onEditField(card.id, field.key, e.target.value);
                      }
                    }}
                    className={`font-mono text-[11px] ${field.editable === false ? 'opacity-70' : ''}`}
                  />
                </label>
              ))}
            </div>
          )}

          {card.result && (
            <div
              className={`rounded-xl border px-3 py-2.5 text-xs ${
                card.result.ok
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              }`}
            >
              <div className="flex items-start gap-2 font-medium">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{card.result.message}</span>
              </div>
              {card.result.details && card.result.details.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 pl-5">
                  {card.result.details.map((line) => (
                    <span
                      key={line}
                      className="rounded-full border border-current/20 bg-black/5 px-2 py-0.5 font-mono text-[10px] dark:bg-white/5"
                    >
                      {line}
                    </span>
                  ))}
                </div>
              )}
              {(card.result.createdBot && onStartCompanionChat) ||
              (card.result.createdSessionId && onOpenSession) ? (
                <div className="mt-2.5 flex flex-wrap gap-2 pl-5">
                  {card.result.createdBot && onStartCompanionChat && (
                    <UiButton
                      variant="primary"
                      size="sm"
                      onClick={() => onStartCompanionChat(card.result!.createdBot!)}
                    >
                      <span>
                        {t('setupCard.chatWithBot', { name: card.result.createdBot.name })}
                      </span>
                    </UiButton>
                  )}
                  {card.result.createdSessionId && onOpenSession && (
                    <UiButton
                      variant="primary"
                      size="sm"
                      onClick={() => onOpenSession(card.result!.createdSessionId!)}
                    >
                      <span>{t('setupCard.openTaskBtn')}</span>
                    </UiButton>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {card.error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{card.error}</span>
            </div>
          )}

          {card.plan.missingHint && !card.result && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              {card.plan.missingHint}
            </div>
          )}

          {!card.result && card.plan.kind !== 'help' && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {confirmMismatch && (
                <span className="mr-auto text-[11px] text-red-600 dark:text-red-400">
                  {t('companionUx2.control.deleteTypeHint', { name: expectedConfirm ?? '' })}
                </span>
              )}
              <UiButton
                data-testid="inline-setup-confirm-btn"
                variant={isDestructive ? 'danger' : 'primary'}
                size="sm"
                className={isDestructive ? 'border border-red-500/45 bg-red-500/10 font-medium' : undefined}
                disabled={card.executing || confirmMismatch || Boolean(card.plan.missingHint)}
                onClick={() => onExecute(card.id)}
              >
                {card.executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {card.executing
                    ? t('setupCard.statusRunning')
                    : isDestructive
                      ? t('companionUx2.control.deleteBtn')
                      : isCompanionAction
                        ? t('companionUx2.control.confirmApply')
                        : card.plan.kind === 'bot_create' ||
                            card.plan.kind === 'task_create' ||
                            card.plan.kind === 'goal_create' ||
                            card.plan.kind === 'schedule_create'
                          ? t('setupCard.confirmCreate')
                          : t('setupCard.confirmTest')}
                </span>
              </UiButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
