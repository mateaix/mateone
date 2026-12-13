import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCompare,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Shuffle,
  Square,
  Terminal,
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
  { id: 'pi', label: 'Pi Coding Agent' },
  { id: 'acp', label: 'ACP Protocol' },
  { id: 'agentscope', label: 'AgentScope Java' },
];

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

export function WorkspaceIdeView({ initialSessionId = null }: { initialSessionId?: string | null }) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newHarness, setNewHarness] = useState('claude-code');
  const [newCwd, setNewCwd] = useState('/Users/mate/Codes/mate/mateone');

  const [providerOverride, setProviderOverride] = useState<string>('auto');
  const [modelOverride, setModelOverride] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamBuffer, setStreamBuffer] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Right Inspector state
  const [inspectorTab, setInspectorTab] = useState<'files' | 'diff' | 'terminal'>('files');
  const [workspaceRoot, setWorkspaceRoot] = useState('/Users/mate/Codes/mate/mateone');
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

  useEffect(() => {
    if (initialSessionId) {
      setSelectedId(initialSessionId);
    }
  }, [initialSessionId]);

  const loadSessions = useCallback(async () => {
    const [grouped, cat] = await Promise.all([
      apiRequest<InboxGroupedView>('/api/v1/sessions/inbox'),
      apiRequest<CatalogSummary>('/api/v1/models/catalog'),
    ]);
    const combined = [...grouped.inbox, ...grouped.working, ...grouped.snoozed, ...grouped.archived];
    setSessions(combined);
    setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    setSelectedId((prev) => prev ?? combined[0]?.session.id ?? null);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const d = await apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`);
    setDetail(d);
    const cwd = d.session.session.workingDir;
    if (cwd && cwd !== '.' && cwd.trim()) {
      setWorkspaceRoot(cwd.trim());
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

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
    if (inspectorTab === 'files') {
      void loadFiles();
    } else if (inspectorTab === 'diff') {
      void loadGitDiff(diffStaged);
    }
  }, [inspectorTab, diffStaged, loadFiles, loadGitDiff]);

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

  const handleCreateSession = async () => {
    if (!newTitle.trim()) return;
    const created = await apiRequest<SessionView>('/api/v1/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: newTitle.trim(),
        harnessKind: newHarness,
        workingDir: newCwd.trim() || '.',
        providerId: providerOverride !== 'auto' && providerOverride !== 'none' ? providerOverride : undefined,
        modelId: modelOverride.trim() || undefined,
        imInboxBound: false,
      }),
    });
    setNewTitle('');
    setSelectedId(created.session.id);
    await loadSessions();
    await loadDetail(created.session.id);
  };

  const handleHandoff = async (targetHarness: string) => {
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/handoff`, {
      method: 'POST',
      body: JSON.stringify({ targetHarness, summaryText: `Switched in Workspace to ${targetHarness}` }),
    });
    await Promise.all([loadDetail(selectedId), loadSessions()]);
  };

  const handleSendStream = async () => {
    if (!selectedId || !draft.trim() || streaming) return;
    const prompt = draft.trim();
    setDraft('');
    setChatError(null);
    setStreaming(true);
    setStreamBuffer('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = getStoredToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`/api/v1/sessions/${selectedId}/turns/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt,
          modelId: modelOverride.trim() || undefined,
          providerId: providerOverride === 'auto' ? undefined : providerOverride,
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
      await Promise.all([loadDetail(selectedId), loadSessions()]);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setChatError(e instanceof Error ? e.message : 'Streaming failed');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStreamBuffer('');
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

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return fileEntries
      .filter((f) => !f.isDir && (!q || f.relativePath.toLowerCase().includes(q)))
      .slice(0, 120);
  }, [fileEntries, fileFilter]);

  return (
    <div className="mx-auto grid h-full max-w-[1440px] gap-4 xl:grid-cols-12">
      {/* Left Pane: Sessions */}
      <div
        className="flex flex-col rounded-xl border p-3.5 xl:col-span-3"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">{t('workspace.title')}</h2>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('workspace.sessions')} ({sessions.length})
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSessions()}
            className="cursor-pointer rounded-lg border p-1.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mb-3 space-y-2 border-b pb-3" style={{ borderColor: 'var(--mo-border-default)' }}>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={t('workspace.newTaskPlaceholder')}
            className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <input
            value={newCwd}
            onChange={(e) => setNewCwd(e.target.value)}
            placeholder={t('workspace.cwdPlaceholder')}
            className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px]"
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
              onClick={() => void handleCreateSession()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('common.new')}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto">
          {sessions.map((item) => {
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
                <div className="mt-1 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {item.session.workingDir || '.'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Center Pane: Live Streaming Chat */}
      <div
        className="flex flex-col rounded-xl border p-4 xl:col-span-5"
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
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">{detail.session.session.title}</h3>
                <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {detail.session.session.id} · {detail.session.session.workingDir || '.'}
                </div>
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs" style={{ borderColor: 'var(--mo-border-default)' }}>
                <Shuffle className="h-3.5 w-3.5 text-blue-400" />
                <select
                  value={detail.session.session.harnessKind}
                  onChange={(e) => void handleHandoff(e.target.value)}
                  className="bg-transparent text-xs outline-none"
                >
                  {HARNESS_OPTIONS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Provider / Model bar */}
            <div className="mb-3 grid gap-2 sm:grid-cols-2">
              <select
                value={providerOverride}
                onChange={(e) => setProviderOverride(e.target.value)}
                className="rounded-lg border px-2.5 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <option value="auto">{t('workspace.providerAuto')}</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.protocolType})
                  </option>
                ))}
                <option value="none">{t('workspace.providerFallback')}</option>
              </select>
              <input
                value={modelOverride}
                onChange={(e) => setModelOverride(e.target.value)}
                placeholder={t('workspace.modelPlaceholder')}
                className="rounded-lg border px-2.5 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
            </div>

            {chatError && (
              <div className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-red-400">
                {chatError}
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto py-1">
              {detail.messages.length === 0 && !streaming ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('workspace.emptyMessages')}
                </div>
              ) : (
                detail.messages.map((m) => {
                  const badge = parseUsageBadge(m.usageJson);
                  return (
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
                        <span className="flex items-center gap-1.5">
                          {badge && (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 ${
                                badge.live ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-500/15 text-blue-400'
                              }`}
                            >
                              <Zap className="h-2.5 w-2.5" />
                              {badge.live ? t('workspace.liveBadge') : t('workspace.fallbackBadge')}
                            </span>
                          )}
                          <span>{m.senderName ?? m.harnessKind ?? 'default'} · #{m.seq}</span>
                        </span>
                      </div>
                      {m.role === 'assistant' ? (
                        <RichAnswerCard content={m.contentText ?? ''} />
                      ) : (
                        <div className="whitespace-pre-wrap">{m.contentText}</div>
                      )}
                    </div>
                  );
                })
              )}

              {streaming && (
                <div
                  className="rounded-lg border border-blue-500/40 p-3 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <div className="mb-1 flex items-center justify-between text-[10px] text-blue-400">
                    <span className="font-semibold uppercase">ASSISTANT</span>
                    <span>{t('workspace.streaming')}</span>
                  </div>
                  <RichAnswerCard content={streamBuffer || '...'} />
                </div>
              )}
            </div>

            <div className="mt-3 flex gap-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSendStream()}
                placeholder={`Message ${detail.session.session.harnessKind}...`}
                className="flex-1 rounded-lg border px-3 py-2 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-500/80 px-4 py-2 text-xs font-medium text-white"
                >
                  <Square className="h-3.5 w-3.5" />
                  {t('common.stop')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSendStream()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Send className="h-3.5 w-3.5" />
                  {t('common.send')}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Right Pane: Files / Git Diff / Guarded Terminal */}
      <div
        className="flex flex-col rounded-xl border p-3.5 xl:col-span-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="mb-3 flex items-center gap-1.5">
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
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                  borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mb-3 flex gap-1.5">
          <input
            value={workspaceRoot}
            onChange={(e) => setWorkspaceRoot(e.target.value)}
            placeholder={t('workspace.filesRootPlaceholder')}
            className="flex-1 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <button
            type="button"
            onClick={() => {
              if (inspectorTab === 'files') void loadFiles();
              if (inspectorTab === 'diff') void loadGitDiff(diffStaged);
            }}
            className="cursor-pointer rounded-lg border px-2.5 py-1 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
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
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
              {filteredFiles.map((f) => (
                <button
                  key={f.relativePath}
                  type="button"
                  onClick={() => void handleOpenFile(f.relativePath)}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] hover:bg-white/5"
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
                  <div className="mb-2 flex items-center justify-between border-b pb-1 text-[10px]" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                    <span>{selectedFile.relativePath}</span>
                    <span>{selectedFile.sizeBytes} bytes {selectedFile.truncated ? '(truncated)' : ''}</span>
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
                <span>{t('workspace.terminalBlocked')}: {termOutput.blockedReason}</span>
              </div>
            )}
            <div
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
            >
              {termOutput ? (
                <>
                  <div className="mb-2 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>exit {termOutput.exitCode}</span>
                    <span>{termOutput.durationMs}ms</span>
                  </div>
                  {termOutput.stdout && <pre className="whitespace-pre-wrap text-emerald-300">{termOutput.stdout}</pre>}
                  {termOutput.stderr && <pre className="mt-1 whitespace-pre-wrap text-red-400">{termOutput.stderr}</pre>}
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
    </div>
  );
}
