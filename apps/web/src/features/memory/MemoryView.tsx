import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Download,
  FileUp,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
  UiTextarea,
} from '../../components/ui';

interface MemoryEntry {
  id: string;
  accountId: string;
  scope: string;
  scopeId: string | null;
  title: string;
  content: string;
  tagsJson: string | null;
  importance: number;
  createdAt: number;
  updatedAt: number;
}

interface ScoredMemory {
  entry: MemoryEntry;
  score: number;
}

const SCOPES = ['all', 'user', 'companion', 'project', 'session'] as const;

export function MemoryView() {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [scope, setScope] = useState<(typeof SCOPES)[number]>('all');
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [searchResults, setSearchResults] = useState<ScoredMemory[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [mdOpen, setMdOpen] = useState(false);

  const [newScope, setNewScope] = useState<'user' | 'companion' | 'project' | 'session'>('project');
  const [newScopeId, setNewScopeId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(7);

  const [markdownBuffer, setMarkdownBuffer] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const qs = scope === 'all' ? '' : `?scope=${scope}`;
      const list = await apiRequest<MemoryEntry[]>(`/api/v1/memory${qs}`);
      setEntries(list);
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreate = async () => {
    if (!newTitle.trim() || !newContent.trim()) return;
    await apiRequest('/api/v1/memory', {
      method: 'POST',
      body: JSON.stringify({
        scope: newScope,
        scopeId: newScopeId.trim() || undefined,
        title: newTitle.trim(),
        content: newContent.trim(),
        importance: newImportance,
      }),
    });
    setNewTitle('');
    setNewContent('');
    setCreateOpen(false);
    setNotice(isZh ? '已写入记忆条目' : 'Saved memory entry.');
    setSearchResults(null);
    await refresh();
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const qs = new URLSearchParams({ q: searchQuery.trim() });
    if (scope !== 'all') qs.set('scope', scope);
    const hits = await apiRequest<ScoredMemory[]>(`/api/v1/memory/search?${qs.toString()}`);
    setSearchResults(hits);
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/v1/memory/${id}`, { method: 'DELETE' });
    setSearchResults(null);
    await refresh();
  };

  const handleExport = async () => {
    const qs = scope === 'all' ? '' : `?scope=${scope}`;
    const md = await apiRequest<string>(`/api/v1/memory/export${qs}`);
    setMarkdownBuffer(md);
    setMdOpen(true);
  };

  const handleImport = async () => {
    if (!markdownBuffer.trim()) return;
    const imported = await apiRequest<MemoryEntry[]>('/api/v1/memory/import', {
      method: 'POST',
      body: JSON.stringify({
        scope: scope === 'all' ? 'user' : scope,
        markdown: markdownBuffer,
      }),
    });
    setMdOpen(false);
    setNotice(isZh ? `成功导入 ${imported.length} 条记忆` : `Imported ${imported.length} memory entry(ies).`);
    setSearchResults(null);
    await refresh();
  };

  const handleConsolidate = async () => {
    const qs = scope === 'all' ? '' : `?scope=${scope}`;
    const res = await apiRequest<{ scanned: number; mergedRemoved: number; remaining: number }>(
      `/api/v1/memory/consolidate${qs}`,
      { method: 'POST' },
    );
    setNotice(
      isZh
        ? `已扫描 ${res.scanned} 条记忆，去重合并 ${res.mergedRemoved} 条，剩余 ${res.remaining} 条。`
        : `Consolidated ${res.scanned} entries: merged ${res.mergedRemoved} duplicates, ${res.remaining} remaining.`,
    );
    setSearchResults(null);
    await refresh();
  };

  const displayList: { entry: MemoryEntry; score?: number }[] = searchResults
    ? searchResults.map((s) => ({ entry: s.entry, score: s.score }))
    : entries.map((e) => ({ entry: e }));

  const scopeLabel = (s: string) => {
    if (!isZh) return s;
    if (s === 'all') return '全部';
    if (s === 'user') return '用户偏好';
    if (s === 'companion') return '伙伴记忆';
    if (s === 'project') return '项目规范';
    if (s === 'session') return '会话摘要';
    return s;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Brain className="h-5 w-5 shrink-0" />}
        title={isZh ? '持久记忆' : 'Memory'}
        subtitle={
          isZh
            ? '管理用户偏好、项目规范与会话摘要记忆，可在对话中通过 @ 随时精准引用。'
            : 'Scoped user, companion, project, and session memory with hybrid search and deduplication.'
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
              onClick={() => setCreateOpen(true)}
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

      {/* Filter Bar + Hybrid Search */}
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
            className="flex h-8 flex-1 items-center gap-2 rounded-full border px-3 sm:w-64"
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
              placeholder={isZh ? '向量 + 关键词检索记忆...' : 'Search memories...'}
              className="w-full min-w-0 bg-transparent text-xs outline-none"
            />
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
          title={isZh ? '记忆库暂无记录' : 'No memories saved yet'}
          description={
            isZh
              ? '保存项目架构约定、编码习惯或常见上下文后，MateOne 会在后续对话中自动按相关性召回。'
              : 'Add long-term project conventions or preferences to be automatically recalled in conversations.'
          }
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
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
          {displayList.map(({ entry, score }) => (
            <div
              key={entry.id}
              className="flex flex-col justify-between gap-2.5 rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold">{entry.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className="rounded-full px-2 py-0.5 font-medium"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {scopeLabel(entry.scope)}
                      </span>
                      <span style={{ color: 'var(--mo-fg-muted)' }}>
                        {isZh ? `权重 ${entry.importance}/10` : `imp ${entry.importance}/10`}
                      </span>
                      {typeof score === 'number' && (
                        <span className="font-mono text-emerald-500">{score.toFixed(2)}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(entry.id)}
                    className="cursor-pointer rounded-lg p-1 text-red-500/80 hover:bg-red-500/10"
                    aria-label={`Delete ${entry.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="mt-2.5 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {entry.content}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Memory Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isZh ? '添加持久记忆' : 'Add Memory Entry'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!newTitle.trim() || !newContent.trim()}
              onClick={() => void handleCreate()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '保存记忆' : 'Save Memory'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '记忆作用域' : 'Scope'}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="Memory Scope"
                value={newScope}
                onChange={(next) => setNewScope(next as typeof newScope)}
                options={[
                  { value: 'user', label: scopeLabel('user') },
                  { value: 'companion', label: scopeLabel('companion') },
                  { value: 'project', label: scopeLabel('project') },
                  { value: 'session', label: scopeLabel('session') },
                ]}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '关联标识（可选）' : 'Scope ID (optional)'}
              </span>
              <UiInput
                value={newScopeId}
                onChange={(e) => setNewScopeId(e.target.value)}
                placeholder="mateone"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '记忆标题' : 'Title'}
            </span>
            <UiInput
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={isZh ? '例如：Java 四层架构规范' : 'Memory title'}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '记忆内容' : 'Content'}
            </span>
            <UiTextarea
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder={isZh ? '写下需要长期记住的规则、偏好或关键事实...' : 'Memory content...'}
            />
          </label>
          <label className="flex items-center justify-between gap-2 pt-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? `优先级权重：${newImportance} / 10` : `Importance: ${newImportance} / 10`}
            </span>
            <input
              type="range"
              min={1}
              max={10}
              value={newImportance}
              onChange={(e) => setNewImportance(Number(e.target.value))}
              className="w-40"
            />
          </label>
        </div>
      </UiModal>

      {/* Markdown Import / Export Modal */}
      <UiModal
        open={mdOpen}
        onClose={() => setMdOpen(false)}
        title={isZh ? 'Markdown 导入与导出' : 'Markdown Sync'}
        subtitle={isZh ? '可编辑下方 Markdown 后直接导入写入记忆库。' : 'Copy exported Markdown or paste formatted entries to import.'}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setMdOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '关闭' : 'Close'}
            </button>
            <button
              type="button"
              disabled={!markdownBuffer.trim()}
              onClick={() => void handleImport()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{isZh ? '从文本导入' : 'Import Markdown'}</span>
            </button>
          </>
        }
      >
        <UiTextarea
          rows={10}
          value={markdownBuffer}
          onChange={(e) => setMarkdownBuffer(e.target.value)}
          placeholder={'## [project] Title\nimportance: 8\n\nBody...'}
          className="font-mono"
        />
      </UiModal>
    </div>
  );
}
