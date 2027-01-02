import { ArrowDown, ArrowUp, Loader2, Merge, Pause, Pencil, Play, Trash2, Zap } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { QueuedTurnEntry } from './useTurnQueue';

export function PendingQueuePanel({
  queue,
  queueHeld,
  steeringIds,
  onToggleHold,
  onMove,
  onEdit,
  onSteer,
  onMergeWithNext,
  onMergeAll,
  onRemove,
  onClear,
}: {
  queue: QueuedTurnEntry[];
  queueHeld: boolean;
  steeringIds?: ReadonlySet<string>;
  isZh?: boolean;
  onToggleHold: () => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onEdit: (id: string) => void;
  onSteer: (id: string) => void;
  onMergeWithNext?: (id: string) => void;
  onMergeAll?: () => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const { t } = useI18n();
  if (queue.length === 0) return null;

  return (
    <div
      className="mb-2 rounded-2xl border px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('queue.header', { count: queue.length })}
          </span>
          {queueHeld && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-500">
              {t('queue.paused')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {queue.length >= 2 && onMergeAll && (
            <button
              type="button"
              data-testid="queue-merge-all"
              onClick={onMergeAll}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title={t('queue.mergeAllTitle')}
            >
              <Merge className="h-2.5 w-2.5" />
              <span>{t('queue.mergeAll')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleHold}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {queueHeld ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
            <span>{queueHeld ? t('queue.resume') : t('queue.hold')}</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full px-2 text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {t('queue.clear')}
          </button>
        </div>
      </div>

      <div className="space-y-1">
        {queue.map((item, idx) => {
          const isSteering = Boolean(steeringIds?.has(item.id));
          return (
          <div
            key={item.id}
            data-steering={isSteering ? 'true' : undefined}
            className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: isSteering ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
            }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span
                className="shrink-0 font-mono text-[10px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                #{idx + 1}
              </span>
              {item.chips.length > 0 && (
                <span
                  className="shrink-0 rounded px-1.5 py-px font-mono text-[10px]"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                >
                  @{item.chips[0].label}
                  {item.chips.length > 1 ? ` +${item.chips.length - 1}` : ''}
                </span>
              )}
              <span className="truncate text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                {item.text || item.chips.map((c) => `@${c.label}`).join(' ')}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                disabled={isSteering}
                onClick={() => onSteer(item.id)}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10px] font-medium disabled:cursor-wait disabled:opacity-70"
                style={{ color: isSteering ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)' }}
                title={t('queue.steerTitle')}
              >
                {isSteering ? (
                  <>
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    <span>{t('queue.steering')}</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-2.5 w-2.5" />
                    <span>{t('queue.steer')}</span>
                  </>
                )}
              </button>
              {idx < queue.length - 1 && onMergeWithNext && (
                <button
                  type="button"
                  data-testid={`queue-merge-next-${idx}`}
                  onClick={() => onMergeWithNext(item.id)}
                  className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  title={t('queue.mergeNext')}
                  aria-label={t('queue.mergeNext')}
                >
                  <Merge className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => onMove(item.id, -1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full disabled:opacity-30"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label={t('queue.moveUp')}
                title={t('queue.moveUp')}
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={idx === queue.length - 1}
                onClick={() => onMove(item.id, 1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full disabled:opacity-30"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label={t('queue.moveDown')}
                title={t('queue.moveDown')}
              >
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onEdit(item.id)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label={t('queue.edit')}
                title={t('queue.edit')}
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-red-500"
                aria-label={t('queue.remove')}
                title={t('queue.remove')}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
