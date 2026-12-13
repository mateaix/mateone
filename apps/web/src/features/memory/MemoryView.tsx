import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Download,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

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
  const { t } = useI18n();
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('all');
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [searchResults, setSearchResults] = useState<ScoredMemory[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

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
    setNotice('Saved memory entry.');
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
    setNotice('Exported memories as Markdown below.');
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
    setNotice(`Imported ${imported.length} memory entry(ies).`);
    setSearchResults(null);
    await refresh();
  };

  const handleConsolidate = async () => {
    const qs = scope === 'all' ? '' : `?scope=${scope}`;
    const res = await apiRequest<{ scanned: number; mergedRemoved: number; remaining: number }>(
      `/api/v1/memory/consolidate${qs}`,
      { method: 'POST' },
    );
    setNotice(`Consolidated ${res.scanned} entries: merged ${res.mergedRemoved} duplicates, ${res.remaining} remaining.`);
    setSearchResults(null);
    await refresh();
  };

  const displayList: { entry: MemoryEntry; score?: number }[] = searchResults
    ? searchResults.map((s) => ({ entry: s.entry, score: s.score }))
    : entries.map((e) => ({ entry: e }));

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Brain className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.memory.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            Scoped user/companion/project/session memory, cosine + keyword ranking, Markdown import/export, and deduplication.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleConsolidate()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <Layers className="h-3.5 w-3.5" />
            Consolidate
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <Download className="h-3.5 w-3.5" />
            Export MD
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-300">
          {notice}
        </div>
      )}

      {/* Scope Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {SCOPES.map((s) => {
            const active = scope === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setScope(s);
                  setSearchResults(null);
                }}
                className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs capitalize"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                }}
              >
                {s}
              </button>
            );
          })}
        </div>

        <div className="flex gap-2">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Hybrid vector + keyword search..."
            className="w-64 rounded-lg border px-3 py-1.5 text-xs bg-transparent"
            style={{ borderColor: 'var(--mo-border-default)' }}
          />
          <button
            type="button"
            onClick={() => void handleSearch()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Search className="h-3.5 w-3.5" />
            Search
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: Add Entry + Markdown Import/Export */}
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              Add Memory Entry
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value as typeof newScope)}
                className="rounded-lg border px-2.5 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <option value="user">user</option>
                <option value="companion">companion</option>
                <option value="project">project</option>
                <option value="session">session</option>
              </select>
              <input
                value={newScopeId}
                onChange={(e) => setNewScopeId(e.target.value)}
                placeholder="Scope ID (optional)"
                className="rounded-lg border px-2.5 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              />
            </div>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <textarea
              rows={3}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Memory content..."
              className="w-full rounded-lg border p-2.5 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span style={{ color: 'var(--mo-fg-muted)' }}>Importance (1-10): {newImportance}</span>
              <input
                type="range"
                min={1}
                max={10}
                value={newImportance}
                onChange={(e) => setNewImportance(Number(e.target.value))}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleCreate()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Save Memory
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                Markdown Buffer
              </h2>
              <button
                type="button"
                onClick={() => void handleImport()}
                className="inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1 text-xs"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <Upload className="h-3 w-3" />
                Import MD
              </button>
            </div>
            <textarea
              rows={6}
              value={markdownBuffer}
              onChange={(e) => setMarkdownBuffer(e.target.value)}
              placeholder="## [project] Title&#10;importance: 8&#10;&#10;Body..."
              className="w-full rounded-lg border p-2 font-mono text-[11px] bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
          </section>
        </div>

        {/* Right: Results */}
        <div className="lg:col-span-2 space-y-3">
          {displayList.length === 0 ? (
            <section
              className="rounded-xl border p-8 text-center text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              No memory entries found in this scope.
            </section>
          ) : (
            displayList.map(({ entry, score }) => (
              <div
                key={entry.id}
                className="rounded-xl border p-4 space-y-2"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold truncate">{entry.title}</span>
                    <span className="text-[10px] rounded px-1.5 py-0.5 bg-blue-500/15 text-blue-300">
                      {entry.scope}
                    </span>
                    <span className="text-[10px] rounded px-1.5 py-0.5 border" style={{ borderColor: 'var(--mo-border-default)' }}>
                      imp: {entry.importance}
                    </span>
                    {score !== undefined && (
                      <span className="text-[10px] rounded px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300">
                        score: {score.toFixed(3)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(entry.id)}
                    className="cursor-pointer rounded border p-1 text-red-400"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                    aria-label="Delete memory"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-xs whitespace-pre-wrap" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {entry.content}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
