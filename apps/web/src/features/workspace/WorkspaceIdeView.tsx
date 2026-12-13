import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Bot,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  GitCompare,
  PanelLeft,
  PanelRight,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Search,
  ShieldAlert,
  Slash,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, getStoredToken } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import {
  detectComposerTrigger,
  filterAtResources,
  mergeAndFilterSlashCommands,
  replaceTriggerRange,
  type AtResourceItem,
  type AttachedContextChip,
  type BotSummary,
  type MemorySummary,
  type SkillSummary,
  type SlashCommandItem,
} from './composerPalette';
import { AtMentionPopover, SlashCommandPopover } from './ComposerPalettes';
import { MessageActionBar } from './MessageActionBar';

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

function parseUserDisplayParts(raw: string): {
  attachments: Array<{ kind: string; label: string }>;
  bodyText: string;
} {
  const attachments: Array<{ kind: string; label: string }> = [];
  const tagPattern =
    /<(file|git-diff|attached-file|companion|memory)\b([^>]*)>[\s\S]*?<\/\1>\s*/g;
  const body = raw
    .replace(tagPattern, (_full, tag: string, attrs: string) => {
      const attrMatch = /(?:path|name|title)="([^"]*)"/.exec(attrs);
      const label = attrMatch?.[1] || tag;
      attachments.push({ kind: tag, label });
      return '';
    })
    .trim();
  return { attachments, bodyText: body || raw };
}

function readDraftStorage(sessionId: string | null): string {
  try {
    return localStorage.getItem(`mateone.draft.${sessionId ?? 'new'}`) ?? '';
  } catch {
    return '';
  }
}

function writeDraftStorage(sessionId: string | null, text: string): void {
  try {
    const key = `mateone.draft.${sessionId ?? 'new'}`;
    if (text) {
      localStorage.setItem(key, text);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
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
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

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
  const [draft, setDraft] = useState(() => readDraftStorage(initialSessionId));
  const [caretPos, setCaretPos] = useState(0);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [quotedText, setQuotedText] = useState<string | null>(null);
  const [attachedChips, setAttachedChips] = useState<AttachedContextChip[]>([]);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [bots, setBots] = useState<BotSummary[]>([]);
  const [memories, setMemories] = useState<MemorySummary[]>([]);
  const [paletteFiles, setPaletteFiles] = useState<FileEntry[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [streamBuffer, setStreamBuffer] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const skipNextDetailLoadRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === '\\') {
        e.preventDefault();
        setInspectorOpen((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === 'b') {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea') {
          e.preventDefault();
          setHistoryOpen((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
    const nextId = initialSessionId ?? null;
    setSelectedId(nextId);
    setDraft(readDraftStorage(nextId));
    setQuotedText(null);
    setAttachedChips([]);
    if (!nextId) {
      setDetail(null);
      setChatError(null);
    }
  }, [initialSessionId]);

  useEffect(() => {
    writeDraftStorage(selectedId, draft);
  }, [selectedId, draft]);

  const loadSessionsAndModels = useCallback(async () => {
    const [grouped, cat, disc, skillList, botList, memList] = await Promise.all([
      apiRequest<InboxGroupedView>('/api/v1/sessions/inbox'),
      apiRequest<CatalogSummary>('/api/v1/models/catalog'),
      apiRequest<LocalDiscoveryReport>('/api/v1/models/discovery/local').catch(() => ({ models: [] })),
      apiRequest<SkillSummary[]>('/api/v1/skills').catch(() => []),
      apiRequest<BotSummary[]>('/api/v1/bots').catch(() => []),
      apiRequest<MemorySummary[]>('/api/v1/memory').catch(() => []),
    ]);
    const combined = [...grouped.inbox, ...grouped.working, ...grouped.snoozed, ...grouped.archived]
      .sort((a, b) => b.session.updatedAt - a.session.updatedAt);
    setSessions(combined);
    setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    setLocalModels(disc.models ?? []);
    setSkills(skillList);
    setBots(botList);
    setMemories(memList);
  }, []);

  useEffect(() => {
    apiRequest<FileEntry[]>('/api/v1/workspace/files/tree', {
      method: 'POST',
      body: JSON.stringify({ root: workspaceRoot, maxDepth: 4, maxEntries: 250 }),
    })
      .then((entries) => setPaletteFiles(entries.filter((e) => !e.isDir)))
      .catch(() => setPaletteFiles([]));
  }, [workspaceRoot]);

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
      setDraft(readDraftStorage(sid));
      setQuotedText(null);
      setAttachedChips([]);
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

  const handleRenameSession = async (sid: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    setEditingSessionId(null);
    if (!trimmed) return;
    try {
      const updated = await apiRequest<SessionView>(`/api/v1/sessions/${sid}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      setSessions((prev) =>
        prev.map((item) => (item.session.id === sid ? updated : item)),
      );
      setDetail((prev) =>
        prev && prev.session.session.id === sid ? { ...prev, session: updated } : prev,
      );
    } catch (e) {
      setChatError(e instanceof Error ? e.message : 'Rename failed');
    }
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

  const resolveAttachedContext = async (chips: AttachedContextChip[]): Promise<string> => {
    if (chips.length === 0) return '';
    const sections = await Promise.all(
      chips.map(async (chip) => {
        if (chip.type === 'file' && chip.path) {
          try {
            const res = await apiRequest<FileReadResult>('/api/v1/workspace/files/read', {
              method: 'POST',
              body: JSON.stringify({ root: workspaceRoot, path: chip.path, maxBytes: 16 * 1024 }),
            });
            return `<file path="${res.relativePath}">\n${res.content}\n</file>`;
          } catch {
            return `<file path="${chip.path}">[unreadable]</file>`;
          }
        }
        if (chip.type === 'git-diff') {
          try {
            const diff = await apiRequest<GitDiffResult>('/api/v1/workspace/git/diff', {
              method: 'POST',
              body: JSON.stringify({ repoDir: workspaceRoot, staged: false }),
            });
            return `<git-diff root="${diff.repoRoot}">\n${diff.diffText || '(clean)'}\n</git-diff>`;
          } catch {
            return '<git-diff>[unavailable]</git-diff>';
          }
        }
        if (chip.type === 'local-file') {
          return `<attached-file name="${chip.label}">\n${chip.content ?? ''}\n</attached-file>`;
        }
        if (chip.type === 'bot') {
          return `<companion name="${chip.label}">\n${chip.content ?? ''}\n</companion>`;
        }
        if (chip.type === 'memory') {
          return `<memory title="${chip.label}">\n${chip.content ?? ''}\n</memory>`;
        }
        return '';
      }),
    );
    return sections.filter(Boolean).join('\n\n');
  };

  const handleSendStream = async (
    promptOverride?: string,
    extraChips?: AttachedContextChip[],
  ) => {
    const rawUserText = (promptOverride ?? draft).trim();
    const activeChips = extraChips ?? attachedChips;
    const activeQuote = promptOverride ? null : quotedText;
    if ((!rawUserText && activeChips.length === 0) || streaming) return;

    const displayPrompt =
      rawUserText || activeChips.map((c) => `@${c.label}`).join(' ');

    if (!promptOverride) {
      setDraft('');
      writeDraftStorage(selectedId, '');
      setQuotedText(null);
      setAttachedChips([]);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    setChatError(null);
    setOptimisticUserText(displayPrompt);
    setStreaming(true);
    setStreamBuffer('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const contextBlock = await resolveAttachedContext(activeChips);
      const quoteBlock = activeQuote
        ? activeQuote
            .split(/\r?\n/)
            .slice(0, 8)
            .map((l) => `> ${l}`)
            .join('\n')
        : '';
      const composedPrompt = [
        quoteBlock,
        contextBlock,
        displayPrompt,
      ]
        .filter(Boolean)
        .join('\n\n');

      const overrides = resolveModelOverrides();
      let targetSessionId = selectedId;

      if (!targetSessionId) {
        const created = await apiRequest<SessionView>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({
            title: deriveSessionTitle(displayPrompt),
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
          prompt: composedPrompt,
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

  const handleQuote = useCallback((text: string) => {
    setQuotedText(text.trim());
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, []);

  const handleEditMessage = useCallback((text: string) => {
    setDraft(text);
    setCaretPos(text.length);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = `${Math.min(180, textareaRef.current.scrollHeight)}px`;
      }
    }, 0);
  }, []);

  const handleShareSession = useCallback(async () => {
    if (!selectedId) return;
    const share = await apiRequest<{ shareToken: string }>(`/api/v1/sessions/${selectedId}/shares`, {
      method: 'POST',
      body: JSON.stringify({ visibility: 'link' }),
    });
    const url = `${window.location.origin}/api/v1/shares/${share.shareToken}`;
    await copyTextToClipboard(url);
  }, [selectedId]);

  const handleAttachLocalFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const additions: AttachedContextChip[] = [];
    for (const file of Array.from(fileList).slice(0, 5)) {
      const content = (await file.text()).slice(0, 64 * 1024);
      additions.push({
        key: `local-file:${file.name}:${file.size}`,
        type: 'local-file',
        label: file.name,
        content,
      });
    }
    setAttachedChips((prev) => {
      const existing = new Set(prev.map((c) => c.key));
      return [...prev, ...additions.filter((a) => !existing.has(a.key))];
    });
  };

  // Palette trigger & items
  const trigger = useMemo(() => detectComposerTrigger(draft, caretPos), [draft, caretPos]);

  const slashItems = useMemo(() => {
    if (trigger.kind !== 'slash') return [];
    return mergeAndFilterSlashCommands(skills, trigger.query);
  }, [trigger, skills]);

  const atCatalog = useMemo<AtResourceItem[]>(() => {
    const fixed: AtResourceItem[] = [
      {
        key: 'git-diff:workspace',
        type: 'git-diff',
        name: 'git-diff',
        relPath: 'git-diff',
        subtitle: 'Current working tree diff',
      },
    ];
    const fileItems: AtResourceItem[] = paletteFiles.map((f) => ({
      key: `file:${f.relativePath}`,
      type: 'file',
      name: f.name,
      relPath: f.relativePath,
      subtitle: f.relativePath,
    }));
    const botItems: AtResourceItem[] = bots.map((b) => ({
      key: `bot:${b.id}`,
      type: 'bot',
      name: b.name,
      relPath: `bot/${b.name}`,
      subtitle: `${b.defaultHarness} companion`,
      content: b.rolePrompt ?? undefined,
    }));
    const memItems: AtResourceItem[] = memories.map((m) => ({
      key: `memory:${m.id}`,
      type: 'memory',
      name: m.title,
      relPath: `memory/${m.scope}/${m.title}`,
      subtitle: m.scope,
      content: m.content,
    }));
    return [...fixed, ...fileItems, ...botItems, ...memItems];
  }, [paletteFiles, bots, memories]);

  const atItems = useMemo(() => {
    if (trigger.kind !== 'at') return [];
    return filterAtResources(atCatalog, trigger.query, 12);
  }, [trigger, atCatalog]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [trigger.kind, trigger.kind !== 'none' ? trigger.query : '']);

  const focusComposerAt = (pos: number) => {
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const handleSelectSlash = (cmd: SlashCommandItem) => {
    if (trigger.kind !== 'slash') return;
    const { nextText, nextCaret } = replaceTriggerRange(draft, trigger, '');

    if (cmd.actionKind === 'action') {
      if (cmd.name === 'new') {
        selectSession(null);
        return;
      }
      if (cmd.name === 'files') {
        setInspectorOpen(true);
        setInspectorTab('files');
      } else if (cmd.name === 'diff') {
        setInspectorOpen(true);
        setInspectorTab('diff');
      } else if (cmd.name === 'terminal') {
        setInspectorOpen(true);
        setInspectorTab('terminal');
      } else if (cmd.name === 'clear') {
        setDraft('');
        setCaretPos(0);
        setQuotedText(null);
        setAttachedChips([]);
        focusComposerAt(0);
        return;
      } else if (cmd.name === 'handoff') {
        const idx = HARNESS_OPTIONS.findIndex((h) => h.id === activeHarness);
        const nextH = HARNESS_OPTIONS[(idx + 1) % HARNESS_OPTIONS.length];
        void handleHandoff(nextH.id);
      } else if (cmd.name === 'review') {
        setDraft(nextText);
        setCaretPos(nextCaret);
        void handleSendStream('请结合当前 Git Diff 进行全面代码审查并给出具体修改建议。', [
          { key: 'git-diff:workspace', type: 'git-diff', label: 'git-diff' },
        ]);
        return;
      }
      setDraft(nextText);
      setCaretPos(nextCaret);
      focusComposerAt(nextCaret);
      return;
    }

    const inserted = `${cmd.template ?? ''}`;
    const res = replaceTriggerRange(draft, trigger, inserted);
    setDraft(res.nextText);
    setCaretPos(res.nextCaret);
    focusComposerAt(res.nextCaret);
  };

  const handleSelectAt = (item: AtResourceItem) => {
    if (trigger.kind !== 'at') return;
    const chip: AttachedContextChip = {
      key: item.key,
      type: item.type,
      label: item.name,
      path: item.type === 'file' ? item.relPath : undefined,
      content: item.content,
    };
    setAttachedChips((prev) => (prev.some((c) => c.key === chip.key) ? prev : [...prev, chip]));
    const { nextText, nextCaret } = replaceTriggerRange(draft, trigger, `@${item.name} `);
    setDraft(nextText);
    setCaretPos(nextCaret);
    focusComposerAt(nextCaret);
  };

  const insertComposerChar = (prefixChar: '/' | '@') => {
    const needsSpace = draft.length > 0 && !/\s$/.test(draft.slice(0, caretPos));
    const insertion = `${needsSpace ? ' ' : ''}${prefixChar}`;
    const head = draft.slice(0, caretPos);
    const tail = draft.slice(caretPos);
    const nextText = `${head}${insertion}${tail}`;
    const nextCaret = head.length + insertion.length;
    setDraft(nextText);
    setCaretPos(nextCaret);
    focusComposerAt(nextCaret);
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

  const groupedSessions = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
    const groups: Array<{ key: string; label: string; items: SessionView[] }> = [
      { key: 'today', label: t('chat.groupToday'), items: [] },
      { key: 'yesterday', label: t('chat.groupYesterday'), items: [] },
      { key: 'earlier', label: t('chat.groupEarlier'), items: [] },
    ];
    for (const item of filteredSessions) {
      const ts = item.session.updatedAt || 0;
      if (ts >= startOfToday) {
        groups[0].items.push(item);
      } else if (ts >= startOfYesterday) {
        groups[1].items.push(item);
      } else {
        groups[2].items.push(item);
      }
    }
    return groups.filter((g) => g.items.length > 0);
  }, [filteredSessions, t]);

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

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
            {groupedSessions.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('chat.noSessions')}
              </div>
            ) : (
              groupedSessions.map((group) => (
                <div key={group.key} className="space-y-0.5">
                  <div
                    className="px-2.5 pb-0.5 pt-1 text-[10px] font-medium uppercase tracking-wider"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const active = item.session.id === selectedId;
                    const isEditing = editingSessionId === item.session.id;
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
                        {isEditing ? (
                          <input
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onBlur={() => void handleRenameSession(item.session.id, editingTitle)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleRenameSession(item.session.id, editingTitle);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditingSessionId(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none"
                            style={{ borderColor: 'var(--mo-border-focus)', color: 'var(--mo-fg-primary)' }}
                          />
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => selectSession(item.session.id)}
                              onDoubleClick={() => {
                                setEditingSessionId(item.session.id);
                                setEditingTitle(item.session.title);
                              }}
                              className="min-w-0 flex-1 cursor-pointer truncate text-left"
                              title={item.session.title}
                            >
                              {item.session.title}
                            </button>
                            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSessionId(item.session.id);
                                  setEditingTitle(item.session.title);
                                }}
                                className="mo-hover cursor-pointer rounded p-0.5"
                                style={{ color: 'var(--mo-fg-muted)' }}
                                aria-label={t('chat.renameSession')}
                                title={t('chat.renameSession')}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSession(item.session.id)}
                                className="cursor-pointer rounded p-0.5 text-red-500 hover:bg-red-500/10"
                                aria-label={`Delete ${item.session.title}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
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
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            setShowScrollBottom(distanceFromBottom > 180);
          }}
          className="relative min-h-0 flex-1 overflow-y-auto"
        >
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
                {persistedMessages.map((m, msgIdx) => {
                  if (m.role === 'user') {
                    const parsedUser = parseUserDisplayParts(m.contentText ?? '');
                    return (
                      <div key={m.id} className="group flex flex-col items-end">
                        <div
                          className="max-w-[82%] space-y-2 rounded-2xl border px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                          style={{
                            backgroundColor: 'var(--mo-bg-elevated)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {parsedUser.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {parsedUser.attachments.map((att, aIdx) => {
                                const canInspect = att.kind === 'file' || att.kind === 'git-diff';
                                if (!canInspect) {
                                  return (
                                    <span
                                      key={`${att.kind}-${att.label}-${aIdx}`}
                                      className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                      style={{
                                        backgroundColor: 'var(--mo-bg-surface)',
                                        borderColor: 'var(--mo-border-default)',
                                        color: 'var(--mo-fg-secondary)',
                                      }}
                                    >
                                      <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                                      <span>{att.label}</span>
                                    </span>
                                  );
                                }
                                return (
                                  <button
                                    key={`${att.kind}-${att.label}-${aIdx}`}
                                    type="button"
                                    onClick={() => {
                                      setInspectorOpen(true);
                                      if (att.kind === 'git-diff') {
                                        setInspectorTab('diff');
                                      } else {
                                        setInspectorTab('files');
                                        void handleOpenFile(att.label);
                                      }
                                    }}
                                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                    style={{
                                      backgroundColor: 'var(--mo-bg-surface)',
                                      borderColor: 'var(--mo-border-default)',
                                      color: 'var(--mo-fg-secondary)',
                                    }}
                                  >
                                    <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                                    <span>{att.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          <div>{parsedUser.bodyText}</div>
                        </div>
                        <MessageActionBar
                          role="user"
                          copyText={parsedUser.bodyText}
                          createdAt={m.createdAt}
                          revealOnHover
                          onQuote={handleQuote}
                          onEdit={handleEditMessage}
                        />
                      </div>
                    );
                  }
                  const badge = parseUsageBadge(m.usageJson);
                  const prevUser = persistedMessages
                    .slice(0, msgIdx)
                    .reverse()
                    .find((pm) => pm.role === 'user' && pm.contentText);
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
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                        <RichAnswerCard content={m.contentText ?? ''} />
                        <MessageActionBar
                          role="assistant"
                          copyText={m.contentText ?? ''}
                          createdAt={m.createdAt}
                          badge={badge}
                          onQuote={handleQuote}
                          onRegenerate={
                            prevUser?.contentText
                              ? () => void handleSendStream(prevUser.contentText ?? '')
                              : undefined
                          }
                          onShareLink={selectedId ? handleShareSession : undefined}
                        />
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

        {/* Bottom Floating Rounded Composer (Cindy / ChatGPT style) */}
        <div
          className="relative shrink-0 px-4 pb-4 pt-2"
          style={{
            background: 'linear-gradient(to top, var(--mo-bg-canvas) 75%, transparent)',
          }}
        >
          {showScrollBottom && (
            <button
              type="button"
              onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="mo-hover absolute -top-9 left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border shadow-md"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-composer-border)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={t('chat.scrollToBottom')}
              title={t('chat.scrollToBottom')}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}

          <div className="relative mx-auto max-w-3xl">
            {trigger.kind === 'slash' && (
              <SlashCommandPopover
                items={slashItems}
                focusedIndex={paletteIndex}
                onSelect={handleSelectSlash}
              />
            )}
            {trigger.kind === 'at' && (
              <AtMentionPopover
                items={atItems}
                focusedIndex={paletteIndex}
                onSelect={handleSelectAt}
              />
            )}

            <div
              onDragOver={(e) => {
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                  setDraggingFiles(true);
                }
              }}
              onDragLeave={() => setDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingFiles(false);
                void handleAttachLocalFiles(e.dataTransfer?.files ?? null);
              }}
              className={`mo-composer-card rounded-2xl px-3.5 pb-2.5 pt-3 ${
                draggingFiles ? 'ring-2 ring-blue-500/40' : ''
              }`}
            >
              {quotedText && (
                <div
                  className="mb-2 flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <div className="flex min-w-0 items-start gap-1.5">
                    <Quote className="mt-0.5 h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                    <span className="line-clamp-2 text-[11px]">
                      <strong className="mr-1 font-medium">{t('chat.quoting')}:</strong>
                      {quotedText}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuotedText(null)}
                    className="mo-hover shrink-0 cursor-pointer rounded p-0.5"
                    aria-label="Clear quote"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {attachedChips.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {attachedChips.map((chip) => (
                    <span
                      key={chip.key}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span className="font-mono">@{chip.label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachedChips((prev) => prev.filter((c) => c.key !== chip.key))
                        }
                        className="cursor-pointer rounded-full p-0.5 hover:text-red-400"
                        aria-label={`Remove ${chip.label}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={2}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setCaretPos(e.target.selectionStart ?? e.target.value.length);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
                }}
                onClick={(e) => setCaretPos(e.currentTarget.selectionStart ?? draft.length)}
                onKeyUp={(e) => setCaretPos(e.currentTarget.selectionStart ?? draft.length)}
                onKeyDown={(e) => {
                  if (trigger.kind !== 'none' && !e.nativeEvent.isComposing) {
                    const activeLen = trigger.kind === 'slash' ? slashItems.length : atItems.length;
                    if (e.key === 'ArrowDown' && activeLen > 0) {
                      e.preventDefault();
                      setPaletteIndex((i) => (i + 1) % activeLen);
                      return;
                    }
                    if (e.key === 'ArrowUp' && activeLen > 0) {
                      e.preventDefault();
                      setPaletteIndex((i) => (i - 1 + activeLen) % activeLen);
                      return;
                    }
                    if ((e.key === 'Enter' || e.key === 'Tab') && activeLen > 0) {
                      e.preventDefault();
                      if (trigger.kind === 'slash' && slashItems[paletteIndex]) {
                        handleSelectSlash(slashItems[paletteIndex]);
                      } else if (trigger.kind === 'at' && atItems[paletteIndex]) {
                        handleSelectAt(atItems[paletteIndex]);
                      }
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      const res = replaceTriggerRange(draft, trigger, '');
                      setDraft(res.nextText);
                      setCaretPos(res.nextCaret);
                      return;
                    }
                  }

                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSendStream();
                  }
                }}
                placeholder={t('chat.inputPlaceholder')}
                className="max-h-44 w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
              />

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleAttachLocalFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => insertComposerChar('@')}
                    className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('chat.atHint')}
                    aria-label={t('chat.atHint')}
                  >
                    <AtSign className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertComposerChar('/')}
                    className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('chat.slashHint')}
                    aria-label={t('chat.slashHint')}
                  >
                    <Slash className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('chat.attachFile')}
                    aria-label={t('chat.attachFile')}
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                  </button>

                  <select
                    value={modelSelection}
                    onChange={(e) => setModelSelection(e.target.value)}
                    className="ml-1 h-7 min-w-0 max-w-[190px] cursor-pointer truncate rounded-full border-0 px-2.5 text-[11px] font-medium outline-none transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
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
                        {m.runtime === 'magpie'
                          ? 'Magpie'
                          : m.runtime === 'ollama'
                            ? 'Ollama'
                            : m.runtime}: {m.displayName}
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
                    className="inline-flex h-7 max-w-[130px] shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] transition-opacity hover:opacity-85"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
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
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-red-500/90 px-3 text-xs font-medium text-white"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>{t('common.stop')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!draft.trim() && attachedChips.length === 0}
                    onClick={() => void handleSendStream()}
                    className="mo-send-btn inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    aria-label={t('common.send')}
                  >
                    <ArrowUp className="h-4 w-4" />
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
