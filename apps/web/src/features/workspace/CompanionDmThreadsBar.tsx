import { useEffect, useState } from 'react';
import { Hash, MessageSquare, Plus, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { apiRequest } from '../../lib/api';
import { CompanionAvatar } from '../bots/CompanionAvatar';
import { CompanionHistoryPopover } from '../bots/CompanionHistoryPopover';
import {
  isCompanionMainTabActive,
  recordCompanionHistoryEntry,
  resolveCompanionResumeSessionId,
} from '../bots/companionHistory';
import { normalizeBotProfile } from '../bots/companionTypes';
import {
  listCompanionDmThreads,
  removeCompanionDmThread,
  saveCompanionDmThread,
  type CompanionDmThread,
} from '../bots/companionUxStore';
import type { BotSummary } from './composerPalette';

export function CompanionDmThreadsBar({
  bot,
  activeSessionId,
  onSelectSession,
  onStartNewChat,
  onSessionsMutated,
  showIdentityPill = false,
}: {
  bot: BotSummary;
  activeSessionId: string | null;
  onSelectSession: (sessionId: string | null) => void;
  onStartNewChat?: () => void;
  onSessionsMutated?: () => void;
  showIdentityPill?: boolean;
}) {
  const { t } = useI18n();
  const norm = normalizeBotProfile(bot);
  const [threads, setThreads] = useState<CompanionDmThread[]>(() => listCompanionDmThreads(norm.id));
  const [creating, setCreating] = useState(false);
  const [topicDraft, setTopicDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setThreads(listCompanionDmThreads(norm.id));
    setCreating(false);
    setTopicDraft('');
  }, [norm.id]);

  const canonicalId = resolveCompanionResumeSessionId(bot);
  const isOnSubThread = Boolean(activeSessionId && threads.some((th) => th.sessionId === activeSessionId));
  const isMainActive = isCompanionMainTabActive({ canonicalId, activeSessionId, isOnSubThread });

  const handleCreateTopic = async () => {
    const clean = topicDraft.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const created = await apiRequest<{ session: { id: string } }>('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: `[${norm.name}] ${clean}`,
          harnessKind: norm.defaultHarness || 'codex',
          workingDir: norm.avatar.linkedWorkspace || '.',
          imInboxBound: false,
        }),
      });
      const now = Date.now();
      const next = saveCompanionDmThread({
        id: `dmth_${now}_${Math.random().toString(36).slice(2, 6)}`,
        botId: norm.id,
        sessionId: created.session.id,
        title: clean,
        createdAtMs: now,
        updatedAtMs: now,
      });
      recordCompanionHistoryEntry({
        sessionId: created.session.id,
        botId: norm.id,
        title: clean,
        updatedAtMs: now,
        kind: 'topic',
      });
      setThreads(next);
      setTopicDraft('');
      setCreating(false);
      onSessionsMutated?.();
      onSelectSession(created.session.id);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTopic = (thread: CompanionDmThread) => {
    const next = removeCompanionDmThread(norm.id, thread.id);
    setThreads(next);
    if (activeSessionId === thread.sessionId) {
      onSelectSession(canonicalId);
    }
  };

  return (
    <div
      data-testid="companion-dm-threads-bar"
      className="flex flex-wrap items-center gap-1.5 pt-2.5 text-[11px]"
    >
      {showIdentityPill && (
        <span
          data-testid="companion-dm-identity-pill"
          className="inline-flex h-6 max-w-[160px] shrink-0 items-center gap-1.5 rounded-full border pl-1 pr-2.5 font-medium"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
            <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
          </span>
          <span className="truncate">{norm.name}</span>
        </span>
      )}
      <button
        type="button"
        data-testid="companion-dm-main-tab"
        onClick={() => onSelectSession(canonicalId)}
        className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 font-medium"
        style={{
          backgroundColor: isMainActive ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
          borderColor: isMainActive ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
          color: isMainActive ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
        }}
      >
        <MessageSquare className="h-3 w-3" />
        <span>{t('companionUx.dm.mainTab')}</span>
      </button>

      {threads.map((thread) => {
        const active = thread.sessionId === activeSessionId;
        return (
          <div
            key={thread.id}
            data-testid="companion-dm-thread-pill"
            className="inline-flex h-6 max-w-[180px] items-center gap-1 rounded-full border pl-2 pr-1"
            style={{
              backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
              borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <button
              type="button"
              onClick={() => onSelectSession(thread.sessionId)}
              className="flex min-w-0 cursor-pointer items-center gap-1"
              title={thread.title}
            >
              <Hash className="h-2.5 w-2.5 shrink-0 opacity-70" />
              <span className="truncate font-medium">{thread.title}</span>
            </button>
            <button
              type="button"
              onClick={() => handleRemoveTopic(thread)}
              className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-60 hover:opacity-100"
              aria-label={t('common.delete')}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        );
      })}

      {creating ? (
        <div className="inline-flex items-center gap-1">
          <input
            data-testid="companion-dm-topic-input"
            type="text"
            autoFocus
            value={topicDraft}
            onChange={(e) => setTopicDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleCreateTopic();
              } else if (e.key === 'Escape') {
                setCreating(false);
              }
            }}
            placeholder={t('companionUx.dm.topicPlaceholder')}
            className="h-6 w-36 rounded-full border px-2.5 text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-accent-primary)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <button
            type="button"
            data-testid="companion-dm-create-btn"
            disabled={busy || !topicDraft.trim()}
            onClick={() => void handleCreateTopic()}
            className="inline-flex h-6 cursor-pointer items-center rounded-full px-2.5 text-[10px] font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {t('companionUx.dm.createBtn')}
          </button>
          <button
            type="button"
            onClick={() => setCreating(false)}
            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label={t('common.cancel')}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          data-testid="companion-dm-new-btn"
          onClick={() => setCreating(true)}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-dashed px-2.5 text-[10px]"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <Plus className="h-3 w-3" />
          <span>{t('companionUx.dm.newTopicBtn')}</span>
        </button>
      )}
      <CompanionHistoryPopover
        bot={bot}
        activeSessionId={activeSessionId}
        onSelectSession={(sid) => onSelectSession(sid)}
        onStartNewChat={() => (onStartNewChat ? onStartNewChat() : onSelectSession(null))}
      />
    </div>
  );
}
