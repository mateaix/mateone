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
  Trash2,
  X,
} from 'lucide-react';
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

const SCOPES = ['all', 'user', 'companion', 'project', 'session'] as const;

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
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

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
        setNotice(isZh ? '已更新 SQLite 记忆条目' : 'Updated memory entry.');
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
          setNotice(
            isZh
              ? `已写入 SQLite 记忆库（同作用域近 24 小时另有 ${recentCount} 条，可按需合并去重）`
              : `Saved to SQLite (${recentCount} other recent entry in same scope).`,
          );
        } else {
          setNotice(isZh ? '已写入 SQLite 记忆库' : 'Saved memory entry.');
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
    setNotice(
      isZh
        ? `成功导入 ${imported.length} 条记忆到 SQLite`
        : `Imported ${imported.length} memory entry(ies).`,
    );
    setSearchResults(null);
    await refresh();
  };

  const handleConsolidate = async () => {
    const res = await memoryApi.consolidate(scope === 'all' ? undefined : scope);
    setNotice(
      isZh
        ? `已扫描 ${res.scanned} 条记忆，去重合并 ${res.mergedRemoved} 条，剩余 ${res.remaining} 条。`
        : `Consolidated ${res.scanned} entries: merged ${res.mergedRemoved} duplicates, ${res.remaining} remaining.`,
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

  const scopeLabel = (s: string) => {
    const count =
      s === 'all' ? stats?.totalEntries : stats?.byScope?.[s];
    const base = !isZh
      ? s
      : s === 'all'
        ? '全部'
        : s === 'user'
          ? '用户偏好'
          : s === 'companion'
            ? '伙伴记忆'
            : s === 'project'
              ? '项目规范'
              : s === 'session'
                ? '会话摘要'
                : s;
    return typeof count === 'number' && count > 0 ? `${base} (${count})` : base;
  };

  const categoryLabel = (cat: string) => {
    if (!isZh) return cat.replace('_', ' ');
    switch (cat) {
      case 'preference':
        return '偏好';
      case 'project_rule':
        return '项目规则';
      case 'user_profile':
        return '个人画像';
      case 'reference':
        return '资料';
      default:
        return '通用';
    }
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
        title={isZh ? '持久记忆' : 'Memory'}
        subtitle={
          isZh
            ? '基于本地 SQLite (WAL + FTS5) 的分层记忆引擎，支持中文/英文混合检索、置顶权重、去重合并与对话 @ 召回。'
            : 'Local-first SQLite (WAL + FTS5) scoped memory with hybrid CJK/English search, pinning, dedup, and chat recall.'
        }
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
              <span className="leading-none">{isZh ? '合并去重' : 'Consolidate'}</span>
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
              <span className="leading-none">{isZh ? '导入 / 导出' : 'Markdown'}</span>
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
              aria-label={isZh ? '刷新' : 'Refresh'}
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
              <span className="leading-none">{isZh ? '添加记忆' : 'Add Memory'}</span>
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
              {isZh
                ? `索引 ${stats.indexBytes} / ${stats.indexHardLimitBytes} B`
                : `Index ${stats.indexBytes} / ${stats.indexHardLimitBytes} B`}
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
              <span>{isZh ? '索引快照' : 'MEMORY.md'}</span>
            </button>
          </div>
        </div>
      )}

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
              placeholder={isZh ? 'FTS5 + 中文全文检索记忆...' : 'FTS5 hybrid search...'}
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
            {isZh ? '检索' : 'Search'}
          </button>
        </div>
      </div>

      {/* Memory Cards List */}
      {displayList.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Brain className="h-6 w-6" />}
          title={
            searchResults
              ? isZh
                ? '未检索到匹配记忆'
                : 'No matching memories found'
              : isZh
                ? '记忆库暂无记录'
                : 'No memories saved yet'
          }
          description={
            isZh
              ? '保存项目架构约定、编码习惯或常见上下文后，MateOne 会持久化到本地 SQLite 并在对话中按相关性召回。'
              : 'Save enduring project rules or preferences in local SQLite for fast FTS5 recall.'
          }
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '添加第一条记忆' : 'Add Memory'}</span>
            </button>
          }
        />
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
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
                        {isZh ? `权重 ${entry.importance}/10` : `imp ${entry.importance}/10`}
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
                          {isZh ? '确认' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="mo-hover cursor-pointer rounded-md px-1.5 py-0.5 text-[10px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {isZh ? '取消' : 'Cancel'}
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
        isZh={isZh}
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
        isZh={isZh}
        value={markdownBuffer}
        onChange={setMarkdownBuffer}
        onClose={() => setMdOpen(false)}
        onImport={handleImport}
      />

      <MemoryIndexPreviewModal
        open={indexModalOpen}
        isZh={isZh}
        snapshot={indexSnapshot}
        onClose={() => setIndexModalOpen(false)}
      />
    </div>
  );
}
