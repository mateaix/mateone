import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCheck,
  Clock,
  ExternalLink,
  Inbox,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Shuffle,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { apiRequest, resolveApiUrl } from '../../lib/api';
import { probeLocalServices, type LocalCliHarnessInfo } from '../../lib/localRuntime';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { buildReadyHarnessOptions, pickDefaultReadyHarness } from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import { SidebarUnreadTag } from '../../components/SidebarUnreadBadge';
import {
  clearSessionUnread,
  readUnreadSessionMap,
  subscribeUnreadChanges,
  type SessionUnreadMeta,
} from '../../components/sidebarUnread';
import {
  UiButton,
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
  UiStatusBadge,
} from '../../components/ui';
import {
  INBOX_HARNESS_OPTIONS,
  SNOOZE_PRESETS,
  computeSnoozePayload,
  formatRelativeTime,
  formatSnoozeLabel,
  pickNextSessionId,
  type SnoozePresetId,
} from './inboxHelpers';

interface AgentSession {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  status: string;
  lastActivityAt: string | null;
  inboxHandledAt: string | null;
  snoozedUntil?: number | string | null;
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
  messageCount?: number;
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

export function InboxWorkspaceView({
  onOpenInWorkspace,
}: {
  onOpenInWorkspace?: (sessionId: string) => void;
}) {
  const { t, locale } = useI18n();

  const [grouped, setGrouped] = useState<InboxGroupedView | null>(null);
  const [activeTab, setActiveTab] = useState<'inbox' | 'working' | 'snoozed' | 'archived'>('inbox');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newHarness, setNewHarness] = useState('codex');
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const cliPrefsMap = useMemo(() => readLocalCliPrefs(), []);
  const harnessOptions = useMemo(
    () =>
      cliHarnesses.length > 0
        ? buildReadyHarnessOptions(cliHarnesses, cliPrefsMap, {
            ready: t('cli.status.ready'),
            authNeeded: t('cli.status.authNeeded'),
            notInstalled: t('cli.status.notInstalled'),
          })
        : INBOX_HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label })),
    [cliHarnesses, cliPrefsMap, t],
  );

  useEffect(() => {
    void probeLocalServices()
      .then((res) => {
        if (Array.isArray(res.harnesses) && res.harnesses.length > 0) {
          setCliHarnesses(res.harnesses);
          setNewHarness(pickDefaultReadyHarness(res.harnesses, cliPrefsMap, 'codex'));
        }
      })
      .catch(() => {
        // fail open with fallback harness options
      });
  }, [cliPrefsMap]);
  const [draft, setDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SessionMessage[] | null>(null);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unreadMap, setUnreadMap] = useState<Record<string, SessionUnreadMeta>>(() =>
    readUnreadSessionMap(),
  );

  useEffect(() => {
    const sync = () => setUnreadMap(readUnreadSessionMap());
    return subscribeUnreadChanges(sync);
  }, []);

  const selectInboxSession = (id: string) => {
    setSelectedId(id);
    if (unreadMap[id]) {
      setUnreadMap(clearSessionUnread(id));
    }
  };

  const snoozeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!snoozeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (snoozeMenuRef.current && !snoozeMenuRef.current.contains(e.target as Node)) {
        setSnoozeMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [snoozeMenuOpen]);

  const loadInbox = useCallback(
    async (preferredTab?: 'inbox' | 'working' | 'snoozed' | 'archived') => {
      try {
        const data = await apiRequest<InboxGroupedView>('/api/v1/sessions/inbox');
        setGrouped(data);
        const tabKey = preferredTab ?? activeTab;
        const tabItems = data[tabKey] ?? [];
        setSelectedId((prev) => {
          if (prev && tabItems.some((item) => item.session.id === prev)) return prev;
          return (
            tabItems[0]?.session.id ??
            data.inbox[0]?.session.id ??
            data.working[0]?.session.id ??
            data.snoozed[0]?.session.id ??
            data.archived[0]?.session.id ??
            null
          );
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to load inbox');
      }
    },
    [activeTab],
  );

  const loadDetail = useCallback(async (id: string) => {
    setLoadingDetail(true);
    setActionError(null);
    try {
      const [d, tagList] = await Promise.all([
        apiRequest<SessionDetailView>(`/api/v1/sessions/${encodeURIComponent(id)}`),
        apiRequest<TaskTag[]>(`/api/v1/sessions/${encodeURIComponent(id)}/tags`).catch(() => []),
      ]);
      setDetail(d);
      setTags(Array.isArray(tagList) ? tagList : []);
      setShareUrl(null);
    } catch (err) {
      setDetail(null);
      setActionError(err instanceof Error ? err.message : 'Failed to load task detail');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
      setTags([]);
    }
    setSnoozeMenuOpen(false);
  }, [selectedId, loadDetail]);

  const currentList = grouped ? grouped[activeTab] : [];

  const handleCreate = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    setActionError(null);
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
      setActiveTab('inbox');
      setSelectedId(created.session.id);
      await loadInbox('inbox');
      await loadDetail(created.session.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async () => {
    if (!selectedId || !draft.trim()) return;
    setBusy(true);
    setActionError(null);
    const content = draft.trim();
    try {
      if (shouldUseLocalWorkspaceStore()) {
        await apiRequest(`/api/v1/sessions/${encodeURIComponent(selectedId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'user',
            harnessKind: detail?.session.session.harnessKind ?? 'claude-code',
            senderName: 'User',
            contentText: content,
          }),
        });
        setDraft('');
        await Promise.all([loadDetail(selectedId), loadInbox()]);
        setNotice(t('inbox.noticeFollowUpSaved'));
      } else {
        await apiRequest(`/api/v1/sessions/${encodeURIComponent(selectedId)}/turns`, {
          method: 'POST',
          body: JSON.stringify({ prompt: content }),
        });
        setDraft('');
        await Promise.all([loadDetail(selectedId), loadInbox()]);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setBusy(false);
    }
  };

  const handleHandoff = async (targetHarness: string) => {
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    setBusy(true);
    setActionError(null);
    try {
      await apiRequest(`/api/v1/sessions/${encodeURIComponent(selectedId)}/handoff`, {
        method: 'POST',
        body: JSON.stringify({
          targetHarness,
          summaryText: `Switched mid-task to ${targetHarness}`,
        }),
      });
      await Promise.all([loadDetail(selectedId), loadInbox()]);
      setNotice(t('inbox.noticeSwitchedHarness', { harness: targetHarness }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to switch harness');
    } finally {
      setBusy(false);
    }
  };

  const advanceSelectionAfterMove = (sid: string) => {
    if (selectedId !== sid) return;
    const nextId = pickNextSessionId(currentList, sid);
    setSelectedId(nextId);
  };

  const handleMarkHandled = async (targetId?: string, lastActivityAt?: string | null) => {
    const sid = targetId ?? selectedId;
    if (!sid) return;
    setBusy(true);
    setActionError(null);
    try {
      await apiRequest(`/api/v1/sessions/${encodeURIComponent(sid)}/inbox-handled`, {
        method: 'POST',
        body: JSON.stringify({
          expectedLastActivityAt: lastActivityAt ?? detail?.session.session.lastActivityAt ?? null,
        }),
      });
      advanceSelectionAfterMove(sid);
      await loadInbox();
      setNotice(t('inbox.noticeTaskDone'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to mark handled');
    } finally {
      setBusy(false);
    }
  };

  const handleSnooze = async (presetId: SnoozePresetId = '2h', targetId?: string) => {
    const sid = targetId ?? selectedId;
    if (!sid) return;
    setSnoozeMenuOpen(false);
    setBusy(true);
    setActionError(null);
    try {
      const payload = computeSnoozePayload(presetId);
      await apiRequest(`/api/v1/sessions/${encodeURIComponent(sid)}/snooze`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      advanceSelectionAfterMove(sid);
      await loadInbox();
      const preset = SNOOZE_PRESETS.find((p) => p.id === presetId);
      setNotice(
        t('inbox.noticeSnoozedUntil', {
          label: preset ? t(preset.labelKey) : t('inbox.laterLabel'),
        }),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to snooze task');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveToggle = async (targetId?: string, currentlyArchived?: boolean) => {
    const sid = targetId ?? selectedId;
    if (!sid) return;
    const isArchived =
      currentlyArchived ??
      (detail?.session.session.id === sid
        ? detail.session.session.status === 'archived'
        : activeTab === 'archived');
    setBusy(true);
    setActionError(null);
    try {
      await apiRequest(`/api/v1/sessions/${encodeURIComponent(sid)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: !isArchived }),
      });
      advanceSelectionAfterMove(sid);
      await loadInbox();
      setNotice(!isArchived ? t('inbox.noticeArchived') : t('inbox.noticeRestored'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update archive state');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllInboxDone = async () => {
    if (!grouped || grouped.inbox.length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      await Promise.all(
        grouped.inbox.map((item) =>
          apiRequest(`/api/v1/sessions/${encodeURIComponent(item.session.id)}/inbox-handled`, {
            method: 'POST',
            body: JSON.stringify({ expectedLastActivityAt: item.session.lastActivityAt }),
          }),
        ),
      );
      setSelectedId(null);
      await loadInbox();
      setNotice(t('inbox.noticeClearedAll'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to clear inbox');
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (!selectedId) return;
    setActionError(null);
    try {
      const share = await apiRequest<SessionShare>(
        `/api/v1/sessions/${encodeURIComponent(selectedId)}/shares`,
        {
          method: 'POST',
          body: JSON.stringify({ visibility: 'link' }),
        },
      );
      const rel = resolveApiUrl(`/api/v1/shares/${share.shareToken}`);
      setShareUrl(rel.startsWith('http') ? rel : `${window.location.origin}${rel}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Share link unavailable in offline mode');
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchHits(null);
      return;
    }
    setActionError(null);
    try {
      const hits = await apiRequest<SessionMessage[]>(
        `/api/v1/sessions/search?q=${encodeURIComponent(searchQuery.trim())}&limit=20`,
      );
      setSearchHits(Array.isArray(hits) ? hits : []);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Search failed');
    }
  };

  const detailSession = detail?.session.session;
  const isDetailArchived = detailSession?.status === 'archived';

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-3.5">
      <UiPageHeader
        icon={<Inbox className="h-5 w-5" style={{ color: 'var(--mo-fg-primary)' }} />}
        title={t('inbox.title')}
        subtitle={t('inbox.subtitle')}
        actions={
          <>
            <UiButton
              variant="secondary"
              size="sm"
              onClick={() => setQuickCreateOpen((v) => !v)}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('inbox.aiQuickCreate')}</span>
            </UiButton>
            <UiButton variant="secondary" size="sm" onClick={() => void loadInbox()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('common.refresh')}</span>
            </UiButton>
            <button
              type="button"
              data-testid="inbox-new-task-btn"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('inbox.newTaskTitle')}</span>
            </button>
          </>
        }
      />

      {quickCreateOpen && (
        <SetupConciergeCard
          scope="tasks"
          compact
          onCompleted={() => void loadInbox('inbox')}
          onOpenSession={onOpenInWorkspace}
        />
      )}

      {(notice || actionError) && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs"
          style={{
            backgroundColor: actionError ? 'rgba(239, 68, 68, 0.08)' : 'var(--mo-bg-elevated)',
            borderColor: actionError ? 'rgba(239, 68, 68, 0.32)' : 'var(--mo-border-default)',
            color: actionError ? 'var(--mo-status-error)' : 'var(--mo-fg-primary)',
          }}
        >
          <span>{actionError ?? notice}</span>
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setActionError(null);
            }}
            className="cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100"
            aria-label="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Two-Card Floating Split */}
      <div className="flex min-h-[560px] flex-1 flex-col gap-3.5 lg:flex-row">
        {/* Left List Card */}
        <aside
          className="flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border p-3.5 lg:w-[280px] xl:w-[348px]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {/* Full-text Search Row */}
          <div className="mb-2.5 flex gap-1.5">
            <UiInput
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) setSearchHits(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
              placeholder={t('inbox.searchPlaceholder')}
              className="h-8 flex-1"
            />
            <UiButton
              variant="secondary"
              size="sm"
              onClick={() => void handleSearch()}
              aria-label="Search"
            >
              <Search className="h-3.5 w-3.5" />
            </UiButton>
          </div>

          {/* 4 Inbox Sections */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 overflow-x-auto">
              <UiSegmentedControl
                compact
                value={activeTab}
                onChange={(next) => {
                  const nextTab = next as 'inbox' | 'working' | 'snoozed' | 'archived';
                  setActiveTab(nextTab);
                  setSearchHits(null);
                  const first = grouped?.[nextTab]?.[0]?.session.id ?? null;
                  setSelectedId(first);
                }}
                options={[
                  { id: 'inbox', label: t('inbox.tab.inbox'), count: grouped?.inbox.length ?? 0 },
                  { id: 'working', label: t('inbox.tab.working'), count: grouped?.working.length ?? 0 },
                  { id: 'snoozed', label: t('inbox.tab.snoozed'), count: grouped?.snoozed.length ?? 0 },
                  { id: 'archived', label: t('inbox.tab.archived'), count: grouped?.archived.length ?? 0 },
                ]}
              />
            </div>
          </div>

          {activeTab === 'inbox' && currentList.length > 0 && !searchHits && (
            <div className="mb-2 flex items-center justify-between px-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <span>{t('inbox.sortRecentActivity')}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMarkAllInboxDone()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--mo-bg-hover)] disabled:opacity-50"
                style={{ color: 'var(--mo-fg-secondary)' }}
              >
                <CheckCheck className="h-3 w-3" />
                <span>{t('inbox.markAllDone')}</span>
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {searchHits ? (
              searchHits.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('inbox.noMatchingMessages')}
                </div>
              ) : (
                searchHits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(hit.sessionId);
                      setSearchHits(null);
                    }}
                    className="mo-hover w-full cursor-pointer rounded-xl border p-2.5 text-left text-xs"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium">
                      <span className="truncate">{hit.harnessKind ?? 'task'}</span>
                      <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {formatRelativeTime(hit.createdAt, t, locale)}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {hit.contentText}
                    </div>
                  </button>
                ))
              )
            ) : currentList.length === 0 ? (
              <div
                data-testid="inbox-zero-state"
                className="flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-10 text-center"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <CheckCheck className="mb-2 h-6 w-6" style={{ color: 'var(--mo-fg-secondary)' }} />
                <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {activeTab === 'inbox'
                    ? t('inbox.inboxZeroTitle')
                    : `${t('inbox.empty')} ${t(`inbox.tab.${activeTab}`)}`}
                </div>
                <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {activeTab === 'inbox'
                    ? t('inbox.inboxZeroDesc')
                    : t('inbox.switchTabsHint')}
                </div>
              </div>
            ) : (
              currentList.map((item) => {
                const s = item.session;
                const active = s.id === selectedId;
                const unreadMeta = unreadMap[s.id];
                const snoozeHint =
                  item.inboxSection === 'snoozed' ? formatSnoozeLabel(s.snoozedUntil, t, locale) : null;

                return (
                  <div
                    key={s.id}
                    data-testid={`inbox-row-${s.id}`}
                    onClick={() => selectInboxSession(s.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectInboxSession(s.id);
                      }
                    }}
                    className="group mo-hover relative w-full cursor-pointer rounded-xl border p-2.5 text-left text-xs transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                      borderColor: active
                        ? 'var(--mo-composer-border-focus)'
                        : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            s.running
                              ? 'animate-pulse bg-emerald-500'
                              : s.waitingForInput
                                ? 'bg-amber-500'
                                : s.unread
                                  ? 'bg-[var(--mo-fg-primary)]'
                                  : 'bg-zinc-400/50'
                          }`}
                        />
                        <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {s.title}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {unreadMeta && (
                          <SidebarUnreadTag sid={s.id} reason={unreadMeta.reason} t={t} compact />
                        )}
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                          style={{
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {s.harnessKind}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span className="truncate">
                        {snoozeHint ??
                          `${s.waitingForInput ? t('inbox.statusNeedsInput') : s.running ? t('inbox.statusRunning') : t(`inbox.tab.${activeTab}`)} · ${formatRelativeTime(s.updatedAt || s.lastActivityAt, t, locale)}`}
                      </span>

                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        {activeTab !== 'archived' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMarkHandled(s.id, s.lastActivityAt);
                            }}
                            className="rounded p-1 hover:bg-[var(--mo-bg-hover)]"
                            title={t('inbox.done')}
                            aria-label={t('inbox.done')}
                          >
                            <CheckCheck className="h-3 w-3" />
                          </button>
                        )}
                        {activeTab !== 'snoozed' && activeTab !== 'archived' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSnooze('2h', s.id);
                            }}
                            className="rounded p-1 hover:bg-[var(--mo-bg-hover)]"
                            title={t('inbox.snooze2h')}
                            aria-label={t('inbox.snooze')}
                          >
                            <Clock className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleArchiveToggle(s.id, s.status === 'archived');
                          }}
                          className="rounded p-1 hover:bg-[var(--mo-bg-hover)]"
                          title={s.status === 'archived' ? t('inbox.restoreAction') : t('inbox.archive')}
                          aria-label={t('inbox.archive')}
                        >
                          {s.status === 'archived' ? (
                            <ArchiveRestore className="h-3 w-3" />
                          ) : (
                            <Archive className="h-3 w-3" />
                          )}
                        </button>
                        {onOpenInWorkspace && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInWorkspace(s.id);
                            }}
                            className="rounded p-1 hover:bg-[var(--mo-bg-hover)]"
                            title={t('inbox.openWorkspace')}
                            aria-label={t('inbox.openWorkspace')}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail Card */}
        <section
          data-testid="inbox-detail-pane"
          className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {loadingDetail && !detail ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t('inbox.loadingDetail')}</span>
            </div>
          ) : !detail || !detailSession ? (
            <div className="flex flex-1 items-center justify-center">
              <UiEmptyState
                icon={<Inbox className="h-6 w-6" />}
                title={t('inbox.selectPrompt')}
                action={
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('inbox.newTaskTitle')}</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
              <div
                className="mb-3 flex flex-col gap-2.5 border-b pb-3"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-2.5">
                    <h3
                      data-testid="inbox-detail-title"
                      className="min-w-0 flex-1 text-sm font-semibold leading-snug"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {detailSession.title}
                    </h3>
                    <div className="shrink-0">
                      <UiStatusBadge
                        active={detailSession.running || detailSession.status === 'active'}
                        label={
                          detailSession.running
                            ? t('inbox.statusRunning')
                            : isDetailArchived
                              ? t('inbox.statusArchived')
                              : detail.session.inboxSection === 'snoozed'
                                ? formatSnoozeLabel(detailSession.snoozedUntil, t, locale) ??
                                  t('inbox.statusSnoozed')
                                : t('inbox.statusActive')
                        }
                      />
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span className="truncate font-mono">{detailSession.id}</span>
                    <span>·</span>
                    <span className="whitespace-nowrap">
                      {t('inbox.updatedAt', {
                        time: formatRelativeTime(detailSession.updatedAt || detailSession.lastActivityAt, t, locale),
                      })}
                    </span>
                    {tags.map((tg) => (
                      <span
                        key={tg.id}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px]"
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
                    <button
                      type="button"
                      data-testid="inbox-open-workspace-btn"
                      onClick={() => onOpenInWorkspace(detailSession.id)}
                      className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium leading-none transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span>{t('inbox.openWorkspace')}</span>
                    </button>
                  )}
                  <UiSelect
                    variant="toolbar"
                    ariaLabel="Switch harness"
                    minMenuWidth={210}
                    leadingIcon={<Shuffle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />}
                    value={detailSession.harnessKind}
                    onChange={(next) => void handleHandoff(next)}
                    options={harnessOptions}
                  />
                  {activeTab !== 'archived' && (
                    <UiButton
                      variant="toolbar"
                      disabled={busy}
                      onClick={() => void handleMarkHandled()}
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      <span>{t('inbox.done')}</span>
                    </UiButton>
                  )}

                  {activeTab !== 'archived' && (
                    <div ref={snoozeMenuRef} className="relative">
                      <UiButton
                        variant="toolbar"
                        data-testid="inbox-snooze-btn"
                        disabled={busy}
                        onClick={() => setSnoozeMenuOpen((v) => !v)}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>{t('inbox.snooze')}</span>
                      </UiButton>
                      {snoozeMenuOpen && (
                        <div
                          data-testid="inbox-snooze-menu"
                          className="mo-popover-panel absolute right-0 top-9 z-30 w-48 rounded-xl p-1.5 text-xs"
                        >
                          <div className="px-2 py-1 text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                            {t('inbox.snoozeMenuTitle')}
                          </div>
                          {SNOOZE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              data-testid={`snooze-preset-${preset.id}`}
                              onClick={() => void handleSnooze(preset.id)}
                              className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-left"
                            >
                              <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                                {t(preset.labelKey)}
                              </span>
                              <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                {t(preset.hintKey)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <UiButton
                    variant="toolbar"
                    disabled={busy}
                    onClick={() => void handleArchiveToggle()}
                  >
                    {isDetailArchived ? (
                      <>
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        <span>{t('inbox.restoreAction')}</span>
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        <span>{t('inbox.archive')}</span>
                      </>
                    )}
                  </UiButton>
                  <UiButton variant="toolbar" onClick={() => void handleShare()}>
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t('inbox.share')}</span>
                  </UiButton>
                </div>
              </div>

              {shareUrl && (
                <div
                  className="mb-3 rounded-xl border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--mo-bg-elevated)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {t('inbox.publicShareLabel')} <code className="select-all font-mono">{shareUrl}</code>
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto py-1.5 pr-0.5">
                {detail.messages.length === 0 ? (
                  <div className="py-12 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('inbox.emptyMessages')}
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
                        <span>
                          {m.harnessKind ?? 'default'} · #{m.seq} · {formatRelativeTime(m.createdAt, t, locale)}
                        </span>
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
                  placeholder={t('inbox.replyPlaceholder', { harness: detailSession.harnessKind })}
                  className="flex-1"
                />
                <UiButton
                  variant="primary"
                  size="md"
                  disabled={busy || !draft.trim()}
                  onClick={() => void handleSendMessage()}
                >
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
            <UiButton
              variant="primary"
              size="sm"
              disabled={busy || !newTitle.trim()}
              onClick={() => void handleCreate()}
            >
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
              options={INBOX_HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }))}
            />
          </label>
        </form>
      </UiModal>
    </div>
  );
}
