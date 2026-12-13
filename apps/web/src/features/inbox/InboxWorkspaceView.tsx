import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCheck,
  Clock,
  ExternalLink,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Shuffle,
  Tag,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';

interface AgentSession {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  status: string;
  lastActivityAt: string | null;
  inboxHandledAt: string | null;
  imInboxBound: boolean;
  unread: boolean;
  running: boolean;
  waitingForInput: boolean;
  updatedAt: number;
}

interface SessionView {
  session: AgentSession;
  inboxSection: string;
  priorityRank: number;
}

interface InboxGroupedView {
  inbox: SessionView[];
  working: SessionView[];
  snoozed: SessionView[];
  archived: SessionView[];
}

interface SessionMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: string;
  harnessKind: string | null;
  contentText: string | null;
  createdAt: number;
}

interface SessionDetailView {
  session: SessionView;
  messages: SessionMessage[];
}

interface TaskTag {
  id: string;
  name: string;
  color: string;
}

interface SessionShare {
  shareToken: string;
}

const HARNESS_OPTIONS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'pi', label: 'Pi Coding Agent' },
  { id: 'acp', label: 'ACP Protocol' },
  { id: 'agentscope', label: 'AgentScope Java' },
];

export function InboxWorkspaceView({
  onOpenInWorkspace,
}: {
  onOpenInWorkspace?: (sessionId: string) => void;
}) {
  const { t } = useI18n();
  const [grouped, setGrouped] = useState<InboxGroupedView | null>(null);
  const [activeTab, setActiveTab] = useState<'inbox' | 'working' | 'snoozed' | 'archived'>('inbox');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newHarness, setNewHarness] = useState('claude-code');
  const [draft, setDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SessionMessage[] | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadInbox = useCallback(async () => {
    const data = await apiRequest<InboxGroupedView>('/api/v1/sessions/inbox');
    setGrouped(data);
    if (!selectedId) {
      const first =
        data.inbox[0]?.session.id ??
        data.working[0]?.session.id ??
        data.snoozed[0]?.session.id ??
        data.archived[0]?.session.id ??
        null;
      if (first) setSelectedId(first);
    }
  }, [selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    const [d, t] = await Promise.all([
      apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`),
      apiRequest<TaskTag[]>(`/api/v1/sessions/${id}/tags`),
    ]);
    setDetail(d);
    setTags(t);
    setShareUrl(null);
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      const created = await apiRequest<SessionView>('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          harnessKind: newHarness,
          imInboxBound: false,
        }),
      });
      setNewTitle('');
      setSelectedId(created.session.id);
      await loadInbox();
      await loadDetail(created.session.id);
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async () => {
    if (!selectedId || !draft.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/sessions/${selectedId}/turns`, {
        method: 'POST',
        body: JSON.stringify({
          prompt: draft.trim(),
        }),
      });
      setDraft('');
      await Promise.all([loadDetail(selectedId), loadInbox()]);
    } finally {
      setBusy(false);
    }
  };

  const handleHandoff = async (targetHarness: string) => {
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/sessions/${selectedId}/handoff`, {
        method: 'POST',
        body: JSON.stringify({
          targetHarness,
          summaryText: `Switched mid-task to ${targetHarness}`,
        }),
      });
      await Promise.all([loadDetail(selectedId), loadInbox()]);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkHandled = async () => {
    if (!selectedId || !detail) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/inbox-handled`, {
      method: 'POST',
      body: JSON.stringify({
        expectedLastActivityAt: detail.session.session.lastActivityAt,
      }),
    });
    await Promise.all([loadDetail(selectedId), loadInbox()]);
  };

  const handleSnooze = async () => {
    if (!selectedId) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/snooze`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await Promise.all([loadDetail(selectedId), loadInbox()]);
  };

  const handleArchive = async () => {
    if (!selectedId || !detail) return;
    const isArchived = detail.session.session.status === 'archived';
    await apiRequest(`/api/v1/sessions/${selectedId}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archived: !isArchived }),
    });
    await Promise.all([loadDetail(selectedId), loadInbox()]);
  };

  const handleShare = async () => {
    if (!selectedId) return;
    const share = await apiRequest<SessionShare>(`/api/v1/sessions/${selectedId}/shares`, {
      method: 'POST',
      body: JSON.stringify({ visibility: 'link' }),
    });
    setShareUrl(`${window.location.origin}/api/v1/shares/${share.shareToken}`);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchHits(null);
      return;
    }
    const hits = await apiRequest<SessionMessage[]>(
      `/api/v1/sessions/search?q=${encodeURIComponent(searchQuery.trim())}&limit=20`,
    );
    setSearchHits(hits);
  };

  const currentList = grouped ? grouped[activeTab] : [];

  return (
    <div className="mx-auto grid h-full max-w-7xl gap-4 lg:grid-cols-12">
      {/* Left Inbox Column */}
      <div
        className="flex flex-col rounded-xl border p-4 lg:col-span-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Inbox className="h-4 w-4" />
            {t('inbox.title')}
          </h2>
          <button
            type="button"
            onClick={() => void loadInbox()}
            className="cursor-pointer rounded border p-1"
            style={{ borderColor: 'var(--mo-border-default)' }}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Create new task */}
        <div className="mb-3 space-y-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={t('inbox.newTitlePlaceholder')}
            className="w-full rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <div className="flex gap-2">
            <select
              value={newHarness}
              onChange={(e) => setNewHarness(e.target.value)}
              className="flex-1 rounded-lg border px-2 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              {HARNESS_OPTIONS.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('common.new')}
            </button>
          </div>
        </div>

        {/* Full-text search */}
        <div className="mb-3 flex gap-1.5">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
            placeholder={t('inbox.searchPlaceholder')}
            className="flex-1 rounded-lg border px-2.5 py-1 text-xs"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <button
            type="button"
            onClick={() => void handleSearch()}
            className="cursor-pointer rounded-lg border px-2.5 py-1 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 4 Cindy Inbox Sections */}
        <div className="mb-3 grid grid-cols-4 gap-1 text-[11px]">
          {(['inbox', 'working', 'snoozed', 'archived'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setActiveTab(tab);
                setSearchHits(null);
              }}
              className="cursor-pointer rounded-md px-2 py-1 text-center font-medium"
              style={{
                backgroundColor: activeTab === tab ? 'var(--mo-bg-elevated)' : 'transparent',
                color: activeTab === tab ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {t(`inbox.tab.${tab}`)} ({grouped ? grouped[tab].length : 0})
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto">
          {searchHits ? (
            searchHits.map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => {
                  setSelectedId(hit.sessionId);
                  setSearchHits(null);
                }}
                className="w-full cursor-pointer rounded-lg border p-2.5 text-left text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="font-medium">Match in {hit.sessionId}</div>
                <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {hit.contentText}
                </div>
              </button>
            ))
          ) : currentList.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('inbox.empty')} {t(`inbox.tab.${activeTab}`)}
            </div>
          ) : (
            currentList.map((item) => {
              const active = item.session.id === selectedId;
              return (
                <button
                  key={item.session.id}
                  type="button"
                  onClick={() => setSelectedId(item.session.id)}
                  className="w-full cursor-pointer rounded-lg border p-2.5 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{item.session.title}</span>
                    <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
                      {item.session.harnessKind}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>P{item.priorityRank} · {item.inboxSection}</span>
                    {item.session.unread && <span className="text-amber-400">unread</span>}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Chat & Multi-Harness Workspace */}
      <div
        className="flex flex-col rounded-xl border p-4 lg:col-span-8"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        {!detail ? (
          <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('inbox.selectPrompt')}
          </div>
        ) : (
          <>
            <div
              className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div>
                <h3 className="text-sm font-semibold">{detail.session.session.title}</h3>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  <span>{detail.session.session.id}</span>
                  {tags.map((t) => (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
                      style={{ borderColor: t.color, color: t.color }}
                    >
                      <Tag className="h-2.5 w-2.5" />
                      {t.name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onOpenInWorkspace && (
                  <button
                    type="button"
                    onClick={() => onOpenInWorkspace(detail.session.session.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('inbox.openWorkspace')}
                  </button>
                )}
                <div className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <Shuffle className="h-3.5 w-3.5 text-blue-400" />
                  <select
                    value={detail.session.session.harnessKind}
                    onChange={(e) => void handleHandoff(e.target.value)}
                    className="bg-transparent text-xs outline-none"
                    aria-label="Switch harness"
                  >
                    {HARNESS_OPTIONS.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleMarkHandled()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {t('inbox.done')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSnooze()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {t('inbox.snooze')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleArchive()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Archive className="h-3.5 w-3.5" />
                  {t('inbox.archive')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  {t('inbox.share')}
                </button>
              </div>
            </div>

            {shareUrl && (
              <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                Public Share Link: <code className="select-all">{shareUrl}</code>
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto py-2">
              {detail.messages.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  No messages yet. Send a prompt below or switch harnesses mid-task.
                </div>
              ) : (
                detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border p-3 text-xs"
                    style={{
                      backgroundColor: m.role === 'user' ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span className="font-semibold uppercase">{m.role}</span>
                      <span>{m.harnessKind ?? 'default'} · #{m.seq}</span>
                    </div>
                    {m.role === 'assistant' ? (
                      <RichAnswerCard content={m.contentText ?? ''} />
                    ) : (
                      <div className="whitespace-pre-wrap">{m.contentText}</div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="mt-3 flex gap-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSendMessage()}
                placeholder={`Message ${detail.session.session.harnessKind}...`}
                className="flex-1 rounded-lg border px-3 py-2 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendMessage()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                <Send className="h-3.5 w-3.5" />
                {t('common.send')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
