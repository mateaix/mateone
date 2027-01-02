import { normalizeBotProfile } from '../bots/companionTypes';
import { Bot, Code2, FileCode2, FileText, Folder, GitCompare, Search, Timer } from 'lucide-react';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import type { SetupDraftPlan, SetupExecutionResult } from '../../lib/setupConcierge';
import { parseAttachedImagesFromPrompt, type ParsedImageAttachment } from './composerImages';
import type { BotSummary } from './composerPalette';
import type { ConsensusDebateState } from './consensusDebate';
import { parseProcessNotes } from './turnProcessNotes';
import { parseTurnEndRecord, type TurnEndRecord } from './turnEndClassifier';
import { collapseCarriageReturnProgress } from './mcpToolLoop';
import { formatModelShort } from './usageDisplay';

export interface AgentSession {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  providerId: string | null;
  workingDir: string | null;
  status: string;
  createdAt?: number;
  updatedAt: number;
  source?: string;
}

export interface SessionView {
  session: AgentSession;
  inboxSection: string;
  priorityRank: number;
}

export interface SessionMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: string;
  harnessKind: string | null;
  senderName: string | null;
  contentText: string | null;
  toolCallsJson?: string | null;
  usageJson: string | null;
  createdAt: number;
}

export const TOOL_INPUT_PREVIEW_MAX_CHARS = 2048;
export const TOOL_OUTPUT_PREVIEW_MAX_CHARS = 8192;

export interface PersistedToolCallItem {
  toolCallId: string;
  toolName: string;
  inputPreview: string;
  outputPreview?: string;
  status: 'done' | 'error';
}

export function parsePersistedToolCalls(raw?: string | null): PersistedToolCallItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PersistedToolCallItem[] = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const item = parsed[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const toolName = String(obj.toolName ?? obj.name ?? '').trim();
      if (!toolName) continue;
      out.push({
        toolCallId: String(obj.toolCallId ?? obj.callId ?? `tc_${i}`),
        toolName,
        inputPreview: String(obj.inputPreview ?? obj.inputSummary ?? '').slice(
          0,
          TOOL_INPUT_PREVIEW_MAX_CHARS,
        ),
        outputPreview: obj.outputPreview
          ? String(obj.outputPreview).slice(0, TOOL_OUTPUT_PREVIEW_MAX_CHARS)
          : undefined,
        status: obj.status === 'error' || obj.isError === true ? 'error' : 'done',
      });
    }
    return out;
  } catch {
    return [];
  }
}

export interface SessionDetailView {
  session: SessionView;
  messages: SessionMessage[];
}

export interface CustomProviderOption {
  id: string;
  name: string;
  protocolType: string;
  baseUrl?: string;
  modelsJson?: string;
  enabled: boolean;
}

export interface CatalogSummary {
  customProviders: CustomProviderOption[];
}

export interface DiscoveredLocalModel {
  id: string;
  displayName: string;
  runtime: string;
  baseUrl: string;
  sizeBytes?: number | null;
  parameterSize?: string | null;
  ownedBy?: string | null;
  magpieLabel?: string | null;
  discoveredName?: string | null;
  supplierLabel?: string | null;
  opaqueModelId?: boolean;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  supportsVision?: boolean | null;
  supportsTools?: boolean | null;
  supportsReasoning?: boolean | null;
  supportedEfforts?: string[] | null;
  nativeProtocol?: string | null;
  inputCostPerMtok?: number | null;
  outputCostPerMtok?: number | null;
  cacheReadCostPerMtok?: number | null;
  cacheWriteCostPerMtok?: number | null;
}

export interface LocalDiscoveryReport {
  models: DiscoveredLocalModel[];
}

export interface FileEntry {
  relativePath: string;
  name: string;
  isDir: boolean;
  sizeBytes: number;
}

export interface FileReadResult {
  relativePath: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  mediaKind?: 'image' | 'model3d' | 'binary';
  revision?: number;
}

export interface GitContextInfo {
  repoRoot: string;
  branch: string;
  headCommit: string;
  dirty: boolean;
  changedFiles: string[];
}

export interface GitDiffResult {
  repoRoot: string;
  staged: boolean;
  diffText: string;
}

export interface ShellExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  blocked: boolean;
  blockedReason: string | null;
}

export interface LiveToolItem {
  id: string;
  name: string;
  status: 'running' | 'done' | 'error';
  preview?: string;
  outputPreview?: string;
  liveOutput?: string;
}

export function appendToolOutputDelta(
  list: LiveToolItem[],
  ev: { toolCallId: string; delta: string },
  maxChars = 2048,
): LiveToolItem[] {
  if (!ev.toolCallId || !ev.delta) return list;
  const idx = list.findIndex((item) => item.id === ev.toolCallId);
  if (idx === -1) return list;
  const prev = list[idx];
  const combined = collapseCarriageReturnProgress(`${prev.liveOutput ?? ''}${ev.delta}`);
  const trimmed = combined.length > maxChars ? combined.slice(combined.length - maxChars) : combined;
  return list.map((item, i) => (i === idx ? { ...item, liveOutput: trimmed } : item));
}

export function upsertToolCall(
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

export function completeToolCall(
  list: LiveToolItem[],
  ev: { toolCallId: string; toolName: string; outputPreview: string; isError: boolean },
): LiveToolItem[] {
  const idx = list.findIndex((item) => item.id === ev.toolCallId);
  const resolvedName = ev.toolName?.trim();
  const nextStatus: LiveToolItem['status'] = ev.isError ? 'error' : 'done';
  const nextOutput = ev.outputPreview?.trim() || undefined;
  if (idx === -1) {
    return [
      ...list,
      {
        id: ev.toolCallId,
        name: resolvedName && resolvedName !== 'tool' ? resolvedName : 'tool',
        status: nextStatus,
        preview: nextOutput,
        outputPreview: nextOutput,
      },
    ];
  }
  return list.map((item, i) =>
    i === idx
      ? {
          ...item,
          name: resolvedName && resolvedName !== 'tool' ? resolvedName : item.name,
          status: nextStatus,
          preview: item.preview ?? nextOutput,
          outputPreview: nextOutput ?? item.outputPreview,
        }
      : item,
  );
}

export function readDraftStorage(sessionId: string | null): string {
  try {
    const raw = localStorage.getItem(`mateone.draft.${sessionId ?? 'new'}`) ?? '';
    return raw.trim() ? raw : '';
  } catch {
    return '';
  }
}

export const DRAFT_INDEX_KEY = 'mateone.draft.__index.v1';
export const MAX_STORED_DRAFTS = 40;

function readDraftIndex(): string[] {
  try {
    const raw = localStorage.getItem(DRAFT_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeDraftIndex(ids: string[]): void {
  try {
    if (ids.length === 0) {
      localStorage.removeItem(DRAFT_INDEX_KEY);
    } else {
      localStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(ids));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearDraftStorage(sessionId: string | null): void {
  try {
    const bucket = sessionId ?? 'new';
    localStorage.removeItem(`mateone.draft.${bucket}`);
    if (bucket !== 'new') {
      writeDraftIndex(readDraftIndex().filter((id) => id !== bucket));
    }
  } catch {
    // ignore storage errors
  }
}

export function writeDraftStorage(sessionId: string | null, text: string): void {
  try {
    const bucket = sessionId ?? 'new';
    const key = `mateone.draft.${bucket}`;
    if (text.trim()) {
      localStorage.setItem(key, text);
      if (bucket !== 'new') {
        const nextIdx = [bucket, ...readDraftIndex().filter((id) => id !== bucket)];
        while (nextIdx.length > MAX_STORED_DRAFTS) {
          const evicted = nextIdx.pop();
          if (evicted && evicted !== 'new') {
            localStorage.removeItem(`mateone.draft.${evicted}`);
          }
        }
        writeDraftIndex(nextIdx);
      }
    } else {
      localStorage.removeItem(key);
      if (bucket !== 'new') {
        writeDraftIndex(readDraftIndex().filter((id) => id !== bucket));
      }
    }
  } catch {
    // ignore storage errors
  }
}

const MODEL_DEFAULT_KEY = 'mateone.modelSelection.default';
const MODEL_SESSION_PREFIX = 'mateone.modelSelection.session.';
const MODEL_LABEL_PREFIX = 'mateone.modelSelection.label.';
const HARNESS_PREF_KEY = 'mateone.workspace.activeHarness';
const PERMISSION_PREF_KEY = 'mateone.workspace.cliPermissionMode';

export function formatFallbackSelectionLabel(selection: string): string {
  if (selection.startsWith('cli::')) {
    const kind = selection.slice('cli::'.length);
    const matched = HARNESS_OPTIONS.find((h) => h.id === kind);
    return matched?.label ?? formatModelShort(kind);
  }
  if (selection.startsWith('cloud::')) {
    return formatModelShort(selection.slice('cloud::'.length));
  }
  if (selection.startsWith('local::')) {
    const parts = selection.split('::');
    if (parts.length >= 4) {
      return formatModelShort(parts.slice(3).join('::'));
    }
    return formatModelShort(parts.slice(2).join('::') || parts[1] || selection);
  }
  if (selection.startsWith('custom::')) {
    const parts = selection.split('::');
    return formatModelShort(parts[2] || parts[1] || selection);
  }
  return formatModelShort(selection);
}

export function readCachedModelLabel(selection: string): string | null {
  try {
    const raw = localStorage.getItem(`${MODEL_LABEL_PREFIX}${selection}`);
    return raw?.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeCachedModelLabel(selection: string, label: string): void {
  try {
    const clean = selection.trim();
    if (clean && clean !== 'auto' && clean !== 'none' && label.trim()) {
      localStorage.setItem(`${MODEL_LABEL_PREFIX}${clean}`, label.trim());
    }
  } catch {
    // ignore storage errors
  }
}

export function isModelSelectionStorageKey(key: string | null): boolean {
  return key === MODEL_DEFAULT_KEY;
}

export function readModelSelectionStorage(sessionId?: string | null): string {
  try {
    if (sessionId) {
      const perSession = localStorage.getItem(`${MODEL_SESSION_PREFIX}${sessionId}`);
      if (perSession?.trim()) return perSession.trim();
    }
    const saved = localStorage.getItem(MODEL_DEFAULT_KEY);
    return saved?.trim() ? saved.trim() : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeModelSelectionStorage(
  selection: string,
  sessionId?: string | null,
  label?: string | null,
): void {
  try {
    const clean = selection.trim() || 'auto';
    localStorage.setItem(MODEL_DEFAULT_KEY, clean);
    if (sessionId) {
      localStorage.setItem(`${MODEL_SESSION_PREFIX}${sessionId}`, clean);
    }
    if (label?.trim() && clean !== 'auto' && clean !== 'none') {
      localStorage.setItem(`${MODEL_LABEL_PREFIX}${clean}`, label.trim());
    }
  } catch {
    // ignore storage errors
  }
}

export function readSavedHarness(): string {
  try {
    const saved = localStorage.getItem(HARNESS_PREF_KEY);
    return saved?.trim() ? saved.trim() : 'claude-code';
  } catch {
    return 'claude-code';
  }
}

export function writeSavedHarness(harness: string): void {
  try {
    if (harness.trim()) {
      localStorage.setItem(HARNESS_PREF_KEY, harness.trim());
    }
  } catch {
    // ignore storage errors
  }
}

import type { WorkspacePermissionMode } from './permissionModes';

export function readSavedPermissionMode(): WorkspacePermissionMode {
  try {
    const raw = localStorage.getItem(PERMISSION_PREF_KEY);
    if (
      raw === 'default' ||
      raw === 'auto' ||
      raw === 'bypassPermissions' ||
      raw === 'plan' ||
      raw === 'acceptEdits'
    ) {
      return raw === 'acceptEdits' ? 'auto' : raw;
    }
    return 'default';
  } catch {
    return 'default';
  }
}

export function writeSavedPermissionMode(mode: WorkspacePermissionMode): void {
  try {
    localStorage.setItem(PERMISSION_PREF_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export interface ArenaSlotState<TTool = LiveToolItem> {
  label: string;
  selection: string;
  buffer: string;
  thinking: string;
  model?: string;
  tools: TTool[];
  streaming: boolean;
  latencyMs: number | null;
  error: string | null;
  engine: string;
  inputTokens: number;
  outputTokens: number;
  supplier?: string;
  costUsdMicros?: number | null;
  routeOverride?: ResolvedRoute;
  systemPrompt?: string;
  executionPromptOverride?: string;
  modelOverride?: string;
  permissionOverride?: WorkspacePermissionMode;
  companionName?: string;
  companionHarness?: string;
}

export interface ArenaState<TTool = LiveToolItem> {
  sessionId: string;
  displayPrompt: string;
  composedPrompt: string;
  userMessagePersisted?: boolean;
  mode?: 'pk' | 'debate';
  left: ArenaSlotState<TTool>;
  right: ArenaSlotState<TTool>;
  debate?: ConsensusDebateState | null;
}

export interface InlineSetupCardItem {
  id: string;
  userPrompt: string;
  plan: SetupDraftPlan;
  editedValues: Record<string, string>;
  executing: boolean;
  result: SetupExecutionResult | null;
  error: string | null;
}

export interface ResolvedRoute {
  route: 'cloud' | 'cli' | 'local' | 'custom' | 'auto' | 'none';
  providerId?: string;
  modelId?: string;
  cliHarnessKind?: string;
  localBaseUrl?: string;
  localModelMeta?: DiscoveredLocalModel;
}

export interface ResolvedCompanionAvatar {
  color?: string;
  name: string;
  avatarEmoji?: string | null;
}

export const HARNESS_OPTIONS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'kimi-code', label: 'Kimi Code CLI' },
  { id: 'deepseek-harness', label: 'DeepSeek Harness (dsh)' },
  { id: 'qoder', label: 'Qoder CLI' },
  { id: 'qwen-code', label: 'Qwen Code CLI' },
  { id: 'codebuddy', label: 'CodeBuddy CLI' },
  { id: 'workbuddy', label: 'WorkBuddy (腾讯)' },
  { id: 'taiyi', label: '太一工作 (Taiyi)' },
  { id: 'iflow', label: 'iFlow CLI' },
  { id: 'trae', label: 'Trae CLI' },
  { id: 'cursor-agent', label: 'Cursor Agent' },
  { id: 'pi', label: 'Pi' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
  { id: 'opencode', label: 'OpenCode / ACP' },
  { id: 'aider', label: 'Aider CLI' },
  { id: 'github-copilot', label: 'GitHub Copilot CLI' },
  { id: 'goose', label: 'Goose CLI (Block)' },
  { id: 'amp', label: 'Amp CLI (Sourcegraph)' },
  { id: 'droid', label: 'Factory Droid CLI' },
  { id: 'cline', label: 'Cline CLI' },
  { id: 'kiro', label: 'Kiro CLI (AWS)' },
  { id: 'auggie', label: 'Augment Code CLI' },
  { id: 'kilo', label: 'Kilo Code CLI' },
  { id: 'crush', label: 'Charm Crush CLI' },
  { id: 'vibe', label: 'Mistral Vibe CLI' },
  { id: 'openhands', label: 'OpenHands CLI' },
  { id: 'rovo-dev', label: 'Rovo Dev CLI (Atlassian)' },
  { id: 'roo-code', label: 'Roo Code CLI' },
  { id: 'plandex', label: 'Plandex CLI' },
  { id: 'agentscope', label: 'AgentScope' },
];

export const WORKSPACE_ROOT_STORAGE_KEY = 'mateone.workspace.root';
export const DEFAULT_CWD = '.';

export function getStoredWorkspaceRoot(): string {
  if (typeof window === 'undefined') return DEFAULT_CWD;
  try {
    const saved = window.localStorage.getItem(WORKSPACE_ROOT_STORAGE_KEY)?.trim();
    return saved && saved !== '.' ? saved : DEFAULT_CWD;
  } catch {
    return DEFAULT_CWD;
  }
}

export function parseUsageBadge(usageJson: string | null): {
  live: boolean;
  engine: string;
  model?: string;
  supplier?: string;
  fallbackReason?: string;
  cloudUnconfigured?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  costUsdMicros?: number;
  turnId?: string;
  changeSet?: TurnChangeSetItem | null;
  companionName?: string;
  processNotes?: string[];
  stopped?: boolean;
  interrupted?: boolean;
  externalSessionId?: string;
  turnEnd?: TurnEndRecord;
} | null {
  if (!usageJson) return null;
  try {
    const parsed = JSON.parse(usageJson) as {
      live?: boolean;
      engine?: string;
      model?: string;
      supplier?: string;
      costUsdMicros?: number;
      billingSource?: string;
      fallbackReason?: string;
      inputTokens?: number;
      outputTokens?: number;
      turnId?: string;
      changeSet?: TurnChangeSetItem | null;
      companionName?: string;
      processNotes?: unknown;
      stopped?: boolean;
      interrupted?: boolean;
      externalSessionId?: string;
      turnEnd?: unknown;
    };
    const baseEngine = typeof parsed.engine === 'string' ? parsed.engine : 'harness';
    const model =
      typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : undefined;
    const supplier =
      typeof parsed.supplier === 'string' && parsed.supplier.trim()
        ? parsed.supplier.trim()
        : undefined;
    const companionName =
      typeof parsed.companionName === 'string' && parsed.companionName.trim()
        ? parsed.companionName.trim()
        : undefined;
    const costUsdMicros =
      typeof parsed.costUsdMicros === 'number' && parsed.costUsdMicros > 0
        ? parsed.costUsdMicros
        : undefined;
    const fallbackReason =
      typeof parsed.fallbackReason === 'string' && parsed.fallbackReason.trim()
        ? parsed.fallbackReason.trim()
        : undefined;
    return {
      live: Boolean(parsed.live),
      engine: baseEngine,
      model,
      supplier,
      fallbackReason,
      cloudUnconfigured: baseEngine === 'cloud-unconfigured',
      inputTokens: typeof parsed.inputTokens === 'number' ? parsed.inputTokens : undefined,
      outputTokens: typeof parsed.outputTokens === 'number' ? parsed.outputTokens : undefined,
      costUsdMicros,
      turnId: typeof parsed.turnId === 'string' ? parsed.turnId : undefined,
      changeSet: parsed.changeSet ?? null,
      companionName,
      processNotes: (() => {
        const notes = parseProcessNotes(parsed.processNotes);
        return notes.length > 0 ? notes : undefined;
      })(),
      stopped: parsed.stopped === true ? true : undefined,
      interrupted: parsed.interrupted === true ? true : undefined,
      externalSessionId:
        typeof parsed.externalSessionId === 'string' && parsed.externalSessionId.trim()
          ? parsed.externalSessionId.trim()
          : undefined,
      turnEnd: parseTurnEndRecord(parsed.turnEnd),
    };
  } catch {
    return null;
  }
}

export function mergeThinkingIntoContent(thinking: string, content: string): string {
  const cleanThinking = thinking.trim();
  if (!cleanThinking || content.includes('<think>')) {
    return content;
  }
  return `<think>\n${cleanThinking}\n</think>\n\n${content}`;
}

export interface ThinkingSegment {
  text: string;
  closed: boolean;
}

function countRun(str: string, start: number, ch: string): number {
  let n = 0;
  while (start + n < str.length && str[start + n] === ch) n += 1;
  return n;
}

function findMatchingInlineBackticks(str: string, openEnd: number, tickLen: number): number {
  let j = openEnd;
  while (j < str.length) {
    if (str[j] === '\n' && (str[j + 1] === '\n' || (str[j + 1] === '\r' && str[j + 2] === '\n'))) {
      return -1;
    }
    if (str[j] === '`') {
      const run = countRun(str, j, '`');
      if (run === tickLen) return j + run;
      j += run;
      continue;
    }
    j += 1;
  }
  return -1;
}

export function splitThinkingSegments(raw: string): {
  thinkingBlocks: ThinkingSegment[];
  body: string;
} {
  const thinkingBlocks: ThinkingSegment[] = [];
  const remaining: string[] = [];
  let lastEmit = 0;
  let i = 0;
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  while (i < raw.length) {
    const atLineStart = i === 0 || raw[i - 1] === '\n';
    if (atLineStart) {
      let indent = 0;
      while (indent < 3 && i + indent < raw.length && raw[i + indent] === ' ') indent += 1;
      const pos = i + indent;
      const fc = raw[pos];
      if (fc === '`' || fc === '~') {
        const run = countRun(raw, pos, fc);
        if (run >= 3) {
          const lineEnd = raw.indexOf('\n', pos + run);
          const restOfLine = raw.slice(pos + run, lineEnd === -1 ? raw.length : lineEnd);
          if (fenceChar === null && (fc === '~' || !restOfLine.includes('`'))) {
            fenceChar = fc;
            fenceLen = run;
            i = lineEnd === -1 ? raw.length : lineEnd + 1;
            continue;
          }
          if (fenceChar === fc && run >= fenceLen && restOfLine.trim() === '') {
            fenceChar = null;
            fenceLen = 0;
            i = lineEnd === -1 ? raw.length : lineEnd + 1;
            continue;
          }
        }
      }
    }

    if (fenceChar === null && raw[i] === '`') {
      const run = countRun(raw, i, '`');
      const matchEnd = findMatchingInlineBackticks(raw, i + run, run);
      if (matchEnd !== -1) {
        i = matchEnd;
        continue;
      }
      i += run;
      continue;
    }

    if (
      fenceChar === null &&
      raw.startsWith('<think>', i) &&
      (i === 0 || !/[A-Za-z0-9_]/.test(raw[i - 1]))
    ) {
      if (i > lastEmit) {
        remaining.push(raw.slice(lastEmit, i));
      }
      const contentStart = i + '<think>'.length;
      const closeIdx = raw.indexOf('</think>', contentStart);
      if (closeIdx === -1) {
        const txt = raw.slice(contentStart).trim();
        if (txt) thinkingBlocks.push({ text: txt, closed: false });
        lastEmit = raw.length;
        break;
      }
      const txt = raw.slice(contentStart, closeIdx).trim();
      if (txt) thinkingBlocks.push({ text: txt, closed: true });
      i = closeIdx + '</think>'.length;
      while (i < raw.length && (raw[i] === ' ' || raw[i] === '\t' || raw[i] === '\r' || raw[i] === '\n')) {
        if (raw[i] === '\n') {
          i += 1;
          break;
        }
        i += 1;
      }
      lastEmit = i;
      continue;
    }

    i += 1;
  }

  if (lastEmit < raw.length) {
    remaining.push(raw.slice(lastEmit));
  }

  return {
    thinkingBlocks,
    body: remaining.join('').trim(),
  };
}

export function stripThinkingTags(raw: string): string {
  return splitThinkingSegments(raw).body;
}

export function deriveSessionTitle(prompt: string): string {
  const oneLine = prompt.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= 36) return oneLine || 'New Chat';
  return `${oneLine.slice(0, 36)}...`;
}

export function parseUserDisplayParts(raw: string): {
  quoteText: string | null;
  attachments: Array<{ kind: string; label: string; path?: string; content?: string; lineCount?: number }>;
  images: ParsedImageAttachment[];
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
  const { images, cleanedText: withoutImages } = parseAttachedImagesFromPrompt(withoutQuote);
  const attachments: Array<{ kind: string; label: string; path?: string; content?: string; lineCount?: number }> = [];
  const tagPattern =
    /<(file|git-diff|attached-file|companion|memory|pasted-text|extra-dir)\b([^>]*)>([\s\S]*?)<\/\1>\s*/g;
  const body = withoutImages
    .replace(tagPattern, (_full, tag: string, attrs: string, inner: string) => {
      const attrMatch = /(?:path|name|title|label)="([^"]*)"/.exec(attrs);
      const label = (attrMatch?.[1] || tag).replace(/&quot;/g, '"');
      const pathMatch = /\bpath="([^"]*)"/.exec(attrs);
      const path = pathMatch?.[1]?.replace(/&quot;/g, '"') || undefined;
      const linesMatch = /\blines="(\d+)"/.exec(attrs);
      const lineCount = linesMatch ? Number(linesMatch[1]) : undefined;
      if (tag === 'pasted-text' || tag === 'attached-file') {
        attachments.push({ kind: tag, label, path, content: inner.trim(), lineCount });
      } else {
        attachments.push({ kind: tag, label, path });
      }
      return '';
    })
    .trim();
  const hasRichAttachment =
    images.length > 0 ||
    attachments.some((a) => a.kind === 'pasted-text' || a.kind === 'attached-file');
  const fallbackBody = hasRichAttachment ? '' : (withoutImages.trim() || raw);
  return { quoteText, attachments, images, bodyText: body || fallbackBody };
}

export function findLastCompanionName(messages: SessionMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const pm = messages[i];
    if (pm.role !== 'user' || !pm.contentText) continue;
    const parsed = parseUserDisplayParts(pm.contentText);
    const comp = parsed.attachments.find((a) => a.kind === 'companion');
    if (comp?.label) return comp.label;
  }
  return null;
}

export function resolveCompanionForTurn(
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

  if (!targetName && selectedCompanion?.name) {
    targetName = selectedCompanion.name;
  }

  if (!targetName) return null;

  const cleanTarget = targetName.trim().toLowerCase();
  const matchedBot = bots.find((b) => b.name.trim().toLowerCase() === cleanTarget);
  const profile = matchedBot ?? (selectedCompanion?.name.trim().toLowerCase() === cleanTarget ? selectedCompanion : null);
  const avatar = profile ? normalizeBotProfile(profile).avatar : null;
  return {
    name: matchedBot?.name ?? targetName,
    avatarEmoji: avatar?.emoji,
    color: avatar?.color,
  };
}

export function buildSuggestionSets(t: (key: string) => string) {
  return [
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
  ];
}
