import { ArrowDown, ArrowUp, Pause, Pencil, Play, Trash2, Zap } from 'lucide-react';
import type { QueuedTurnEntry } from './useTurnQueue';

export function PendingQueuePanel({
  queue,
  queueHeld,
  isZh,
  onToggleHold,
  onMove,
  onEdit,
  onSteer,
  onRemove,
  onClear,
}: {
  queue: QueuedTurnEntry[];
  queueHeld: boolean;
  isZh: boolean;
  onToggleHold: () => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onEdit: (id: string) => void;
  onSteer: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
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
            {isZh ? `待发送队列 (${queue.length})` : `Queued Follow-ups (${queue.length})`}
          </span>
          {queueHeld && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-500">
              {isZh ? '已暂停自动发送' : 'Paused'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleHold}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {queueHeld ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
            <span>{queueHeld ? (isZh ? '继续出队' : 'Resume') : isZh ? '暂停队列' : 'Hold'}</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full px-2 text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {isZh ? '清空' : 'Clear'}
          </button>
        </div>
      </div>

      <div className="space-y-1">
        {queue.map((item, idx) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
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
                onClick={() => onSteer(item.id)}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10px] font-medium"
                style={{ color: 'var(--mo-fg-primary)' }}
                title={isZh ? '中断当前回复并立即发送此条' : 'Abort current stream & send now'}
              >
                <Zap className="h-2.5 w-2.5" />
                <span>{isZh ? '插队发送' : 'Steer'}</span>
              </button>
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => onMove(item.id, -1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full disabled:opacity-30"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label="Move up"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={idx === queue.length - 1}
                onClick={() => onMove(item.id, 1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full disabled:opacity-30"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label="Move down"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onEdit(item.id)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label="Edit queued message"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-red-500"
                aria-label="Remove queued message"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
