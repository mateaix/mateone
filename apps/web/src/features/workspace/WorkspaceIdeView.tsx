import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  AtSign,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  Copy,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  GitCompare,
  Loader2,
  Menu,
  PanelLeft,
  PanelRight,
  Paperclip,
  Play,
  Quote,
  RefreshCw,
  Search,
  ShieldAlert,
  Shuffle,
  Slash,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Timer,
  X,
} from 'lucide-react';
import { apiRequest, getStoredToken, resolveApiUrl } from '../../lib/api';
import { CONNECTION_CHANGED_EVENT, getConnectionConfig } from '../../lib/connection';
import {
  executeSetupPlan,
  isConversationalSetupPrompt,
  parseSetupIntent,
  type SetupDraftPlan,
  type SetupExecutionResult,
} from '../../lib/setupConcierge';
import {
  cancelLocalCliTurn,
  discoverLocalModelsDualPlane,
  execWorkspaceCommand,
  fetchGitContext,
  fetchGitDiff,
  fetchWorkspaceTree,
  probeLocalServices,
  readWorkspaceFile,
  streamLocalCliTurn,
  streamLocalModelChat,
  type ExecutionPlane,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import {
  getLocalCustomProviderRuntime,
  shouldUseLocalWorkspaceStore,
} from '../../lib/localWorkspaceStore';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useI18n } from '../../i18n';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiButton, UiInput, UiSelect, type UiSelectOption } from '../../components/ui';
import {
  CLI_PREFS_EVENT,
  MODELS_PREFS_EVENT,
  PREF_HIDDEN_KEY,
  readJsonMap,
  readLocalCliPrefs,
  saveLocalCliPref,
  type LocalCliPeerPref,
} from '../models/modelPrefs';
import {
  parseModelsJsonArray,
  type AccountWalletView,
  type ManagedCloudModelView,
} from '../models/types';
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
  modelsJson?: string;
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
  { id: 'kimi-code', label: 'Kimi Code CLI' },
  { id: 'qoder', label: 'Qoder CLI' },
  { id: 'qwen-code', label: 'Qwen Code CLI' },
  { id: 'codebuddy', label: 'CodeBuddy CLI' },
  { id: 'iflow', label: 'iFlow CLI' },
  { id: 'trae', label: 'Trae CLI' },
  { id: 'cursor-agent', label: 'Cursor Agent' },
  { id: 'pi', label: 'Pi' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
  { id: 'opencode', label: 'OpenCode / ACP' },
  { id: 'agentscope', label: 'AgentScope' },
];

const DEFAULT_CWD = '/Users/mate/Codes/mate/mateone';

function parseUsageBadge(
  usageJson: string | null,
): { live: boolean; engine: string; fallbackReason?: string; cloudUnconfigured?: boolean } | null {
  if (!usageJson) return null;
  try {
    const parsed = JSON.parse(usageJson) as {
      live?: boolean;
      engine?: string;
      costUsdMicros?: number;
      billingSource?: string;
      fallbackReason?: string;
    };
    const baseEngine = typeof parsed.engine === 'string' ? parsed.engine : 'harness';
    const costLabel =
      typeof parsed.costUsdMicros === 'number' && parsed.costUsdMicros > 0
        ? ` · -$${(parsed.costUsdMicros / 1_000_000).toFixed(4)}`
        : '';
    const fallbackReason =
      typeof parsed.fallbackReason === 'string' && parsed.fallbackReason.trim()
        ? parsed.fallbackReason.trim()
        : undefined;
    return {
      live: Boolean(parsed.live),
      engine: `${baseEngine}${costLabel}`,
      fallbackReason,
      cloudUnconfigured: baseEngine === 'cloud-unconfigured',
    };
  } catch {
    return null;
  }
}

function mergeThinkingIntoContent(thinking: string, content: string): string {
  const cleanThinking = thinking.trim();
  if (!cleanThinking || content.includes('<think>')) {
    return content;
  }
  return `<think>\n${cleanThinking}\n</think>\n\n${content}`;
}

function stripThinkingTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
}

function deriveSessionTitle(prompt: string): string {
  const oneLine = prompt.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= 36) return oneLine || 'New Chat';
  return `${oneLine.slice(0, 36)}...`;
}

function parseUserDisplayParts(raw: string): {
  quoteText: string | null;
  attachments: Array<{ kind: string; label: string }>;
  bodyText: string;
} {
  let quoteText: string | null = null;
  const withoutQuote = raw.replace(/<quote>([\s\S]*?)<\/quote>\s*/g, (_full, inner: string) => {
    const trimmed = inner.trim();
    if (trimmed) {
      quoteText = quoteText ? `${quoteText}\n${trimmed}` : trimmed;
    }
    return '';
  });
  const attachments: Array<{ kind: string; label: string }> = [];
  const tagPattern =
    /<(file|git-diff|attached-file|companion|memory)\b([^>]*)>[\s\S]*?<\/\1>\s*/g;
  const body = withoutQuote
    .replace(tagPattern, (_full, tag: string, attrs: string) => {
      const attrMatch = /(?:path|name|title)="([^"]*)"/.exec(attrs);
      const label = attrMatch?.[1] || tag;
      attachments.push({ kind: tag, label });
      return '';
    })
    .trim();
  return { quoteText, attachments, bodyText: body || withoutQuote.trim() || raw };
}

interface ResolvedCompanionAvatar {
  name: string;
  avatarEmoji?: string | null;
}

function findLastCompanionName(messages: SessionMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const pm = messages[i];
    if (pm.role !== 'user' || !pm.contentText) continue;
    const parsed = parseUserDisplayParts(pm.contentText);
    const comp = parsed.attachments.find((a) => a.kind === 'companion');
    if (comp?.label) return comp.label;
  }
  return null;
}

function resolveCompanionForTurn(
  prevUserContent: string | null | undefined,
  senderName: string | null | undefined,
  sessionCompanionName: string | null,
  bots: BotSummary[],
  selectedCompanion?: SidebarBotSummary | null,
): ResolvedCompanionAvatar | null {
  let targetName: string | null = null;

  if (prevUserContent) {
    const parsed = parseUserDisplayParts(prevUserContent);
    const comp = parsed.attachments.find((a) => a.kind === 'companion');
    if (comp?.label) targetName = comp.label;
  }

  if (!targetName && senderName) {
    const cleanSender = senderName.trim().toLowerCase();
    const matchedSenderBot = bots.find((b) => b.name.trim().toLowerCase() === cleanSender);
    if (matchedSenderBot) targetName = matchedSenderBot.name;
  }

  if (!targetName && sessionCompanionName) {
    targetName = sessionCompanionName;
  }

  if (!targetName) return null;

  const cleanTarget = targetName.trim().toLowerCase();
  const matchedBot = bots.find((b) => b.name.trim().toLowerCase() === cleanTarget);
  const emoji =
    matchedBot?.avatarEmoji ??
    (selectedCompanion && selectedCompanion.name.trim().toLowerCase() === cleanTarget
      ? (selectedCompanion as SidebarBotSummary & { avatarEmoji?: string | null }).avatarEmoji
      : null) ??
    null;

  return {
    name: matchedBot?.name ?? targetName,
    avatarEmoji: emoji,
  };
}

function AssistantAvatar({
  companion,
  pulsing = false,
}: {
  companion: ResolvedCompanionAvatar | null;
  pulsing?: boolean;
}) {
  if (companion) {
    const glyph = companion.avatarEmoji?.trim() || companion.name.trim().slice(0, 1).toUpperCase() || 'A';
    return (
      <div
        data-avatar-kind="companion"
        title={companion.name}
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold select-none ${
          pulsing ? 'animate-pulse' : ''
        }`}
        style={{
          backgroundColor: 'var(--mo-bg-elevated)',
          borderColor: pulsing ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        {glyph}
      </div>
    );
  }
  return (
    <img
      src="/logo.svg"
      alt="MateOne"
      title="MateOne"
      data-avatar-kind="mateone"
      className={`mt-0.5 h-7 w-7 shrink-0 rounded-lg select-none ${pulsing ? 'animate-pulse' : ''}`}
    />
  );
}

function UserQuoteCard({ quoteText, isZh }: { quoteText: string; isZh: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const canCollapse = quoteText.split(/\r?\n/).length > 3 || quoteText.length > 180;
  return (
    <div
      className="rounded-xl border border-l-2 px-2.5 py-1.5 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
        borderLeftColor: 'var(--mo-composer-border-focus)',
        color: 'var(--mo-fg-secondary)',
      }}
    >
      <div className={`flex items-start gap-1.5 font-mono text-[11px] leading-relaxed ${expanded ? '' : 'line-clamp-3'}`}>
        <Quote className="mt-0.5 h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
        <span className="min-w-0 whitespace-pre-wrap break-words">{quoteText}</span>
      </div>
      {canCollapse && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 cursor-pointer text-[10.5px] font-medium hover:underline"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          {expanded ? (isZh ? '收起引用' : 'Collapse quote') : (isZh ? '展开全部引用' : 'Show full quote')}
        </button>
      )}
    </div>
  );
}

type LiveToolItem = {
  id: string;
  name: string;
  status: 'running' | 'done' | 'error';
  preview?: string;
};

function upsertToolCall(
  list: LiveToolItem[],
  ev: { toolCallId: string; toolName: string; inputPreview: string },
): LiveToolItem[] {
  const idx = list.findIndex((item) => item.id === ev.toolCallId);
  const nextName = ev.toolName?.trim() || 'tool';
  const nextPreview = ev.inputPreview?.trim() || undefined;
  if (idx === -1) {
    return [...list, { id: ev.toolCallId, name: nextName, status: 'running', preview: nextPreview }];
  }
  return list.map((item, i) =>
    i === idx
      ? {
          ...item,
          name: nextName !== 'tool' ? nextName : item.name,
          status: 'running',
          preview: nextPreview ?? item.preview,
        }
      : item,
  );
}

function completeToolCall(
  list: LiveToolItem[],
  ev: { toolCallId: string; toolName: string; outputPreview: string; isError: boolean },
): LiveToolItem[] {
  const idx = list.findIndex((item) => item.id === ev.toolCallId);
  const resolvedName = ev.toolName?.trim();
  const nextStatus: LiveToolItem['status'] = ev.isError ? 'error' : 'done';
  const nextPreview = ev.outputPreview?.trim() || undefined;
  if (idx === -1) {
    return [
      ...list,
      {
        id: ev.toolCallId,
        name: resolvedName && resolvedName !== 'tool' ? resolvedName : 'tool',
        status: nextStatus,
        preview: nextPreview,
      },
    ];
  }
  return list.map((item, i) =>
    i === idx
      ? {
          ...item,
          name: resolvedName && resolvedName !== 'tool' ? resolvedName : item.name,
          status: nextStatus,
          preview: nextPreview ?? item.preview,
        }
      : item,
  );
}

function LiveToolTimeline({
  tools,
  isZh,
  compact = false,
}: {
  tools: LiveToolItem[];
  isZh: boolean;
  compact?: boolean;
}) {
  if (tools.length === 0) {
    return null;
  }
  const doneCount = tools.filter((t) => t.status !== 'running').length;
  const activeTool = [...tools].reverse().find((t) => t.status === 'running');
  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: activeTool ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 font-medium">
          {activeTool ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
          ) : (
            <Terminal className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          )}
          <span className="shrink-0">
            {isZh ? '执行步骤' : 'Task steps'} · {doneCount}/{tools.length}
          </span>
          {activeTool && (
            <span className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeTool.name}
            </span>
          )}
        </div>
      </div>
      <div className={`${compact ? 'max-h-32' : 'max-h-44'} divide-y overflow-y-auto`} style={{ borderColor: 'var(--mo-border-default)' }}>
        {tools.map((tool, tIdx) => (
          <div
            key={`${tool.id}-${tIdx}`}
            className="flex items-start gap-2 px-3 py-1.5 text-[11px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: tool.status === 'running' ? 'var(--mo-bg-canvas)' : 'transparent',
            }}
          >
            <span className="mt-0.5 shrink-0">
              {tool.status === 'running' ? (
                <Loader2 className="h-3 w-3 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
              ) : tool.status === 'error' ? (
                <AlertCircle className="h-3 w-3" style={{ color: 'var(--mo-status-error)' }} />
              ) : (
                <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--mo-fg-secondary)' }} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="truncate font-mono font-medium"
                  style={{
                    color:
                      tool.status === 'error'
                        ? 'var(--mo-status-error)'
                        : tool.status === 'running'
                          ? 'var(--mo-fg-primary)'
                          : 'var(--mo-fg-secondary)',
                  }}
                >
                  {tool.name}
                </span>
                <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {tool.status}
                </span>
              </div>
              {tool.preview && (
                <div
                  className="mt-0.5 truncate font-mono text-[10px]"
                  style={{
                    color: tool.status === 'error' ? 'var(--mo-status-error)' : 'var(--mo-fg-muted)',
                  }}
                  title={tool.preview}
                >
                  {tool.preview}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function readDraftStorage(sessionId: string | null): string {
  try {
    const raw = localStorage.getItem(`mateone.draft.${sessionId ?? 'new'}`) ?? '';
    return raw.trim() ? raw : '';
  } catch {
    return '';
  }
}

function writeDraftStorage(sessionId: string | null, text: string): void {
  try {
    const key = `mateone.draft.${sessionId ?? 'new'}`;
    if (text.trim()) {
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
  newChatNonce = 0,
  prefillDraft = null,
  sessionsRefreshKey = 0,
  onSessionsMutated,
  desktopSidebarCollapsed = false,
  onToggleDesktopSidebar,
  onOpenMobileMenu,
  selectedCompanion = null,
  onClearCompanion,
  onStartCompanionChat,
  onOpenSession,
  onNavigateSection,
  onSessionChange,
}: {
  initialSessionId?: string | null;
  newChatNonce?: number;
  prefillDraft?: { text: string; nonce: number } | null;
  sessionsRefreshKey?: number;
  onSessionsMutated?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onOpenMobileMenu?: () => void;
  selectedCompanion?: SidebarBotSummary | null;
  onClearCompanion?: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onOpenSession?: (sessionId: string) => void;
  onNavigateSection?: (section: 'models' | 'settings') => void;
  onSessionChange?: (sessionId: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  // Layout panels
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [suggestionBatch, setSuggestionBatch] = useState(0);

  // Session & model state
  const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [cloudModels, setCloudModels] = useState<ManagedCloudModelView[]>([]);
  const [wallet, setWallet] = useState<AccountWalletView | null>(null);
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [hiddenModelMap, setHiddenModelMap] = useState<Record<string, boolean>>(() =>
    readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}),
  );
  const [cliPrefsMap, setCliPrefsMap] = useState<Record<string, LocalCliPeerPref>>(() =>
    readLocalCliPrefs(),
  );

  useEffect(() => {
    const syncPrefs = () => {
      setHiddenModelMap(readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}));
      setCliPrefsMap(readLocalCliPrefs());
    };
    window.addEventListener(MODELS_PREFS_EVENT, syncPrefs);
    window.addEventListener(CLI_PREFS_EVENT, syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener(MODELS_PREFS_EVENT, syncPrefs);
      window.removeEventListener(CLI_PREFS_EVENT, syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  // Composer & execution preferences
  const [activeHarness, setActiveHarness] = useState('claude-code');
  const [modelSelection, setModelSelection] = useState('auto');
  const [cliPermissionMode, setCliPermissionMode] = useState<'default' | 'plan' | 'acceptEdits'>('default');
  const [cliCredentialMode, setCliCredentialMode] = useState<'native' | 'bridge'>('native');

  const resolveEffectiveCliCredentialMode = useCallback(
    (cliKind: string): 'native' | 'bridge' => {
      const explicit = cliPrefsMap[cliKind]?.credentialMode;
      if (explicit === 'native' || explicit === 'bridge') {
        return explicit;
      }
      const matched = cliHarnesses.find((h) => h.kind === cliKind);
      if (matched && !matched.loggedIn) {
        return 'bridge';
      }
      return 'native';
    },
    [cliHarnesses, cliPrefsMap],
  );

  useEffect(() => {
    if (modelSelection.startsWith('cli::')) {
      const cliKind = modelSelection.slice('cli::'.length);
      setCliCredentialMode(resolveEffectiveCliCredentialMode(cliKind));
    }
  }, [modelSelection, resolveEffectiveCliCredentialMode]);
  const [compareMode, setCompareMode] = useState(false);
  const [compareSelection, setCompareSelection] = useState('auto');
  const [cliThinking, setCliThinking] = useState('');
  const [cliTools, setCliTools] = useState<LiveToolItem[]>([]);
  const [arenaState, setArenaState] = useState<{
    sessionId: string;
    displayPrompt: string;
    composedPrompt: string;
    userMessagePersisted?: boolean;
    left: {
      label: string;
      selection: string;
      buffer: string;
      thinking: string;
      tools: LiveToolItem[];
      streaming: boolean;
      latencyMs: number | null;
      error: string | null;
      engine: string;
      inputTokens: number;
      outputTokens: number;
    };
    right: {
      label: string;
      selection: string;
      buffer: string;
      thinking: string;
      tools: LiveToolItem[];
      streaming: boolean;
      latencyMs: number | null;
      error: string | null;
      engine: string;
      inputTokens: number;
      outputTokens: number;
    };
  } | null>(null);
  const [inlineSetupCards, setInlineSetupCards] = useState<
    Array<{
      id: string;
      userPrompt: string;
      plan: SetupDraftPlan;
      editedValues: Record<string, string>;
      executing: boolean;
      result: SetupExecutionResult | null;
      error: string | null;
    }>
  >([]);
  const [workspaceRoot, setWorkspaceRoot] = useState(DEFAULT_CWD);
  const [showCwdEditor, setShowCwdEditor] = useState(false);
  const [showCliOptions, setShowCliOptions] = useState(false);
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
  const [streamingCompanionName, setStreamingCompanionName] = useState<string | null>(null);
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [streamBuffer, setStreamBuffer] = useState('');
  const [streamElapsedSec, setStreamElapsedSec] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedLoginCmd, setCopiedLoginCmd] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const activeCliTurnIdRef = useRef<string | null>(null);
  const externalCliSessionRef = useRef<Record<string, string>>({});
  const skipNextDetailLoadRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const userPinnedBottomRef = useRef(true);
  const streamRafRef = useRef<number | null>(null);
  const pendingDeltaRef = useRef('');
  const pendingThinkingRef = useRef('');
  const streamBufferRef = useRef('');
  const cliThinkingRef = useRef('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flushPendingStream = useCallback(() => {
    streamRafRef.current = null;
    if (pendingDeltaRef.current) {
      streamBufferRef.current += pendingDeltaRef.current;
      pendingDeltaRef.current = '';
      setStreamBuffer(streamBufferRef.current);
    }
    if (pendingThinkingRef.current) {
      cliThinkingRef.current += pendingThinkingRef.current;
      pendingThinkingRef.current = '';
      setCliThinking(cliThinkingRef.current);
    }
  }, []);

  const scheduleStreamFlush = useCallback(() => {
    if (streamRafRef.current != null) return;
    streamRafRef.current = window.requestAnimationFrame(flushPendingStream);
  }, [flushPendingStream]);

  const appendStreamDelta = useCallback(
    (delta: string) => {
      if (!delta) return;
      pendingDeltaRef.current += delta;
      scheduleStreamFlush();
    },
    [scheduleStreamFlush],
  );

  const appendThinkingDelta = useCallback(
    (delta: string) => {
      if (!delta) return;
      pendingThinkingRef.current += delta;
      scheduleStreamFlush();
    },
    [scheduleStreamFlush],
  );

  const resetStreamingState = useCallback(() => {
    if (streamRafRef.current != null) {
      window.cancelAnimationFrame(streamRafRef.current);
      streamRafRef.current = null;
    }
    pendingDeltaRef.current = '';
    pendingThinkingRef.current = '';
    streamBufferRef.current = '';
    cliThinkingRef.current = '';
    setStreaming(false);
    setOptimisticUserText(null);
    setStreamBuffer('');
    setCliThinking('');
    setCliTools([]);
    setStreamElapsedSec(0);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRafRef.current != null) {
        window.cancelAnimationFrame(streamRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!streaming) {
      setStreamElapsedSec(0);
      return;
    }
    const startedAt = performance.now();
    setStreamElapsedSec(0);
    const timer = window.setInterval(() => {
      setStreamElapsedSec((performance.now() - startedAt) / 1000);
    }, 200);
    return () => window.clearInterval(timer);
  }, [streaming]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === '\\') {
        e.preventDefault();
        setInspectorOpen((v) => !v);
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
  const [execPlane, setExecPlane] = useState<ExecutionPlane>('local');

  const [termCmd, setTermCmd] = useState('git status -s');
  const [termRunning, setTermRunning] = useState(false);
  const [termOutput, setTermOutput] = useState<ShellExecResult | null>(null);
  const [termError, setTermError] = useState<string | null>(null);

  const resetToFreshChat = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    activeCliTurnIdRef.current = null;
    selectedIdRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setChatError(null);
    setDraft(readDraftStorage(null));
    setQuotedText(null);
    setAttachedChips([]);
    setArenaState(null);
    setInlineSetupCards([]);
    setOptimisticUserText(null);
    setShowCliOptions(false);
    setShowCwdEditor(false);
    setCompareMode(false);
    setModelSelection('auto');
    setActiveHarness('claude-code');
  }, []);

  // Sync external initialSessionId (e.g. from URL ?session= or clicking "⊕ 新建")
  useEffect(() => {
    const nextId = initialSessionId ?? null;
    if (!nextId) {
      resetToFreshChat();
      return;
    }
    if (nextId === selectedIdRef.current) return;
    setSelectedId(nextId);
    setDraft(readDraftStorage(nextId));
    setQuotedText(null);
    setAttachedChips([]);
    setArenaState(null);
    setInlineSetupCards([]);
    setShowCliOptions(false);
  }, [initialSessionId, resetToFreshChat]);

  useEffect(() => {
    if (newChatNonce > 0) {
      resetToFreshChat();
    }
  }, [newChatNonce, resetToFreshChat]);

  useEffect(() => {
    if (!prefillDraft || !prefillDraft.text) return;
    setDraft(prefillDraft.text);
    setCaretPos(prefillDraft.text.length);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
  }, [prefillDraft]);

  useEffect(() => {
    if (!selectedCompanion) return;
    setActiveHarness(selectedCompanion.defaultHarness || 'claude-code');
    setAttachedChips((prev) => {
      const chipKey = `bot:${selectedCompanion.id}`;
      if (prev.some((c) => c.key === chipKey)) return prev;
      return [
        ...prev,
        {
          key: chipKey,
          type: 'bot',
          label: selectedCompanion.name,
          content: selectedCompanion.rolePrompt ?? undefined,
        },
      ];
    });
    onClearCompanion?.();
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, [selectedCompanion, onClearCompanion]);

  useEffect(() => {
    writeDraftStorage(selectedId, draft);
  }, [selectedId, draft]);

  const loadModelsAndPalettes = useCallback(async () => {
    const [cat, disc, mcm, w, localProbe, skillList, botList, memList] = await Promise.all([
      apiRequest<CatalogSummary>('/api/v1/models/catalog'),
      discoverLocalModelsDualPlane()
        .then((r) => r.report)
        .catch(() => ({ models: [] })),
      apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models').catch(() => []),
      apiRequest<AccountWalletView>('/api/v1/billing/wallet').catch(() => null),
      probeLocalServices().catch(() => ({ services: [], harnesses: [], desktop: null })),
      apiRequest<SkillSummary[]>('/api/v1/skills').catch(() => []),
      apiRequest<BotSummary[]>('/api/v1/bots').catch(() => []),
      apiRequest<MemorySummary[]>('/api/v1/memory').catch(() => []),
    ]);
    setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    setLocalModels(disc.models ?? []);
    setCloudModels(mcm.filter((m) => m.enabled));
    setWallet(w);
    setCliHarnesses((prev) =>
      localProbe.harnesses && localProbe.harnesses.length > 0 ? localProbe.harnesses : prev,
    );
    setSkills(skillList);
    setBots(botList);
    setMemories(memList);
  }, []);

  useEffect(() => {
    fetchWorkspaceTree(workspaceRoot, 4, 250)
      .then(({ entries, plane }) => {
        setExecPlane(plane);
        setPaletteFiles(entries.filter((e) => !e.isDir));
      })
      .catch(() => setPaletteFiles([]));
  }, [workspaceRoot]);

  const fetchSessionDetail = useCallback(async (id: string) => {
    return apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`);
  }, []);

  const applySessionDetail = useCallback((d: SessionDetailView) => {
    if (!selectedIdRef.current || d.session.session.id !== selectedIdRef.current) {
      return;
    }
    setDetail(d);
    setActiveHarness(d.session.session.harnessKind);
    const cwd = d.session.session.workingDir;
    if (cwd && cwd !== '.' && cwd.trim()) {
      setWorkspaceRoot(cwd.trim());
    }
  }, []);

  const loadDetail = useCallback(
    async (id: string) => {
      const d = await fetchSessionDetail(id);
      applySessionDetail(d);
    },
    [fetchSessionDetail, applySessionDetail],
  );

  useEffect(() => {
    void loadModelsAndPalettes();
  }, [loadModelsAndPalettes]);

  useEffect(() => {
    let cancelled = false;
    const retryProbe = () => {
      void probeLocalServices()
        .then((report) => {
          if (!cancelled && report.harnesses && report.harnesses.length > 0) {
            setCliHarnesses(report.harnesses);
          }
        })
        .catch(() => {
          // ignore transient probe error
        });
    };

    const timer =
      cliHarnesses.length === 0 ? window.setTimeout(retryProbe, 2500) : null;
    const onRefreshIfEmpty = () => {
      if (cliHarnesses.length === 0) {
        retryProbe();
      }
    };
    window.addEventListener('focus', onRefreshIfEmpty);
    window.addEventListener(CONNECTION_CHANGED_EVENT, onRefreshIfEmpty);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      window.removeEventListener('focus', onRefreshIfEmpty);
      window.removeEventListener(CONNECTION_CHANGED_EVENT, onRefreshIfEmpty);
    };
  }, [cliHarnesses.length]);

  useEffect(() => {
    if (sessionsRefreshKey > 0 && selectedId && !streaming) {
      void loadDetail(selectedId).catch(() => {
        // tolerate deleted session race
      });
    }
  }, [sessionsRefreshKey, selectedId, streaming, loadDetail]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    if (skipNextDetailLoadRef.current) {
      skipNextDetailLoadRef.current = false;
      return;
    }
    void loadDetail(selectedId).catch(() => {
      setDetail(null);
      setSelectedId(null);
      setChatError(null);
      onSessionChange?.(null);
    });
  }, [selectedId, loadDetail, onSessionChange]);

  useEffect(() => {
    if (!userPinnedBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const frame = window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detail?.messages.length, optimisticUserText, streamBuffer, cliThinking, cliTools.length]);

  const selectSession = useCallback(
    (sid: string | null) => {
      setChatError(null);
      setSelectedId(sid);
      setDraft(readDraftStorage(sid));
      setQuotedText(null);
      setAttachedChips([]);
      setArenaState(null);
      setInlineSetupCards([]);
      if (!sid) {
        setDetail(null);
      }
      onSessionChange?.(sid);
      setTimeout(() => textareaRef.current?.focus(), 0);
    },
    [onSessionChange],
  );

  const handleHandoff = async (targetHarness: string) => {
    setActiveHarness(targetHarness);
    const matchedCli = cliHarnesses.find(
      (h) =>
        h.kind === targetHarness &&
        (h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim())),
    );
    if (matchedCli && (modelSelection === 'auto' || modelSelection.startsWith('cli::'))) {
      setModelSelection(`cli::${matchedCli.kind}`);
    }
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    try {
      await apiRequest(`/api/v1/sessions/${selectedId}/handoff`, {
        method: 'POST',
        body: JSON.stringify({ targetHarness, summaryText: `Switched in Chat to ${targetHarness}` }),
      });
      await loadDetail(selectedId);
      onSessionsMutated?.();
    } catch {
      // tolerate transient handoff error
    }
  };

  const resolveRouteForSelection = (sel: string): {
    route: 'cloud' | 'cli' | 'local' | 'custom' | 'auto' | 'none';
    providerId?: string;
    modelId?: string;
    cliHarnessKind?: string;
    localBaseUrl?: string;
  } => {
    if (sel === 'auto') {
      if (shouldUseLocalWorkspaceStore()) {
        const firstLocal =
          localModels.find((m) => !hiddenModelMap[`${m.runtime}::${m.id}`]) ?? localModels[0];
        if (firstLocal) {
          return {
            route: 'local',
            providerId: 'local-auto',
            modelId: firstLocal.id,
            localBaseUrl: firstLocal.baseUrl,
          };
        }
        for (const p of providers) {
          if (!p.enabled) continue;
          const mids = parseModelsJsonArray(p.modelsJson ?? '').filter(
            (mid) => !hiddenModelMap[`${p.id}::${mid}`],
          );
          if (mids.length > 0) {
            return {
              route: 'custom',
              providerId: p.id,
              modelId: mids[0],
            };
          }
        }
        const readyClis = cliHarnesses.filter(
          (h) =>
            (h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim())) &&
            cliPrefsMap[h.kind]?.enabled !== false,
        );
        const preferredCli = readyClis.find((h) => h.loggedIn) ?? readyClis[0];
        if (preferredCli) {
          return {
            route: 'cli',
            cliHarnessKind: preferredCli.kind,
          };
        }
      }
      return { route: 'auto' };
    }
    if (sel === 'none') {
      return { route: 'none', providerId: 'none' };
    }
    if (sel.startsWith('cloud::')) {
      return {
        route: 'cloud',
        providerId: 'mateone-cloud',
        modelId: sel.slice('cloud::'.length),
      };
    }
    if (sel.startsWith('cli::')) {
      return {
        route: 'cli',
        cliHarnessKind: sel.slice('cli::'.length),
      };
    }
    if (sel.startsWith('local::')) {
      const rest = sel.slice('local::'.length);
      const matched = localModels.find((m, idx) => `${idx}::${m.id}` === rest || m.id === rest);
      return {
        route: 'local',
        providerId: 'local-auto',
        modelId: matched?.id ?? rest,
        localBaseUrl: matched?.baseUrl,
      };
    }
    if (sel.startsWith('custom::')) {
      const rest = sel.slice('custom::'.length);
      const sep = rest.indexOf('::');
      if (sep >= 0) {
        return {
          route: 'custom',
          providerId: rest.slice(0, sep),
          modelId: rest.slice(sep + 2),
        };
      }
      return { route: 'custom', providerId: rest };
    }
    return { route: 'auto' };
  };

  const modelSourceOptions = useMemo<UiSelectOption[]>(() => {
    return [
      { value: 'auto', label: t('workspace.providerAuto') },
      ...cloudModels.map(
        (cm): UiSelectOption => ({
          value: `cloud::${cm.modelId}`,
          label: `${cm.displayName}`,
          description: wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : cm.vendor,
          group: isZh
            ? `MateOne AI 云端 (${wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : '按量计费'})`
            : `MateOne AI Cloud (${wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : 'Pay-as-you-go'})`,
        }),
      ),
      ...cliHarnesses
        .filter((h) => {
          const pref = cliPrefsMap[h.kind];
          const isReady = h.available || Boolean(pref?.customBinaryPath?.trim());
          return isReady && pref?.enabled !== false;
        })
        .map((h): UiSelectOption => {
          const pref = cliPrefsMap[h.kind];
          const regionTag = h.region === 'domestic' ? (isZh ? '国内' : 'CN') : '';
          const statusPart = h.loggedIn
            ? isZh
              ? '已认证'
              : 'Signed in'
            : pref?.credentialMode === 'native'
              ? isZh
                ? '未登录 · 需认证'
                : 'Login required'
              : isZh
                ? '自动 Bridge 代理'
                : 'Auto Bridge';
          const modelPart = pref?.defaultModel ? `${pref.defaultModel} · ` : '';
          return {
            value: `cli::${h.kind}`,
            label: `${h.displayName || h.kind} (CLI)`,
            description: [regionTag, `${modelPart}${statusPart}`].filter(Boolean).join(' · '),
            group: isZh ? '本机 CLI 原生执行' : 'Local CLI Peers',
          };
        }),
      ...localModels
        .filter((m) => !hiddenModelMap[`${m.runtime}::${m.id}`])
        .map(
          (m, idx): UiSelectOption => ({
            value: `local::${idx}::${m.id}`,
            label: `${
              m.runtime === 'magpie'
                ? 'Magpie'
                : m.runtime === 'ollama'
                  ? 'Ollama'
                  : m.runtime
            }: ${m.displayName}`,
            group: isZh ? '本地模型直连（免费）' : 'Local Models (Free)',
          }),
        ),
      ...providers.flatMap((p): UiSelectOption[] => {
        const modelIds = parseModelsJsonArray(p.modelsJson ?? '')
          .filter((mid) => !hiddenModelMap[`${p.id}::${mid}`])
          .slice(0, 12);
        if (modelIds.length === 0) {
          return [
            {
              value: `custom::${p.id}`,
              label: p.name,
              description: p.protocolType,
              group: isZh ? '自定义供应商' : 'Custom Providers',
            },
          ];
        }
        return modelIds.map((mid) => ({
          value: `custom::${p.id}::${mid}`,
          label: `${p.name}: ${mid}`,
          description: p.protocolType,
          group: isZh ? '自定义供应商' : 'Custom Providers',
        }));
      }),
      { value: 'none', label: t('workspace.providerFallback') },
    ];
  }, [cliHarnesses, cloudModels, hiddenModelMap, isZh, localModels, providers, t, wallet]);

  const describeSelectionLabel = (sel: string): string => {
    return modelSourceOptions.find((o) => o.value === sel)?.label ?? sel;
  };

  useEffect(() => {
    if (!compareMode) return;
    if (compareSelection === modelSelection || !modelSourceOptions.some((o) => o.value === compareSelection)) {
      const alt = modelSourceOptions.find(
        (o) => o.value !== modelSelection && o.value !== 'auto' && o.value !== 'none',
      );
      if (alt) setCompareSelection(alt.value);
    }
  }, [compareMode, compareSelection, modelSelection, modelSourceOptions]);

  const resolveAttachedContext = async (chips: AttachedContextChip[]): Promise<string> => {
    if (chips.length === 0) return '';
    const sections = await Promise.all(
      chips.map(async (chip) => {
        if (chip.type === 'file' && chip.path) {
          try {
            const { result: res } = await readWorkspaceFile(workspaceRoot, chip.path, 16 * 1024);
            return `<file path="${res.relativePath}">\n${res.content}\n</file>`;
          } catch {
            return `<file path="${chip.path}">[unreadable]</file>`;
          }
        }
        if (chip.type === 'git-diff') {
          try {
            const { result: diff } = await fetchGitDiff(workspaceRoot, false);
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

  const streamBootEndpoint = async (
    targetSessionId: string,
    prompt: string,
    overrides: ReturnType<typeof resolveRouteForSelection>,
    signal: AbortSignal,
    onDelta: (d: string) => void,
    skipUserAppend = false,
  ): Promise<void> => {
    const token = getStoredToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(resolveApiUrl(`/api/v1/sessions/${targetSessionId}/turns/stream`), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt,
        modelId: overrides.modelId,
        providerId: overrides.providerId,
        skipUserAppend,
      }),
      signal,
    });
    if (!res.ok || !res.body) {
      const errPayload = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      throw new Error(errPayload?.message || errPayload?.error || `Stream request failed (${res.status})`);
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
            onDelta(parsed.delta);
          } else if (currentEvent === 'error' && parsed.message) {
            throw new Error(parsed.message);
          }
        } catch (err) {
          if (err instanceof Error && err.message && currentEvent === 'error') {
            throw err;
          }
        }
        currentEvent = 'message';
      }
    }
  };

  const buildPromptWithHistory = useCallback(
    (priorMessages: SessionMessage[], currentPrompt: string): string => {
      const cleanPrior = priorMessages.filter((m) => m.contentText?.trim());
      const trimmedCurrent = currentPrompt.trim();
      const withoutDupTail =
        cleanPrior.length > 0 &&
        cleanPrior[cleanPrior.length - 1].role === 'user' &&
        cleanPrior[cleanPrior.length - 1].contentText?.trim() === trimmedCurrent
          ? cleanPrior.slice(0, -1)
          : cleanPrior;
      const recent = withoutDupTail.slice(-6);
      if (recent.length === 0) return currentPrompt;
      const historyLines = recent
        .map((m) => {
          const speaker = m.role === 'assistant' ? 'Assistant' : 'User';
          const text = stripThinkingTags(m.contentText ?? '').slice(0, 1200);
          return `${speaker}: ${text}`;
        })
        .join('\n');
      return `<conversation_history>\n${historyLines}\n</conversation_history>\n\n<current_request>\n${currentPrompt}\n</current_request>`;
    },
    [],
  );

  const runCustomProviderViaLocalBridge = async (
    providerId: string,
    explicitModelId: string | undefined,
    priorMessages: SessionMessage[],
    composedPrompt: string,
    signal: AbortSignal,
    callbacks: {
      onThinking?: (delta: string) => void;
      onDelta?: (delta: string) => void;
    },
  ) => {
    const provMeta = providers.find((p) => p.id === providerId);
    const runtime = await getLocalCustomProviderRuntime(providerId);
    if (!runtime || !runtime.baseUrl) {
      throw new Error('Custom provider endpoint not configured in local store');
    }
    const fallbackModel = provMeta ? parseModelsJsonArray(provMeta.modelsJson ?? '')[0] : undefined;
    const targetModel = explicitModelId || fallbackModel;
    if (!targetModel) {
      throw new Error('Select a model for this custom provider');
    }
    const history = priorMessages
      .filter((m) => m.contentText?.trim())
      .slice(-16)
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: stripThinkingTags(m.contentText ?? ''),
      }));
    const res = await streamLocalModelChat({
      baseUrl: runtime.baseUrl,
      model: targetModel,
      messages: [...history, { role: 'user', content: composedPrompt }],
      apiKey: runtime.apiKey,
      protocol: runtime.protocolType,
      signal,
      onThinking: callbacks.onThinking,
      onDelta: callbacks.onDelta,
    });
    return { ...res, modelId: targetModel };
  };

  const runArenaSlot = async (
    side: 'left' | 'right',
    sel: string,
    composedPrompt: string,
    signal: AbortSignal,
    priorMessages: SessionMessage[] = [],
  ) => {
    const startedAt = performance.now();
    const overrides = resolveRouteForSelection(sel);
    const updateSlot = (
      updater: (
        prev: NonNullable<typeof arenaState>['left'],
      ) => NonNullable<typeof arenaState>['left'],
    ) => {
      setArenaState((cur) => {
        if (!cur) return cur;
        return side === 'left' ? { ...cur, left: updater(cur.left) } : { ...cur, right: updater(cur.right) };
      });
    };

    try {
      if (overrides.route === 'cli' && overrides.cliHarnessKind) {
        const cliKind = overrides.cliHarnessKind;
        const pref = cliPrefsMap[cliKind];
        const effCredentialMode = resolveEffectiveCliCredentialMode(cliKind);
        const cliSummaryPrompt = buildPromptWithHistory(priorMessages, composedPrompt);
        const summary = await streamLocalCliTurn(
          {
            harnessKind: cliKind,
            cwd: workspaceRoot.trim() || '.',
            prompt: cliSummaryPrompt,
            model: pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: cliPermissionMode,
            credentialMode: effCredentialMode,
            baseUrl: effCredentialMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
            signal,
          },
          {
            onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
            onToolCall: (ev) =>
              updateSlot((s) => ({
                ...s,
                tools: upsertToolCall(s.tools, ev),
              })),
            onToolResult: (ev) =>
              updateSlot((s) => ({
                ...s,
                tools: completeToolCall(s.tools, ev),
              })),
            onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
          },
        );
        updateSlot((s) => ({
          ...s,
          buffer: s.buffer || summary.finalText,
          streaming: false,
          latencyMs: Math.round(performance.now() - startedAt),
          engine: `local-cli/${cliKind}`,
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
        }));
        return;
      }

      if (overrides.route === 'local' && overrides.localBaseUrl && overrides.modelId) {
        const history = priorMessages
          .filter((m) => m.contentText?.trim())
          .slice(-12)
          .map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.contentText ?? '',
          }));
        const localRes = await streamLocalModelChat({
          baseUrl: overrides.localBaseUrl,
          model: overrides.modelId,
          messages: [...history, { role: 'user', content: composedPrompt }],
          signal,
          onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
          onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
        });
        updateSlot((s) => ({
          ...s,
          buffer: s.buffer || localRes.content,
          streaming: false,
          latencyMs: Math.round(performance.now() - startedAt),
          engine: localRes.engine,
          inputTokens: localRes.inputTokens,
          outputTokens: localRes.outputTokens,
        }));
        return;
      }

      if (overrides.route === 'custom' && overrides.providerId && shouldUseLocalWorkspaceStore()) {
        const customRes = await runCustomProviderViaLocalBridge(
          overrides.providerId,
          overrides.modelId,
          priorMessages,
          composedPrompt,
          signal,
          {
            onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
            onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
          },
        );
        updateSlot((s) => ({
          ...s,
          buffer: s.buffer || customRes.content,
          streaming: false,
          latencyMs: Math.round(performance.now() - startedAt),
          engine: `rust-bridge/${customRes.modelId}`,
          inputTokens: customRes.inputTokens,
          outputTokens: customRes.outputTokens,
        }));
        return;
      }

      if (shouldUseLocalWorkspaceStore()) {
        throw new Error(
          isZh
            ? '当前处于纯本地离线模式：请启动 Ollama / Magpie、授权本地 CLI，或在「模型供应商」中添加自定义 BYOK API。'
            : 'Offline Local Mode: start Ollama/Magpie, sign in to a local CLI, or add a BYOK API provider in Model Providers.',
        );
      }

      // Scratch archived session for cloud/custom/auto so main session history stays pure until user clicks Adopt
      const scratch = await apiRequest<SessionView>('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: `Arena ${side}: ${overrides.modelId || overrides.route}`,
          harnessKind: activeHarness,
          workingDir: workspaceRoot.trim() || '.',
          providerId:
            overrides.providerId && overrides.providerId !== 'local-auto' && overrides.providerId !== 'none'
              ? overrides.providerId
              : undefined,
          modelId: overrides.modelId,
          source: 'arena',
          imInboxBound: false,
        }),
      });
      try {
        let collected = '';
        const bootPrompt = buildPromptWithHistory(priorMessages, composedPrompt);
        await streamBootEndpoint(scratch.session.id, bootPrompt, overrides, signal, (delta) => {
          collected += delta;
          updateSlot((s) => ({ ...s, buffer: s.buffer + delta }));
        });
        updateSlot((s) => ({
          ...s,
          buffer: s.buffer || collected,
          streaming: false,
          latencyMs: Math.round(performance.now() - startedAt),
          engine: overrides.providerId || overrides.route,
          inputTokens: Math.max(1, Math.round(composedPrompt.length / 4)),
          outputTokens: Math.max(1, Math.round((s.buffer || collected).length / 4)),
        }));
      } finally {
        void apiRequest(`/api/v1/sessions/${scratch.session.id}`, { method: 'DELETE' }).catch(() => {});
      }
    } catch (err) {
      updateSlot((s) => ({
        ...s,
        streaming: false,
        latencyMs: Math.round(performance.now() - startedAt),
        error: err instanceof Error ? err.message : 'Execution failed',
      }));
    }
  };

  const handleAdoptArenaWinner = async (side: 'left' | 'right') => {
    if (!arenaState) return;
    const winner = side === 'left' ? arenaState.left : arenaState.right;
    if (!winner.buffer.trim()) return;
    if (!arenaState.userMessagePersisted) {
      await apiRequest(`/api/v1/sessions/${arenaState.sessionId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          role: 'user',
          harnessKind: activeHarness,
          senderName: 'User',
          contentText: arenaState.composedPrompt,
        }),
      });
    }
    await apiRequest(`/api/v1/sessions/${arenaState.sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'assistant',
        harnessKind: activeHarness,
        senderName: winner.label,
        contentText: mergeThinkingIntoContent(winner.thinking, winner.buffer),
        usageJson: JSON.stringify({
          inputTokens: winner.inputTokens,
          outputTokens: winner.outputTokens,
          engine: `${winner.engine} (Arena)`,
          live: true,
        }),
      }),
    });
    const sid = arenaState.sessionId;
    setArenaState(null);
    await loadDetail(sid);
    window.dispatchEvent(new Event('mateone:wallet-updated'));
    void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
      .then(setWallet)
      .catch(() => {});
    onSessionsMutated?.();
  };

  const handleRetryArenaSlots = async (sides: Array<'left' | 'right'>) => {
    if (!arenaState || sides.length === 0) return;
    const snapshot = arenaState;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setArenaState((cur) => {
      if (!cur) return cur;
      const resetSlot = (slot: typeof cur.left) => ({
        ...slot,
        buffer: '',
        thinking: '',
        tools: [],
        streaming: true,
        latencyMs: null,
        error: null,
      });
      return {
        ...cur,
        left: sides.includes('left') ? resetSlot(cur.left) : cur.left,
        right: sides.includes('right') ? resetSlot(cur.right) : cur.right,
      };
    });
    try {
      const priorMessages = detail?.messages ?? [];
      await Promise.all(
        sides.map((s) =>
          runArenaSlot(
            s,
            s === 'left' ? snapshot.left.selection : snapshot.right.selection,
            snapshot.composedPrompt,
            controller.signal,
            priorMessages,
          ),
        ),
      );
    } finally {
      abortRef.current = null;
      resetStreamingState();
    }
  };

  const handleExecuteInlineSetupCard = async (cardId: string) => {
    const target = inlineSetupCards.find((c) => c.id === cardId);
    if (!target || target.executing) return;
    setInlineSetupCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, executing: true, error: null } : c)),
    );
    try {
      const execRes = await executeSetupPlan(target.plan, target.editedValues);
      setInlineSetupCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, executing: false, result: execRes } : c)),
      );
      onSessionsMutated?.();
      await loadModelsAndPalettes();
      window.dispatchEvent(new Event('mateone:wallet-updated'));
    } catch (err) {
      setInlineSetupCards((prev) =>
        prev.map((c) =>
          c.id === cardId
            ? {
                ...c,
                executing: false,
                error: err instanceof Error ? err.message : 'Execution failed',
              }
            : c,
        ),
      );
    }
  };

  const handleSendStream = async (
    promptOverride?: string,
    extraChips?: AttachedContextChip[],
    options?: {
      skipUserPersistence?: boolean;
      priorMessagesOverride?: SessionMessage[];
    },
  ) => {
    const rawUserText = (promptOverride ?? draft).trim();
    const activeChips = extraChips ?? attachedChips;
    const activeQuote = promptOverride ? null : quotedText;
    const skipUserPersistence = Boolean(options?.skipUserPersistence);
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

    // Inline Conversational Setup Concierge (/connect or natural setup instruction without attached files)
    if (activeChips.length === 0 && !activeQuote && isConversationalSetupPrompt(displayPrompt)) {
      const parsedPlan = parseSetupIntent(displayPrompt, 'all');
      const cardId = parsedPlan.id;
      setInlineSetupCards((prev) => [
        ...prev,
        {
          id: cardId,
          userPrompt: displayPrompt,
          plan: parsedPlan,
          editedValues: {},
          executing: Boolean(parsedPlan.autoExecutable),
          result: null,
          error: null,
        },
      ]);
      if (parsedPlan.autoExecutable) {
        try {
          const execRes = await executeSetupPlan(parsedPlan, {});
          setInlineSetupCards((prev) =>
            prev.map((c) => (c.id === cardId ? { ...c, executing: false, result: execRes } : c)),
          );
          await loadModelsAndPalettes();
        } catch (err) {
          setInlineSetupCards((prev) =>
            prev.map((c) =>
              c.id === cardId
                ? {
                    ...c,
                    executing: false,
                    error: err instanceof Error ? err.message : 'Execution failed',
                  }
                : c,
            ),
          );
        }
      }
      return;
    }

    userPinnedBottomRef.current = true;
    setShowScrollBottom(false);
    streamBufferRef.current = '';
    cliThinkingRef.current = '';
    pendingDeltaRef.current = '';
    pendingThinkingRef.current = '';
    setOptimisticUserText(skipUserPersistence ? null : displayPrompt);
    const activeBotChipName = activeChips.find((c) => c.type === 'bot')?.label ?? null;
    setStreamingCompanionName(
      activeBotChipName ?? selectedCompanion?.name ?? findLastCompanionName(detail?.messages ?? []),
    );
    setStreaming(true);
    setStreamBuffer('');
    setCliThinking('');
    setCliTools([]);

    const controller = new AbortController();
    abortRef.current = controller;
    let activeTargetSessionId = selectedId;

    try {
      const priorMessages = options?.priorMessagesOverride ?? detail?.messages ?? [];
      const contextBlock = await resolveAttachedContext(activeChips);
      const clippedQuote = activeQuote
        ? activeQuote
            .split(/\r?\n/)
            .slice(0, 40)
            .join('\n')
            .slice(0, 2000)
            .trim()
        : '';
      const quoteBlock = clippedQuote ? `<quote>\n${clippedQuote}\n</quote>` : '';
      const composedPrompt = [
        quoteBlock,
        contextBlock,
        displayPrompt,
      ]
        .filter(Boolean)
        .join('\n\n');

      const overrides = resolveRouteForSelection(modelSelection);
      let targetSessionId = selectedId;

      if (!targetSessionId) {
        const created = await apiRequest<SessionView>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({
            title: deriveSessionTitle(displayPrompt),
            harnessKind: overrides.cliHarnessKind ?? activeHarness,
            workingDir: workspaceRoot.trim() || '.',
            providerId: overrides.providerId && overrides.providerId !== 'local-auto' && overrides.providerId !== 'none'
              ? overrides.providerId
              : undefined,
            modelId: overrides.modelId,
            imInboxBound: false,
          }),
        });
        targetSessionId = created.session.id;
        activeTargetSessionId = targetSessionId;
        selectedIdRef.current = targetSessionId;
        skipNextDetailLoadRef.current = true;
        setSelectedId(targetSessionId);
        setDetail({ session: created, messages: [] });
        onSessionChange?.(targetSessionId);
        onSessionsMutated?.();
      }

      // Arena PK Concurrent Dual-Route Execution
      if (compareMode && compareSelection !== modelSelection) {
        const makeInitialSlot = (sel: string) => ({
          label: describeSelectionLabel(sel),
          selection: sel,
          buffer: '',
          thinking: '',
          tools: [],
          streaming: true,
          latencyMs: null,
          error: null,
          engine: sel,
          inputTokens: 0,
          outputTokens: 0,
        });
        let userPersisted = false;
        const savedUser = await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'user',
            harnessKind: activeHarness,
            senderName: 'User',
            contentText: composedPrompt,
          }),
        }).catch(() => null);
        if (savedUser) {
          userPersisted = true;
          const seededDetail = await fetchSessionDetail(targetSessionId).catch(() => null);
          if (seededDetail) {
            applySessionDetail(seededDetail);
          }
        }
        setOptimisticUserText(null);
        setArenaState({
          sessionId: targetSessionId,
          displayPrompt,
          composedPrompt,
          userMessagePersisted: userPersisted,
          left: makeInitialSlot(modelSelection),
          right: makeInitialSlot(compareSelection),
        });
        await Promise.all([
          runArenaSlot('left', modelSelection, composedPrompt, controller.signal, priorMessages),
          runArenaSlot('right', compareSelection, composedPrompt, controller.signal, priorMessages),
        ]);
        window.dispatchEvent(new Event('mateone:wallet-updated'));
        void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
          .then(setWallet)
          .catch(() => {});
        return;
      }

      // Plane 2A: Local CLI Native / Bridge Peer execution via Rust :8082
      if (overrides.route === 'cli' && overrides.cliHarnessKind) {
        const cliKind = overrides.cliHarnessKind;
        const pref = cliPrefsMap[cliKind];
        const effCredentialMode = resolveEffectiveCliCredentialMode(cliKind);
        const resumeKey = `${targetSessionId}::${cliKind}`;
        const existingResumeId = externalCliSessionRef.current[resumeKey] ?? null;
        const cliPrompt = existingResumeId
          ? composedPrompt
          : buildPromptWithHistory(priorMessages, composedPrompt);
        const userPersistPromise = skipUserPersistence
          ? Promise.resolve(null)
          : apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                role: 'user',
                harnessKind: cliKind,
                senderName: 'User',
                contentText: composedPrompt,
              }),
            }).catch(() => null);

        const cliSummary = await streamLocalCliTurn(
          {
            harnessKind: cliKind,
            cwd: workspaceRoot.trim() || '.',
            prompt: cliPrompt,
            model: pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: cliPermissionMode,
            resumeSessionId: externalCliSessionRef.current[resumeKey] ?? null,
            credentialMode: effCredentialMode,
            baseUrl: effCredentialMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
            signal: controller.signal,
          },
          {
            onStart: (meta) => {
              activeCliTurnIdRef.current = meta.turnId;
            },
            onThinking: (delta) => appendThinkingDelta(delta),
            onToolCall: (ev) => {
              setCliTools((prev) => upsertToolCall(prev, ev));
            },
            onToolResult: (ev) => {
              setCliTools((prev) => completeToolCall(prev, ev));
            },
            onDelta: (delta) => appendStreamDelta(delta),
          },
        );
        flushPendingStream();
        activeCliTurnIdRef.current = null;
        if (cliSummary.externalSessionId) {
          externalCliSessionRef.current[resumeKey] = cliSummary.externalSessionId;
        }
        await userPersistPromise;
        if (!cliSummary.finalText?.trim()) {
          throw new Error(
            `${cliKind} completed without returning any text output. Check CLI login or model configuration.`,
          );
        }
        await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'assistant',
            harnessKind: cliKind,
            senderName: cliKind,
            contentText: mergeThinkingIntoContent(cliThinkingRef.current, cliSummary.finalText),
            usageJson: JSON.stringify({
              inputTokens: cliSummary.inputTokens,
              outputTokens: cliSummary.outputTokens,
              engine: `local-cli/${cliKind}${effCredentialMode === 'bridge' ? '+bridge' : ''}`,
              live: true,
              externalSessionId: cliSummary.externalSessionId,
            }),
          }),
        });

        const freshDetail = await fetchSessionDetail(targetSessionId);
        applySessionDetail(freshDetail);
        resetStreamingState();
        onSessionsMutated?.();
        return;
      }

      // Plane 2B: Local Model direct execution via Rust :8081 (works even with remote cloud Boot)
      if (overrides.route === 'local' && overrides.localBaseUrl && overrides.modelId) {
        try {
          const history = priorMessages
            .filter((m) => m.contentText?.trim())
            .slice(-16)
            .map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: stripThinkingTags(m.contentText ?? ''),
            }));
          const localRes = await streamLocalModelChat({
            baseUrl: overrides.localBaseUrl,
            model: overrides.modelId,
            messages: [...history, { role: 'user', content: composedPrompt }],
            signal: controller.signal,
            onThinking: (delta) => appendThinkingDelta(delta),
            onDelta: (delta) => appendStreamDelta(delta),
          });
          flushPendingStream();
          if (localRes.content.trim()) {
            if (!skipUserPersistence) {
              await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
                method: 'POST',
                body: JSON.stringify({
                  role: 'user',
                  harnessKind: activeHarness,
                  senderName: 'User',
                  contentText: composedPrompt,
                }),
              });
            }
            await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                role: 'assistant',
                harnessKind: activeHarness,
                senderName: overrides.modelId,
                contentText: mergeThinkingIntoContent(cliThinkingRef.current, localRes.content),
                usageJson: JSON.stringify({
                  inputTokens: localRes.inputTokens,
                  outputTokens: localRes.outputTokens,
                  engine: localRes.engine,
                  live: true,
                }),
              }),
            });
            const freshDetail = await fetchSessionDetail(targetSessionId);
            applySessionDetail(freshDetail);
            resetStreamingState();
            onSessionsMutated?.();
            return;
          }
        } catch (localErr) {
          if ((localErr as Error).name === 'AbortError') {
            await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                role: 'user',
                harnessKind: activeHarness,
                senderName: 'User',
                contentText: composedPrompt,
              }),
            }).catch(() => null);
            throw localErr;
          }
          const errMsg = localErr instanceof Error ? localErr.message : '';
          const isBridgeUnreachable =
            errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError');
          if (!isBridgeUnreachable) {
            await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                role: 'user',
                harnessKind: activeHarness,
                senderName: 'User',
                contentText: composedPrompt,
              }),
            }).catch(() => null);
            throw localErr;
          }
          // Fall back to Boot /turns/stream only if local Rust bridge itself is unreachable
        }
      }

      // Plane 2C: Custom BYOK provider via Rust :8081 when in Local Offline / Desktop-only mode
      if (overrides.route === 'custom' && overrides.providerId && shouldUseLocalWorkspaceStore()) {
        const customRes = await runCustomProviderViaLocalBridge(
          overrides.providerId,
          overrides.modelId,
          priorMessages,
          composedPrompt,
          controller.signal,
          {
            onThinking: (delta) => appendThinkingDelta(delta),
            onDelta: (delta) => appendStreamDelta(delta),
          },
        );
        flushPendingStream();
        if (customRes.content.trim()) {
          if (!skipUserPersistence) {
            await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                role: 'user',
                harnessKind: activeHarness,
                senderName: 'User',
                contentText: composedPrompt,
              }),
            });
          }
          await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              harnessKind: activeHarness,
              senderName: customRes.modelId,
              contentText: mergeThinkingIntoContent(cliThinkingRef.current, customRes.content),
              usageJson: JSON.stringify({
                inputTokens: customRes.inputTokens,
                outputTokens: customRes.outputTokens,
                engine: customRes.engine,
                live: true,
              }),
            }),
          });
          const freshDetail = await fetchSessionDetail(targetSessionId);
          applySessionDetail(freshDetail);
          resetStreamingState();
          onSessionsMutated?.();
          return;
        }
      }

      if (shouldUseLocalWorkspaceStore()) {
        throw new Error(
          isZh
            ? '当前处于纯本地离线模式，未检测到可用的本地模型、本地 CLI 或离线 BYOK 供应商。请在左下角启动/配置本地模型或连接远程后端。'
            : 'Offline Local Mode: no local model, local CLI, or offline BYOK provider is ready. Start Ollama/Magpie, configure a provider, or connect a remote backend in Settings.',
        );
      }

      // Plane 1: Remote Boot SaaS Cloud (with balance debit), Custom BYOK, or Auto fallback
      await streamBootEndpoint(
        targetSessionId,
        composedPrompt,
        overrides,
        controller.signal,
        (delta) => {
          appendStreamDelta(delta);
        },
        skipUserPersistence,
      );
      flushPendingStream();

      const freshDetail = await fetchSessionDetail(targetSessionId);
      applySessionDetail(freshDetail);
      resetStreamingState();
      window.dispatchEvent(new Event('mateone:wallet-updated'));
      void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
        .then(setWallet)
        .catch(() => {});
      onSessionsMutated?.();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setChatError(e instanceof Error ? e.message : 'Streaming failed');
      }
      if (activeTargetSessionId) {
        void fetchSessionDetail(activeTargetSessionId)
          .then(applySessionDetail)
          .catch(() => {});
      }
    } finally {
      abortRef.current = null;
      activeCliTurnIdRef.current = null;
      setStreamingCompanionName(null);
      resetStreamingState();
    }
  };

  const handleRegenerateMessage = async (
    assistantMsg: SessionMessage,
    prevUser: SessionMessage,
  ) => {
    if (!selectedId || streaming) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/messages?fromSeq=${assistantMsg.seq}`, {
      method: 'DELETE',
    });
    const remaining = (detail?.messages ?? []).filter((item) => item.seq < assistantMsg.seq);
    setDetail((cur) => (cur ? { ...cur, messages: remaining } : cur));
    const priorBeforePrevUser = remaining.filter((item) => item.seq < prevUser.seq);
    await handleSendStream(prevUser.contentText ?? '', [], {
      skipUserPersistence: true,
      priorMessagesOverride: priorBeforePrevUser,
    });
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
    const { nextText, nextCaret } = replaceTriggerRange(draft, trigger, '');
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

  // Inspector loaders (Local Rust Engine first in Hybrid/Local mode, graceful Remote Backend fallback)
  const loadFiles = useCallback(async () => {
    setFilesError(null);
    try {
      const { entries, plane } = await fetchWorkspaceTree(workspaceRoot, 4, 250);
      setExecPlane(plane);
      setFileEntries(entries);
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : 'Failed to list files');
      setFileEntries([]);
    }
  }, [workspaceRoot]);

  const loadGitDiff = useCallback(async (staged: boolean) => {
    setDiffError(null);
    try {
      const [ctxRes, diffRes] = await Promise.all([
        fetchGitContext(workspaceRoot),
        fetchGitDiff(workspaceRoot, staged),
      ]);
      setExecPlane(diffRes.plane);
      setGitContext(ctxRes.info);
      setDiffResult(diffRes.result);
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
      const { result: res, plane } = await readWorkspaceFile(workspaceRoot, relativePath, 128 * 1024);
      setExecPlane(plane);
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
      const { result: res, plane } = await execWorkspaceCommand(workspaceRoot, cmd, 15);
      setExecPlane(plane);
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

  const persistedMessages =
    detail && detail.session.session.id === selectedId ? detail.messages : [];
  const showWelcome =
    persistedMessages.length === 0 &&
    !optimisticUserText &&
    !streaming &&
    !arenaState &&
    inlineSetupCards.length === 0;

  const suggestionSets = useMemo(
    () => [
      [
        {
          id: 'code',
          icon: Code2,
          title: t('newChat.hint1Title'),
          desc: t('newChat.hint1Desc'),
          prompt: t('newChat.hint1Prompt'),
        },
        {
          id: 'research',
          icon: Search,
          title: t('newChat.hint2Title'),
          desc: t('newChat.hint2Desc'),
          prompt: t('newChat.hint2Prompt'),
        },
        {
          id: 'docs',
          icon: FileText,
          title: t('newChat.hint3Title'),
          desc: t('newChat.hint3Desc'),
          prompt: t('newChat.hint3Prompt'),
        },
        {
          id: 'auto',
          icon: Timer,
          title: t('newChat.hint4Title'),
          desc: t('newChat.hint4Desc'),
          prompt: t('newChat.hint4Prompt'),
        },
      ],
      [
        {
          id: 'git',
          icon: GitCompare,
          title: t('newChat.hint5Title'),
          desc: t('newChat.hint5Desc'),
          prompt: t('newChat.hint5Prompt'),
        },
        {
          id: 'arch',
          icon: Folder,
          title: t('newChat.hint6Title'),
          desc: t('newChat.hint6Desc'),
          prompt: t('newChat.hint6Prompt'),
        },
        {
          id: 'proto',
          icon: Bot,
          title: t('newChat.hint7Title'),
          desc: t('newChat.hint7Desc'),
          prompt: t('newChat.hint7Prompt'),
        },
        {
          id: 'checklist',
          icon: FileCode2,
          title: t('newChat.hint8Title'),
          desc: t('newChat.hint8Desc'),
          prompt: t('newChat.hint8Prompt'),
        },
      ],
    ],
    [t],
  );

  const visibleSuggestions = suggestionSets[suggestionBatch % suggestionSets.length];

  const renderComposerCard = (popoverPlacement: 'above' | 'below') => (
    <div className="relative w-full">
      {trigger.kind === 'slash' && (
        <SlashCommandPopover
          items={slashItems}
          focusedIndex={paletteIndex}
          onSelect={handleSelectSlash}
          placement={popoverPlacement}
        />
      )}
      {trigger.kind === 'at' && (
        <AtMentionPopover
          items={atItems}
          focusedIndex={paletteIndex}
          onSelect={handleSelectAt}
          placement={popoverPlacement}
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
        className={`mo-composer-card rounded-3xl px-4 pb-3 pt-3.5 ${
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
              <Quote className="mt-0.5 h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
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
                  className="mo-hover cursor-pointer rounded-full p-0.5"
                  style={{ color: 'var(--mo-fg-muted)' }}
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
          rows={popoverPlacement === 'below' ? 3 : 2}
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

        {(() => {
          const hasCliSelection =
            modelSelection.startsWith('cli::') ||
            (compareMode && compareSelection.startsWith('cli::'));
          const activeCliKind = modelSelection.startsWith('cli::')
            ? modelSelection.slice('cli::'.length)
            : compareMode && compareSelection.startsWith('cli::')
              ? compareSelection.slice('cli::'.length)
              : null;
          const permShort =
            cliPermissionMode === 'acceptEdits'
              ? isZh
                ? '自动编辑'
                : 'Auto Edit'
              : cliPermissionMode === 'plan'
                ? 'Plan'
                : isZh
                  ? '标准'
                  : 'Default';
          const credShort =
            cliCredentialMode === 'bridge' ? 'Bridge' : isZh ? '原生' : 'Native';

          return (
            <>
              {compareMode && (
                <div
                  className="mt-2 grid grid-cols-1 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="inline-flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      A
                    </span>
                    <UiSelect
                      variant="pill"
                      placement="auto"
                      minMenuWidth={260}
                      className="min-w-0 flex-1 shrink justify-between"
                      ariaLabel="Compare Model A"
                      value={modelSelection}
                      onChange={setModelSelection}
                      options={modelSourceOptions}
                    />
                  </div>
                  <span
                    className="px-1 text-center text-[10px] font-semibold tracking-wider"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    VS
                  </span>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="inline-flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      B
                    </span>
                    <UiSelect
                      variant="pill"
                      placement="auto"
                      minMenuWidth={260}
                      className="min-w-0 flex-1 shrink justify-between"
                      ariaLabel="Compare Model B"
                      value={compareSelection}
                      onChange={setCompareSelection}
                      options={modelSourceOptions.filter((o) => o.value !== modelSelection)}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompareMode(false)}
                    className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center justify-self-end rounded-md"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    aria-label={isZh ? '关闭对比 PK' : 'Close Arena PK'}
                    title={isZh ? '关闭对比 PK' : 'Close Arena PK'}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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

                  {!compareMode && (
                    <UiSelect
                      variant="pill"
                      placement="auto"
                      minMenuWidth={270}
                      className="ml-0.5 max-w-[200px]"
                      ariaLabel="Model Source"
                      value={modelSelection}
                      onChange={setModelSelection}
                      options={modelSourceOptions}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => setCompareMode((v) => !v)}
                    className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none transition-colors"
                    style={{
                      backgroundColor: compareMode ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                      borderColor: compareMode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: compareMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                    title={
                      isZh
                        ? '并排对比两个模型或 CLI 引擎的回答效果'
                        : 'Compare two models or CLIs side-by-side'
                    }
                  >
                    <Columns2 className="h-3 w-3 shrink-0" />
                    <span>{isZh ? '对比 PK' : 'Arena'}</span>
                  </button>

                  {hasCliSelection && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCliOptions((v) => {
                          const next = !v;
                          if (next) setShowCwdEditor(false);
                          return next;
                        });
                      }}
                      className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none transition-colors"
                      style={{
                        backgroundColor: showCliOptions
                          ? 'var(--mo-send-bg)'
                          : 'var(--mo-pill-bg)',
                        borderColor: showCliOptions
                          ? 'var(--mo-send-bg)'
                          : 'var(--mo-border-default)',
                        color: showCliOptions ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      }}
                      title={isZh ? 'CLI 权限与凭证路由设置' : 'CLI Permission & Credential'}
                      aria-expanded={showCliOptions}
                    >
                      <SlidersHorizontal className="h-3 w-3 shrink-0" />
                      <span>
                        {permShort} · {credShort}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowCwdEditor((v) => {
                        const next = !v;
                        if (next) setShowCliOptions(false);
                        return next;
                      });
                    }}
                    className="inline-flex h-7 max-w-[130px] shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] leading-none transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                    title={workspaceRoot}
                  >
                    <Folder className="h-3 w-3 shrink-0" />
                    <span className="truncate leading-none">
                      {workspaceRoot.split('/').pop() || workspaceRoot}
                    </span>
                  </button>
                </div>

                {streaming ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeCliTurnIdRef.current) {
                        void cancelLocalCliTurn(activeCliTurnIdRef.current);
                      }
                      abortRef.current?.abort();
                    }}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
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

              {hasCliSelection && showCliOptions && (
                <div
                  className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {isZh ? '权限模式' : 'Permission'}
                    </span>
                    <div
                      className="inline-flex items-center rounded-lg border p-0.5"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                      }}
                    >
                      {(
                        [
                          { id: 'default', label: isZh ? '标准权限' : 'Default' },
                          { id: 'plan', label: isZh ? 'Plan 只读' : 'Plan Only' },
                          { id: 'acceptEdits', label: isZh ? '自动编辑' : 'Auto Edit' },
                        ] as const
                      ).map((opt) => {
                        const active = cliPermissionMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCliPermissionMode(opt.id)}
                            className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                              color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {isZh ? '凭证模式' : 'Credential'}
                    </span>
                    <div
                      className="inline-flex items-center rounded-lg border p-0.5"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                      }}
                    >
                      {(
                        [
                          { id: 'native', label: isZh ? '原生登录' : 'Native Auth' },
                          { id: 'bridge', label: isZh ? 'Bridge 代理' : 'Rust Bridge' },
                        ] as const
                      ).map((opt) => {
                        const active = cliCredentialMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setCliCredentialMode(opt.id);
                              if (activeCliKind) {
                                setCliPrefsMap(
                                  saveLocalCliPref(activeCliKind, { credentialMode: opt.id }),
                                );
                              }
                            }}
                            className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                              color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {showCwdEditor && (
                <div
                  className="mt-2 flex items-center gap-2 border-t pt-2"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    CWD:
                  </span>
                  <input
                    autoFocus
                    value={workspaceRoot}
                    onChange={(e) => setWorkspaceRoot(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' || e.key === 'Enter') {
                        e.preventDefault();
                        setShowCwdEditor(false);
                        textareaRef.current?.focus();
                      }
                    }}
                    className="flex-1 rounded border px-2 py-1 font-mono text-[11px]"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  />
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );

  const renderChatErrorBanner = (errText: string) => {
    const lower = errText.toLowerCase();
    const isCliAuthError =
      errText.includes('[CLI_LOGIN_REQUIRED]') ||
      lower.includes('has no credential configured') ||
      lower.includes('not logged in') ||
      lower.includes('login required') ||
      lower.includes('please set an auth method') ||
      lower.includes('gemini api key is missing') ||
      lower.includes('opencode auth login') ||
      lower.includes('authentication required') ||
      lower.includes('agent login') ||
      lower.includes('cursor_api_key');
    const isStallError = errText.includes('[CLI_TURN_STALLED]');
    const isToolLoopError = errText.includes('[CLI_TOOL_LOOP_DETECTED]');
    const isLoopbackRefused =
      errText.includes('upstream_loopback_refused') ||
      (lower.includes('econnrefused') &&
        (lower.includes('127.0.0.1') || lower.includes('localhost') || lower.includes('::1')));
    const cleanText = errText
      .replace(/^\[CLI_LOGIN_REQUIRED\]\s*/, '')
      .replace(/^\[CLI_TURN_STALLED\]\s*/, '')
      .replace(/^\[CLI_TOOL_LOOP_DETECTED\]\s*/, '');
    const selectedCliKind =
      resolveRouteForSelection(modelSelection).cliHarnessKind ??
      (lower.includes('kimi')
        ? 'kimi-code'
        : lower.includes('gemini')
          ? 'gemini-cli'
          : lower.includes('opencode')
            ? 'opencode'
            : lower.includes('cursor') || lower.includes('agent login')
              ? 'cursor-agent'
              : lower.includes('codex')
                ? 'codex'
                : lower.includes('claude')
                  ? 'claude-code'
                  : lower.includes('qoder')
                    ? 'qoder'
                    : lower.includes('qwen')
                      ? 'qwen-code'
                      : activeHarness);
    const matchedHarness = cliHarnesses.find((h) => h.kind === selectedCliKind);
    const loginCommand =
      matchedHarness?.loginCommand ||
      (selectedCliKind === 'kimi-code'
        ? 'kimi login'
        : selectedCliKind === 'gemini-cli'
          ? 'gemini'
          : selectedCliKind === 'opencode'
            ? 'opencode auth login'
            : selectedCliKind === 'cursor-agent'
              ? 'cursor-agent login'
              : selectedCliKind === 'codex'
                ? 'codex login'
                : selectedCliKind === 'qoder'
                  ? 'qodercli login'
                  : selectedCliKind === 'qwen-code'
                    ? 'qwen'
                    : 'claude login');

    return (
      <div
        className="w-full rounded-xl border px-3.5 py-2.5 text-xs"
        style={{
          borderColor: 'color-mix(in srgb, var(--mo-status-error) 32%, var(--mo-border-default))',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-status-error)' }} />
          <div className="min-w-0 flex-1 space-y-2">
            {(isStallError || isToolLoopError || isLoopbackRefused) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {isStallError
                    ? isZh
                      ? '回合超时保护 · Turn Stall Watchdog'
                      : 'Turn Stall Watchdog'
                    : isToolLoopError
                      ? isZh
                        ? '重复工具熔断 · Tool Loop Guard'
                        : 'Tool Loop Guard'
                      : isZh
                        ? '本机服务未启动 · Loopback ECONNREFUSED'
                        : 'Local Loopback Refused'}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {isStallError
                    ? isZh
                      ? '长时间无输出已自动中止，避免任务卡死；可直接点击下方重试。'
                      : 'Stopped automatically after prolonged silence to prevent hung turns.'
                    : isToolLoopError
                      ? isZh
                        ? '检测到相同参数工具连续重复调用，已熔断停止；建议换用模型或调整提示词。'
                        : 'Halted repeated identical tool calls without progress.'
                      : isZh
                        ? '本机端口无服务监听（非云端服务故障），请检查 Ollama / Magpie 或本机代理是否运行。'
                        : 'No process is listening on that local port (check Ollama / Magpie / local proxy).'}
                </span>
              </div>
            )}
            <div className="whitespace-pre-wrap break-words leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
              {cleanText}
            </div>
            {isCliAuthError && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(loginCommand);
                    setCopiedLoginCmd(true);
                    setTimeout(() => setCopiedLoginCmd(false), 1500);
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {copiedLoginCmd ? (
                    <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>
                    {copiedLoginCmd
                      ? isZh
                        ? `已复制 ${loginCommand}`
                        : `Copied ${loginCommand}`
                      : isZh
                        ? `复制登录命令 (${loginCommand})`
                        : `Copy ${loginCommand}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCliCredentialMode('bridge');
                    if (selectedCliKind) {
                      setCliPrefsMap(saveLocalCliPref(selectedCliKind, { credentialMode: 'bridge' }));
                    }
                    setChatError(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <Shuffle className="h-3 w-3" />
                  <span>{isZh ? '改用 Bridge 代理模式' : 'Switch to Bridge Proxy'}</span>
                </button>
              </div>
            )}
            {(() => {
              const lastUserPrompt = [...(detail?.messages ?? [])]
                .reverse()
                .find((m) => m.role === 'user' && m.contentText?.trim())
                ?.contentText?.trim();
              if (!lastUserPrompt || streaming) return null;
              return (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleSendStream(lastUserPrompt)}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-composer-bg)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{isZh ? '重试上一问' : 'Retry last prompt'}</span>
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* Center Conversational Canvas */}
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Single Seamless Top Bar (48px aligned with Sidebar header) */}
        <header
          className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4"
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
                aria-label="Open navigation"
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
                title={t('sidebar.expand')}
                aria-label={t('sidebar.expand')}
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
            <span className="truncate text-sm font-medium">
              {selectedId && detail?.session.session.id === selectedId
                ? detail.session.session.title
                : t('nav.newTask')}
            </span>
            <UiSelect
              variant="outline-pill"
              ariaLabel="Agent Harness"
              minMenuWidth={156}
              value={activeHarness}
              onChange={(next) => void handleHandoff(next)}
              options={HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }))}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium leading-none whitespace-nowrap transition-colors"
              style={{
                backgroundColor: inspectorOpen ? 'var(--mo-bg-elevated)' : 'transparent',
                color: inspectorOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
              title={t('chat.toggleInspector')}
            >
              <PanelRight className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none sm:inline">{t('chat.toggleInspector')}</span>
            </button>
            <ThemeLanguageControls variant="icon" />
          </div>
        </header>

        {showWelcome ? (
          /* Centered New Task Canvas */
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-10 pt-6">
            <div className="flex w-full max-w-[740px] flex-col items-center">
              <h1
                className="mb-6 text-center text-[26px] font-medium tracking-tight sm:text-[28px]"
                style={{ color: 'var(--mo-fg-primary)' }}
              >
                {t('newChat.greeting')}
              </h1>

              {renderComposerCard('below')}

              {chatError && <div className="mt-3 w-full">{renderChatErrorBanner(chatError)}</div>}

              <div className="mt-5 w-full">
                <div className="grid gap-2 sm:grid-cols-2">
                  {visibleSuggestions.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void handleSendStream(item.prompt)}
                        className="mo-hover flex w-full cursor-pointer items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        <Icon
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                        />
                        <div className="min-w-0">
                          <div
                            className="text-xs font-medium"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          >
                            {item.title}
                          </div>
                          <div
                            className="mt-0.5 line-clamp-1 text-[11px]"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {item.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft('/connect ');
                      setCaretPos('/connect '.length);
                      textareaRef.current?.focus();
                    }}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px]"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    <Sparkles className="h-3 w-3" style={{ color: 'var(--mo-fg-secondary)' }} />
                    <span>
                      {isZh
                        ? '/connect · /hire 创建伙伴 · /task 新建任务'
                        : '/connect · /hire Companion · /task New Task'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuggestionBatch((n) => n + 1)}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>{t('newChat.shuffle')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Scrollable Message Stream */}
            <div
              ref={scrollContainerRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                userPinnedBottomRef.current = distanceFromBottom < 88;
                setShowScrollBottom(distanceFromBottom > 120);
              }}
              className="relative min-h-0 flex-1 overflow-y-auto"
            >
              <div className={`mx-auto flex min-h-full flex-col px-4 py-6 ${arenaState ? 'max-w-5xl' : 'max-w-3xl'}`}>
                <div className="space-y-6 pb-4">
                {persistedMessages.map((m, msgIdx) => {
                  if (m.role === 'user') {
                    const parsedUser = parseUserDisplayParts(m.contentText ?? '');
                    return (
                      <div key={m.id} className="group flex flex-col items-end">
                        <div
                          className="max-w-[82%] space-y-2 rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                          style={{
                            backgroundColor: 'var(--mo-bg-elevated)',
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
                                      <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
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
                                    <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
                                    <span>{att.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {parsedUser.quoteText && (
                            <UserQuoteCard quoteText={parsedUser.quoteText} isZh={isZh} />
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
                  const priorSlice = persistedMessages.slice(0, msgIdx);
                  const prevUser = [...priorSlice]
                    .reverse()
                    .find((pm) => pm.role === 'user' && pm.contentText);
                  const turnCompanion = resolveCompanionForTurn(
                    prevUser?.contentText,
                    m.senderName,
                    findLastCompanionName(priorSlice),
                    bots,
                    selectedCompanion,
                  );
                  return (
                    <div key={m.id} className="flex items-start gap-3">
                      <AssistantAvatar companion={turnCompanion} />
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                        <RichAnswerCard content={m.contentText ?? ''} />
                        {badge?.cloudUnconfigured && (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                            style={{
                              backgroundColor: 'var(--mo-bg-surface)',
                              borderColor: 'var(--mo-border-default)',
                              color: 'var(--mo-fg-secondary)',
                            }}
                          >
                            <span className="min-w-0 flex-1">
                              {isZh
                                ? '云端模型未配置上游 Key（未扣费），可前往配置或切换本地引擎。'
                                : 'Cloud upstream API key is not configured (not billed). Configure a key or switch to local Ollama / Auto.'}
                            </span>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {onNavigateSection && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateSection('models')}
                                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                                  style={{
                                    backgroundColor: 'var(--mo-composer-bg)',
                                    borderColor: 'var(--mo-border-default)',
                                    color: 'var(--mo-fg-primary)',
                                  }}
                                >
                                  <span>{isZh ? '前往模型配置' : 'Open Models'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const firstLocalOpt = modelSourceOptions.find((opt) =>
                                    opt.value.startsWith('local::'),
                                  );
                                  setModelSelection(firstLocalOpt ? firstLocalOpt.value : 'auto');
                                  setChatError(null);
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--mo-send-bg)',
                                  color: 'var(--mo-send-fg)',
                                }}
                              >
                                <Shuffle className="h-3 w-3" />
                                <span>{isZh ? '切到本地 Ollama / 自动' : 'Switch to Local Ollama / Auto'}</span>
                              </button>
                            </div>
                          </div>
                        )}
                        <MessageActionBar
                          role="assistant"
                          copyText={stripThinkingTags(m.contentText ?? '')}
                          createdAt={m.createdAt}
                          badge={badge}
                          onQuote={handleQuote}
                          onRegenerate={
                            prevUser?.contentText
                              ? () => void handleRegenerateMessage(m, prevUser)
                              : undefined
                          }
                          onShareLink={selectedId ? handleShareSession : undefined}
                        />
                      </div>
                    </div>
                  );
                })}

                {arenaState && (
                  <div className="space-y-3">
                    {!arenaState.userMessagePersisted && (
                      <div className="flex justify-end">
                        <div
                          className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                          style={{
                            backgroundColor: 'var(--mo-bg-elevated)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {arenaState.displayPrompt}
                        </div>
                      </div>
                    )}

                    <div
                      className="rounded-2xl border p-4 space-y-3"
                      style={{
                        backgroundColor: 'var(--mo-composer-bg)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          <Columns2 className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
                          <span>{isZh ? '多模型 / 多 CLI 实时对比 PK' : 'Side-by-Side Model / CLI Arena'}</span>
                          {(arenaState.left.streaming || arenaState.right.streaming) && (
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}
                            >
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span className="font-mono tabular-nums">{streamElapsedSec.toFixed(1)}s</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(arenaState.left.error || arenaState.right.error) &&
                            !arenaState.left.streaming &&
                            !arenaState.right.streaming && (
                              <button
                                type="button"
                                onClick={() => {
                                  const failedSides: Array<'left' | 'right'> = [];
                                  if (arenaState.left.error) failedSides.push('left');
                                  if (arenaState.right.error) failedSides.push('right');
                                  void handleRetryArenaSlots(failedSides);
                                }}
                                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                                style={{
                                  borderColor: 'var(--mo-border-default)',
                                  color: 'var(--mo-fg-primary)',
                                }}
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>{isZh ? '重跑失败项' : 'Retry Failed'}</span>
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => setArenaState(null)}
                            className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-[11px]"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                          >
                            {isZh ? '关闭对比' : 'Dismiss'}
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        {(['left', 'right'] as const).map((side) => {
                          const slot = side === 'left' ? arenaState.left : arenaState.right;
                          const runningSlotTool = [...slot.tools].reverse().find((item) => item.status === 'running');
                          const slotPhase = runningSlotTool
                            ? `${isZh ? '执行工具' : 'Tools'} · ${runningSlotTool.name}`
                            : slot.thinking && !slot.buffer
                              ? isZh
                                ? '思考中'
                                : 'Reasoning'
                              : slot.buffer
                                ? isZh
                                  ? '生成中'
                                  : 'Generating'
                                : isZh
                                  ? '连接中'
                                  : 'Connecting';
                          return (
                            <div
                              key={side}
                              className="relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border p-3.5 space-y-3"
                              style={{
                                backgroundColor: 'var(--mo-bg-surface)',
                                borderColor: slot.streaming
                                  ? 'var(--mo-composer-border-focus)'
                                  : 'var(--mo-border-default)',
                              }}
                            >
                              {slot.streaming && (
                                <div className="mo-arena-progress-track" aria-hidden="true">
                                  <div className="mo-arena-progress-bar" />
                                </div>
                              )}
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--mo-border-default)' }}>
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span
                                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}
                                    >
                                      {side === 'left' ? 'A' : 'B'} · {slot.label}
                                    </span>
                                  </div>
                                  {slot.streaming ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 text-[10px] font-medium"
                                      style={{ color: 'var(--mo-fg-secondary)' }}
                                    >
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      <span>{slotPhase}</span>
                                      <span className="font-mono tabular-nums">{streamElapsedSec.toFixed(1)}s</span>
                                    </span>
                                  ) : slot.latencyMs != null ? (
                                    <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                                      <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--mo-fg-secondary)' }} />
                                      <span>{slot.latencyMs} ms</span>
                                    </span>
                                  ) : null}
                                </div>

                                {slot.tools.length > 0 && (
                                  <LiveToolTimeline tools={slot.tools} isZh={isZh} compact />
                                )}

                                {slot.thinking && (
                                  <ThinkingBlockCard
                                    text={slot.thinking}
                                    closed={Boolean(slot.buffer)}
                                    isStreaming={slot.streaming && !slot.buffer}
                                    elapsedSec={streamElapsedSec}
                                  />
                                )}

                                {slot.error ? (
                                  <div
                                    className="space-y-2 rounded-lg border px-2.5 py-2 text-xs"
                                    style={{
                                      borderColor:
                                        'color-mix(in srgb, var(--mo-status-error) 32%, var(--mo-border-default))',
                                      backgroundColor: 'var(--mo-bg-canvas)',
                                      color: 'var(--mo-status-error)',
                                    }}
                                  >
                                    <div className="break-words">{slot.error}</div>
                                    {!slot.streaming && (
                                      <div className="flex justify-end">
                                        <button
                                          type="button"
                                          onClick={() => void handleRetryArenaSlots([side])}
                                          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                                          style={{
                                            borderColor: 'var(--mo-border-default)',
                                            backgroundColor: 'var(--mo-composer-bg)',
                                            color: 'var(--mo-fg-primary)',
                                          }}
                                        >
                                          <RefreshCw className="h-2.5 w-2.5" />
                                          <span>{isZh ? '重试' : 'Retry'}</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : slot.buffer ? (
                                  <RichAnswerCard content={slot.buffer} isStreaming={slot.streaming} />
                                ) : (
                                  <div className="space-y-2.5 py-2" aria-busy="true">
                                    <div className="mo-skeleton-line w-11/12" />
                                    <div className="mo-skeleton-line w-4/5" />
                                    <div className="mo-skeleton-line w-3/5" />
                                    <div className="flex items-center gap-2 pt-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                      <span className="mo-bounce-dots" aria-hidden="true">
                                        <span />
                                        <span />
                                        <span />
                                      </span>
                                      <span>{isZh ? '等待首字响应...' : 'Waiting for first token...'}</span>
                                    </div>
                                  </div>
                                )}
                              </div>

                              {!slot.streaming && slot.buffer.trim() && (
                                <div className="flex justify-end pt-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleAdoptArenaWinner(side)}
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                                    style={{
                                      backgroundColor: 'var(--mo-send-bg)',
                                      color: 'var(--mo-send-fg)',
                                    }}
                                  >
                                    <Check className="h-3 w-3" />
                                    <span>{isZh ? '采纳此回答' : 'Adopt Answer'}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {inlineSetupCards.map((card) => (
                  <div key={card.id} className="space-y-3">
                    <div className="flex justify-end">
                      <div
                        className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                        style={{
                          backgroundColor: 'var(--mo-bg-elevated)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {card.userPrompt}
                      </div>
                    </div>

                    <div className="flex items-start gap-3">
                      <div
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
                      </div>
                      <div
                        className="min-w-0 flex-1 space-y-3 rounded-2xl border p-4 text-xs"
                        style={{
                          backgroundColor: 'var(--mo-composer-bg)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                              {isZh ? card.plan.titleZh : card.plan.title}
                            </div>
                            <div className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                              {isZh ? card.plan.summaryZh : card.plan.summary}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setInlineSetupCards((prev) => prev.filter((c) => c.id !== card.id))
                            }
                            className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
                            style={{ color: 'var(--mo-fg-muted)' }}
                            aria-label="Dismiss setup card"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {card.plan.fields.length > 0 && !card.result && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {card.plan.fields.map((field) => (
                              <label key={field.key} className="space-y-1 text-[11px]">
                                <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                                  {isZh ? field.labelZh : field.label}
                                </span>
                                <UiInput
                                  type={field.masked ? 'password' : 'text'}
                                  value={card.editedValues[field.key] ?? field.value}
                                  placeholder={field.placeholder}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setInlineSetupCards((prev) =>
                                      prev.map((c) =>
                                        c.id === card.id
                                          ? { ...c, editedValues: { ...c.editedValues, [field.key]: val } }
                                          : c,
                                      ),
                                    );
                                  }}
                                  className="font-mono text-[11px]"
                                />
                              </label>
                            ))}
                          </div>
                        )}

                        {card.result && (
                          <div
                            className={`rounded-xl border px-3 py-2.5 text-xs ${
                              card.result.ok
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            <div className="flex items-start gap-2 font-medium">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{isZh ? card.result.messageZh : card.result.message}</span>
                            </div>
                            {card.result.details && card.result.details.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5 pl-5">
                                {card.result.details.map((line) => (
                                  <span
                                    key={line}
                                    className="rounded-full border border-current/20 bg-black/5 px-2 py-0.5 font-mono text-[10px] dark:bg-white/5"
                                  >
                                    {line}
                                  </span>
                                ))}
                              </div>
                            )}
                            {(card.result.createdBot && onStartCompanionChat) ||
                            (card.result.createdSessionId && onOpenSession) ? (
                              <div className="mt-2.5 flex flex-wrap gap-2 pl-5">
                                {card.result.createdBot && onStartCompanionChat && (
                                  <UiButton
                                    variant="primary"
                                    size="sm"
                                    onClick={() => onStartCompanionChat(card.result!.createdBot!)}
                                  >
                                    <span>
                                      {isZh
                                        ? `立即与「${card.result.createdBot.name}」对话`
                                        : `Chat with ${card.result.createdBot.name}`}
                                    </span>
                                  </UiButton>
                                )}
                                {card.result.createdSessionId && onOpenSession && (
                                  <UiButton
                                    variant="primary"
                                    size="sm"
                                    onClick={() => onOpenSession(card.result!.createdSessionId!)}
                                  >
                                    <span>{isZh ? '打开任务工作区' : 'Open Task'}</span>
                                  </UiButton>
                                )}
                              </div>
                            ) : null}
                          </div>
                        )}

                        {card.error && (
                          <div className="flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{card.error}</span>
                          </div>
                        )}

                        {!card.result && card.plan.kind !== 'help' && (
                          <div className="flex items-center justify-end gap-2">
                            <UiButton
                              variant="primary"
                              size="sm"
                              disabled={card.executing}
                              onClick={() => void handleExecuteInlineSetupCard(card.id)}
                            >
                              {card.executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>
                                {card.executing
                                  ? isZh
                                    ? '正在处理...'
                                    : 'Running...'
                                  : card.plan.kind === 'bot_create' ||
                                      card.plan.kind === 'task_create' ||
                                      card.plan.kind === 'goal_create' ||
                                      card.plan.kind === 'schedule_create'
                                    ? isZh
                                      ? '确认并创建'
                                      : 'Confirm & Create'
                                    : isZh
                                      ? '确认并测试连接'
                                      : 'Confirm & Test'}
                              </span>
                            </UiButton>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                {optimisticUserText && (
                  <div className="flex justify-end">
                    <div
                      className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {optimisticUserText}
                    </div>
                  </div>
                )}

                {streaming && !arenaState && (
                  <div className="flex items-start gap-3">
                    <AssistantAvatar
                      companion={resolveCompanionForTurn(
                        null,
                        null,
                        streamingCompanionName ??
                          attachedChips.find((c) => c.type === 'bot')?.label ??
                          selectedCompanion?.name ??
                          findLastCompanionName(persistedMessages),
                        bots,
                        selectedCompanion,
                      )}
                      pulsing
                    />
                    <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                      {cliTools.length > 0 && <LiveToolTimeline tools={cliTools} isZh={isZh} />}
                      {cliThinking && (
                        <ThinkingBlockCard
                          text={cliThinking}
                          closed={Boolean(streamBuffer)}
                          isStreaming={!streamBuffer}
                          elapsedSec={streamElapsedSec}
                        />
                      )}
                      {streamBuffer && <RichAnswerCard content={streamBuffer} isStreaming />}
                      {(() => {
                        const runningTool = [...cliTools].reverse().find((item) => item.status === 'running');
                        const phaseLabel = runningTool
                          ? `${isZh ? '正在执行工具' : 'Running tool'} · ${runningTool.name}`
                          : cliThinking && !streamBuffer
                            ? isZh
                              ? '正在深度思考'
                              : 'Reasoning'
                            : streamBuffer
                              ? isZh
                                ? '正在生成回复'
                                : 'Generating'
                              : isZh
                                ? '正在连接模型'
                                : 'Connecting';
                        return (
                          <div className="flex items-center gap-2 pt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            <span className="mo-bounce-dots" aria-hidden="true">
                              <span />
                              <span />
                              <span />
                            </span>
                            <span className="truncate font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                              {phaseLabel}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums">{streamElapsedSec.toFixed(1)}s</span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
                </div>

                {chatError && <div className="mt-2">{renderChatErrorBanner(chatError)}</div>}
                <div ref={bottomRef} />
              </div>
            </div>

            {/* Bottom Floating Rounded Composer */}
            <div
              className="relative shrink-0 px-4 pb-4 pt-2"
              style={{
                background: 'linear-gradient(to top, var(--mo-bg-canvas) 75%, transparent)',
              }}
            >
              {showScrollBottom && (
                <button
                  type="button"
                  onClick={() => {
                    userPinnedBottomRef.current = true;
                    setShowScrollBottom(false);
                    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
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

              <div className="mx-auto max-w-3xl">{renderComposerCard('above')}</div>
            </div>
          </>
        )}
      </section>

      {/* Right Slide-Over Workspace Drawer (Files / Git Diff / Terminal) */}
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
                    borderColor: active ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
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
            <div className="flex items-center gap-1.5">
              <span
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-composer-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={execPlane === 'local' ? 'Local Rust Engine (:8082)' : 'Remote Java Backend'}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      execPlane === 'local' ? 'var(--mo-fg-secondary)' : 'var(--mo-fg-muted)',
                  }}
                />
                <span>{execPlane === 'local' ? (isZh ? '本地 Rust' : 'Local Rust') : (isZh ? '远程后端' : 'Remote')}</span>
              </span>
              <input
                value={workspaceRoot}
                onChange={(e) => setWorkspaceRoot(e.target.value)}
                placeholder={t('workspace.filesRootPlaceholder')}
                className="h-7 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11px] outline-none"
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
                      color: selectedFile?.relativePath === f.relativePath ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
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
                  <GitBranch className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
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
                      borderColor: !diffStaged ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                    }}
                  >
                    {t('workspace.diffUnstaged')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffStaged(true)}
                    className="cursor-pointer rounded border px-2 py-0.5 text-[11px]"
                    style={{
                      borderColor: diffStaged ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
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
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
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
