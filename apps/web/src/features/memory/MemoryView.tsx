import { type ReactNode, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Database,
  Download,
  FileCode2,
  FolderSync,
  Inbox,
  Layers,
  List,
  Network,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Server,
  Share2,
  ShieldCheck,
  Sparkles,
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
  type VaultGraphResponse,
} from '../../lib/localMemoryStore';
import {
  UiEmptyState,
  UiSegmentedControl,
  UiWorkbenchShell,
  type WorkbenchChromeProps,
} from '../../components/ui';
import {
  type MemoryEditorDraft,
  MemoryEditorModal,
  MemoryIndexPreviewModal,
  MemoryMarkdownModal,
} from './MemoryModals';
import { SharedBrainSyncBar } from './SharedBrainSyncBar';
import { MemoryGraphCanvas } from './MemoryGraphCanvas';
import { MemoryRetrievePanel } from './MemoryRetrievePanel';

const SCOPES = ['all', 'organization', 'project', 'user', 'companion', 'session'] as const;
type MemoryTab = 'vault' | 'graph' | 'retrieve' | 'list';

interface MemoryViewProps extends WorkbenchChromeProps {
  onAttachToChat?: (contextText: string) => void;
}

const VAULT_GROUPS = [
  { id: 'inbox', label: '待确认演化队列', icon: Inbox, match: (e: MemoryEntry) => e.status === 'pending_review' },
  { id: 'ssh_host', label: 'SSH 主机档案', icon: Server, match: (e: MemoryEntry) => e.status !== 'pending_review' && e.entityType === 'ssh_host' },
  { id: 'database', label: '数据库连接档案', icon: Database, match: (e: MemoryEntry) => e.status !== 'pending_review' && e.entityType === 'database' },
  { id: 'repo_module', label: '代码与架构', icon: FileCode2, match: (e: MemoryEntry) => e.status !== 'pending_review' && (e.entityType === 'repo_module' || e.entityType === 'api_service') },
  { id: 'runbook', label: 'Runbook & 故障复盘', icon: ShieldCheck, match: (e: MemoryEntry) => e.status !== 'pending_review' && (e.entityType === 'runbook' || e.entityType === 'incident') },
  { id: 'note', label: '通用记忆笔记', icon: BookOpen, match: (e: MemoryEntry) => e.status !== 'pending_review' && !['ssh_host', 'database', 'repo_module', 'api_service', 'runbook', 'incident'].includes(e.entityType || 'note') },
] as const;

function renderHighlightedSnippet(snippet: string): ReactNode {
  const parts = snippet.split(/(<mark>.*?<\/mark>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
      const inner = part.slice('<mark>'.length, part.length - '</mark>'.length);
      return (
        <mark
          key={idx}
          className="rounded px-0.5 font-medium"
          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}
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

function buildVaultMarkdownPreview(entry: MemoryEntry): string {
  const lines = [
    '---',
    `id: ${entry.id}`,
    `entity_type: ${entry.entityType || 'note'}`,
    ...(entry.entityRef ? [`entity_ref: "${entry.entityRef}"`] : []),
    `scope: ${entry.scope}`,
    `status: ${entry.status || 'active'}`,
    `confidence: ${(entry.confidence ?? 0.8).toFixed(2)}`,
    `verified_count: ${entry.verifiedCount ?? 0}`,
    `half_life_days: ${Math.round(entry.halfLifeDays ?? 30)}`,
    `pinned: ${entry.pinned}`,
    ...(entry.tags.length ? [`tags: [${entry.tags.join(', ')}]`] : []),
    '---',
    '',
    `# ${entry.title}`,
    '',
    entry.summary ? `> ${entry.summary}` : '',
    '',
    entry.content,
  ];
  return lines.join('\n');
}

function computeBetaUtilityDisplay(entry: MemoryEntry): string {
  const h = entry.helpedCount ?? 0;
  const n = Math.max(entry.injectedCount ?? 0, h);
  return ((2 + h) / (3 + n)).toFixed(2);
}

export function MemoryView({
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onAttachToChat,
}: MemoryViewProps) {
  const { t } = useI18n();

  const [tab, setTab] = useState<MemoryTab>('vault');
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('all');
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [stats, setStats] = useState<MemoryStats | null>(null);
  const [graph, setGraph] = useState<VaultGraphResponse>({ nodes: [], edges: [], seedId: null });
  const [graphSeedId, setGraphSeedId] = useState<string>('');
  const [graphFilter, setGraphFilter] = useState<string>('all');

  const [activeNoteId, setActiveNoteId] = useState<string>('');
  const [vaultFilter, setVaultFilter] = useState('');
  const deferredVaultFilter = useDeferredValue(vaultFilter);
  const [noteViewMode, setNoteViewMode] = useState<'rendered' | 'source'>('rendered');
  const graphSeedRef = useRef(graphSeedId);
  graphSeedRef.current = graphSeedId;

  const [searchResults, setSearchResults] = useState<ScoredMemory[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncingVault, setSyncingVault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [aiBarOpen, setAiBarOpen] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MemoryEntry | null>(null);
  const [conflictEntry, setConflictEntry] = useState<MemoryEntry | null>(null);

  const [mdOpen, setMdOpen] = useState(false);
  const [markdownBuffer, setMarkdownBuffer] = useState('');

  const [indexModalOpen, setIndexModalOpen] = useState(false);
  const [indexSnapshot, setIndexSnapshot] = useState<MemoryIndexSnapshot | null>(null);

  const refresh = useCallback(async (seedOverride?: string) => {
    setLoading(true);
    try {
      const targetSeed = seedOverride ?? graphSeedRef.current;
      const [list, nextStats, nextGraph] = await Promise.all([
        memoryApi.list(scope === 'all' ? undefined : scope),
        memoryApi.getStats().catch(() => null),
        memoryApi.getGraph(targetSeed || undefined).catch(() => ({ nodes: [], edges: [], seedId: null })),
      ]);
      setEntries(list);
      if (nextStats) setStats(nextStats);
      setGraph(nextGraph);
      setActiveNoteId((cur) => {
        if (cur && list.some((e) => e.id === cur)) return cur;
        return list.find((e) => e.status === 'pending_review')?.id ?? list[0]?.id ?? '';
      });
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Decoupled lightweight graph-only PPR update when exploring seed nodes
  useEffect(() => {
    let cancelled = false;
    void memoryApi
      .getGraph(graphSeedId || undefined)
      .then((nextGraph) => {
        if (!cancelled) setGraph(nextGraph);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [graphSeedId]);

  const activeNote = useMemo(
    () => entries.find((e) => e.id === activeNoteId) ?? entries[0] ?? null,
    [entries, activeNoteId],
  );

  const pendingCount = useMemo(
    () => entries.filter((e) => e.status === 'pending_review').length,
    [entries],
  );

  const localGraphData = useMemo(() => {
    if (!activeNote) return { nodes: [], edges: [] };
    const neighborIds = new Set<string>([activeNote.id]);
    const localEdges = graph.edges.filter((e) => {
      if (e.sourceId === activeNote.id || e.targetId === activeNote.id) {
        neighborIds.add(e.sourceId);
        neighborIds.add(e.targetId);
        return true;
      }
      return false;
    });
    const localNodes = graph.nodes.filter((n) => neighborIds.has(n.id));
    return { nodes: localNodes, edges: localEdges };
  }, [activeNote, graph]);

  const backlinks = useMemo(() => {
    if (!activeNote) return [];
    const incomingIds = new Set(
      graph.edges.filter((e) => e.targetId === activeNote.id).map((e) => e.sourceId),
    );
    return entries.filter((e) => incomingIds.has(e.id));
  }, [activeNote, graph.edges, entries]);

  const wikilinkLookupMap = useMemo(() => {
    const map = new Map<string, MemoryEntry>();
    for (const e of entries) {
      map.set(e.id.toLowerCase(), e);
      if (e.entityRef) map.set(e.entityRef.toLowerCase(), e);
      if (e.title) map.set(e.title.toLowerCase(), e);
      if (e.vaultPath) {
        const fileName = e.vaultPath.split('/').pop() || '';
        const stem = fileName.replace(/\.md$/i, '').toLowerCase();
        if (stem && !map.has(stem)) map.set(stem, e);
      }
    }
    return map;
  }, [entries]);

  const resolveWikilinkTarget = useCallback(
    (rawTarget: string): MemoryEntry | undefined =>
      wikilinkLookupMap.get(rawTarget.trim().toLowerCase()),
    [wikilinkLookupMap],
  );

  const renderContentWithWikilinks = (content: string) => {
    const parts = content.split(/(\[\[[^\]]+\]\])/g);
    return parts.map((part, idx) => {
      if (part.startsWith('[[') && part.endsWith(']]')) {
        const inner = part.slice(2, -2);
        const [rawTarget, alias] = inner.split('|');
        const target = resolveWikilinkTarget(rawTarget);
        const label = (alias || target?.title || rawTarget).trim();
        return (
          <button
            key={idx}
            type="button"
            onClick={() => {
              if (target) {
                setActiveNoteId(target.id);
                setTab('vault');
              } else {
                setNotice(`未找到链接目标：${rawTarget}，可点击「同步 SSH / DB」重建图谱。`);
              }
            }}
            className="mx-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-xs font-medium hover:underline"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--mo-accent-primary) 10%, transparent)',
              borderColor: 'color-mix(in srgb, var(--mo-accent-primary) 26%, transparent)',
              color: 'var(--mo-accent-primary)',
            }}
          >
            ↗ {label}
          </button>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  const handleSyncVault = async () => {
    setSyncingVault(true);
    try {
      const report = await memoryApi.syncVault(true);
      setNotice(
        `Vault 已同步：SSH ${report.sshEntitiesSynced} 台 · DB ${report.dbEntitiesSynced} 个 · 自动演化 ${report.autoEvolved} · 导入 ${report.importedFiles} · 导出 ${report.exportedFiles} · 双向链接边 ${report.wikilinksSynced}` +
          (report.dlpRedactions > 0 ? ` · DLP 脱敏 ${report.dlpRedactions} 处` : ''),
      );
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Vault sync failed');
    } finally {
      setSyncingVault(false);
    }
  };

  const handleVerifyNote = async (entry: MemoryEntry) => {
    try {
      const updated = await memoryApi.recordFeedback(entry.id, 'verified');
      setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      setNotice(`已验证「${entry.title}」（已验证 ${updated.verifiedCount ?? 1} 次，ACT-R 半衰期已延长）。`);
      const nextGraph = await memoryApi.getGraph(graphSeedId || undefined).catch(() => null);
      if (nextGraph) setGraph(nextGraph);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Feedback failed');
    }
  };

  const handleResolveEvolution = async (entry: MemoryEntry, action: 'approve' | 'reject') => {
    try {
      const res = await memoryApi.resolveEvolution(entry.id, action);
      setNotice(
        action === 'approve'
          ? `已采纳演化并写入 supersedes 边：${res.title}`
          : `已忽略候选：${entry.title}`,
      );
      if (action === 'approve') setActiveNoteId(res.id);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Resolve evolution failed');
    }
  };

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
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (draft.id) {
        await memoryApi.update(draft.id, {
          scope: draft.scope,
          scopeId: draft.scopeId || undefined,
          category: draft.category,
          entityType: draft.entityType,
          entityRef: draft.entityRef,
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
          entityType: draft.entityType,
          entityRef: draft.entityRef,
          title: draft.title,
          content: draft.content,
          tags,
          importance: draft.importance,
          pinned: draft.pinned,
        });
        setActiveNoteId(created.id);
        setNotice(created.budgetWarning || t('memory.noticeSaved'));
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
    await memoryApi.update(entry.id, { pinned: !entry.pinned });
    await refresh();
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

  const handlePromoteToOrg = async (entry: MemoryEntry) => {
    try {
      await memoryApi.promoteToOrg(entry.id, 'org-default');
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
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Promote failed');
    }
  };

  const filteredGlobalNodes = useMemo(
    () =>
      graphFilter === 'all'
        ? graph.nodes
        : graph.nodes.filter((n) => n.entityType === graphFilter),
    [graph.nodes, graphFilter],
  );

  const pprRanking = useMemo(
    () =>
      [...filteredGlobalNodes]
        .sort((a, b) => b.pprScore - a.pprScore || b.actrActivation - a.actrActivation)
        .slice(0, 8),
    [filteredGlobalNodes],
  );

  const displayList: Array<{ entry: MemoryEntry; score?: number; snippet?: string; matchType?: string }> =
    searchResults
      ? searchResults.map((s) => ({ entry: s.entry, score: s.score, snippet: s.snippet, matchType: s.matchType }))
      : entries.map((e) => ({ entry: e }));

  const scopeLabel = (s: string) => {
    const count = s === 'all' ? stats?.totalEntries : stats?.byScope?.[s];
    const base = ['all', 'organization', 'user', 'companion', 'project', 'session'].includes(s)
      ? t(`memory.scope.${s}`)
      : s;
    return typeof count === 'number' && count > 0 ? `${base} (${count})` : base;
  };

  const categoryLabel = (cat: string) =>
    ['general', 'preference', 'project_rule', 'user_profile', 'reference'].includes(cat)
      ? t(`memory.cat.${cat}`)
      : cat.replace('_', ' ');

  const engineLabel =
    stats?.storageSource === 'sqlite'
      ? `SQLite · ${stats.journalMode || 'WAL'} · ${stats.ftsEnabled ? 'FTS5' : 'LIKE'} · PPR`
      : stats?.storageSource === 'cloud'
        ? 'Cloud PostgreSQL'
        : 'Browser Local';

  return (
    <>
      <UiWorkbenchShell<MemoryTab>
        testId="memory-vault-view"
        headerTestId="memory-vault-header"
        chrome={{ onOpenMobileMenu, desktopSidebarCollapsed, onToggleDesktopSidebar }}
        icon={<Brain className="h-3.5 w-3.5" />}
        title={t('memory.pageTitle')}
        notice={notice ? { text: notice, tone: 'success', onDismiss: () => setNotice(null) } : null}
        headerLeft={
          <>
            <span
              className="hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium xl:inline-flex"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {engineLabel}
            </span>
            {stats?.vaultDir && (
              <span
                className="hidden max-w-[190px] truncate rounded-full border px-2 py-0.5 font-mono text-[10.5px] 2xl:inline-flex"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-muted)',
                }}
                title={stats.vaultDir}
              >
                ~/.mateone/vault/
              </span>
            )}
          </>
        }
        headerRight={
          <>
            <button
              type="button"
              data-testid="memory-sync-vault-btn"
              disabled={syncingVault}
              onClick={() => void handleSyncVault()}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium disabled:opacity-50"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
              title="同步本地 Obsidian Vault、SSH 主机与数据库连接档案（DLP 脱敏，零明文凭据）"
            >
              <FolderSync className={`h-3.5 w-3.5 ${syncingVault ? 'animate-spin' : ''}`} style={{ color: 'var(--mo-accent-primary)' }} />
              <span className="hidden sm:inline">同步 SSH / DB</span>
            </button>
            <button
              type="button"
              onClick={() => void handleConsolidate()}
              className="mo-hover hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium md:inline-flex"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{t('memory.consolidate')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('memory.markdownBtn')}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t('memory.markdownBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              aria-label={t('memory.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('memory.addMemory')}</span>
            </button>
          </>
        }
        tabs={[
          {
            id: 'vault',
            label: 'Vault 知识库',
            icon: <BookOpen className="h-3.5 w-3.5" />,
            count: pendingCount > 0 ? pendingCount : undefined,
            countTone: pendingCount > 0 ? 'amber' : undefined,
          },
          {
            id: 'graph',
            label: '全局图谱',
            icon: <Network className="h-3.5 w-3.5" />,
            count: graph.edges.length > 0 ? graph.edges.length : undefined,
          },
          { id: 'retrieve', label: 'AI 检索装箱', icon: <Sparkles className="h-3.5 w-3.5" /> },
          { id: 'list', label: '列表管理', icon: <List className="h-3.5 w-3.5" />, count: entries.length },
        ]}
        activeTab={tab}
        onTabChange={setTab}
        subNavRight={
          stats ? (
            <button
              type="button"
              onClick={() => void handleOpenIndexSnapshot()}
              className="mo-hover hidden shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] sm:inline-flex"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: stats.budgetStatus === 'exceeded' ? 'var(--mo-diff-error-fg)' : 'var(--mo-fg-muted)',
              }}
            >
              MEMORY.md {stats.indexBytes}/{stats.indexSoftLimitBytes}B
            </button>
          ) : null
        }
        aiBar={
          onAttachToChat
            ? {
                open: aiBarOpen,
                onOpenChange: setAiBarOpen,
                toggleLabel: 'AI 问知识',
                toggleTestId: 'memory-ai-toggle',
                barTestId: 'memory-ai-bar',
                placeholder: '结合本地 Vault 提问（如：根据主机与数据库档案排查 502）...',
                presets: [
                  { label: '排查 502', prompt: '请结合本地知识库中 SSH 主机与数据库档案，给我一份 502 排查步骤。' },
                  { label: '提纯当前规范', prompt: '帮我总结当前项目最重要的数据库与代码规范并写入 Vault。' },
                ],
                onSubmit: async (q) => {
                  const packed = await memoryApi.retrieve({ query: q, budgetBytes: 6144, limit: 8 });
                  onAttachToChat(
                    packed.contextMarkdown
                      ? `<mateone_vault_context>\n${packed.contextMarkdown}\n</mateone_vault_context>\n\n${q}`
                      : q,
                  );
                },
              }
            : undefined
        }
        bodyMode={tab === 'vault' ? 'bleed' : 'scroll'}
      >
        {tab === 'vault' && (
          entries.length === 0 && !loading ? (
            <div className="flex h-full items-center justify-center p-6">
              <UiEmptyState
                icon={<Brain className="h-6 w-6" />}
                title="本地知识库 Vault 还是空的"
                description="点击「同步 SSH / DB」自动生成主机与数据库无凭据档案（~/.mateone/vault/），或新建 Markdown 笔记。"
                action={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSyncVault()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <FolderSync className="h-3.5 w-3.5" />
                      <span>一键同步 SSH / DB 档案</span>
                    </button>
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>新建笔记</span>
                    </button>
                  </div>
                }
              />
            </div>
          ) : (
            <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-12">
              {/* Left Rail: Entity Tree */}
              <aside
                className="flex min-h-0 flex-col border-b lg:col-span-3 lg:border-b-0 lg:border-r"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="border-b p-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 opacity-50" />
                    <input
                      value={vaultFilter}
                      onChange={(e) => setVaultFilter(e.target.value)}
                      placeholder="筛选主机、库、Runbook 或标签..."
                      className="h-7.5 w-full rounded-lg border pl-8 pr-2.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    />
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
                  {VAULT_GROUPS.map((g) => {
                    const q = deferredVaultFilter.trim().toLowerCase();
                    const groupItems = entries.filter(
                      (e) =>
                        g.match(e) &&
                        e.status !== 'archived' &&
                        e.status !== 'superseded' &&
                        (!q ||
                          e.title.toLowerCase().includes(q) ||
                          (e.entityRef || '').toLowerCase().includes(q) ||
                          e.tags.join(' ').toLowerCase().includes(q)),
                    );
                    if (groupItems.length === 0) return null;
                    const Icon = g.icon;
                    return (
                      <div key={g.id} className="space-y-1">
                        <div className="flex items-center justify-between px-2 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-muted)' }}>
                          <span className="inline-flex items-center gap-1.5">
                            <Icon className="h-3 w-3" />
                            {g.label}
                          </span>
                          <span className="tabular-nums">{groupItems.length}</span>
                        </div>
                        {groupItems.map((item) => {
                          const selected = activeNote?.id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setActiveNoteId(item.id)}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition"
                              style={{
                                backgroundColor: selected
                                  ? 'color-mix(in srgb, var(--mo-accent-primary) 10%, var(--mo-bg-canvas))'
                                  : 'transparent',
                                borderColor: selected
                                  ? 'color-mix(in srgb, var(--mo-accent-primary) 30%, var(--mo-border-default))'
                                  : 'transparent',
                                color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                              }}
                            >
                              <span className="truncate">{item.title}</span>
                              {item.status === 'pending_review' ? (
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--mo-warning-icon)' }} />
                              ) : item.pinned ? (
                                <Pin className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
                <div className="border-t p-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <SharedBrainSyncBar
                    orgCount={stats?.byScope?.organization ?? 0}
                    onSynced={(msg) => {
                      setNotice(msg);
                      void refresh();
                    }}
                  />
                </div>
              </aside>

              {/* Center Pane: Note Viewer */}
              <main className="flex min-h-0 min-w-0 flex-col overflow-hidden lg:col-span-6">
                {activeNote ? (
                  <>
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
                      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {activeNote.vaultPath || `notes/${activeNote.id}.md`}
                        </span>
                        <span
                          className="shrink-0 rounded-md border px-1.5 py-0.5 text-[10.5px]"
                          style={{
                            backgroundColor: 'var(--mo-diff-badge-add-bg)',
                            borderColor: 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 25%, transparent)',
                            color: 'var(--mo-diff-badge-add-fg)',
                          }}
                        >
                          DLP 零凭据
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setNoteViewMode('rendered')}
                          className="cursor-pointer rounded-md border px-2 py-0.5 text-[11px]"
                          style={{
                            backgroundColor: noteViewMode === 'rendered' ? 'var(--mo-bg-elevated)' : 'transparent',
                            borderColor: noteViewMode === 'rendered' ? 'var(--mo-border-default)' : 'transparent',
                            color: noteViewMode === 'rendered' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          阅读
                        </button>
                        <button
                          type="button"
                          onClick={() => setNoteViewMode('source')}
                          className="cursor-pointer rounded-md border px-2 py-0.5 text-[11px]"
                          style={{
                            backgroundColor: noteViewMode === 'source' ? 'var(--mo-bg-elevated)' : 'transparent',
                            borderColor: noteViewMode === 'source' ? 'var(--mo-border-default)' : 'transparent',
                            color: noteViewMode === 'source' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          源码
                        </button>
                      </div>
                    </div>

                    {activeNote.status === 'pending_review' && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--mo-warning-bg)',
                          borderColor: 'var(--mo-warning-border)',
                          color: 'var(--mo-warning-fg)',
                        }}
                      >
                        <span>高风险冲突演化候选，确认后将执行 supersedes 并保留旧版本边。</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleResolveEvolution(activeNote, 'approve')}
                            className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium"
                            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                          >
                            采纳并演化
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResolveEvolution(activeNote, 'reject')}
                            className="cursor-pointer rounded-md border px-2.5 py-1 text-xs"
                            style={{ borderColor: 'var(--mo-warning-border)', color: 'var(--mo-warning-fg)' }}
                          >
                            忽略
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                      <div className="space-y-2">
                        <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--mo-fg-primary)' }}>
                          {activeNote.title}
                        </h2>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded border px-1.5 py-0.5 font-mono" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}>
                            {activeNote.entityType || 'note'}
                          </span>
                          {activeNote.entityRef && (
                            <span className="rounded border px-1.5 py-0.5 font-mono" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}>
                              {activeNote.entityRef}
                            </span>
                          )}
                          <span className="rounded border px-1.5 py-0.5 tabular-nums" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                            置信度 {Math.round((activeNote.confidence ?? 0.8) * 100)}%
                          </span>
                          <span className="rounded border px-1.5 py-0.5 tabular-nums" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                            已验证 {activeNote.verifiedCount ?? 0} 次
                          </span>
                          <span className="rounded border px-1.5 py-0.5 tabular-nums" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                            效用 {computeBetaUtilityDisplay(activeNote)}
                          </span>
                          <span className="rounded border px-1.5 py-0.5 tabular-nums" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                            半衰期 {Math.round(activeNote.halfLifeDays ?? 30)}d
                          </span>
                        </div>
                      </div>

                      {noteViewMode === 'source' ? (
                        <pre
                          className="overflow-x-auto whitespace-pre-wrap rounded-xl border p-4 font-mono text-xs leading-relaxed"
                          style={{
                            backgroundColor: 'var(--mo-bg-surface)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {buildVaultMarkdownPreview(activeNote)}
                        </pre>
                      ) : (
                        <div className="space-y-3">
                          {activeNote.summary && (
                            <p
                              className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                              style={{
                                backgroundColor: 'var(--mo-bg-surface)',
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              {activeNote.summary}
                            </p>
                          )}
                          <div className="whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: 'var(--mo-fg-primary)' }}>
                            {renderContentWithWikilinks(activeNote.content)}
                          </div>
                          {activeNote.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-2">
                              {activeNote.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full border px-2 py-0.5 text-[11px]"
                                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5"
                      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleVerifyNote(activeNote)}
                          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-xs font-medium"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-diff-badge-add-fg)' }} />
                          <span>标记已验证 +1</span>
                        </button>
                        {onAttachToChat && (
                          <button
                            type="button"
                            onClick={() =>
                              onAttachToChat(
                                `<mateone_vault_note id="${activeNote.id}" title="${activeNote.title}">\n${activeNote.content}\n</mateone_vault_note>\n\n`,
                              )
                            }
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium"
                            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>注入会话</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(activeNote)}
                          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: activeNote.pinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                          }}
                          title={t('memory.togglePin')}
                          aria-label={t('memory.togglePin')}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(activeNote)}
                          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          title={t('memory.edit')}
                          aria-label={t('memory.edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {activeNote.scope !== 'organization' && (
                          <button
                            type="button"
                            onClick={() => void handlePromoteToOrg(activeNote)}
                            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                            title={t('memory.promoteToOrg')}
                            aria-label={t('memory.promoteToOrg')}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeNote.id)}
                          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border hover:text-red-600 dark:hover:text-red-400"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                          title={t('memory.delete')}
                          aria-label={t('memory.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                ) : null}
              </main>

              {/* Right Pane: Local 1-hop Graph + Backlinks */}
              <aside
                className="flex min-h-0 flex-col space-y-3 overflow-y-auto border-t p-3 lg:col-span-3 lg:border-l lg:border-t-0"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">局部 1-hop 关系图</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeNote) setGraphSeedId(activeNote.id);
                        setTab('graph');
                      }}
                      className="cursor-pointer text-[11px] hover:underline"
                      style={{ color: 'var(--mo-accent-primary)' }}
                    >
                      展开全局 →
                    </button>
                  </div>
                  <MemoryGraphCanvas
                    nodes={localGraphData.nodes}
                    edges={localGraphData.edges}
                    activeId={activeNote?.id}
                    seedId={activeNote?.id}
                    compact
                    height={200}
                    onSelectNode={(id) => setActiveNoteId(id)}
                  />
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold">反向链接（{backlinks.length}）</h3>
                  {backlinks.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      暂无其他笔记引用此档案，可在正文中使用 [[实体别名]] 自动建立图谱边。
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {backlinks.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setActiveNoteId(b.id)}
                          className="mo-hover w-full cursor-pointer truncate rounded-lg border px-2.5 py-1.5 text-left text-xs"
                          style={{
                            backgroundColor: 'var(--mo-bg-canvas)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          ↗ {b.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {confirmDeleteId && (
                  <div
                    className="space-y-2 rounded-xl border p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--mo-diff-error-bg)',
                      borderColor: 'var(--mo-diff-error-border)',
                      color: 'var(--mo-diff-error-fg)',
                    }}
                  >
                    <div>确认删除此笔记及其 Vault Markdown 文件？</div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDelete(confirmDeleteId)}
                        className="cursor-pointer rounded-md border px-2.5 py-1 font-medium"
                        style={{ borderColor: 'var(--mo-diff-error-border)' }}
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="cursor-pointer rounded-md border px-2.5 py-1"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )
        )}

        {tab === 'graph' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  { id: 'all', label: '全部' },
                  { id: 'ssh_host', label: 'SSH 主机' },
                  { id: 'database', label: '数据库' },
                  { id: 'repo_module', label: '代码架构' },
                  { id: 'runbook', label: 'Runbook' },
                  { id: 'incident', label: '故障复盘' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setGraphFilter(f.id)}
                    className="cursor-pointer rounded-full border px-3 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: graphFilter === f.id ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      borderColor: graphFilter === f.id ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: graphFilter === f.id ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {graphSeedId && (
                <button
                  type="button"
                  onClick={() => setGraphSeedId('')}
                  className="mo-hover cursor-pointer rounded-full border px-2.5 py-1 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  清除 PPR 种子
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <MemoryGraphCanvas
                  nodes={filteredGlobalNodes}
                  edges={graph.edges}
                  seedId={graphSeedId || null}
                  height={460}
                  onSelectNode={(id) => setGraphSeedId(id)}
                  onOpenNode={(id) => {
                    setActiveNoteId(id);
                    setTab('vault');
                  }}
                />
              </div>
              <div
                className="space-y-2 rounded-2xl border p-3.5 lg:col-span-4"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <h3 className="text-xs font-semibold">PPR 扩散激活排行</h3>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  单击节点触发 Personalized PageRank 随机游走，双击直接打开对应 Vault 笔记。
                </p>
                <div className="space-y-1.5">
                  {pprRanking.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setActiveNoteId(n.id);
                        setTab('vault');
                      }}
                      className="mo-hover w-full cursor-pointer space-y-1 rounded-lg border px-2.5 py-2 text-left text-xs"
                      style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{n.title}</span>
                        <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                          {graphSeedId ? `PPR ${n.pprScore.toFixed(2)}` : `ACT ${n.actrActivation.toFixed(2)}`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.round((graphSeedId ? n.pprScore : n.actrActivation) * 100)}%`,
                            backgroundColor: 'var(--mo-accent-primary)',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'retrieve' && (
          <MemoryRetrievePanel
            entries={entries}
            onOpenNote={(id) => {
              setActiveNoteId(id);
              setTab('vault');
            }}
            onAttachContext={onAttachToChat}
          />
        )}

        {tab === 'list' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <UiSegmentedControl
                options={SCOPES.map((s) => ({ id: s, label: scopeLabel(s) }))}
                value={scope}
                onChange={(next) => {
                  setScope(next as (typeof SCOPES)[number]);
                  setSearchResults(null);
                }}
              />
              <div className="flex min-w-[240px] flex-1 items-center gap-2 sm:max-w-sm">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 opacity-45" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSearch();
                    }}
                    placeholder={t('memory.searchPlaceholder')}
                    className="h-8 w-full rounded-full border pl-8 pr-8 text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchResults(null);
                      }}
                      className="absolute right-2.5 top-2 cursor-pointer opacity-50 hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  className="mo-hover h-8 cursor-pointer rounded-full border px-3 text-xs font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {t('memory.searchBtn')}
                </button>
              </div>
            </div>

            {displayList.length === 0 ? (
              <UiEmptyState
                icon={<Brain className="h-6 w-6" />}
                title={t('memory.emptyTitle')}
                description={t('memory.emptyDesc')}
              />
            ) : (
              <div className="space-y-2.5">
                {displayList.map(({ entry, score, snippet }) => (
                  <article
                    key={entry.id}
                    className="space-y-2 rounded-2xl border p-4"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNoteId(entry.id);
                          setTab('vault');
                        }}
                        className="cursor-pointer text-left text-sm font-semibold hover:underline"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {entry.title}
                      </button>
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        <span>{categoryLabel(entry.category)}</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatDay(entry.updatedAt)}</span>
                        {score != null && (
                          <span className="rounded bg-blue-500/10 px-1.5 py-0.5 font-mono" style={{ color: 'var(--mo-accent-primary)' }}>
                            {score.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {snippet ? renderHighlightedSnippet(snippet) : entry.summary || entry.content}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </UiWorkbenchShell>

      <MemoryEditorModal
        open={editorOpen}
        editingEntry={editingEntry}
        conflictEntry={conflictEntry}
        saving={saving}
        onClose={() => {
          setEditorOpen(false);
          setConflictEntry(null);
        }}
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
    </>
  );
}
