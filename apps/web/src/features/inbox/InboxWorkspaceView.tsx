import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
import { apiRequest, resolveApiUrl } from '../../lib/api';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import {
  UiButton,
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
} from '../../components/ui';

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
  const [createOpen, setCreateOpen] = useState(false);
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
    const [d, tagList] = await Promise.all([
      apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`),
      apiRequest<TaskTag[]>(`/api/v1/sessions/${id}/tags`),
    ]);
    setDetail(d);
    setTags(tagList);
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

  const handleCreate = async (e?: FormEvent) => {
    e?.preventDefault();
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
      setCreateOpen(false);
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
        body: JSON.stringify({ prompt: draft.trim() }),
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
    const rel = resolveApiUrl(`/api/v1/shares/${share.shareToken}`);
    setShareUrl(rel.startsWith('http') ? rel : `${window.location.origin}${rel}`);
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
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-4">
      <UiPageHeader
        icon={<Inbox className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />}
        title={t('inbox.title')}
        subtitle={t('inbox.subtitle')}
        actions={
          <>
            <UiButton variant="secondary" size="sm" onClick={() => void loadInbox()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('common.refresh')}</span>
            </UiButton>
            <UiButton variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>{t('inbox.newTaskTitle')}</span>
            </UiButton>
          </>
        }
      />

      <SetupConciergeCard
        scope="tasks"
        compact
        onCompleted={() => void loadInbox()}
        onOpenSession={onOpenInWorkspace}
      />

      {/* Two-Card Floating Split */}
      <div className="flex min-h-[560px] flex-1 flex-col gap-3.5 lg:flex-row">
        {/* Left List Card */}
        <aside
          className="flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border p-3.5 lg:w-[340px]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {/* Full-text Search Row */}
          <div className="mb-3 flex gap-1.5">
            <UiInput
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
              placeholder={t('inbox.searchPlaceholder')}
              className="h-8 flex-1"
            />
            <UiButton variant="secondary" size="sm" onClick={() => void handleSearch()} aria-label="Search">
              <Search className="h-3.5 w-3.5" />
            </UiButton>
          </div>

          {/* 4 Inbox Sections */}
          <div className="mb-3 overflow-x-auto">
            <UiSegmentedControl
              value={activeTab}
              onChange={(next) => {
                setActiveTab(next as 'inbox' | 'working' | 'snoozed' | 'archived');
                setSearchHits(null);
              }}
              options={[
                { id: 'inbox', label: t('inbox.tab.inbox'), count: grouped?.inbox.length ?? 0 },
                { id: 'working', label: t('inbox.tab.working'), count: grouped?.working.length ?? 0 },
                { id: 'snoozed', label: t('inbox.tab.snoozed'), count: grouped?.snoozed.length ?? 0 },
                { id: 'archived', label: t('inbox.tab.archived'), count: grouped?.archived.length ?? 0 },
              ]}
            />
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
            {searchHits ? (
              searchHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(hit.sessionId);
                    setSearchHits(null);
                  }}
                  className="mo-hover w-full cursor-pointer rounded-xl border p-2.5 text-left text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="font-medium">Match in {hit.sessionId}</div>
                  <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {hit.contentText}
                  </div>
                </button>
              ))
            ) : currentList.length === 0 ? (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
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
                    className="mo-hover w-full cursor-pointer rounded-xl border p-2.5 text-left text-xs transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                      borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                        {item.session.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-500">
                        {item.session.harnessKind}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>P{item.priorityRank} · {item.inboxSection}</span>
                      {item.session.unread && <span className="text-amber-500">unread</span>}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail Card */}
        <section
          className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {!detail ? (
            <div className="flex flex-1 items-center justify-center">
              <UiEmptyState
                icon={<Inbox className="h-6 w-6" />}
                title={t('inbox.selectPrompt')}
                action={
                  <UiButton variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('inbox.newTaskTitle')}</span>
                  </UiButton>
                }
              />
            </div>
          ) : (
            <>
              <div
                className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {detail.session.session.title}
                  </h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span className="font-mono">{detail.session.session.id}</span>
                    {tags.map((tg) => (
                      <span
                        key={tg.id}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
                        style={{ borderColor: tg.color, color: tg.color }}
                      >
                        <Tag className="h-2.5 w-2.5" />
                        {tg.name}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenInWorkspace && (
                    <UiButton variant="primary" size="xs" onClick={() => onOpenInWorkspace(detail.session.session.id)}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{t('inbox.openWorkspace')}</span>
                    </UiButton>
                  )}
                  <UiSelect
                    variant="toolbar"
                    ariaLabel="Switch harness"
                    minMenuWidth={152}
                    leadingIcon={<Shuffle className="h-3.5 w-3.5 shrink-0 text-blue-500" />}
                    value={detail.session.session.harnessKind}
                    onChange={(next) => void handleHandoff(next)}
                    options={HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }))}
                  />
                  <UiButton variant="toolbar" onClick={() => void handleMarkHandled()}>
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>{t('inbox.done')}</span>
                  </UiButton>
                  <UiButton variant="toolbar" onClick={() => void handleSnooze()}>
                    <Clock className="h-3.5 w-3.5" />
                    <span>{t('inbox.snooze')}</span>
                  </UiButton>
                  <UiButton variant="toolbar" onClick={() => void handleArchive()}>
                    <Archive className="h-3.5 w-3.5" />
                    <span>{t('inbox.archive')}</span>
                  </UiButton>
                  <UiButton variant="toolbar" onClick={() => void handleShare()}>
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t('inbox.share')}</span>
                  </UiButton>
                </div>
              </div>

              {shareUrl && (
                <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600">
                  Public Share Link: <code className="select-all font-mono">{shareUrl}</code>
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto py-2">
                {detail.messages.length === 0 ? (
                  <div className="py-12 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    No messages yet. Send a prompt below or switch harnesses mid-task.
                  </div>
                ) : (
                  detail.messages.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border p-3 text-xs"
                      style={{
                        backgroundColor: m.role === 'user' ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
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
                <UiInput
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleSendMessage()}
                  placeholder={`Message ${detail.session.session.harnessKind}...`}
                  className="flex-1"
                />
                <UiButton variant="primary" size="md" disabled={busy || !draft.trim()} onClick={() => void handleSendMessage()}>
                  <Send className="h-3.5 w-3.5" />
                  <span>{t('common.send')}</span>
                </UiButton>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Create Task Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="md"
        title={t('inbox.newTaskTitle')}
        subtitle={t('inbox.createTaskModalSubtitle')}
        footer={
          <>
            <UiButton variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </UiButton>
            <UiButton variant="primary" size="sm" disabled={busy || !newTitle.trim()} onClick={() => void handleCreate()}>
              {t('common.new')}
            </UiButton>
          </>
        }
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('inbox.newTitlePlaceholder')}
            </span>
            <UiInput
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('inbox.newTitlePlaceholder')}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              Harness
            </span>
            <UiSelect
              variant="field"
              ariaLabel="New Task Harness"
              value={newHarness}
              onChange={setNewHarness}
              options={HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }))}
            />
          </label>
        </form>
      </UiModal>
    </div>
  );
}
