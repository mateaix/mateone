import { useEffect, useMemo, useRef, useState } from 'react';
import { History, Plus, Search } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  COMPANION_HISTORY_UPDATED_EVENT,
  loadCompanionHistorySessions,
  mergeCompanionHistoryWithSessions,
  type CompanionHistoryEntry,
} from './companionHistory';
import type { RawBotProfile } from './companionTypes';

function formatRelativeTime(tsMs: number, isZh: boolean): string {
  if (!tsMs) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - tsMs) / 60_000));
  if (diffMin < 1) return isZh ? '刚刚' : 'just now';
  if (diffMin < 60) return isZh ? `${diffMin}分钟前` : `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isZh ? `${diffHr}小时前` : `${diffHr}h`;
  return isZh ? `${Math.floor(diffHr / 24)}天前` : `${Math.floor(diffHr / 24)}d`;
}

export function CompanionHistoryList({
  bot,
  activeSessionId,
  onSelectSession,
  onStartNewChat,
  compact = false,
}: {
  bot: RawBotProfile;
  activeSessionId?: string | null;
  onSelectSession: (sessionId: string) => void;
  onStartNewChat?: () => void;
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const [entries, setEntries] = useState<CompanionHistoryEntry[]>(() =>
    mergeCompanionHistoryWithSessions({ bot, liveSessions: [] }),
  );
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const load = () => {
      void loadCompanionHistorySessions(bot)
        .then((list) => {
          if (active) setEntries(list);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();
    const onUpdated = (ev: Event) => {
      const targetId = (ev as CustomEvent<{ botId?: string }>).detail?.botId;
      if (!targetId || targetId === bot.id) load();
    };
    window.addEventListener(COMPANION_HISTORY_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(COMPANION_HISTORY_UPDATED_EVENT, onUpdated);
    };
  }, [bot.id, bot.name, bot.avatarJson]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.title.toLowerCase().includes(q));
  }, [entries, query]);

  const kindLabel = (kind: CompanionHistoryEntry['kind']) =>
    kind === 'main'
      ? t('companionHistory.kindMain')
      : kind === 'topic'
        ? t('companionHistory.kindTopic')
        : t('companionHistory.kindChat');

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 opacity-50" />
        <input
          type="text"
          data-testid="companion-history-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('companionHistory.searchPlaceholder')}
          className="h-7 w-full rounded-lg border pl-7 pr-2 text-[11px] outline-none"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
            color: 'var(--mo-fg-primary)',
          }}
        />
      </div>

      <div className={`${compact ? 'max-h-56' : 'max-h-64'} space-y-0.5 overflow-y-auto`}>
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {loading
              ? '...'
              : entries.length === 0
                ? t('companionHistory.empty', { name: bot.name })
                : t('companionHistory.noMatch')}
          </p>
        ) : (
          filtered.map((item) => {
            const active = item.sessionId === activeSessionId;
            return (
              <button
                key={item.sessionId}
                type="button"
                data-testid="companion-history-item"
                onClick={() => onSelectSession(item.sessionId)}
                className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                    style={{
                      backgroundColor:
                        item.kind === 'main' ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                      color:
                        item.kind === 'main' ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {kindLabel(item.kind)}
                  </span>
                  <span className="truncate font-medium">{item.title}</span>
                </div>
                <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                  {formatRelativeTime(item.updatedAtMs, isZh)}
                </span>
              </button>
            );
          })
        )}
      </div>

      {onStartNewChat && (
        <div className="border-t pt-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
          <button
            type="button"
            data-testid="companion-history-new-chat"
            onClick={onStartNewChat}
            className="mo-hover flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <Plus className="h-3 w-3" />
            <span>{t('companionHistory.newChatBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function CompanionHistoryPopover({
  bot,
  activeSessionId,
  onSelectSession,
  onStartNewChat,
}: {
  bot: RawBotProfile;
  activeSessionId?: string | null;
  onSelectSession: (sessionId: string) => void;
  onStartNewChat: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const syncCount = () => {
      void loadCompanionHistorySessions(bot).then((list) => {
        if (active) setCount(list.length);
      });
    };
    syncCount();
    const onUpdated = (ev: Event) => {
      const targetId = (ev as CustomEvent<{ botId?: string }>).detail?.botId;
      if (!targetId || targetId === bot.id) syncCount();
    };
    window.addEventListener(COMPANION_HISTORY_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(COMPANION_HISTORY_UPDATED_EVENT, onUpdated);
    };
  }, [bot.id, bot.name, bot.avatarJson]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        data-testid="companion-history-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-medium"
        style={{
          backgroundColor: open ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
          borderColor: open ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <History className="h-3 w-3" />
        <span>{t('companionHistory.btnLabel')}</span>
        {count > 0 && (
          <span className="rounded-full px-1 text-[9.5px] tabular-nums opacity-75">
            {count}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="companion-history-popover"
          className="mo-popover-panel absolute left-0 top-full z-40 mt-1.5 w-72 rounded-xl p-2.5 shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <span className="truncate">{t('companionHistory.title', { name: bot.name })}</span>
          </div>
          <CompanionHistoryList
            bot={bot}
            activeSessionId={activeSessionId}
            compact
            onSelectSession={(sid) => {
              setOpen(false);
              onSelectSession(sid);
            }}
            onStartNewChat={() => {
              setOpen(false);
              onStartNewChat();
            }}
          />
        </div>
      )}
    </div>
  );
}
