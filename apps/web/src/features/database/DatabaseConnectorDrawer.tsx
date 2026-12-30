import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  History,
  Loader2,
  Lock,
  Menu,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { DesktopWindowControls } from '../../components/DesktopWindowControls';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';
import { sshTransport } from '../ssh/sshTransport';
import type { SshHostAsset } from '../ssh/sshTypes';
import {
  deleteDbConnection,
  describeDbTable,
  discoverDatabases,
  explainDbSql,
  exportDbAudit,
  inspectDatabase,
  listDbAudit,
  listDbConnections,
  listDbProposals,
  listDbSchemas,
  listDbTables,
  parseDbDsn,
  runDbReadonlyQuery,
  saveDbConnection,
  testDbConnection,
  testDbDraftConnection,
  verifyDbAuditChain,
  type AuditChainVerification,
  type DbAuditEntry,
  type DbConnectionAsset,
  type DbEnvironment,
  type DbInspectionReport,
  type DbSqlProposal,
  type DbSslMode,
  type DiscoveredDataSource,
  type QueryResult,
  type TableDetail,
  type TableSummary,
  type UpsertDbConnectionPayload,
} from './dbApi';
import { DbApprovalCard } from './DbApprovalCard';
import { DbErDiagramPanel } from './DbErDiagramPanel';
import {
  buildBrowseTableQuery,
  buildCountTableQuery,
  buildStructureTableQuery,
  formatBytes,
  formatRowCount,
  refineSqlDraft,
  type SqlRefineAction,
} from './dbFormatters';
import { DbInspectionReportPanel } from './DbInspectionReportPanel';
import { DbQueryResultCard } from './DbQueryResultCard';
import { DbSqlCodeEditor } from './DbSqlCodeEditor';
import { DbTableDataBrowser } from './DbTableDataBrowser';
import { DbTableStructurePanel } from './DbTableStructurePanel';
import {
  DB_ENGINE_META,
  DbEngineIcon,
  PLANNED_ENGINES,
  WIRE_SUPPORTED_ENGINES,
  type DbEngineId,
} from './icons/dbIcons';

type DrawerTab = 'connections' | 'console' | 'inspect' | 'audit';

interface SqlEditorTab {
  id: string;
  title: string;
  sql: string;
}

interface SqlHistoryItem {
  id: string;
  sql: string;
  tsMs: number;
  favorite?: boolean;
}

const SQL_TABS_STORAGE_KEY = 'mateone.db.sqlTabs.v1';
const SQL_HISTORY_STORAGE_KEY = 'mateone.db.sqlHistory.v1';
const INSPECT_HISTORY_STORAGE_KEY = 'mateone.db.inspectHistory.v1';

interface InspectScoreEntry {
  score: number;
  tsMs: number;
}

function readInspectHistory(): Record<string, InspectScoreEntry[]> {
  try {
    const raw = window.localStorage.getItem(INSPECT_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, InspectScoreEntry[]>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function readStoredSqlTabs(): SqlEditorTab[] {
  try {
    const raw = window.localStorage.getItem(SQL_TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SqlEditorTab[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return [{ id: 'tab-1', title: '查询 1', sql: 'SELECT 1 AS ok' }];
}

function readStoredSqlHistory(): SqlHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(SQL_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SqlHistoryItem[];
      if (Array.isArray(parsed)) return parsed.slice(0, 30);
    }
  } catch {
    // ignore
  }
  return [];
}

export function DatabaseConnectorDrawer({
  open,
  mode = 'drawer',
  initialTab = 'connections',
  initialConnectionId,
  initialSql,
  workspaceRoot,
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onClose,
  onAttachToChat,
}: {
  open: boolean;
  mode?: 'drawer' | 'page';
  initialTab?: DrawerTab;
  initialConnectionId?: string;
  initialSql?: string;
  workspaceRoot?: string;
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onClose: () => void;
  onAttachToChat?: (prompt: string) => void;
}) {
  const isPage = mode === 'page';
  const chrome = useDesktopChrome();
  const [tab, setTab] = useState<DrawerTab>(initialTab);
  const [connections, setConnections] = useState<DbConnectionAsset[]>([]);
  const [sshHosts, setSshHosts] = useState<SshHostAsset[]>([]);
  const [discovered, setDiscovered] = useState<DiscoveredDataSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [dsnInput, setDsnInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testingIds, setTestingIds] = useState<Set<string>>(() => new Set());
  const [showAllTables, setShowAllTables] = useState(false);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [showAdvancedForm, setShowAdvancedForm] = useState(false);
  const [showPlannedEngines, setShowPlannedEngines] = useState(false);
  const [connSearch, setConnSearch] = useState('');
  const [connEnvFilter, setConnEnvFilter] = useState<'all' | DbEnvironment>('all');
  const [tagsDraft, setTagsDraft] = useState('');
  const defaultForm: UpsertDbConnectionPayload = {
    name: '',
    engine: 'postgresql',
    environment: 'dev',
    readOnlyLock: true,
    host: '127.0.0.1',
    port: 5432,
    database: '',
    username: '',
    password: '',
    filePath: '',
    sslMode: 'disable',
    sshHostId: '',
    tags: [],
    maskSensitiveColumns: true,
    maxRows: 200,
    timeoutSecs: 15,
    notes: '',
  };
  const [form, setForm] = useState<UpsertDbConnectionPayload>(defaultForm);
  const [formTesting, setFormTesting] = useState(false);
  const [formTestResult, setFormTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);
  const patchForm = useCallback(
    (updater: (prev: UpsertDbConnectionPayload) => UpsertDbConnectionPayload) => {
      setFormTestResult(null);
      setForm(updater);
    },
    [],
  );

  // Console & inspection quick states
  const [activeId, setActiveId] = useState<string>(initialConnectionId ?? '');
  const activeIdRef = useRef<string>(activeId);
  activeIdRef.current = activeId;
  const queryAbortRef = useRef<AbortController | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const discoverAbortRef = useRef<AbortController | null>(null);

  const [tables, setTables] = useState<TableSummary[]>([]);
  const [schemas, setSchemas] = useState<string[]>([]);
  const [selectedSchema, setSelectedSchema] = useState<string>('');
  const [tableSearch, setTableSearch] = useState('');
  const deferredTableSearch = useDeferredValue(tableSearch);
  const [tableDetail, setTableDetail] = useState<TableDetail | null>(null);
  const [tableDetailLoading, setTableDetailLoading] = useState(false);
  const [selectedTable, setSelectedTable] = useState<TableSummary | null>(null);
  const [tableDetailsMap, setTableDetailsMap] = useState<Record<string, TableDetail>>({});
  const [expandedTables, setExpandedTables] = useState<Set<string>>(() => new Set());
  const [explorerOpen, setExplorerOpen] = useState<boolean>(isPage);
  const [consoleView, setConsoleView] = useState<'browse' | 'structure' | 'sql' | 'er'>('sql');
  const [sqlTabs, setSqlTabs] = useState<SqlEditorTab[]>(() => readStoredSqlTabs());
  const [activeSqlTabId, setActiveSqlTabId] = useState<string>(() => readStoredSqlTabs()[0]?.id ?? 'tab-1');
  const [sqlHistory, setSqlHistory] = useState<SqlHistoryItem[]>(() => readStoredSqlHistory());
  const [showHistory, setShowHistory] = useState(false);

  const sqlText = useMemo(
    () => sqlTabs.find((t) => t.id === activeSqlTabId)?.sql ?? sqlTabs[0]?.sql ?? '',
    [sqlTabs, activeSqlTabId],
  );
  const setSqlText = useCallback(
    (nextSql: string) => {
      setSqlTabs((prev) =>
        prev.map((t) => (t.id === activeSqlTabId ? { ...t, sql: nextSql } : t)),
      );
    },
    [activeSqlTabId],
  );
  const appendSqlToken = useCallback(
    (token: string) => {
      setSqlTabs((prev) =>
        prev.map((t) =>
          t.id === activeSqlTabId
            ? { ...t, sql: `${t.sql}${t.sql && !t.sql.endsWith(' ') ? ' ' : ''}${token}` }
            : t,
        ),
      );
    },
    [activeSqlTabId],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(SQL_TABS_STORAGE_KEY, JSON.stringify(sqlTabs.slice(0, 12)));
    } catch {
      // ignore
    }
  }, [sqlTabs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SQL_HISTORY_STORAGE_KEY, JSON.stringify(sqlHistory.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [sqlHistory]);

  const recordSqlHistory = useCallback((sql: string) => {
    const trimmed = sql.trim();
    if (!trimmed) return;
    setSqlHistory((prev) => {
      const existing = prev.find((h) => h.sql === trimmed);
      const item: SqlHistoryItem = {
        id: existing?.id ?? `sq-${Date.now()}`,
        sql: trimmed,
        tsMs: Date.now(),
        favorite: existing?.favorite ?? false,
      };
      const rest = prev.filter((h) => h.sql !== trimmed);
      return [item, ...rest].slice(0, 30);
    });
  }, []);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [explainText, setExplainText] = useState<string | null>(null);
  const [queryBusy, setQueryBusy] = useState(false);
  const [report, setReport] = useState<DbInspectionReport | null>(null);
  const [inspectHistory, setInspectHistory] = useState<Record<string, InspectScoreEntry[]>>(
    () => readInspectHistory(),
  );
  const [nlQuestion, setNlQuestion] = useState('');
  const [sqlContextBadge, setSqlContextBadge] = useState<{
    tableName: string;
    kind: 'data' | 'structure' | 'count' | 'custom';
  } | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [auditEntries, setAuditEntries] = useState<DbAuditEntry[]>([]);
  const [auditBusy, setAuditBusy] = useState(false);
  const [proposals, setProposals] = useState<DbSqlProposal[]>([]);
  const [chainStatus, setChainStatus] = useState<AuditChainVerification | null>(null);
  const [chainBusy, setChainBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [auditActorFilter, setAuditActorFilter] = useState<string>('all');
  const [auditDecisionFilter, setAuditDecisionFilter] = useState<string>('all');

  const pendingProposals = useMemo(
    () => proposals.filter((p) => p.status === 'pending'),
    [proposals],
  );

  const abortAllInFlight = useCallback(() => {
    queryAbortRef.current?.abort();
    queryAbortRef.current = null;
    inspectAbortRef.current?.abort();
    inspectAbortRef.current = null;
    discoverAbortRef.current?.abort();
    discoverAbortRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) abortAllInFlight();
    return () => abortAllInFlight();
  }, [open, abortAllInFlight]);

  const isAbortErr = (e: unknown): boolean =>
    e instanceof DOMException
      ? e.name === 'AbortError'
      : e instanceof Error && (e.name === 'AbortError' || e.message.toLowerCase().includes('aborted'));

  const filteredTables = useMemo(() => {
    const q = deferredTableSearch.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter((tb) => tb.name.toLowerCase().includes(q));
  }, [tables, deferredTableSearch]);

  const visibleTables = showAllTables ? filteredTables : filteredTables.slice(0, 60);

  const filteredConnections = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    return connections.filter((c) => {
      if (connEnvFilter !== 'all' && c.environment !== connEnvFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.database.toLowerCase().includes(q) ||
        c.engine.toLowerCase().includes(q) ||
        c.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [connections, connSearch, connEnvFilter]);

  const reload = useCallback(async (opts?: { preserveError?: boolean }) => {
    setLoading(true);
    if (!opts?.preserveError) {
      setError(null);
    }
    try {
      const [conns, hosts, props] = await Promise.all([
        listDbConnections(),
        sshTransport.listHosts().catch(() => [] as SshHostAsset[]),
        listDbProposals().catch(() => [] as DbSqlProposal[]),
      ]);
      setConnections(conns);
      setSshHosts(hosts);
      setProposals(props);
      if (!activeIdRef.current && conns.length > 0) {
        setActiveId(initialConnectionId || conns[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [initialConnectionId]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    if (initialConnectionId) setActiveId(initialConnectionId);
    if (initialSql && initialSql.trim()) {
      const sqlToLoad = initialSql.trim();
      setConsoleView('sql');
      setSqlTabs((prev) => {
        const existing = prev.find((t) => t.sql.trim() === sqlToLoad);
        if (existing) {
          setActiveSqlTabId(existing.id);
          return prev;
        }
        const nextId = `tab-${Date.now()}`;
        setActiveSqlTabId(nextId);
        return [...prev, { id: nextId, title: `查询 ${prev.length + 1}`, sql: sqlToLoad }].slice(-12);
      });
    }
    void reload();
  }, [open, initialTab, initialConnectionId, initialSql, reload]);

  useEffect(() => {
    if (!open || isPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isPage, onClose]);

  const handleParseDsn = async () => {
    if (!dsnInput.trim()) return;
    setError(null);
    try {
      const parsed = await parseDbDsn(dsnInput);
      setForm({
        name: parsed.database
          ? `${DB_ENGINE_META[parsed.engine]?.label ?? parsed.engine}-${parsed.database}`
          : `${DB_ENGINE_META[parsed.engine]?.label ?? parsed.engine}-${parsed.port || 'local'}`,
        engine: parsed.engine,
        environment: 'dev',
        readOnlyLock: true,
        host: parsed.host,
        port: parsed.port,
        database: parsed.database,
        username: parsed.username,
        password: parsed.password ?? '',
        filePath: parsed.filePath ?? '',
        sslMode: parsed.sslMode,
        sshHostId: '',
        maskSensitiveColumns: true,
        source: `dsn:${parsed.detectedBy}`,
      });
      setFormTestResult(null);
      setShowForm(true);
      setNotice(`已自动识别为 ${DB_ENGINE_META[parsed.engine]?.label ?? parsed.engine}（${parsed.detectedBy}）`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDiscover = async () => {
    discoverAbortRef.current?.abort();
    const ctrl = new AbortController();
    discoverAbortRef.current = ctrl;
    setDiscovering(true);
    setError(null);
    try {
      const res = await discoverDatabases(workspaceRoot, true, ctrl.signal);
      setDiscovered(res.discovered);
      setNotice(`已探测到 ${res.count} 个候选数据源（密码已自动脱敏）`);
    } catch (e) {
      if (!isAbortErr(e)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (discoverAbortRef.current === ctrl) discoverAbortRef.current = null;
      setDiscovering(false);
    }
  };

  const handleImportCandidate = (item: DiscoveredDataSource) => {
    setForm({
      name: item.name,
      engine: item.engine,
      environment: 'dev',
      readOnlyLock: true,
      host: item.host,
      port: item.port,
      database: item.database,
      username: item.username,
      password: '',
      filePath: item.filePath ?? '',
      sslMode: item.sslMode,
      sshHostId: '',
      maskSensitiveColumns: true,
      source: item.source,
    });
    setFormTestResult(null);
    setShowForm(true);
  };

  const handleEditConnection = (c: DbConnectionAsset) => {
    setForm({
      id: c.id,
      name: c.name,
      engine: c.engine,
      environment: c.environment,
      readOnlyLock: c.readOnlyLock,
      host: c.host,
      port: c.port,
      database: c.database,
      username: c.username,
      password: '',
      filePath: c.filePath ?? '',
      sslMode: c.sslMode,
      sshHostId: c.sshHostId ?? '',
      tags: c.tags ?? [],
      maskSensitiveColumns: c.maskSensitiveColumns,
      maxRows: c.maxRows ?? 200,
      timeoutSecs: c.timeoutSecs ?? 15,
      source: c.source,
      notes: c.notes,
    });
    setTagsDraft((c.tags ?? []).join(', '));
    setShowAdvancedForm(Boolean(c.tags?.length || c.notes || c.maxRows !== 200 || c.timeoutSecs !== 15));
    setActiveId(c.id);
    setFormTestResult(null);
    setShowForm(true);
    setError(null);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  };

  const handleTestDraft = async () => {
    const isFile = DB_ENGINE_META[form.engine]?.fileBased;
    if (isFile && !form.filePath?.trim()) {
      setFormTestResult({ ok: false, message: '连接失败：请先填写数据库文件路径' });
      return;
    }
    if (!isFile && !form.host?.trim()) {
      setFormTestResult({ ok: false, message: '连接失败：请先填写主机地址 Host' });
      return;
    }
    setFormTesting(true);
    setFormTestResult(null);
    try {
      const res = await testDbDraftConnection(form);
      const variantLabel = res.detectedVariant ?? DB_ENGINE_META[form.engine]?.label ?? form.engine;
      const versionLabel = res.detectedVersion ? ` ${res.detectedVersion}` : '';
      setFormTestResult({
        ok: true,
        message: `连接成功（${res.latencyMs} ms · ${variantLabel}${versionLabel}）`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setFormTestResult({ ok: false, message: `连接失败：${msg}` });
    } finally {
      setFormTesting(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    try {
      const isEditing = Boolean(form.id);
      const parsedTags = tagsDraft
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: UpsertDbConnectionPayload = {
        ...form,
        tags: parsedTags,
      };
      const saved = await saveDbConnection(payload);
      setShowForm(false);
      setShowAdvancedForm(false);
      setFormTestResult(null);
      setForm(defaultForm);
      setTagsDraft('');
      setActiveId(saved.id);
      setNotice(isEditing ? `已更新连接：${saved.name}` : `已保存连接：${saved.name}`);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleTest = async (id: string) => {
    setTestingIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setError(null);
    setNotice(null);
    try {
      const updated = await testDbConnection(id);
      setConnections((prev) => prev.map((c) => (c.id === id ? updated : c)));
      const variant = updated.detectedVariant ?? updated.engine;
      const version = updated.detectedVersion ? ` ${updated.detectedVersion}` : '';
      setNotice(`连接成功：${updated.name}（${updated.lastLatencyMs ?? 0} ms · ${variant}${version}）`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(`连接测试失败：${msg}`);
      await reload({ preserveError: true });
    } finally {
      setTestingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteDbConnection(id);
      setConnections((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) setActiveId('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleLoadTables = useCallback(async (overrideSchema?: string) => {
    if (!activeId) return;
    setError(null);
    try {
      const targetSchema = overrideSchema !== undefined ? overrideSchema : selectedSchema;
      const list = await listDbTables(activeId, targetSchema || undefined, tableSearch || undefined);
      setTables(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [activeId, selectedSchema, tableSearch]);

  // Auto-load schemas & tables when opening SQL console or switching datasource
  useEffect(() => {
    if (!open || tab !== 'console' || !activeId) return;
    let cancelled = false;
    setTableDetail(null);
    setTableDetailsMap({});
    setExpandedTables(new Set());
    setSqlContextBadge(null);
    void listDbSchemas(activeId)
      .then((res) => {
        if (cancelled) return;
        const sc = res.schemas ?? [];
        setSchemas(sc);
        const def = res.defaultSchema || sc[0] || '';
        setSelectedSchema(def);
        return listDbTables(activeId, def || undefined).then((list) => {
          if (!cancelled) setTables(list);
        });
      })
      .catch(() => {
        if (cancelled) return;
        setSchemas([]);
        void listDbTables(activeId)
          .then((list) => {
            if (!cancelled) setTables(list);
          })
          .catch(() => undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, activeId]);

  const handleRunSql = async (overrideSql?: string) => {
    const targetSql = (overrideSql ?? sqlText).trim();
    if (!activeId || !targetSql) return;
    queryAbortRef.current?.abort();
    const ctrl = new AbortController();
    queryAbortRef.current = ctrl;
    setQueryBusy(true);
    setError(null);
    setExplainText(null);
    try {
      const res = await runDbReadonlyQuery(activeId, targetSql, undefined, ctrl.signal);
      setQueryResult(res);
      recordSqlHistory(targetSql);
    } catch (e) {
      if (!isAbortErr(e)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (queryAbortRef.current === ctrl) {
        queryAbortRef.current = null;
        setQueryBusy(false);
      }
    }
  };

  const handleExplain = async (overrideSql?: string) => {
    const targetSql = (overrideSql ?? sqlText).trim();
    if (!activeId || !targetSql) return;
    queryAbortRef.current?.abort();
    const ctrl = new AbortController();
    queryAbortRef.current = ctrl;
    setQueryBusy(true);
    setError(null);
    try {
      const res = await explainDbSql(activeId, targetSql, ctrl.signal);
      setExplainText(res.planText || '无执行计划文本返回');
    } catch (e) {
      if (!isAbortErr(e)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (queryAbortRef.current === ctrl) {
        queryAbortRef.current = null;
        setQueryBusy(false);
      }
    }
  };

  const ensureTableDetail = useCallback(
    async (tb: TableSummary) => {
      const key = `${tb.schema}.${tb.name}`;
      setSelectedTable(tb);
      if (!activeId) return;
      if (tableDetailsMap[key]) {
        setTableDetail(tableDetailsMap[key]);
        return;
      }
      setTableDetailLoading(true);
      try {
        const detail = await describeDbTable(activeId, tb.name, tb.schema);
        setTableDetail(detail);
        setTableDetailsMap((prev) => ({ ...prev, [key]: detail }));
      } catch {
        setTableDetail(null);
      } finally {
        setTableDetailLoading(false);
      }
    },
    [activeId, tableDetailsMap],
  );

  const handleToggleTableExpand = async (tb: TableSummary) => {
    const key = `${tb.schema}.${tb.name}`;
    setExpandedTables((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    await ensureTableDetail(tb);
  };

  const runTableSqlInConsole = useCallback(
    (tb: TableSummary, kind: 'data' | 'structure' | 'count', engine: DbEngineId) => {
      const sql =
        kind === 'data'
          ? buildBrowseTableQuery(engine, tb.schema, tb.name, { limit: 50, offset: 0 })
          : kind === 'structure'
            ? buildStructureTableQuery(engine, tb.schema, tb.name)
            : buildCountTableQuery(engine, tb.schema, tb.name);
      const tableName = tb.schema && engine !== 'sqlite' ? `${tb.schema}.${tb.name}` : tb.name;
      setConsoleView('sql');
      setSqlText(sql);
      setSqlContextBadge({ tableName, kind });
      void ensureTableDetail(tb);
      void handleRunSql(sql);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ensureTableDetail, setSqlText, activeId, recordSqlHistory],
  );

  const handleApplySqlRefine = (
    action: SqlRefineAction,
    engine: DbEngineId,
    autoRun = false,
  ) => {
    const nextSql = refineSqlDraft(sqlText, action, {
      engine,
      schema: selectedTable?.schema,
      table: selectedTable?.name,
      columns: tableDetail?.columns,
    });
    setSqlText(nextSql);
    if (selectedTable) {
      const tableName =
        selectedTable.schema && engine !== 'sqlite'
          ? `${selectedTable.schema}.${selectedTable.name}`
          : selectedTable.name;
      setSqlContextBadge((prev) => ({
        tableName,
        kind: prev?.tableName === tableName ? prev.kind : 'custom',
      }));
    }
    if (autoRun) {
      void handleRunSql(nextSql);
    }
  };

  const handleLoadAudit = useCallback(async () => {
    setAuditBusy(true);
    setError(null);
    try {
      const [rows, props] = await Promise.all([
        listDbAudit(activeId || undefined, 150, {
          actor: auditActorFilter,
          decision: auditDecisionFilter,
        }),
        listDbProposals().catch(() => [] as DbSqlProposal[]),
      ]);
      setAuditEntries(rows);
      setProposals(props);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAuditBusy(false);
    }
  }, [activeId, auditActorFilter, auditDecisionFilter]);

  const handleVerifyChain = async () => {
    setChainBusy(true);
    setError(null);
    try {
      const res = await verifyDbAuditChain();
      setChainStatus(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChainBusy(false);
    }
  };

  const handleExportAudit = async (format: 'csv' | 'ndjson') => {
    setExportBusy(true);
    setError(null);
    try {
      const content = await exportDbAudit(format, activeId || undefined, 1000);
      const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/x-ndjson;charset=utf-8';
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mateone-db-audit-${Date.now()}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`已导出 ${format.toUpperCase()} 审计账本`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExportBusy(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'audit') {
      void handleLoadAudit();
    }
  }, [open, tab, handleLoadAudit]);

  const handleInspect = async () => {
    if (!activeId) return;
    inspectAbortRef.current?.abort();
    const ctrl = new AbortController();
    inspectAbortRef.current = ctrl;
    setInspectBusy(true);
    setError(null);
    try {
      const rep = await inspectDatabase(activeId, ctrl.signal);
      setReport(rep);
      setInspectHistory((prev) => {
        const list = prev[activeId] ?? [];
        const nextList = [{ score: rep.healthScore, tsMs: Date.now() }, ...list].slice(0, 5);
        const next = { ...prev, [activeId]: nextList };
        try {
          window.localStorage.setItem(INSPECT_HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } catch (e) {
      if (!isAbortErr(e)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (inspectAbortRef.current === ctrl) {
        inspectAbortRef.current = null;
        setInspectBusy(false);
      }
    }
  };

  if (!open) return null;

  const activeConn = connections.find((c) => c.id === activeId);
  const activeEngine: DbEngineId = activeConn?.engine ?? 'postgresql';

  const panel = (
    <div
      data-testid={isPage ? 'database-workbench-view' : 'db-connector-drawer'}
      className={
        isPage
          ? 'flex h-full min-h-0 w-full flex-col overflow-hidden'
          : 'flex h-full w-full max-w-2xl flex-col border-l shadow-2xl'
      }
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
        boxShadow: isPage ? undefined : 'var(--mo-popover-shadow)',
      }}
    >
        {/* Header */}
        {isPage ? (
          <header
            data-tauri-drag-region={chrome.dragRegion}
            data-testid="database-workbench-header"
            className={`flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-4 ${getMainHeaderLeftPaddingClass(chrome.isMacOverlay, Boolean(desktopSidebarCollapsed))}`}
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              {onOpenMobileMenu && (
                <button
                  type="button"
                  onClick={onOpenMobileMenu}
                  className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:hidden"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                  aria-label="打开导航"
                >
                  <Menu className="h-4 w-4" />
                </button>
              )}
              {desktopSidebarCollapsed && onToggleDesktopSidebar && (
                <button
                  type="button"
                  onClick={onToggleDesktopSidebar}
                  className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title="展开侧边栏"
                >
                  <PanelLeft className="h-4 w-4" />
                </button>
              )}
              <Database className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-primary)' }} />
              <span className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                数据库
              </span>
              <span
                className="mx-1 hidden h-4 w-px shrink-0 sm:inline-block"
                style={{ backgroundColor: 'var(--mo-border-default)' }}
              />
              <div data-tauri-drag-region="false" className="flex min-w-0 items-center gap-1.5">
                {activeConn && <DbEngineIcon engine={activeConn.engine} size={16} />}
                <select
                  value={activeId}
                  onChange={(e) => setActiveId(e.target.value)}
                  className="h-7 max-w-[240px] cursor-pointer rounded-md border px-2 text-xs font-medium outline-none"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <option value="">选择数据源...</option>
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({DB_ENGINE_META[c.engine]?.label ?? c.engine})
                    </option>
                  ))}
                </select>
                {activeConn && (
                  <span
                    className={`hidden shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase sm:inline-flex ${
                      activeConn.environment === 'prod'
                        ? 'bg-red-500/12 text-red-600 dark:text-red-300'
                        : activeConn.environment === 'staging'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {activeConn.environment}
                  </span>
                )}
                {activeConn?.readOnlyLock && (
                  <span
                    className="hidden shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium md:inline-flex"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-muted)' }}
                    title="只读保护已开启"
                  >
                    <Lock className="h-2.5 w-2.5" />
                    只读
                  </span>
                )}
              </div>
            </div>

            <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1.5">
              {tab === 'console' && (
                <button
                  type="button"
                  onClick={() => void handleLoadTables()}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title="刷新表列表"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">刷新表</span>
                </button>
              )}
              {tab === 'connections' && (
                <button
                  type="button"
                  onClick={() => void reload()}
                  className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title="刷新连接列表"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              )}
              {tab === 'inspect' && (
                <button
                  type="button"
                  onClick={inspectBusy ? () => inspectAbortRef.current?.abort() : handleInspect}
                  disabled={!activeId}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium text-white disabled:opacity-50"
                  style={{ backgroundColor: inspectBusy ? '#dc2626' : 'var(--mo-accent-primary)' }}
                >
                  {inspectBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Activity className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">{inspectBusy ? '取消巡检' : '运行巡检'}</span>
                </button>
              )}
              {tab === 'audit' && (
                <button
                  type="button"
                  onClick={() => void handleLoadAudit()}
                  className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title="刷新审计账本"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${auditBusy ? 'animate-spin' : ''}`} />
                </button>
              )}
              <ThemeLanguageControls variant="icon" />
              <DesktopWindowControls chrome={chrome} />
            </div>
          </header>
        ) : (
          <div
            className="flex items-center justify-between border-b px-4 py-3"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            <div className="flex items-center gap-2">
              <Database className="h-4.5 w-4.5" style={{ color: 'var(--mo-accent-primary)' }} />
              <div>
                <h2 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  数据库连接器
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  自动识别多数据库 · SSH 隧道 · AST 安全查询 · 真实巡检
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭数据库连接器"
              className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-[var(--mo-bg-hover)]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Sub-navigation Tabs */}
        <div
          className={`flex shrink-0 items-center justify-between gap-2 border-b ${
            isPage ? 'px-3' : 'px-4 pt-2'
          }`}
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {(
              [
                ['connections', '连接与自动发现', Database],
                ['console', '表结构与查询', Table2],
                ['inspect', '数据源巡检', Activity],
                ['audit', '安全与审计', ShieldCheck],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 text-xs font-medium transition-colors ${
                  isPage ? 'py-2' : 'pb-2'
                }`}
                style={{
                  borderColor:
                    tab === id
                      ? isPage
                        ? 'var(--mo-fg-primary)'
                        : 'var(--mo-accent-primary)'
                      : 'transparent',
                  color: tab === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {isPage && <Icon className="h-3.5 w-3.5" />}
                <span>{label}</span>
                {id === 'connections' && isPage && connections.length > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {connections.length}
                  </span>
                )}
                {id === 'audit' && pendingProposals.length > 0 && (
                  <span className="rounded-full bg-red-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                    {pendingProposals.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          {isPage && (
            <div className="flex shrink-0 items-center gap-2 py-1">
              {notice && !error && (
                <div className="hidden max-w-[260px] items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 xl:inline-flex dark:text-emerald-300">
                  <span className="truncate">{notice}</span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label="关闭提示"
                    className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              {tab === 'console' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExplorerOpen((v) => !v)}
                    title={explorerOpen ? '收起对象浏览器' : '展开对象浏览器'}
                    className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {explorerOpen ? (
                      <PanelLeftClose className="h-3.5 w-3.5" />
                    ) : (
                      <PanelLeftOpen className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <div
                    className="inline-flex rounded-lg border p-0.5 text-[11px]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                    }}
                  >
                    {(
                      [
                        { id: 'browse', label: '数据浏览' },
                        { id: 'structure', label: '表结构' },
                        { id: 'sql', label: 'SQL 控制台' },
                        { id: 'er', label: 'ER 关系图' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        data-testid={`db-console-mode-${mode.id}`}
                        onClick={() => setConsoleView(mode.id)}
                        className="cursor-pointer rounded-md px-2 py-0.5 font-medium"
                        style={{
                          backgroundColor:
                            consoleView === mode.id ? 'var(--mo-bg-elevated)' : 'transparent',
                          color:
                            consoleView === mode.id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                        }}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notices */}
        {(error || (!isPage && notice)) && (
          <div className={isPage ? 'shrink-0 border-b px-3 py-1.5' : 'space-y-1 px-4 pt-2.5'} style={isPage ? { borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' } : undefined}>
            {error && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-600 dark:text-red-300">
                <span className="min-w-0 flex-1 break-words">{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="关闭错误提示"
                  className="shrink-0 cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {!isPage && notice && !error && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                <span className="min-w-0 flex-1 break-words">{notice}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="关闭提示"
                  className="shrink-0 cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div
          className={
            isPage && tab === 'console'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'min-h-0 flex-1 overflow-y-auto p-4'
          }
        >
          <div
            className={
              isPage && tab === 'console'
                ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                : isPage
                  ? 'mx-auto w-full max-w-6xl space-y-4'
                  : 'space-y-4'
            }
          >
          {tab === 'connections' && (
            <div className="space-y-4">
              {/* Smart DSN bar */}
              <div
                className="space-y-2 rounded-xl border p-3"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    <Wand2 className="h-3.5 w-3.5" />
                    粘贴连接串 / JDBC URL / SQLite 路径自动识别
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleDiscover}
                      disabled={discovering}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium hover:opacity-85 disabled:opacity-50"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                    >
                      {discovering ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      一键探测
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormTestResult(null);
                        if (showForm && !form.id) {
                          setShowForm(false);
                        } else {
                          setForm(defaultForm);
                          setShowForm(true);
                        }
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-white hover:opacity-90"
                      style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                    >
                      <Plus className="h-3 w-3" />
                      新建
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    value={dsnInput}
                    onChange={(e) => setDsnInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleParseDsn();
                      }
                    }}
                    placeholder="postgres://user:pass@host:5432/db 或 jdbc:mysql://... 或 /path/to/app.db"
                    className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-[11.5px] transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleParseDsn}
                    className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-85"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    识别
                  </button>
                </div>
              </div>

              {/* Discovered candidates */}
              {discovered.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    自动发现的候选数据源（{discovered.length}）
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {discovered.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleImportCandidate(d)}
                        className="flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 text-left hover:border-blue-500/50"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-surface)',
                        }}
                      >
                        <DbEngineIcon engine={d.engine} size={22} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                            {d.name}
                          </div>
                          <div className="truncate text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {d.sourceDetail} {d.detectedVariant ? `· ${d.detectedVariant}` : ''}
                          </div>
                        </div>
                        <span className="rounded bg-black/5 px-1.5 py-0.5 text-[10px] dark:bg-white/10">
                          导入
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Create/edit form */}
              {showForm && (
                <div
                  ref={formRef}
                  className="space-y-3 rounded-xl border p-3.5"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {form.id ? '编辑数据源' : '配置数据源'}
                    </span>
                    <div className="flex items-center gap-2">
                      {form.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormTestResult(null);
                            setForm(defaultForm);
                          }}
                          className="cursor-pointer text-[11px] hover:underline"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          重置新建
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setFormTestResult(null);
                          setShowForm(false);
                          if (form.id) setForm(defaultForm);
                        }}
                        className="cursor-pointer text-[11px] hover:underline"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {form.id ? '取消编辑' : '收起'}
                      </button>
                    </div>
                  </div>

                  {/* Engine icon grid: live pure-Rust drivers vs planned */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>原生直连引擎（{WIRE_SUPPORTED_ENGINES.length}）</span>
                      {PLANNED_ENGINES.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowPlannedEngines((v) => !v)}
                          className="cursor-pointer hover:underline"
                          style={{ color: 'var(--mo-accent-primary)' }}
                        >
                          {showPlannedEngines ? '收起规划中引擎' : `查看规划中引擎（${PLANNED_ENGINES.length}）`}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                      {WIRE_SUPPORTED_ENGINES.map((eng) => {
                        const meta = DB_ENGINE_META[eng];
                        const active = form.engine === eng;
                        return (
                          <button
                            key={eng}
                            type="button"
                            onClick={() =>
                              patchForm((f) => ({
                                ...f,
                                engine: eng as DbEngineId,
                                port: meta.defaultPort,
                              }))
                            }
                            title={meta.label}
                            className={`flex min-h-[58px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2 text-[10px] transition-colors ${
                              active ? 'ring-1 ring-blue-500/40' : 'hover:bg-[var(--mo-bg-hover)]'
                            }`}
                            style={{
                              borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                              backgroundColor: active ? 'rgba(59,130,246,0.14)' : 'var(--mo-bg-canvas)',
                              color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                            }}
                          >
                            <DbEngineIcon engine={eng} size={22} />
                            <span className="w-full truncate text-center leading-tight">{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {showPlannedEngines && (
                      <div className="grid grid-cols-4 gap-1.5 pt-1 opacity-80 sm:grid-cols-7">
                        {PLANNED_ENGINES.map((eng) => {
                          const meta = DB_ENGINE_META[eng];
                          const active = form.engine === eng;
                          return (
                            <button
                              key={eng}
                              type="button"
                              onClick={() =>
                                patchForm((f) => ({
                                  ...f,
                                  engine: eng as DbEngineId,
                                  port: meta.defaultPort,
                                }))
                              }
                              title={`${meta.label}（协议规划中）`}
                              className={`relative flex min-h-[54px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-1 py-1.5 text-[10px] transition-colors ${
                                active ? 'ring-1 ring-blue-500/40' : 'hover:bg-[var(--mo-bg-hover)]'
                              }`}
                              style={{
                                borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                                backgroundColor: active ? 'rgba(59,130,246,0.12)' : 'var(--mo-bg-canvas)',
                                color: 'var(--mo-fg-muted)',
                              }}
                            >
                              <DbEngineIcon engine={eng} size={20} />
                              <span className="w-full truncate text-center leading-tight">{meta.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        连接名称
                      </span>
                      <input
                        placeholder="如 prod-orders"
                        value={form.name}
                        onChange={(e) => patchForm((f) => ({ ...f, name: e.target.value }))}
                        className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        环境
                      </span>
                      <select
                        value={form.environment}
                        onChange={(e) => {
                          const env = e.target.value as DbEnvironment;
                          patchForm((f) => ({ ...f, environment: env, readOnlyLock: env === 'prod' ? true : f.readOnlyLock }));
                        }}
                        className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                      >
                        <option value="dev">开发 (Dev)</option>
                        <option value="staging">测试 (Staging)</option>
                        <option value="prod">生产 (Prod · 默认只读)</option>
                      </select>
                    </label>

                    {DB_ENGINE_META[form.engine]?.fileBased ? (
                      <label className="col-span-2 space-y-1">
                        <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          SQLite 文件路径
                        </span>
                        <input
                          placeholder="SQLite 文件绝对路径"
                          value={form.filePath ?? ''}
                          onChange={(e) => patchForm((f) => ({ ...f, filePath: e.target.value }))}
                          className="w-full rounded-lg border px-2.5 py-1.5 font-mono transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                        />
                      </label>
                    ) : (
                      <>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            主机 Host
                          </span>
                          <input
                            placeholder="127.0.0.1"
                            value={form.host ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, host: e.target.value }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            端口 Port
                          </span>
                          <input
                            type="number"
                            placeholder="5432"
                            value={form.port ?? 0}
                            onChange={(e) => patchForm((f) => ({ ...f, port: Number(e.target.value) || 0 }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {form.engine === 'redis' || form.engine === 'valkey'
                              ? '逻辑 DB 编号（0-15）'
                              : form.engine === 'elasticsearch'
                                ? '默认索引（可选）'
                                : form.engine === 'mongodb'
                                  ? '数据库 / AuthSource'
                                  : '数据库 / Schema'}
                          </span>
                          <input
                            placeholder={
                              form.engine === 'redis' || form.engine === 'valkey'
                                ? '0'
                                : form.engine === 'elasticsearch'
                                  ? 'logs-*'
                                  : 'app_db'
                            }
                            value={form.database ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, database: e.target.value }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {form.engine === 'redis' || form.engine === 'valkey'
                              ? 'ACL 用户名（可选）'
                              : form.engine === 'elasticsearch'
                                ? '用户名（留空可使用 API Key）'
                                : '用户名'}
                          </span>
                          <input
                            placeholder={
                              form.engine === 'redis' || form.engine === 'valkey'
                                ? 'default'
                                : form.engine === 'elasticsearch'
                                  ? 'elastic'
                                  : 'postgres / root'
                            }
                            value={form.username ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, username: e.target.value }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            密码（写入系统钥匙串）
                          </span>
                          <input
                            type="password"
                            placeholder={form.id ? '留空表示保持原密码不变' : '加密写入系统钥匙串'}
                            value={form.password ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, password: e.target.value }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            TLS 加密
                          </span>
                          <select
                            value={form.sslMode}
                            onChange={(e) => patchForm((f) => ({ ...f, sslMode: e.target.value as DbSslMode }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          >
                            <option value="disable">TLS: 关闭</option>
                            <option value="prefer">TLS: 优先</option>
                            <option value="require">TLS: 强制</option>
                            <option value="verify_full">TLS: 校验完整证书</option>
                          </select>
                        </label>
                        <label className="col-span-2 space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            SSH 跳板隧道
                          </span>
                          <select
                            value={form.sshHostId ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, sshHostId: e.target.value }))}
                            className="w-full rounded-lg border px-2.5 py-1.5 transition-colors outline-none focus:border-[var(--mo-border-focus)]"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                          >
                            <option value="">直连（不走 SSH 隧道）</option>
                            {sshHosts.map((h) => (
                              <option key={h.id} value={h.id}>
                                SSH 隧道: {h.name} ({h.hostname})
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    )}
                  </div>

                  {/* Collapsible Advanced Options */}
                  <div className="space-y-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedForm((v) => !v)}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] hover:underline"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {showAdvancedForm ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      高级配置（行数上限 / 超时 / 标签 / 备注）
                    </button>
                    {showAdvancedForm && (
                      <div className="grid grid-cols-2 gap-2.5 rounded-lg border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            单次查询行数上限
                          </span>
                          <input
                            type="number"
                            min={10}
                            max={5000}
                            value={form.maxRows ?? 200}
                            onChange={(e) => patchForm((f) => ({ ...f, maxRows: Number(e.target.value) || 200 }))}
                            className="w-full rounded-lg border px-2.5 py-1 font-mono text-xs outline-none"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            超时时间（秒）
                          </span>
                          <input
                            type="number"
                            min={2}
                            max={120}
                            value={form.timeoutSecs ?? 15}
                            onChange={(e) => patchForm((f) => ({ ...f, timeoutSecs: Number(e.target.value) || 15 }))}
                            className="w-full rounded-lg border px-2.5 py-1 font-mono text-xs outline-none"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="col-span-2 space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            标签（逗号分隔，如 订单, 核心, 只读副本）
                          </span>
                          <input
                            value={tagsDraft}
                            onChange={(e) => setTagsDraft(e.target.value)}
                            placeholder="core, analytics"
                            className="w-full rounded-lg border px-2.5 py-1 text-xs outline-none"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                        <label className="col-span-2 space-y-1">
                          <span className="block text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            备注
                          </span>
                          <input
                            value={form.notes ?? ''}
                            onChange={(e) => patchForm((f) => ({ ...f, notes: e.target.value }))}
                            placeholder="用途说明或值班注意事项"
                            className="w-full rounded-lg border px-2.5 py-1 text-xs outline-none"
                            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {formTestResult && (
                    <div
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                        formTestResult.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
                      }`}
                    >
                      {formTestResult.ok ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1 break-words">{formTestResult.message}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex cursor-pointer items-center gap-1.5" style={{ color: 'var(--mo-fg-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(form.readOnlyLock)}
                          onChange={(e) => patchForm((f) => ({ ...f, readOnlyLock: e.target.checked }))}
                        />
                        只读锁
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5" style={{ color: 'var(--mo-fg-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(form.maskSensitiveColumns)}
                          onChange={(e) => patchForm((f) => ({ ...f, maskSensitiveColumns: e.target.checked }))}
                        />
                        敏感列脱敏
                      </label>
                      {form.environment === 'prod' && !form.id && (
                        <span className="text-[10.5px] text-amber-600 dark:text-amber-300">
                          新建 Prod 默认只读，保存后可在编辑中解锁
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTestDraft}
                        disabled={formTesting}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-85 disabled:opacity-50"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-canvas)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {formTesting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {formTesting ? '测试中...' : '测试连接'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSave}
                        className="cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                        style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                      >
                        {form.id ? '更新连接' : '保存连接'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Saved Connections */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    已保存连接（{filteredConnections.length}/{connections.length}）
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {connections.length > 0 && (
                      <>
                        <div className="inline-flex rounded-lg border p-0.5 text-[10px]" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
                          {(['all', 'dev', 'staging', 'prod'] as const).map((env) => (
                            <button
                              key={env}
                              type="button"
                              onClick={() => setConnEnvFilter(env)}
                              className="cursor-pointer rounded px-1.5 py-0.5 font-medium uppercase"
                              style={{
                                backgroundColor: connEnvFilter === env ? 'var(--mo-bg-elevated)' : 'transparent',
                                color: connEnvFilter === env ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                              }}
                            >
                              {env === 'all' ? '全部' : env}
                            </button>
                          ))}
                        </div>
                        <input
                          value={connSearch}
                          onChange={(e) => setConnSearch(e.target.value)}
                          placeholder="搜索名称 / 主机 / 标签..."
                          className="w-36 rounded-lg border px-2 py-1 text-[11px] outline-none"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                        />
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void reload()}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                      刷新
                    </button>
                  </div>
                </div>
                {filteredConnections.length === 0 ? (
                  <div
                    className="rounded-xl border border-dashed px-4 py-8 text-center text-xs"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                  >
                    {connections.length === 0
                      ? '暂无已保存连接。点击上方「一键探测」或粘贴连接串快速接入。'
                      : '没有匹配的连接，请调整搜索或环境筛选。'}
                  </div>
                ) : (
                  filteredConnections.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                      style={{
                        borderColor:
                          activeId === c.id ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      <div
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                        onClick={() => setActiveId(c.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveId(c.id);
                          }
                        }}
                      >
                        <DbEngineIcon engine={c.engine} size={26} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                              {c.name}
                            </span>
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[10px] font-medium uppercase"
                              style={{
                                backgroundColor:
                                  c.environment === 'prod'
                                    ? 'rgba(239,68,68,0.14)'
                                    : 'rgba(100,116,139,0.14)',
                                color: c.environment === 'prod' ? '#ef4444' : 'var(--mo-fg-secondary)',
                              }}
                            >
                              {c.environment}
                            </span>
                            {c.readOnlyLock && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                                <Lock className="h-2.5 w-2.5" /> 只读
                              </span>
                            )}
                            {c.sshHostId && (
                              <span className="rounded-full bg-violet-500/12 px-1.5 py-0.5 text-[10px] text-violet-600 dark:text-violet-300">
                                SSH 隧道
                              </span>
                            )}
                            {c.status === 'connected' && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                已连接{c.lastLatencyMs !== undefined ? ` · ${c.lastLatencyMs}ms` : ''}
                              </span>
                            )}
                            {c.status === 'error' && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/12 px-1.5 py-0.5 text-[10px] text-red-600 dark:text-red-300">
                                <AlertCircle className="h-2.5 w-2.5" />
                                连接失败
                              </span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {c.filePath
                              ? c.filePath
                              : `${c.username ? `${c.username}@` : ''}${c.host}:${c.port}/${c.database}`}
                            {c.detectedVersion ? ` · ${c.detectedVariant ?? ''} ${c.detectedVersion}` : ''}
                          </div>
                          {(c.tags.length > 0 || c.fingerprint || c.notes) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[9.5px]">
                              {c.fingerprint?.charset && (
                                <span className="rounded px-1.5 py-px font-mono" style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
                                  {c.fingerprint.charset}
                                </span>
                              )}
                              {c.fingerprint?.timezone && (
                                <span className="rounded px-1.5 py-px font-mono" style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
                                  {c.fingerprint.timezone}
                                </span>
                              )}
                              {c.fingerprint?.isReadOnlyReplica && (
                                <span className="rounded bg-blue-500/12 px-1.5 py-px text-blue-600 dark:text-blue-300">
                                  只读副本
                                </span>
                              )}
                              {c.fingerprint?.capabilities?.hasPgStatStatements && (
                                <span className="rounded bg-emerald-500/12 px-1.5 py-px font-mono text-emerald-700 dark:text-emerald-300">
                                  pg_stat
                                </span>
                              )}
                              {c.fingerprint?.capabilities?.hasPerformanceSchema && (
                                <span className="rounded bg-emerald-500/12 px-1.5 py-px font-mono text-emerald-700 dark:text-emerald-300">
                                  perf_schema
                                </span>
                              )}
                              <span className="rounded px-1.5 py-px font-mono" style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
                                ≤{c.maxRows}行 · {c.timeoutSecs}s
                              </span>
                              {c.tags.map((tg) => (
                                <span key={tg} className="rounded bg-sky-500/12 px-1.5 py-px text-sky-600 dark:text-sky-300">
                                  #{tg}
                                </span>
                              ))}
                              {c.notes && (
                                <span className="max-w-[180px] truncate" style={{ color: 'var(--mo-fg-muted)' }} title={c.notes}>
                                  · {c.notes}
                                </span>
                              )}
                            </div>
                          )}
                          {c.status === 'error' && c.lastError && (
                            <div
                              className="mt-0.5 truncate text-[10.5px] text-red-600 dark:text-red-300"
                              title={c.lastError}
                            >
                              {c.lastError}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveId(c.id);
                            setTab('console');
                            setExplorerOpen(true);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-white hover:opacity-90"
                          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                          title="打开工作台"
                        >
                          打开
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditConnection(c)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:opacity-85"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          title="编辑连接"
                        >
                          <Pencil className="h-3 w-3" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTest(c.id)}
                          disabled={testingIds.has(c.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:opacity-85 disabled:opacity-50"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {testingIds.has(c.id) ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {testingIds.has(c.id) ? '测试中...' : '测试'}
                        </button>
                        {onAttachToChat && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onAttachToChat(`@db:${c.name} `);
                                onClose();
                              }}
                              className="cursor-pointer rounded-lg border px-2 py-1 text-[11px] hover:opacity-85"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                            >
                              AI 问数
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onAttachToChat(
                                  `@db:${c.name} 请对该数据源运行底层健康巡检（db_health_inspect），给出健康评分、P0/P1/P2 风险根因与优先修复方案。`,
                                );
                                onClose();
                              }}
                              className="cursor-pointer rounded-lg border px-2 py-1 text-[11px] hover:opacity-85"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
                            >
                              AI 巡检
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id)}
                          className="cursor-pointer rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                          title="删除连接"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'console' && (
            <div
              className={
                isPage
                  ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                  : 'space-y-3'
              }
            >
              {!isPage && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExplorerOpen((v) => !v)}
                      title={explorerOpen ? '收起对象浏览器' : '展开对象浏览器'}
                      className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {explorerOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
                    </button>
                    <select
                      value={activeId}
                      onChange={(e) => setActiveId(e.target.value)}
                      className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                    >
                      <option value="">选择数据源...</option>
                      {connections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({DB_ENGINE_META[c.engine]?.label ?? c.engine})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleLoadTables()}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      刷新表
                    </button>
                  </div>
                  <div
                    className="inline-flex rounded-lg border p-0.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                  >
                    {(
                      [
                        { id: 'browse', label: '数据浏览' },
                        { id: 'structure', label: '表结构' },
                        { id: 'sql', label: 'SQL 控制台' },
                        { id: 'er', label: 'ER 关系图' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        data-testid={`db-console-mode-${mode.id}`}
                        onClick={() => setConsoleView(mode.id)}
                        className="cursor-pointer rounded-md px-2.5 py-1 font-medium"
                        style={{
                          backgroundColor: consoleView === mode.id ? 'var(--mo-bg-elevated)' : 'transparent',
                          color: consoleView === mode.id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                        }}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {consoleView === 'er' ? (
                <div className={isPage ? 'min-h-0 flex-1 overflow-auto p-3' : undefined}>
                  <DbErDiagramPanel
                    connectionId={activeId}
                    tables={tables}
                    loadTableDetail={(tb) => describeDbTable(activeId, tb.name, tb.schema)}
                    onSelectTableQuery={(tb) => {
                      runTableSqlInConsole(tb, 'data', activeEngine);
                    }}
                  />
                </div>
              ) : (
                <div
                  className={
                    isPage
                      ? 'flex min-h-0 flex-1 overflow-hidden'
                      : `grid gap-3 ${
                          explorerOpen ? 'grid-cols-1 lg:grid-cols-[272px_minmax(0,1fr)]' : 'grid-cols-1'
                        }`
                  }
                >
                  {/* Left Schema & Table Explorer */}
                  {explorerOpen && (
                    <aside
                      data-testid="sql-schema-explorer"
                      className={
                        isPage
                          ? 'flex h-full min-h-0 w-[268px] shrink-0 flex-col overflow-hidden border-r text-[11px]'
                          : 'flex max-h-[540px] flex-col overflow-hidden rounded-xl border text-[11px]'
                      }
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      <div
                        className="space-y-1.5 border-b p-2"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-canvas)',
                        }}
                      >
                        {schemas.length > 1 && (
                          <select
                            value={selectedSchema}
                            onChange={(e) => {
                              const next = e.target.value;
                              setSelectedSchema(next);
                              void handleLoadTables(next);
                            }}
                            className="w-full rounded-md border px-2 py-1 font-mono text-[11px] outline-none"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-bg-surface)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          >
                            {schemas.map((sc) => (
                              <option key={sc} value={sc}>
                                schema: {sc}
                              </option>
                            ))}
                          </select>
                        )}
                        <div
                          className="flex h-7 items-center gap-1.5 rounded-md border px-2"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }}
                        >
                          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                          <input
                            value={tableSearch}
                            onChange={(e) => setTableSearch(e.target.value)}
                            placeholder={`过滤表名（${tables.length}）...`}
                            className="w-full min-w-0 bg-transparent text-[11px] outline-none"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          />
                        </div>
                      </div>

                      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                        {filteredTables.length === 0 ? (
                          <div className="py-8 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
                            {activeId ? '暂无匹配表' : '请先选择数据源'}
                          </div>
                        ) : (
                          <ul className="space-y-0.5">
                            {visibleTables.map((tb) => {
                              const key = `${tb.schema}.${tb.name}`;
                              const isExp = expandedTables.has(key);
                              const isSelected =
                                selectedTable?.schema === tb.schema &&
                                selectedTable?.name === tb.name;
                              const detail = tableDetailsMap[key];
                              return (
                                <li key={key} className="rounded-lg">
                                  <div
                                    className="mo-hover group flex items-center justify-between gap-1 rounded-md px-1.5 py-1"
                                    style={{
                                      backgroundColor: isSelected
                                        ? 'rgba(59,130,246,0.10)'
                                        : undefined,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (consoleView === 'browse' || consoleView === 'structure') {
                                          void ensureTableDetail(tb);
                                        } else {
                                          void handleToggleTableExpand(tb);
                                        }
                                      }}
                                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left"
                                      title={`${tb.schema ? `${tb.schema}.` : ''}${tb.name}${tb.comment ? ` — ${tb.comment}` : ''}`}
                                    >
                                      {isExp ? (
                                        <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
                                      ) : (
                                        <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
                                      )}
                                      <Table2 className="h-3 w-3 shrink-0 text-sky-500/80" />
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1">
                                          <span
                                            className="truncate font-mono text-[11px]"
                                            style={{ color: 'var(--mo-fg-primary)' }}
                                          >
                                            {tb.name}
                                          </span>
                                          {tb.tableType && !['TABLE', 'BASE TABLE'].includes(tb.tableType.toUpperCase()) && (
                                            <span
                                              className="shrink-0 rounded px-1 text-[8.5px] uppercase"
                                              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
                                            >
                                              {tb.tableType}
                                            </span>
                                          )}
                                        </div>
                                        {(tb.estimatedRows !== undefined || tb.sizeBytes !== undefined) && (
                                          <div className="truncate font-mono text-[9px] opacity-60" style={{ color: 'var(--mo-fg-muted)' }}>
                                            {tb.estimatedRows !== undefined ? `~${formatRowCount(tb.estimatedRows)}` : ''}
                                            {tb.estimatedRows !== undefined && tb.sizeBytes !== undefined ? ' · ' : ''}
                                            {tb.sizeBytes !== undefined ? formatBytes(tb.sizeBytes) : ''}
                                          </div>
                                        )}
                                      </div>
                                    </button>
                                    <div className="flex shrink-0 items-center gap-0.5 opacity-60 group-hover:opacity-100">
                                      <button
                                        type="button"
                                        data-testid="table-action-data"
                                        onClick={() => runTableSqlInConsole(tb, 'data', activeEngine)}
                                        title="在 SQL 控制台查询数据（LIMIT 50）并立即执行"
                                        className="cursor-pointer rounded px-1 py-px text-[10px] hover:bg-black/10 dark:hover:bg-white/10"
                                        style={{ color: 'var(--mo-fg-secondary)' }}
                                      >
                                        数
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="table-action-structure"
                                        onClick={() =>
                                          runTableSqlInConsole(tb, 'structure', activeEngine)
                                        }
                                        title="在 SQL 控制台查询表结构 SQL 并立即执行"
                                        className="cursor-pointer rounded px-1 py-px text-[10px] hover:bg-black/10 dark:hover:bg-white/10"
                                        style={{ color: 'var(--mo-fg-secondary)' }}
                                      >
                                        构
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="table-action-count"
                                        onClick={() => runTableSqlInConsole(tb, 'count', activeEngine)}
                                        title="在 SQL 控制台统计表行数（COUNT）并立即执行"
                                        className="cursor-pointer rounded px-1 py-px text-[10px] hover:bg-black/10 dark:hover:bg-white/10"
                                        style={{ color: 'var(--mo-fg-secondary)' }}
                                      >
                                        计
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="table-action-insert"
                                        onClick={() => {
                                          setConsoleView('sql');
                                          appendSqlToken(
                                            tb.schema && activeEngine !== 'sqlite'
                                              ? `${tb.schema}.${tb.name}`
                                              : tb.name,
                                          );
                                        }}
                                        title="插入表名到 SQL 控制台"
                                        className="cursor-pointer rounded px-1 py-px font-mono text-[10px] hover:bg-black/10 dark:hover:bg-white/10"
                                        style={{ color: 'var(--mo-fg-secondary)' }}
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                  {isExp && detail && (
                                    <ul className="mb-1 ml-5 space-y-0.5 border-l pl-2" style={{ borderColor: 'var(--mo-border-default)' }}>
                                      {detail.columns.map((col) => (
                                        <li key={col.name}>
                                          <button
                                            type="button"
                                            onClick={() => appendSqlToken(col.name)}
                                            title="点击插入字段名"
                                            className="mo-hover flex w-full cursor-pointer items-center justify-between gap-1 rounded px-1.5 py-0.5 text-left font-mono text-[10px]"
                                          >
                                            <span className="flex min-w-0 items-center gap-1">
                                              {col.isPrimaryKey && (
                                                <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[8.5px] font-sans font-semibold text-amber-600 dark:text-amber-300">
                                                  PK
                                                </span>
                                              )}
                                              <span className="truncate" style={{ color: 'var(--mo-fg-secondary)' }}>
                                                {col.name}
                                              </span>
                                            </span>
                                            <span className="shrink-0 truncate opacity-60" style={{ color: 'var(--mo-fg-muted)' }}>
                                              {col.dataType}
                                            </span>
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        {filteredTables.length > 60 && (
                          <button
                            type="button"
                            onClick={() => setShowAllTables((v) => !v)}
                            className="mt-1 w-full cursor-pointer rounded-md py-1 text-center text-[11px] font-medium"
                            style={{ color: 'var(--mo-accent-primary)' }}
                          >
                            {showAllTables ? '收起' : `展开全部 ${filteredTables.length} 张表`}
                          </button>
                        )}
                      </div>
                    </aside>
                  )}

                  {/* Right Pane: Data Browser / Structure / SQL Editor */}
                  <div
                    className={
                      isPage
                        ? 'min-h-0 min-w-0 flex-1 space-y-2.5 overflow-y-auto p-3'
                        : 'min-w-0 space-y-2.5'
                    }
                  >
                    {consoleView === 'browse' ? (
                      <DbTableDataBrowser
                        connectionId={activeId}
                        connectionName={activeConn?.name}
                        engine={activeEngine}
                        table={selectedTable}
                        tableDetail={tableDetail}
                        onOpenInSqlConsole={(sql) => {
                          setSqlText(sql);
                          setConsoleView('sql');
                          if (selectedTable) {
                            setSqlContextBadge({
                              tableName:
                                selectedTable.schema && activeEngine !== 'sqlite'
                                  ? `${selectedTable.schema}.${selectedTable.name}`
                                  : selectedTable.name,
                              kind: 'data',
                            });
                          }
                          void handleRunSql(sql);
                        }}
                        onAskAi={
                          onAttachToChat
                            ? (prompt) => {
                                onAttachToChat(prompt);
                                if (!isPage) onClose();
                              }
                            : undefined
                        }
                      />
                    ) : consoleView === 'structure' ? (
                      <DbTableStructurePanel
                        detail={tableDetail}
                        loading={tableDetailLoading}
                        engine={activeEngine}
                        connectionName={activeConn?.name}
                        onJumpToTable={(targetName) => {
                          const found = tables.find(
                            (x) => x.name.toLowerCase() === targetName.toLowerCase(),
                          );
                          if (found) void ensureTableDetail(found);
                        }}
                        onInsertToken={(tok) => {
                          appendSqlToken(tok);
                          setConsoleView('sql');
                        }}
                        onBrowseData={() => setConsoleView('browse')}
                        onAskAiReview={
                          onAttachToChat
                            ? (prompt) => {
                                onAttachToChat(prompt);
                                if (!isPage) onClose();
                              }
                            : undefined
                        }
                      />
                    ) : (
                    <>
                    {/* Multi-tab SQL strip + History toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {sqlTabs.map((st) => {
                          const active = st.id === activeSqlTabId;
                          return (
                            <div
                              key={st.id}
                              className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
                              style={{
                                borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                                color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveSqlTabId(st.id)}
                                onDoubleClick={() => {
                                  const nextName = window.prompt('重命名查询标签页', st.title);
                                  if (nextName?.trim()) {
                                    setSqlTabs((prev) =>
                                      prev.map((x) => (x.id === st.id ? { ...x, title: nextName.trim() } : x)),
                                    );
                                  }
                                }}
                                title="双击重命名标签页"
                                className="cursor-pointer font-medium"
                              >
                                {st.title}
                              </button>
                              {sqlTabs.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = sqlTabs.filter((x) => x.id !== st.id);
                                    setSqlTabs(next);
                                    if (activeSqlTabId === st.id && next[0]) setActiveSqlTabId(next[0].id);
                                  }}
                                  className="cursor-pointer opacity-60 hover:opacity-100"
                                  title="关闭标签页"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            const nextId = `tab-${Date.now()}`;
                            setSqlTabs((prev) => [
                              ...prev,
                              { id: nextId, title: `查询 ${prev.length + 1}`, sql: 'SELECT 1 AS ok;' },
                            ]);
                            setActiveSqlTabId(nextId);
                          }}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          title="新建 SQL 标签页"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowHistory((v) => !v)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <History className="h-3 w-3" />
                        历史与收藏 ({sqlHistory.length})
                      </button>
                    </div>

                    {showHistory && (
                      <div
                        className="max-h-40 space-y-1 overflow-y-auto rounded-xl border p-2 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                      >
                        {sqlHistory.length === 0 ? (
                          <div className="py-3 text-center opacity-60">暂无查询历史。</div>
                        ) : (
                          [...sqlHistory]
                            .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || b.tsMs - a.tsMs)
                            .map((h) => (
                              <div
                                key={h.id}
                                className="flex items-center justify-between gap-2 rounded-md border px-2 py-1"
                                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSqlText(h.sql);
                                    setShowHistory(false);
                                  }}
                                  className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono hover:text-blue-500"
                                  style={{ color: 'var(--mo-fg-primary)' }}
                                  title={h.sql}
                                >
                                  {h.sql}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSqlHistory((prev) =>
                                      prev.map((it) => (it.id === h.id ? { ...it, favorite: !it.favorite } : it)),
                                    )
                                  }
                                  className="cursor-pointer p-0.5"
                                  title={h.favorite ? '取消收藏' : '收藏'}
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${h.favorite ? 'fill-amber-400 text-amber-400' : 'opacity-40'}`}
                                  />
                                </button>
                              </div>
                            ))
                        )}
                      </div>
                    )}

                    {onAttachToChat && activeConn && (
                      <form
                        data-testid="db-nl-ask-bar"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const q = nlQuestion.trim();
                          if (!q) return;
                          const tableHint = tableDetail
                            ? `（可重点参考表 ${tableDetail.schema ? `${tableDetail.schema}.` : ''}${tableDetail.name}）`
                            : '';
                          onAttachToChat(`@db:${activeConn.name}${tableHint} ${q}`);
                          setNlQuestion('');
                          if (!isPage) onClose();
                        }}
                        className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-surface)',
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                        <input
                          value={nlQuestion}
                          onChange={(e) => setNlQuestion(e.target.value)}
                          placeholder={`向 ${activeConn.name} 自然语言问数（如：统计近 7 天记录趋势）...`}
                          className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        />
                        <button
                          type="submit"
                          disabled={!nlQuestion.trim()}
                          className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-45"
                          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                        >
                          AI 问数
                        </button>
                      </form>
                    )}

                    {selectedTable && (
                      <div
                        data-testid="sql-active-table-bar"
                        className="space-y-1.5 rounded-xl border px-3 py-2 text-[11px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-surface)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <Table2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                            <span
                              className="truncate font-mono font-semibold"
                              style={{ color: 'var(--mo-fg-primary)' }}
                            >
                              {selectedTable.schema && activeEngine !== 'sqlite'
                                ? `${selectedTable.schema}.${selectedTable.name}`
                                : selectedTable.name}
                            </span>
                            {sqlContextBadge && (
                              <span
                                className="rounded-full px-1.5 py-px text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'rgba(59,130,246,0.12)',
                                  color: 'var(--mo-accent-primary)',
                                }}
                              >
                                {sqlContextBadge.kind === 'data'
                                  ? '数据查询'
                                  : sqlContextBadge.kind === 'structure'
                                    ? '表结构 SQL'
                                    : sqlContextBadge.kind === 'count'
                                      ? '行数统计'
                                      : 'SQL 编辑'}
                              </span>
                            )}
                            {tableDetail &&
                              tableDetail.name === selectedTable.name &&
                              tableDetail.schema === selectedTable.schema && (
                                <span
                                  className="font-mono text-[10px]"
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  {tableDetail.columns.length} 列
                                </span>
                              )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                runTableSqlInConsole(selectedTable, 'data', activeEngine)
                              }
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              查数据
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runTableSqlInConsole(selectedTable, 'structure', activeEngine)
                              }
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              查结构
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runTableSqlInConsole(selectedTable, 'count', activeEngine)
                              }
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              统计行数
                            </button>
                            <button
                              type="button"
                              disabled={!tableDetail?.columns?.length}
                              onClick={() =>
                                handleApplySqlRefine('expand-columns', activeEngine)
                              }
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px] disabled:opacity-40"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                              title="将 SELECT * 展开为当前表全部列名"
                            >
                              展开列
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplySqlRefine('add-where', activeEngine)}
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                              title="在 SQL 中追加 WHERE / AND 条件"
                            >
                              + WHERE
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplySqlRefine('add-order-by', activeEngine)}
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                              title="添加 ORDER BY 或切换 ASC / DESC"
                            >
                              + ORDER BY
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleApplySqlRefine('set-limit-200', activeEngine, true)
                              }
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                              title="将行数限制调整为 200 并立即执行"
                            >
                              LIMIT 200
                            </button>
                            <button
                              type="button"
                              onClick={() => setConsoleView('structure')}
                              className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-accent-primary)',
                              }}
                              title="切换至可视化表结构（字段 / 索引 / 外键 / DDL）"
                            >
                              可视化结构
                            </button>
                          </div>
                        </div>
                        {tableDetail &&
                          tableDetail.name === selectedTable.name &&
                          tableDetail.schema === selectedTable.schema &&
                          tableDetail.columns.length > 0 && (
                            <div className="flex max-h-14 flex-wrap gap-1 overflow-y-auto pt-0.5">
                              {tableDetail.columns.map((col) => (
                                <button
                                  key={col.name}
                                  type="button"
                                  onClick={() => appendSqlToken(col.name)}
                                  className="mo-hover cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10px]"
                                  style={{
                                    borderColor: 'var(--mo-border-default)',
                                    backgroundColor: 'var(--mo-bg-canvas)',
                                    color: 'var(--mo-fg-secondary)',
                                  }}
                                  title={`${col.name}: ${col.dataType}（点击插入到 SQL）`}
                                >
                                  {col.isPrimaryKey ? (
                                    <span className="mr-1 font-sans text-[9px] font-semibold text-amber-600 dark:text-amber-300">
                                      PK
                                    </span>
                                  ) : null}
                                  {col.name}
                                </button>
                              ))}
                            </div>
                          )}
                      </div>
                    )}

                    <DbSqlCodeEditor
                      value={sqlText}
                      onChange={setSqlText}
                      onRun={(sql) => void handleRunSql(sql)}
                      onExplain={(sql) => void handleExplain(sql)}
                      onAskAi={
                        onAttachToChat
                          ? (sql) => {
                              onAttachToChat(
                                `@db:${activeConn?.name ?? ''} 请帮我分析并优化以下 SQL：\n\`\`\`sql\n${sql}\n\`\`\``,
                              );
                              onClose();
                            }
                          : undefined
                      }
                      engine={activeEngine}
                      connectionId={activeId || undefined}
                      tables={tables}
                      tableDetails={tableDetailsMap}
                      busy={queryBusy}
                      onCancel={() => queryAbortRef.current?.abort()}
                    />

                    {explainText && (
                      <pre
                        className="max-h-44 overflow-auto rounded-xl border p-2.5 font-mono text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {explainText}
                      </pre>
                    )}
                    {queryResult && (
                      <DbQueryResultCard
                        result={queryResult}
                        connectionId={activeId || undefined}
                        onAskAiFollowUp={
                          onAttachToChat
                            ? (prompt) => {
                                onAttachToChat(
                                  activeConn ? `@db:${activeConn.name} ${prompt}` : prompt,
                                );
                                if (!isPage) onClose();
                              }
                            : undefined
                        }
                      />
                    )}
                    </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'inspect' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <select
                  value={activeId}
                  onChange={(e) => setActiveId(e.target.value)}
                  className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                >
                  <option value="">选择数据源...</option>
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({DB_ENGINE_META[c.engine]?.label ?? c.engine})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={inspectBusy ? () => inspectAbortRef.current?.abort() : handleInspect}
                  disabled={!activeId}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  style={{ backgroundColor: inspectBusy ? '#dc2626' : 'var(--mo-accent-primary)' }}
                >
                  {inspectBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
                  {inspectBusy ? '取消巡检' : '运行巡检'}
                </button>
              </div>
              {report ? (
                <DbInspectionReportPanel
                  report={report}
                  scoreDelta={(() => {
                    const list = inspectHistory[report.connectionId];
                    if (!list || list.length < 2) return null;
                    return list[0].score - list[1].score;
                  })()}
                  onRunSqlInConsole={(sql) => {
                    setConsoleView('sql');
                    setTab('console');
                    setSqlTabs((prev) => {
                      const existing = prev.find((t) => t.sql.trim() === sql.trim());
                      if (existing) {
                        setActiveSqlTabId(existing.id);
                        return prev;
                      }
                      const nextId = `tab-${Date.now()}`;
                      setActiveSqlTabId(nextId);
                      return [...prev, { id: nextId, title: `巡检修复`, sql }].slice(-12);
                    });
                  }}
                  onAskAiToFix={
                    onAttachToChat
                      ? (prompt) => {
                          onAttachToChat(prompt);
                          if (!isPage) onClose();
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="rounded-xl border border-dashed px-4 py-8 text-center text-xs" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                  选择数据源后点击「运行巡检」查看真实指标、P0/P1/P2 问题与修复 SQL。
                </div>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-4">
              {/* Pending SQL Approval Queue */}
              {pendingProposals.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      待人工审批 SQL（{pendingProposals.length}）
                    </span>
                  </div>
                  <div className="space-y-2">
                    {pendingProposals.map((prop) => (
                      <DbApprovalCard
                        key={prop.id}
                        proposal={prop}
                        onUpdated={() => {
                          void handleLoadAudit();
                        }}
                        onExecuted={(res) => {
                          setNotice(`已执行批准的 SQL（影响 ${res.affectedRows ?? res.rowCount} 行）`);
                          void handleLoadAudit();
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Tamper-Evident Hash Chain Integrity Bar */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={chainBusy}
                    onClick={() => void handleVerifyChain()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 font-medium hover:opacity-85 disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    {chainBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3 w-3" />
                    )}
                    校验 SHA-256 哈希链
                  </button>
                  {chainStatus && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10.5px] ${
                        chainStatus.valid
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/15 text-red-600 dark:text-red-300'
                      }`}
                    >
                      {chainStatus.valid ? (
                        <>
                          <ShieldCheck className="h-3 w-3" />
                          完整 · 已验 {chainStatus.verifiedEntries}/{chainStatus.totalEntries}
                          {chainStatus.tipHash ? ` · ${chainStatus.tipHash.slice(0, 10)}…` : ''}
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="h-3 w-3" />
                          疑似篡改 #{chainStatus.firstBrokenId ?? '?'}：{chainStatus.reason ?? 'hash mismatch'}
                        </>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleExportAudit('csv')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 font-medium hover:opacity-85 disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Download className="h-3 w-3" />
                    导出 CSV
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleExportAudit('ndjson')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 font-medium hover:opacity-85 disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Download className="h-3 w-3" />
                    导出 NDJSON
                  </button>
                </div>
              </div>

              {/* Filters + Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--mo-fg-muted)' }}>
                  安全审计账本（{auditEntries.length}）
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={auditActorFilter}
                    onChange={(e) => setAuditActorFilter(e.target.value)}
                    aria-label="按调用方筛选"
                    className="rounded-lg border px-2 py-1 text-[11px] outline-none"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                  >
                    <option value="all">全部主体</option>
                    <option value="agent_mcp">agent_mcp</option>
                    <option value="human_ui">human_ui</option>
                    <option value="workflow">workflow</option>
                  </select>
                  <select
                    value={auditDecisionFilter}
                    onChange={(e) => setAuditDecisionFilter(e.target.value)}
                    aria-label="按决策筛选"
                    className="rounded-lg border px-2 py-1 text-[11px] outline-none"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
                  >
                    <option value="all">全部决策</option>
                    <option value="blocked">blocked</option>
                    <option value="toctou_rejected">toctou_rejected</option>
                    <option value="executed">executed</option>
                    <option value="prod_write_unlocked">prod_write_unlocked</option>
                    <option value="pending_approval">pending_approval</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleLoadAudit()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <RefreshCw className={`h-3 w-3 ${auditBusy ? 'animate-spin' : ''}`} />
                    刷新
                  </button>
                </div>
              </div>

              {auditEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed px-4 py-8 text-center text-xs" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                  暂无匹配的 SQL 安全审计记录。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {auditEntries.map((row) => {
                    const isBlocked =
                      row.decision === 'blocked' ||
                      row.decision === 'toctou_rejected' ||
                      row.decision === 'blocked_approval_required';
                    const isWarn = row.decision === 'prod_write_unlocked';
                    return (
                      <div
                        key={row.id}
                        className="space-y-1 rounded-lg border p-2.5 text-[11px]"
                        style={{
                          borderColor: isBlocked
                            ? 'rgba(239,68,68,0.4)'
                            : isWarn
                              ? 'rgba(245,158,11,0.45)'
                              : 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-surface)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                              {row.connectionName}
                            </span>
                            <span className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[9.5px] dark:bg-white/10">
                              {row.actor || 'unknown'}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
                                row.environment === 'prod'
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                  : 'bg-black/5 dark:bg-white/10'
                              }`}
                            >
                              {row.environment || 'dev'}
                            </span>
                            <span className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[9.5px] dark:bg-white/10">
                              {row.action}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                                isBlocked
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                  : isWarn
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-blue-500/12 text-blue-600 dark:text-blue-300'
                              }`}
                            >
                              {row.decision}
                            </span>
                            {row.maskedCount > 0 && (
                              <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                脱敏 {row.maskedCount}
                              </span>
                            )}
                          </div>
                          <span style={{ color: 'var(--mo-fg-muted)' }}>
                            {row.entryHash ? `${row.entryHash.slice(0, 8)}… · ` : ''}
                            {row.elapsedMs}ms · {new Date(row.tsMs).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="truncate font-mono opacity-80" title={row.sqlPreview}>
                          {row.sqlPreview}
                        </div>
                        {row.error && <div className="text-red-500">{row.error}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
    </div>
  );

  if (isPage) return panel;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px] dark:bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {panel}
    </div>
  );
}
