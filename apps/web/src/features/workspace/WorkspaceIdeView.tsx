import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  Copy,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  GitCompare,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiRequest, getStoredToken } from '../../lib/api';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';

interface AgentSession {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  providerId: string | null;
  workingDir: string | null;
  status: string;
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
  senderName: string | null;
  contentText: string | null;
  usageJson: string | null;
  createdAt: number;
}

interface SessionDetailView {
  session: SessionView;
  messages: SessionMessage[];
}

interface CustomProviderOption {
  id: string;
  name: string;
  protocolType: string;
  enabled: boolean;
}

interface CatalogSummary {
  customProviders: CustomProviderOption[];
}

interface DiscoveredLocalModel {
  id: string;
  displayName: string;
  runtime: string;
  baseUrl: string;
  parameterSize?: string | null;
}

interface LocalDiscoveryReport {
  models: DiscoveredLocalModel[];
}

interface FileEntry {
  relativePath: string;
  name: string;
  isDir: boolean;
  sizeBytes: number;
}

interface FileReadResult {
  relativePath: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
}

interface GitContextInfo {
  repoRoot: string;
  branch: string;
  headCommit: string;
  dirty: boolean;
  changedFiles: string[];
}

interface GitDiffResult {
  repoRoot: string;
  staged: boolean;
  diffText: string;
}

interface ShellExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  blocked: boolean;
  blockedReason: string | null;
}

const HARNESS_OPTIONS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'pi', label: 'Pi' },
  { id: 'acp', label: 'ACP' },
  { id: 'agentscope', label: 'AgentScope' },
];

const DEFAULT_CWD = '/Users/mate/Codes/mate/mateone';

function parseUsageBadge(usageJson: string | null): { live: boolean; engine: string } | null {
  if (!usageJson) return null;
  try {
    const parsed = JSON.parse(usageJson) as { live?: boolean; engine?: string };
    return {
      live: Boolean(parsed.live),
      engine: typeof parsed.engine === 'string' ? parsed.engine : 'harness',
    };
  } catch {
    return null;
  }
}

function deriveSessionTitle(prompt: string): string {
  const oneLine = prompt.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= 36) return oneLine || 'New Chat';
  return `${oneLine.slice(0, 36)}...`;
}

function CopyMessageButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
    </button>
  );
}

export function WorkspaceIdeView({
  initialSessionId = null,
  onSessionChange,
}: {
  initialSessionId?: string | null;
  onSessionChange?: (sessionId: string | null) => void;
}) {
  const { t } = useI18n();

  // Layout panels
  const [historyOpen, setHistoryOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');

  // Session & model state
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);

  // Composer & execution preferences
  const [activeHarness, setActiveHarness] = useState('claude-code');
  const [modelSelection, setModelSelection] = useState('auto');
  const [workspaceRoot, setWorkspaceRoot] = useState(DEFAULT_CWD);
  const [showCwdEditor, setShowCwdEditor] = useState(false);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [streamBuffer, setStreamBuffer] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const skipNextDetailLoadRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Right Inspector state
  const [inspectorTab, setInspectorTab] = useState<'files' | 'diff' | 'terminal'>('files');
  const [fileFilter, setFileFilter] = useState('');
  const [fileEntries, setFileEntries] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileReadResult | null>(null);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [gitContext, setGitContext] = useState<GitContextInfo | null>(null);
  const [diffStaged, setDiffStaged] = useState(false);
  const [diffResult, setDiffResult] = useState<GitDiffResult | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);

  const [termCmd, setTermCmd] = useState('git status -s');
  const [termRunning, setTermRunning] = useState(false);
  const [termOutput, setTermOutput] = useState<ShellExecResult | null>(null);
  const [termError, setTermError] = useState<string | null>(null);

  // Sync external initialSessionId (e.g. from URL ?session= or clicking "+ 新建对话")
  useEffect(() => {
    setSelectedId(initialSessionId ?? null);
    if (!initialSessionId) {
      setDetail(null);
      setChatError(null);
    }
  }, [initialSessionId]);

  const loadSessionsAndModels = useCallback(async () => {
    const [grouped, cat, disc] = await Promise.all([
      apiRequest<InboxGroupedView>('/api/v1/sessions/inbox'),
      apiRequest<CatalogSummary>('/api/v1/models/catalog'),
      apiRequest<LocalDiscoveryReport>('/api/v1/models/discovery/local').catch(() => ({ models: [] })),
    ]);
    const combined = [...grouped.inbox, ...grouped.working, ...grouped.snoozed, ...grouped.archived]
      .sort((a, b) => b.session.updatedAt - a.session.updatedAt);
    setSessions(combined);
    setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    setLocalModels(disc.models ?? []);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const d = await apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`);
    setDetail(d);
    setActiveHarness(d.session.session.harnessKind);
    const cwd = d.session.session.workingDir;
    if (cwd && cwd !== '.' && cwd.trim()) {
      setWorkspaceRoot(cwd.trim());
    }
  }, []);

  useEffect(() => {
    void loadSessionsAndModels();
  }, [loadSessionsAndModels]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    if (skipNextDetailLoadRef.current) {
      skipNextDetailLoadRef.current = false;
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detail?.messages.length, optimisticUserText, streamBuffer]);

  const selectSession = useCallback(
    (sid: string | null) => {
      setChatError(null);
      setSelectedId(sid);
      if (!sid) {
        setDetail(null);
      }
      onSessionChange?.(sid);
      setTimeout(() => textareaRef.current?.focus(), 0);
    },
    [onSessionChange],
  );

  const handleDeleteSession = async (sid: string) => {
    await apiRequest(`/api/v1/sessions/${sid}`, { method: 'DELETE' });
    if (selectedId === sid) {
      selectSession(null);
    }
    await loadSessionsAndModels();
  };

  const handleHandoff = async (targetHarness: string) => {
    setActiveHarness(targetHarness);
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/handoff`, {
      method: 'POST',
      body: JSON.stringify({ targetHarness, summaryText: `Switched in Chat to ${targetHarness}` }),
    });
    await Promise.all([loadDetail(selectedId), loadSessionsAndModels()]);
  };

  const resolveModelOverrides = (): { providerId?: string; modelId?: string } => {
    if (modelSelection === 'auto') {
      return {};
    }
    if (modelSelection === 'none') {
      return { providerId: 'none' };
    }
    if (modelSelection.startsWith('local::')) {
      return { providerId: 'local-auto', modelId: modelSelection.slice('local::'.length) };
    }
    if (modelSelection.startsWith('custom::')) {
      return { providerId: modelSelection.slice('custom::'.length) };
    }
    return {};
  };

  const handleSendStream = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? draft).trim();
    if (!prompt || streaming) return;

    if (!promptOverride) {
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    setChatError(null);
    setOptimisticUserText(prompt);
    setStreaming(true);
    setStreamBuffer('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const overrides = resolveModelOverrides();
      let targetSessionId = selectedId;

      if (!targetSessionId) {
        const created = await apiRequest<SessionView>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({
            title: deriveSessionTitle(prompt),
            harnessKind: activeHarness,
            workingDir: workspaceRoot.trim() || '.',
            providerId: overrides.providerId && overrides.providerId !== 'local-auto' && overrides.providerId !== 'none'
              ? overrides.providerId
              : undefined,
            modelId: overrides.modelId,
            imInboxBound: false,
          }),
        });
        targetSessionId = created.session.id;
        skipNextDetailLoadRef.current = true;
        setSelectedId(targetSessionId);
        onSessionChange?.(targetSessionId);
      }

      const token = getStoredToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(`/api/v1/sessions/${targetSessionId}/turns/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt,
          modelId: overrides.modelId,
          providerId: overrides.providerId,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Stream request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let currentEvent = 'message';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

        let idx: number;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const dataLines: string[] = [];
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          const raw = dataLines.join('\n');
          try {
            const parsed = JSON.parse(raw) as { delta?: string; message?: string };
            if (currentEvent === 'delta' && typeof parsed.delta === 'string') {
              setStreamBuffer((prev) => prev + parsed.delta);
            } else if (currentEvent === 'error' && parsed.message) {
              setChatError(parsed.message);
            }
          } catch {
            // ignore non-JSON frames
          }
          currentEvent = 'message';
        }
      }

      await Promise.all([loadDetail(targetSessionId), loadSessionsAndModels()]);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setChatError(e instanceof Error ? e.message : 'Streaming failed');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setOptimisticUserText(null);
      setStreamBuffer('');
    }
  };

  // Inspector loaders
  const loadFiles = useCallback(async () => {
    setFilesError(null);
    try {
      const entries = await apiRequest<FileEntry[]>('/api/v1/workspace/files/tree', {
        method: 'POST',
        body: JSON.stringify({ root: workspaceRoot, maxDepth: 4, maxEntries: 250 }),
      });
      setFileEntries(entries);
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : 'Failed to list files');
      setFileEntries([]);
    }
  }, [workspaceRoot]);

  const loadGitDiff = useCallback(async (staged: boolean) => {
    setDiffError(null);
    try {
      const [ctx, diff] = await Promise.all([
        apiRequest<GitContextInfo>('/api/v1/workspace/git/context', {
          method: 'POST',
          body: JSON.stringify({ repoDir: workspaceRoot }),
        }),
        apiRequest<GitDiffResult>('/api/v1/workspace/git/diff', {
          method: 'POST',
          body: JSON.stringify({ repoDir: workspaceRoot, staged }),
        }),
      ]);
      setGitContext(ctx);
      setDiffResult(diff);
    } catch (e) {
      setDiffError(e instanceof Error ? e.message : 'Failed to load git diff');
    }
  }, [workspaceRoot]);

  useEffect(() => {
    if (!inspectorOpen) return;
    if (inspectorTab === 'files') {
      void loadFiles();
    } else if (inspectorTab === 'diff') {
      void loadGitDiff(diffStaged);
    }
  }, [inspectorOpen, inspectorTab, diffStaged, loadFiles, loadGitDiff]);

  const handleOpenFile = async (relativePath: string) => {
    setFilesError(null);
    try {
      const res = await apiRequest<FileReadResult>('/api/v1/workspace/files/read', {
        method: 'POST',
        body: JSON.stringify({ root: workspaceRoot, path: relativePath, maxBytes: 128 * 1024 }),
      });
      setSelectedFile(res);
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : 'Failed to read file');
    }
  };

  const handleRunCommand = async (cmdOverride?: string) => {
    const cmd = (cmdOverride ?? termCmd).trim();
    if (!cmd) return;
    if (cmdOverride) setTermCmd(cmdOverride);
    setTermRunning(true);
    setTermError(null);
    try {
      const res = await apiRequest<ShellExecResult>('/api/v1/workspace/exec', {
        method: 'POST',
        body: JSON.stringify({ root: workspaceRoot, command: cmd, timeoutSecs: 15 }),
      });
      setTermOutput(res);
    } catch (e) {
      setTermError(e instanceof Error ? e.message : 'Command execution failed');
    } finally {
      setTermRunning(false);
    }
  };

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => s.session.title.toLowerCase().includes(q));
  }, [sessions, sessionSearch]);

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return fileEntries
      .filter((f) => !f.isDir && (!q || f.relativePath.toLowerCase().includes(q)))
      .slice(0, 120);
  }, [fileEntries, fileFilter]);

  const persistedMessages =
    detail && detail.session.session.id === selectedId ? detail.messages : [];
  const showWelcome =
    persistedMessages.length === 0 && !optimisticUserText && !streaming;

  const starters = [
    t('chat.starter1'),
    t('chat.starter2'),
    t('chat.starter3'),
    t('chat.starter4'),
  ];

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* Left Conversation History Rail */}
      {historyOpen && (
        <aside
          className="hidden w-60 shrink-0 flex-col border-r md:flex"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div
            className="flex h-12 shrink-0 items-center gap-1.5 border-b px-2.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div
              className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder={t('chat.searchSessions')}
                className="w-full min-w-0 bg-transparent text-xs outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => selectSession(null)}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)' }}
              title={t('chat.newChat')}
              aria-label={t('chat.newChat')}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void loadSessionsAndModels()}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)' }}
              title={t('common.refresh')}
              aria-label={t('common.refresh')}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
            {filteredSessions.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('chat.noSessions')}
              </div>
            ) : (
              filteredSessions.map((item) => {
                const active = item.session.id === selectedId;
                return (
                  <div
                    key={item.session.id}
                    className={`group flex h-8 items-center justify-between gap-1 rounded-lg px-2.5 text-xs ${
                      active ? '' : 'mo-hover'
                    }`}
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => selectSession(item.session.id)}
                      className="min-w-0 flex-1 cursor-pointer truncate text-left"
                    >
                      {item.session.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(item.session.id)}
                      className="hidden shrink-0 cursor-pointer rounded p-0.5 text-red-400 hover:bg-red-500/10 group-hover:block"
                      aria-label={`Delete ${item.session.title}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Center Conversational Canvas */}
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <div
          className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border md:inline-flex"
              style={{ borderColor: 'var(--mo-border-default)' }}
              title={t('chat.toggleHistory')}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => selectSession(null)}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border md:hidden"
              style={{ borderColor: 'var(--mo-border-default)' }}
              title={t('chat.newChat')}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <span className="truncate text-sm font-medium">
              {detail?.session.session.title ?? t('chat.newChat')}
            </span>
            <select
              value={activeHarness}
              onChange={(e) => void handleHandoff(e.target.value)}
              className="mo-hover h-7 shrink-0 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label="Agent Harness"
            >
              {HARNESS_OPTIONS.map((h) => (
                <option key={h.id} value={h.id} style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                  {h.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
              inspectorOpen ? '' : 'mo-hover'
            }`}
            style={{
              backgroundColor: inspectorOpen ? 'var(--mo-bg-elevated)' : 'transparent',
              borderColor: inspectorOpen ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              color: inspectorOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <PanelRight className="h-3.5 w-3.5 shrink-0" />
            <span>{t('chat.toggleInspector')}</span>
          </button>
        </div>

        {/* Scrollable Message Stream */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 py-6">
            {showWelcome ? (
              <div className="my-auto flex flex-col items-center justify-center py-8 text-center">
                <div
                  className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Sparkles className="h-6 w-6" />
                </div>
                <h1 className="text-2xl font-semibold tracking-tight">{t('chat.welcomeTitle')}</h1>
                <p className="mt-2 max-w-lg text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('chat.welcomeSubtitle')}
                </p>

                <div className="mt-7 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
                  {starters.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => void handleSendStream(promptText)}
                      className="cursor-pointer rounded-xl border p-3.5 text-left text-xs leading-relaxed transition-colors hover:border-blue-500/60"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6 pb-4">
                {persistedMessages.map((m) => {
                  if (m.role === 'user') {
                    return (
                      <div key={m.id} className="flex justify-end">
                        <div
                          className="max-w-[82%] rounded-2xl border px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                          style={{
                            backgroundColor: 'var(--mo-bg-elevated)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {m.contentText}
                        </div>
                      </div>
                    );
                  }
                  const badge = parseUsageBadge(m.usageJson);
                  return (
                    <div key={m.id} className="flex items-start gap-3">
                      <div
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        <Bot className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2 text-sm">
                        <RichAnswerCard content={m.contentText ?? ''} />
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          <CopyMessageButton text={m.contentText ?? ''} />
                          {badge && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] ${
                                badge.live ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-500/15 text-blue-400'
                              }`}
                            >
                              <Zap className="h-2.5 w-2.5" />
                              {badge.live ? t('workspace.liveBadge') : t('workspace.fallbackBadge')} · {badge.engine}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {optimisticUserText && (
                  <div className="flex justify-end">
                    <div
                      className="max-w-[82%] rounded-2xl border px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {optimisticUserText}
                    </div>
                  </div>
                )}

                {streaming && (
                  <div className="flex items-start gap-3">
                    <div
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-accent-primary)',
                      }}
                    >
                      <Bot className="h-3.5 w-3.5 animate-pulse" style={{ color: 'var(--mo-accent-primary)' }} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                      {streamBuffer ? (
                        <RichAnswerCard content={streamBuffer} isStreaming />
                      ) : (
                        <div className="py-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                          ● ● ●
                        </div>
                      )}
                      <div className="text-[11px] text-blue-400">{t('workspace.streaming')}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {chatError && (
              <div className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-400">
                {chatError}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Bottom Floating Rounded Composer */}
        <div className="shrink-0 px-4 pb-4 pt-2">
          <div
            className="mx-auto max-w-3xl rounded-2xl border p-3 shadow-sm transition-colors focus-within:border-blue-500/70"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <textarea
              ref={textareaRef}
              rows={2}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSendStream();
                }
              }}
              placeholder={t('chat.inputPlaceholder')}
              className="max-h-44 w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                <select
                  value={modelSelection}
                  onChange={(e) => setModelSelection(e.target.value)}
                  className="mo-hover h-7 min-w-0 max-w-[200px] truncate rounded-lg border px-2 text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <option value="auto" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                    {t('workspace.providerAuto')}
                  </option>
                  {localModels.map((m) => (
                    <option
                      key={`local-${m.runtime}-${m.id}`}
                      value={`local::${m.id}`}
                      style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                    >
                      Ollama: {m.displayName}
                    </option>
                  ))}
                  {providers.map((p) => (
                    <option
                      key={`custom-${p.id}`}
                      value={`custom::${p.id}`}
                      style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                    >
                      {p.name} ({p.protocolType})
                    </option>
                  ))}
                  <option value="none" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                    {t('workspace.providerFallback')}
                  </option>
                </select>

                <button
                  type="button"
                  onClick={() => setShowCwdEditor((v) => !v)}
                  className="mo-hover inline-flex h-7 max-w-[130px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 font-mono text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                  title={workspaceRoot}
                >
                  <Folder className="h-3 w-3 shrink-0" />
                  <span className="truncate">{workspaceRoot.split('/').pop() || workspaceRoot}</span>
                </button>
              </div>

              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-red-500/90 px-3 text-xs font-medium text-white"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>{t('common.stop')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!draft.trim()}
                  onClick={() => void handleSendStream()}
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  aria-label={t('common.send')}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {showCwdEditor && (
              <div className="mt-2 flex items-center gap-2 border-t pt-2" style={{ borderColor: 'var(--mo-border-default)' }}>
                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  CWD:
                </span>
                <input
                  value={workspaceRoot}
                  onChange={(e) => setWorkspaceRoot(e.target.value)}
                  className="flex-1 rounded border px-2 py-1 font-mono text-[11px]"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Right Slide-Over Cindy Workspace Drawer (Files / Git Diff / Terminal) */}
      {inspectorOpen && (
        <aside
          className="flex w-96 shrink-0 flex-col border-l"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div
            className="flex h-12 shrink-0 items-center gap-1 border-b px-2.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            {([
              { id: 'files', label: t('workspace.tab.files'), icon: FolderOpen },
              { id: 'diff', label: t('workspace.tab.diff'), icon: GitCompare },
              { id: 'terminal', label: t('workspace.tab.terminal'), icon: Terminal },
            ] as const).map((tab) => {
              const Icon = tab.icon;
              const active = inspectorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap ${
                    active ? '' : 'mo-hover'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
            <div className="flex gap-1.5">
              <input
                value={workspaceRoot}
                onChange={(e) => setWorkspaceRoot(e.target.value)}
                placeholder={t('workspace.filesRootPlaceholder')}
                className="h-7 flex-1 rounded-lg border px-2.5 font-mono text-[11px] outline-none"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <button
                type="button"
                onClick={() => {
                  if (inspectorTab === 'files') void loadFiles();
                  if (inspectorTab === 'diff') void loadGitDiff(diffStaged);
                }}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
                style={{ borderColor: 'var(--mo-border-default)' }}
                aria-label={t('common.refresh')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

          {inspectorTab === 'files' && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <input
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder={t('workspace.filesFilterPlaceholder')}
                className="rounded-lg border px-2.5 py-1 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              {filesError && (
                <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                  {filesError}
                </div>
              )}
              <div
                className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                {filteredFiles.map((f) => (
                  <button
                    key={f.relativePath}
                    type="button"
                    onClick={() => void handleOpenFile(f.relativePath)}
                    className="mo-hover flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px]"
                    style={{
                      color: selectedFile?.relativePath === f.relativePath ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <FileCode2 className="h-3 w-3 shrink-0 opacity-70" />
                      <span className="truncate">{f.relativePath}</span>
                    </span>
                    <span className="ml-2 shrink-0 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {f.sizeBytes}B
                    </span>
                  </button>
                ))}
              </div>
              <div
                className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                {selectedFile ? (
                  <>
                    <div
                      className="mb-2 flex items-center justify-between border-b pb-1 text-[10px]"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      <span>{selectedFile.relativePath}</span>
                      <span>
                        {selectedFile.sizeBytes} bytes {selectedFile.truncated ? '(truncated)' : ''}
                      </span>
                    </div>
                    <pre className="whitespace-pre-wrap break-words leading-5">{selectedFile.content}</pre>
                  </>
                ) : (
                  <div className="py-6 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('workspace.selectFileHint')}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'diff' && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              {diffError && (
                <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                  {diffError}
                </div>
              )}
              <div className="flex items-center justify-between text-xs">
                <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                  <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{gitContext?.branch ?? 'main'}</span>
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    ({gitContext?.headCommit?.slice(0, 7) ?? 'HEAD'})
                  </span>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setDiffStaged(false)}
                    className="cursor-pointer rounded border px-2 py-0.5 text-[11px]"
                    style={{
                      borderColor: !diffStaged ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    }}
                  >
                    {t('workspace.diffUnstaged')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffStaged(true)}
                    className="cursor-pointer rounded border px-2 py-0.5 text-[11px]"
                    style={{
                      borderColor: diffStaged ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    }}
                  >
                    {t('workspace.diffStaged')}
                  </button>
                </div>
              </div>
              <div
                className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                {diffResult?.diffText ? (
                  diffResult.diffText.split(/\r?\n/).map((line, idx) => {
                    const color = line.startsWith('+')
                      ? '#4ade80'
                      : line.startsWith('-')
                        ? '#f87171'
                        : line.startsWith('@@')
                          ? '#38bdf8'
                          : 'var(--mo-fg-primary)';
                    return (
                      <div key={idx} style={{ color }}>
                        {line}
                      </div>
                    );
                  })
                ) : (
                  <div className="py-6 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('workspace.diffClean')}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'terminal' && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap gap-1">
                {['git status -s', 'pwd', 'ls -la'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => void handleRunCommand(preset)}
                    className="cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={termCmd}
                  onChange={(e) => setTermCmd(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleRunCommand()}
                  placeholder={t('workspace.terminalPlaceholder')}
                  className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                />
                <button
                  type="button"
                  disabled={termRunning}
                  onClick={() => void handleRunCommand()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('workspace.terminalRun')}
                </button>
              </div>
              {termError && (
                <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                  {termError}
                </div>
              )}
              {termOutput?.blocked && (
                <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    {t('workspace.terminalBlocked')}: {termOutput.blockedReason}
                  </span>
                </div>
              )}
              <div
                className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                {termOutput ? (
                  <>
                    <div
                      className="mb-2 flex items-center justify-between text-[10px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <span>exit {termOutput.exitCode}</span>
                      <span>{termOutput.durationMs}ms</span>
                    </div>
                    {termOutput.stdout && <pre className="whitespace-pre-wrap text-emerald-500">{termOutput.stdout}</pre>}
                    {termOutput.stderr && <pre className="mt-1 whitespace-pre-wrap text-red-500">{termOutput.stderr}</pre>}
                  </>
                ) : (
                  <div className="py-6 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    $ _
                  </div>
                )}
              </div>
            </div>
          )}
          </div>
        </aside>
      )}
    </div>
  );
}
