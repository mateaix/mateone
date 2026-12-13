import { AlertCircle, CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiButton, UiInput } from '../../components/ui';
import type { InlineSetupCardItem } from './workspaceTypes';

export interface WorkspaceInlineSetupCardProps {
  card: InlineSetupCardItem;
  isZh: boolean;
  onDismiss: (cardId: string) => void;
  onEditField: (cardId: string, fieldKey: string, val: string) => void;
  onExecute: (cardId: string) => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onOpenSession?: (sessionId: string) => void;
}

export function WorkspaceInlineSetupCard({
  card,
  isZh,
  onDismiss,
  onEditField,
  onExecute,
  onStartCompanionChat,
  onOpenSession,
}: WorkspaceInlineSetupCardProps) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <div
          className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {card.userPrompt}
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
          className="min-w-0 flex-1 space-y-3 rounded-2xl border p-4 text-xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {isZh ? card.plan.titleZh : card.plan.title}
              </div>
              <div className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? card.plan.summaryZh : card.plan.summary}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(card.id)}
              className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label="Dismiss setup card"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {card.plan.fields.length > 0 && !card.result && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {card.plan.fields.map((field) => (
                <label key={field.key} className="space-y-1 text-[11px]">
                  <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {isZh ? field.labelZh : field.label}
                  </span>
                  <UiInput
                    type={field.masked ? 'password' : 'text'}
                    value={card.editedValues[field.key] ?? field.value}
                    placeholder={field.placeholder}
                    onChange={(e) => onEditField(card.id, field.key, e.target.value)}
                    className="font-mono text-[11px]"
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
                <span>{isZh ? card.result.messageZh : card.result.message}</span>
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
                        {isZh
                          ? `立即与「${card.result.createdBot.name}」对话`
                          : `Chat with ${card.result.createdBot.name}`}
                      </span>
                    </UiButton>
                  )}
                  {card.result.createdSessionId && onOpenSession && (
                    <UiButton
                      variant="primary"
                      size="sm"
                      onClick={() => onOpenSession(card.result!.createdSessionId!)}
                    >
                      <span>{isZh ? '打开任务工作区' : 'Open Task'}</span>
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

          {!card.result && card.plan.kind !== 'help' && (
            <div className="flex items-center justify-end gap-2">
              <UiButton
                variant="primary"
                size="sm"
                disabled={card.executing}
                onClick={() => onExecute(card.id)}
              >
                {card.executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {card.executing
                    ? isZh
                      ? '正在处理...'
                      : 'Running...'
                    : card.plan.kind === 'bot_create' ||
                        card.plan.kind === 'task_create' ||
                        card.plan.kind === 'goal_create' ||
                        card.plan.kind === 'schedule_create'
                      ? isZh
                        ? '确认并创建'
                        : 'Confirm & Create'
                      : isZh
                        ? '确认并测试连接'
                        : 'Confirm & Test'}
                </span>
              </UiButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
