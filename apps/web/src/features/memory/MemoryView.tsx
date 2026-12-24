import { type ReactNode, useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Database,
  Download,
  FileCode2,
  Layers,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  memoryApi,
  MemoryConflictError,
  type MemoryEntry,
  type MemoryIndexSnapshot,
  type MemoryStats,
  type ScoredMemory,
} from '../../lib/localMemoryStore';
import {
  UiEmptyState,
  UiPageHeader,
  UiSegmentedControl,
} from '../../components/ui';
import {
  type MemoryEditorDraft,
  MemoryEditorModal,
  MemoryIndexPreviewModal,
  MemoryMarkdownModal,
} from './MemoryModals';
import { SharedBrainSyncBar } from './SharedBrainSyncBar';

const SCOPES = ['all', 'organization', 'project', 'user', 'companion', 'session'] as const;

function renderHighlightedSnippet(snippet: string): ReactNode {
  const parts = snippet.split(/(<mark>.*?<\/mark>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
      const inner = part.slice('<mark>'.length, part.length - '</mark>'.length);
      return (
        <mark
          key={idx}
          className="rounded px-0.5 font-medium"
          style={{
            backgroundColor: 'var(--mo-pill-bg)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {inner}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function formatDay(ts: number): string {
  try {
    return new Date(ts).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export function MemoryView() {
  const { t } = useI18n();

  const [scope, setScope] = useState<(typeof SCOPES)[number]>('all');
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [stats, setStats] = useState<MemoryStats | null>(null);
  const [searchResults, setSearchResults] = useState<ScoredMemory[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MemoryEntry | null>(null);
  const [conflictEntry, setConflictEntry] = useState<MemoryEntry | null>(null);

  const [mdOpen, setMdOpen] = useState(false);
  const [markdownBuffer, setMarkdownBuffer] = useState('');

  const [indexModalOpen, setIndexModalOpen] = useState(false);
  const [indexSnapshot, setIndexSnapshot] = useState<MemoryIndexSnapshot | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, nextStats] = await Promise.all([
        memoryApi.list(scope === 'all' ? undefined : scope),
        memoryApi.getStats().catch(() => null),
      ]);
      setEntries(list);
      if (nextStats) setStats(nextStats);
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setConflictEntry(null);
    setEditorOpen(true);
  };

  const openEditModal = (entry: MemoryEntry) => {
    setEditingEntry(entry);
    setConflictEntry(null);
    setEditorOpen(true);
  };

  const handleSaveDraft = async (draft: MemoryEditorDraft, forceOverwrite = false) => {
    setSaving(true);
    try {
      const tags = draft.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (draft.id) {
        await memoryApi.update(draft.id, {
          scope: draft.scope,
          scopeId: draft.scopeId || undefined,
          category: draft.category,
          title: draft.title,
          content: draft.content,
          tags,
          importance: draft.importance,
          pinned: draft.pinned,
          expectedUpdatedAt: forceOverwrite ? undefined : draft.expectedUpdatedAt,
        });
        setNotice(t('memory.noticeUpdated'));
      } else {
        const created = await memoryApi.create({
          scope: draft.scope,
          scopeId: draft.scopeId || undefined,
          category: draft.category,
          title: draft.title,
          content: draft.content,
          tags,
          importance: draft.importance,
          pinned: draft.pinned,
        });
        const recentCount = created.savedRecently?.length ?? 0;
        if (created.budgetWarning) {
          setNotice(created.budgetWarning);
        } else if (recentCount > 0) {
          setNotice(t('memory.noticeSavedRecent', { count: recentCount }));
        } else {
          setNotice(t('memory.noticeSaved'));
        }
      }
      setConflictEntry(null);
      setEditorOpen(false);
      setSearchResults(null);
      await refresh();
    } catch (err) {
      if (err instanceof MemoryConflictError) {
        setConflictEntry(err.current);
      } else {
        setNotice(err instanceof Error ? err.message : 'Save failed');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (entry: MemoryEntry) => {
    try {
      await memoryApi.update(entry.id, { pinned: !entry.pinned });
      if (searchResults) {
        setSearchResults((prev) =>
          prev
            ? prev.map((hit) =>
                hit.entry.id === entry.id
                  ? { ...hit, entry: { ...hit.entry, pinned: !entry.pinned } }
                  : hit,
              )
            : null,
        );
      }
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to toggle pin');
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const hits = await memoryApi.search(
      searchQuery.trim(),
      scope === 'all' ? undefined : scope,
      25,
    );
    setSearchResults(hits);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSearchResults(null);
  };

  const handleDelete = async (id: string) => {
    await memoryApi.remove(id);
    setConfirmDeleteId(null);
    setSearchResults((prev) => (prev ? prev.filter((h) => h.entry.id !== id) : null));
    await refresh();
  };

  const handleExport = async () => {
    const md = await memoryApi.exportMarkdown(scope === 'all' ? undefined : scope);
    setMarkdownBuffer(md);
    setMdOpen(true);
  };

  const handleImport = async () => {
    if (!markdownBuffer.trim()) return;
    const imported = await memoryApi.importMarkdown(
      scope === 'all' ? 'user' : scope,
      markdownBuffer,
    );
    setMdOpen(false);
    setNotice(t('memory.noticeImported', { count: imported.length }));
    setSearchResults(null);
    await refresh();
  };

  const handleConsolidate = async () => {
    const res = await memoryApi.consolidate(scope === 'all' ? undefined : scope);
    setNotice(
      t('memory.noticeConsolidated', {
        scanned: res.scanned,
        merged: res.mergedRemoved,
        remaining: res.remaining,
      }),
    );
    setSearchResults(null);
    await refresh();
  };

  const handleOpenIndexSnapshot = async () => {
    const snap = await memoryApi.getIndexSnapshot();
    setIndexSnapshot(snap);
    setIndexModalOpen(true);
  };

  const displayList: Array<{
    entry: MemoryEntry;
    score?: number;
    snippet?: string;
    matchType?: string;
  }> = searchResults
    ? searchResults.map((s) => ({
        entry: s.entry,
        score: s.score,
        snippet: s.snippet,
        matchType: s.matchType,
      }))
    : entries.map((e) => ({ entry: e }));

  const handlePromoteToOrg = async (entry: MemoryEntry) => {
    try {
      await memoryApi.promoteToOrg(entry.id, 'org-default');
      // Best-effort publish to Java Control Plane when online.
      await apiRequest('/api/v1/enterprise/shared-memories', {
        method: 'POST',
        body: JSON.stringify({
          scopeId: 'org-default',
          category: entry.category,
          title: entry.title,
          content: entry.content,
          tags: Array.from(new Set([...(entry.tags ?? []), 'shared-org'])),
          importance: Math.max(entry.importance ?? 7, 8),
          pinned: true,
        }),
      }).catch(() => null);
      setNotice(t('memory.orgPromotedNotice', { title: entry.title }));
      setSearchResults(null);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Promote failed');
    }
  };

  const scopeLabel = (s: string) => {
    const count =
      s === 'all' ? stats?.totalEntries : stats?.byScope?.[s];
    const base = ['all', 'organization', 'user', 'companion', 'project', 'session'].includes(s)
      ? t(`memory.scope.${s}`)
      : s;
    return typeof count === 'number' && count > 0 ? `${base} (${count})` : base;
  };

  const categoryLabel = (cat: string) => {
    if (['general', 'preference', 'project_rule', 'user_profile', 'reference'].includes(cat)) {
      return t(`memory.cat.${cat}`);
    }
    return cat.replace('_', ' ');
  };

  const engineLabel =
    stats?.storageSource === 'sqlite'
      ? `SQLite · ${stats.journalMode || 'WAL'} · ${stats.ftsEnabled ? 'FTS5' : 'LIKE'}`
      : stats?.storageSource === 'cloud'
        ? 'Cloud PostgreSQL'
        : 'Browser Local';

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <UiPageHeader
        icon={<Brain className="h-5 w-5 shrink-0" />}
        title={t('memory.pageTitle')}
        subtitle={t('memory.pageSubtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleConsolidate()}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('memory.consolidate')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('memory.markdownBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={t('memory.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('memory.addMemory')}</span>
            </button>
          </>
        }
      />

      {/* SQLite Storage Status Strip */}
      {stats && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Database className="h-3.5 w-3.5 shrink-0" />
              <span>{engineLabel}</span>
            </span>
            <span className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {stats.dbPath}
              {stats.dbSizeBytes > 0 ? ` · ${(stats.dbSizeBytes / 1024).toFixed(1)} KB` : ''}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('memory.indexStats', {
                bytes: stats.indexBytes,
                limit: stats.indexHardLimitBytes,
              })}
            </span>
            <button
              type="button"
              onClick={() => void handleOpenIndexSnapshot()}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <FileCode2 className="h-3 w-3" />
              <span>{t('memory.indexSnapshotBtn')}</span>
            </button>
          </div>
        </div>
      )}

      <SharedBrainSyncBar
        orgCount={stats?.byScope?.organization ?? 0}
        onSynced={(msg) => {
          setNotice(msg);
          setSearchResults(null);
          void refresh();
        }}
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-60">
            ✕
          </button>
        </div>
      )}

      {/* Filter Bar + Hybrid FTS5 Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <UiSegmentedControl
          value={scope}
          onChange={(next) => {
            setScope(next);
            setSearchResults(null);
          }}
          options={SCOPES.map((s) => ({ id: s, label: scopeLabel(s) }))}
        />

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div
            className="flex h-8 flex-1 items-center gap-2 rounded-full border px-3 sm:w-72"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
              placeholder={t('memory.searchPlaceholder')}
              className="w-full min-w-0 bg-transparent text-xs outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="cursor-pointer opacity-60 hover:opacity-100"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleSearch()}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3 text-xs font-medium"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {t('memory.searchBtn')}
          </button>
        </div>
      </div>

      {/* Memory Cards List */}
      {displayList.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Brain className="h-6 w-6" />}
          title={
            searchResults
              ? t('memory.emptySearchTitle')
              : t('memory.emptySavedTitle')
          }
          description={t('memory.emptyDesc')}
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('memory.addFirstBtn')}</span>
            </button>
          }
        />
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {displayList.map(({ entry, score, snippet, matchType }) => (
            <div
              key={entry.id}
              className="flex flex-col justify-between gap-2.5 rounded-2xl border p-4 transition-colors"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: entry.pinned ? 'var(--mo-fg-muted)' : 'var(--mo-border-default)',
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {entry.pinned && (
                        <Pin className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-primary)' }} />
                      )}
                      <span className="truncate text-[13px] font-semibold">{entry.title}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className="rounded-full px-2 py-0.5 font-medium"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {entry.scope}
                      </span>
                      <span
                        className="rounded-full border px-1.5 py-0.5"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                      >
                        {categoryLabel(entry.category)}
                      </span>
                      <span style={{ color: 'var(--mo-fg-muted)' }}>
                        {t('memory.importanceBadge', { val: entry.importance })}
                      </span>
                      {typeof score === 'number' && (
                        <span className="rounded-full px-1.5 py-0.5 font-mono" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                          {matchType ? `${matchType} ` : ''}
                          {score.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {entry.scope !== 'organization' && (
                      <button
                        type="button"
                        data-testid="memory-promote-btn"
                        onClick={() => void handlePromoteToOrg(entry)}
                        className="mo-hover cursor-pointer rounded-lg p-1"
                        style={{ color: 'var(--mo-accent-primary)' }}
                        title={t('memory.promoteOrgBtn')}
                        aria-label={t('memory.promoteOrgBtn')}
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(entry)}
                      className="mo-hover cursor-pointer rounded-lg p-1"
                      style={{ color: entry.pinned ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)' }}
                      aria-label={entry.pinned ? `Unpin ${entry.title}` : `Pin ${entry.title}`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(entry)}
                      className="mo-hover cursor-pointer rounded-lg p-1"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                      aria-label={`Edit ${entry.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteId === entry.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(entry.id)}
                          className="cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            borderColor: 'var(--mo-status-error)',
                            color: 'var(--mo-status-error)',
                          }}
                        >
                          {t('memory.confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="mo-hover cursor-pointer rounded-md px-1.5 py-0.5 text-[10px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {t('memory.cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.id)}
                        className="mo-hover cursor-pointer rounded-lg p-1 opacity-70 hover:opacity-100"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        aria-label={`Delete ${entry.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {snippet ? (
                  <p className="mt-2.5 line-clamp-4 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {renderHighlightedSnippet(snippet)}
                  </p>
                ) : (
                  <p className="mt-2.5 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {entry.content}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <div className="flex flex-wrap items-center gap-1">
                  {entry.tags?.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md px-1.5 py-0.5 font-mono"
                      style={{ backgroundColor: 'var(--mo-bg-surface)' }}
                    >
                      #{tag}
                    </span>
                  ))}
                  {entry.scopeId && (
                    <span className="font-mono opacity-80">@{entry.scopeId}</span>
                  )}
                </div>
                <span className="font-mono">
                  {entry.accessCount > 0 ? `${entry.accessCount}× · ` : ''}
                  {formatDay(entry.updatedAt)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <MemoryEditorModal
        open={editorOpen}
        editingEntry={editingEntry}
        conflictEntry={conflictEntry}
        saving={saving}
        onClose={() => setEditorOpen(false)}
        onSubmit={handleSaveDraft}
        onAcceptLatestConflict={(latest) => {
          setEditingEntry(latest);
          setConflictEntry(null);
        }}
      />

      <MemoryMarkdownModal
        open={mdOpen}
        value={markdownBuffer}
        onChange={setMarkdownBuffer}
        onClose={() => setMdOpen(false)}
        onImport={handleImport}
      />

      <MemoryIndexPreviewModal
        open={indexModalOpen}
        snapshot={indexSnapshot}
        onClose={() => setIndexModalOpen(false)}
      />
    </div>
  );
}
