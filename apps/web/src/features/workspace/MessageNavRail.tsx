import { useMemo, useState } from 'react';
import { Filter } from 'lucide-react';
import { parseUserDisplayParts, stripThinkingTags, type SessionMessage } from './workspaceTypes';

export function MessageNavRail({
  messages,
  isZh,
  onJumpToMessage,
}: {
  messages: SessionMessage[];
  isZh: boolean;
  onJumpToMessage: (messageId: string) => void;
}) {
  const [onlyUser, setOnlyUser] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const visibleEntries = useMemo(() => {
    const filtered = onlyUser ? messages.filter((m) => m.role === 'user') : messages;
    return filtered.slice(-40).map((m, idx) => {
      const cleanBody =
        m.role === 'user'
          ? parseUserDisplayParts(m.contentText ?? '').bodyText
          : stripThinkingTags(m.contentText ?? '');
      return {
        id: m.id,
        seq: m.seq,
        idx,
        isUser: m.role === 'user',
        speaker:
          m.role === 'user'
            ? isZh
              ? '我'
              : 'You'
            : m.senderName?.trim() || (isZh ? '助手' : 'Assistant'),
        preview: cleanBody.replace(/\s+/g, ' ').trim().slice(0, 96) || '...',
        timeLabel: m.createdAt
          ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '',
      };
    });
  }, [messages, onlyUser, isZh]);

  if (messages.length < 3) return null;

  const hoveredEntry = visibleEntries.find((e) => e.id === hoveredId) ?? null;

  return (
    <div
      className="pointer-events-none fixed right-6 top-1/2 z-20 hidden -translate-y-1/2 xl:flex items-center gap-2"
      aria-label={isZh ? '消息导航轨道' : 'Message navigation rail'}
    >
      {hoveredEntry && (
        <div
          className="pointer-events-none max-w-[260px] rounded-xl border px-3 py-2 text-xs shadow-lg"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span className="font-semibold">{hoveredEntry.speaker}</span>
            {hoveredEntry.timeLabel && <span>{hoveredEntry.timeLabel}</span>}
          </div>
          <p className="line-clamp-2 text-[11px] leading-snug">{hoveredEntry.preview}</p>
        </div>
      )}

      <div
        className="pointer-events-auto flex flex-col items-end gap-1 rounded-full border px-1.5 py-2 backdrop-blur-sm"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <button
          type="button"
          onClick={() => setOnlyUser((v) => !v)}
          className="mo-hover mb-0.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full"
          style={{
            backgroundColor: onlyUser ? 'var(--mo-send-bg)' : 'transparent',
            color: onlyUser ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
          }}
          title={isZh ? '仅显示我的提问' : 'Toggle user prompts only'}
        >
          <Filter className="h-2.5 w-2.5" />
        </button>

        {visibleEntries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onMouseEnter={() => setHoveredId(entry.id)}
            onMouseLeave={() => setHoveredId((cur) => (cur === entry.id ? null : cur))}
            onClick={() => onJumpToMessage(entry.id)}
            className="group flex cursor-pointer items-center py-0.5"
            aria-label={`${entry.speaker}: ${entry.preview}`}
          >
            <span
              className="block h-1 rounded-full transition-all group-hover:w-5"
              style={{
                width: hoveredId === entry.id ? '20px' : entry.isUser ? '14px' : '9px',
                backgroundColor:
                  hoveredId === entry.id
                    ? 'var(--mo-fg-primary)'
                    : entry.isUser
                      ? 'var(--mo-fg-secondary)'
                      : 'var(--mo-border-default)',
              }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
