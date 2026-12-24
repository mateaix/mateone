import { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Square,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { DeliverableArtifactCard } from './DeliverableArtifactCard';
import {
  INLINE_SQUAD_PRESETS,
  buildSquadSynthesisMarkdown,
  type InlineSquadPresetId,
  type InlineSquadRunState,
} from './inlineSquadPresets';

export function ComposerSquadBar({
  preset,
  onSelectPreset,
  onClose,
}: {
  preset: InlineSquadPresetId;
  onSelectPreset: (next: InlineSquadPresetId) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  return (
    <div
      data-testid="composer-squad-bar"
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5"
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="inline-flex items-center gap-1 text-[11px] font-medium"
          style={{ color: 'var(--mo-fg-secondary)' }}
        >
          <Users className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>{t('squad.modeTitle')}</span>
        </span>
        {INLINE_SQUAD_PRESETS.map((item) => {
          const active = item.id === preset;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`composer-squad-preset-${item.id}`}
              onClick={() => onSelectPreset(item.id)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              }}
            >
              {isZh ? item.titleZh : item.titleEn}
            </button>
          );
        })}
        <span className="hidden text-[10.5px] sm:inline" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('squad.barHint')}
        </span>
      </div>
      <button
        type="button"
        data-testid="composer-squad-close"
        aria-label="Close"
        onClick={onClose}
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md"
        style={{ color: 'var(--mo-fg-muted)' }}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function InlineSquadCard({
  run,
  onCancel,
  onDismiss,
  onOpenOrca,
  onFollowUp,
}: {
  run: InlineSquadRunState;
  onCancel: () => void;
  onDismiss: () => void;
  onOpenOrca?: () => void;
  onFollowUp?: (prompt: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const completedCount = run.members.filter((m) => m.status === 'done').length;

  const synthesisMarkdown = useMemo(
    () => (run.status === 'done' ? buildSquadSynthesisMarkdown(run, isZh) : ''),
    [run, isZh],
  );

  return (
    <div
      data-testid="inline-squad-card"
      className="rounded-2xl border p-3.5 text-xs shadow-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Header */}
      <div
        className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-accent-primary)',
            }}
          >
            <Users className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {run.presetTitle}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color:
                    run.status === 'running'
                      ? 'var(--mo-accent-primary)'
                      : 'var(--mo-fg-secondary)',
                }}
              >
                {run.status === 'running' ? (
                  <>
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    <span>{t('squad.running')}</span>
                  </>
                ) : (
                  <span>
                    {t('squad.completedCount', {
                      done: completedCount,
                      total: run.members.length,
                    })}
                  </span>
                )}
              </span>
            </div>
            <div
              className="mt-0.5 truncate text-[11px]"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={run.goal}
            >
              {run.goal}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {run.status === 'running' && (
            <button
              type="button"
              data-testid="inline-squad-cancel-btn"
              onClick={onCancel}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{t('common.stop')}</span>
            </button>
          )}
          {onOpenOrca && (
            <button
              type="button"
              data-testid="inline-squad-open-orca-btn"
              onClick={onOpenOrca}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <ExternalLink className="h-3 w-3" />
              <span className="hidden sm:inline">{t('squad.openOrca')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="inline-squad-dismiss-btn"
            aria-label="Dismiss"
            onClick={onDismiss}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Parallel Member Grid */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        {run.members.map((m) => (
          <div
            key={m.id}
            data-testid={`inline-squad-member-${m.id}`}
            className="flex min-w-0 flex-col overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div
              className="flex items-center justify-between gap-2 border-b px-2.5 py-1.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {m.status === 'running' ? (
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  />
                ) : m.status === 'done' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                )}
                <span className="truncate text-[11.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {m.roleTitle}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <span
                  className="max-w-[144px] truncate rounded px-1.5 py-0.5 leading-none"
                  style={{ backgroundColor: 'var(--mo-pill-bg)' }}
                >
                  {m.engineLabel}
                </span>
                {m.toolCount > 0 && (
                  <span className="tabular-nums">
                    {t('squad.toolsCount', { count: m.toolCount })}
                  </span>
                )}
                {typeof m.elapsedMs === 'number' && (
                  <span className="tabular-nums">{(m.elapsedMs / 1000).toFixed(1)}s</span>
                )}
              </div>
            </div>

            <div className="max-h-[260px] min-h-[76px] overflow-y-auto px-3 py-2 text-[12.5px] leading-relaxed">
              {m.error ? (
                <div className="text-[11px] text-red-400">{m.error}</div>
              ) : m.buffer.trim() ? (
                <RichAnswerCard content={m.buffer} isStreaming={m.status === 'running'} />
              ) : (
                <div className="py-4 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {m.status === 'running' ? t('squad.waiting') : '—'}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Merged Deliverable Footer */}
      {synthesisMarkdown && (
        <div className="mt-2.5 space-y-2">
          <DeliverableArtifactCard content={synthesisMarkdown} />
          {onFollowUp && (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="inline-squad-followup-btn"
                onClick={() =>
                  onFollowUp(
                    t('squad.followUpPrompt', {
                      goal: run.goal,
                      preset: run.presetTitle,
                    }),
                  )
                }
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <MessageSquarePlus className="h-3 w-3" />
                <span>{t('squad.followUp')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
