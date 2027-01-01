import { getConnectionConfig } from '../../lib/connection';
import type { PendingPermissionItem } from '../../lib/engineeringApi';
import type { ChatMessageContent } from '../../lib/localRuntime';
import {
  evaluateAutoPermissionViaRuntime,
  isReadOnlyToolName,
  normalizeWorkspacePermissionMode,
  type WorkspacePermissionMode,
} from './permissionModes';
import { getStoredWorkspaceRoot, readSavedPermissionMode } from './workspaceTypes';
import {
  TOOL_INPUT_PREVIEW_MAX_CHARS,
  TOOL_OUTPUT_PREVIEW_MAX_CHARS,
  type PersistedToolCallItem,
} from './workspaceTypes';

export class ToolsUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolsUnsupportedError';
  }
}

export interface OpenAiToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LocalAutomationToolBundle {
  tools: OpenAiToolDef[];
  systemAddendum: string;
  browserEnabled: boolean;
  computerEnabled: boolean;
  androidEnabled: boolean;
  artifactsEnabled?: boolean;
  dbEnabled?: boolean;
}

export interface ToolLoopCallEvent {
  toolCallId: string;
  toolName: string;
  inputPreview: string;
}

export interface ToolLoopResultEvent {
  toolCallId: string;
  toolName: string;
  outputPreview: string;
  isError: boolean;
}

export interface McpToolLoopResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  toolCalls: PersistedToolCallItem[];
  engine: string;
}

interface StatusProbe {
  enabled?: boolean;
  paused?: boolean;
}

interface McpListToolsResponse {
  result?: {
    tools?: Array<{
      name?: string;
      description?: string;
      inputSchema?: Record<string, unknown>;
    }>;
  };
}

interface McpCallToolResponse {
  result?: {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: { message?: string };
}

interface AssembledToolCall {
  id: string;
  name: string;
  arguments: string;
}

const MAX_TOOL_OUTPUT_CHARS = 16_000;
const BASE64_STRIP_THRESHOLD = 1024;
const DEFAULT_MAX_ROUNDS = 8;
const localToolSessionGrants = new Map<string, Set<string>>();

export function clearLocalToolSessionGrants(sessionId?: string): void {
  if (sessionId) {
    localToolSessionGrants.delete(sessionId);
  } else {
    localToolSessionGrants.clear();
  }
}

function hasSessionToolGrant(sessionKey: string, toolName: string): boolean {
  return localToolSessionGrants.get(sessionKey)?.has(toolName) ?? false;
}

function recordSessionToolGrant(sessionKey: string, toolName: string): void {
  let set = localToolSessionGrants.get(sessionKey);
  if (!set) {
    set = new Set<string>();
    localToolSessionGrants.set(sessionKey, set);
  }
  set.add(toolName);
}

function inferLocalToolRiskLevel(
  toolName: string,
  hint?: string,
): 'low' | 'medium' | 'high' | 'critical' {
  if (hint === 'low' || hint === 'medium' || hint === 'high' || hint === 'critical') {
    return hint;
  }
  const lower = toolName.toLowerCase();
  if (lower.includes('delete') || lower.includes('shell') || lower.includes('exec')) {
    return 'high';
  }
  if (lower.startsWith('computer_') || lower.startsWith('android_') || lower.startsWith('browser_')) {
    return 'medium';
  }
  return 'medium';
}

function buildLocalToolPermissionItem(params: {
  toolCallId: string;
  toolName: string;
  argsPreview: string;
  engine: string;
  sessionId?: string;
  riskLevel?: 'low' | 'medium' | 'high' | 'critical';
  riskReasons?: string[];
}): PendingPermissionItem {
  return {
    requestId: `local_perm_${params.toolCallId}_${Date.now().toString(36)}`,
    turnId: 'local-mcp-loop',
    sessionId: params.sessionId ?? null,
    harness: params.engine,
    kind: params.toolName,
    title: params.toolName,
    detail: params.argsPreview.slice(0, TOOL_INPUT_PREVIEW_MAX_CHARS),
    riskLevel: params.riskLevel ?? inferLocalToolRiskLevel(params.toolName),
    riskReasons: params.riskReasons ?? [],
    options: [
      { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
      { optionId: 'allow_session', label: 'Allow session', kind: 'allow_session' },
      { optionId: 'reject', label: 'Deny', kind: 'reject_once' },
    ],
    createdAtMs: Date.now(),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
}

async function probeStatus(url: string, signal?: AbortSignal): Promise<StatusProbe | null> {
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 1200, signal);
    if (!res.ok) return null;
    return (await res.json()) as StatusProbe;
  } catch {
    return null;
  }
}

function buildSystemAddendum(
  browserOn: boolean,
  computerOn: boolean,
  androidOn: boolean,
  artifactsOn: boolean,
  dbOn: boolean,
): string {
  const lines: string[] = [
    'You have live local execution tools attached to this conversation. Never say you cannot open browsers or apps when a relevant tool is available; call the tool directly and report the real result.',
  ];
  if (browserOn) {
    lines.push(
      '- Browser automation: use `browser_open` with a full `https://` URL (e.g. `https://www.baidu.com`) to open websites, and `browser_snapshot` / `browser_act` / `browser_read` to inspect or interact with pages.',
    );
  }
  if (computerOn) {
    lines.push(
      '- Computer Use: use `computer_launch_app` to launch desktop apps (on macOS prefer English names like `Calculator`, `Notes`, `Terminal`, `Google Chrome`, `WeChat`; on Windows `calc`, `notepad`, `chrome`; on Linux `gnome-calculator`, `google-chrome`), and `computer_list_windows` / `computer_get_window_state` / `computer_click` / `computer_type_text` as needed.',
    );
  }
  if (androidOn) {
    lines.push(
      '- Android automation: use `android_list_devices`, `android_get_state`, `android_tap`, `android_swipe`, or `android_type_text`.',
    );
  }
  if (artifactsOn) {
    lines.push(
      '- Artifacts & 3D Studio: when the user asks for an interactive web page, report, chart, dashboard, slides, or 3D/Blender scene, call `artifact_publish` or `artifact_blender_compile` directly instead of dumping raw HTML into chat.',
    );
  }
  if (dbOn) {
    lines.push(
      '- Database Ask-Data & Deep Inspection (`db_*` tools):',
      '  1. Identify the target connection from `<database>` context or `db_connections_list` (never guess credentials or hosts).',
      '  2. Before writing SQL, inspect tables/columns via `db_schema_inspect` (never hallucinate column names).',
      '  3. Run analytical read-only SQL with `db_query_readonly` (use `db_explain` first for large joins/scans). Summarize key numbers clearly — the UI automatically renders an interactive table/chart card from `db_query_readonly`.',
      '  4. For write/DDL requests, call `db_execute_guarded` without `approvalToken` so the user gets an inline approval card.',
      '  5. For health checks, slow queries, locks, bloat, or TXID/auto-increment inspection, call `db_health_inspect` and synthesize P0/P1/P2 findings with prioritized fix steps.',
    );
  }
  return lines.join('\n');
}

export async function fetchActiveLocalAutomationTools(
  signal?: AbortSignal,
): Promise<LocalAutomationToolBundle | null> {
  if (signal?.aborted) return null;
  const cfg = getConnectionConfig();
  const [browserSt, computerSt, androidSt] = await Promise.all([
    probeStatus(`${cfg.localRuntimeUrl}/api/local/browser-ext/status`, signal),
    probeStatus(`${cfg.localRuntimeUrl}/api/local/computer-use/status`, signal),
    probeStatus(`${cfg.localRuntimeUrl}/api/local/android-use/status`, signal),
  ]);

  const browserEnabled = Boolean(browserSt?.enabled);
  const computerEnabled = Boolean(computerSt?.enabled && !computerSt?.paused);
  const androidEnabled = Boolean(androidSt?.enabled);

  try {
    const res = await fetchWithTimeout(
      `${cfg.localMcpUrl}/mcp`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      },
      2000,
      signal,
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as McpListToolsResponse;
    const rawTools = payload.result?.tools;
    if (!Array.isArray(rawTools) || rawTools.length === 0) return null;

    const tools: OpenAiToolDef[] = [];
    let artifactsEnabled = false;
    let dbEnabled = false;
    for (const t of rawTools) {
      const name = typeof t.name === 'string' ? t.name.trim() : '';
      if (!name) continue;
      const isArtifact = name.startsWith('artifact_');
      const isDb = name.startsWith('db_');
      const include =
        isArtifact ||
        isDb ||
        (browserEnabled && name.startsWith('browser_') && name !== 'browser_open_tab') ||
        (computerEnabled && name.startsWith('computer_')) ||
        (androidEnabled && name.startsWith('android_'));
      if (!include) continue;
      if (isArtifact) artifactsEnabled = true;
      if (isDb) dbEnabled = true;
      tools.push({
        type: 'function',
        function: {
          name,
          description: typeof t.description === 'string' ? t.description : '',
          parameters:
            t.inputSchema && typeof t.inputSchema === 'object'
              ? t.inputSchema
              : { type: 'object', properties: {} },
        },
      });
    }
    if (tools.length === 0) return null;
    return {
      tools,
      systemAddendum: buildSystemAddendum(
        browserEnabled,
        computerEnabled,
        androidEnabled,
        artifactsEnabled,
        dbEnabled,
      ),
      browserEnabled,
      computerEnabled,
      androidEnabled,
      artifactsEnabled,
      dbEnabled,
    };
  } catch {
    return null;
  }
}

function stripLargeBase64Fields(value: unknown): unknown {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(stripLargeBase64Fields);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (
        (k === 'dataBase64' || k === 'imageBase64') &&
        typeof v === 'string' &&
        v.length > BASE64_STRIP_THRESHOLD
      ) {
        out[k] = '[base64 image omitted; use screenshotPath/captureId]';
      } else {
        out[k] = stripLargeBase64Fields(v);
      }
    }
    return out;
  }
  return value;
}

export function collapseCarriageReturnProgress(text: string): string {
  if (!/\r(?!\n)/.test(text)) return text;
  const lines = text.split('\n');
  const lastIndex = lines.length - 1;
  return lines
    .map((line, index) => {
      const crlf = index < lastIndex && line.endsWith('\r');
      const body = crlf ? line.slice(0, -1) : line;
      if (!body.includes('\r')) return line;
      const parts = body.split('\r');
      let latest = '';
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        if (parts[i].length > 0) {
          latest = parts[i];
          break;
        }
      }
      return crlf ? `${latest}\r` : latest;
    })
    .join('\n');
}

function clampHeadEnd(text: string, end: number): number {
  let clamped = Math.max(0, Math.min(end, text.length));
  if (clamped > 0 && clamped < text.length) {
    const prev = text.charCodeAt(clamped - 1);
    const next = text.charCodeAt(clamped);
    if (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      clamped -= 1;
    }
  }
  return clamped;
}

function clampTailStart(text: string, start: number): number {
  let clamped = Math.max(0, Math.min(start, text.length));
  if (clamped > 0 && clamped < text.length) {
    const prev = text.charCodeAt(clamped - 1);
    const next = text.charCodeAt(clamped);
    if (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      clamped += 1;
    }
  }
  return clamped;
}

function countNewlines(text: string, from: number, to: number): number {
  let count = 0;
  for (let i = from; i < to; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export function truncateHeadTailText(
  text: string,
  maxChars = MAX_TOOL_OUTPUT_CHARS,
): string {
  const collapsed = collapseCarriageReturnProgress(text);
  if (collapsed.length <= maxChars) return collapsed;

  const markerReserve = 96;
  const bodyBudget = Math.max(0, maxChars - markerReserve);
  if (bodyBudget === 0) {
    return `${collapsed.slice(0, clampHeadEnd(collapsed, maxChars))}\n...[truncated]`;
  }

  const headBudget = Math.floor(bodyBudget / 3);
  const tailBudget = bodyBudget - headBudget;

  let headEnd = clampHeadEnd(collapsed, headBudget);
  const headNl = collapsed.lastIndexOf('\n', headEnd);
  if (headNl >= Math.floor(headBudget / 2)) {
    headEnd = headNl;
  }

  let tailStart = clampTailStart(
    collapsed,
    Math.max(headEnd, collapsed.length - tailBudget),
  );
  const snapLimit = Math.min(collapsed.length, tailStart + Math.floor(tailBudget / 2));
  const tailNl = collapsed.indexOf('\n', tailStart);
  if (tailNl !== -1 && tailNl < snapLimit) {
    tailStart = tailNl + 1;
  }
  tailStart = Math.max(headEnd, Math.min(collapsed.length, tailStart));

  const omittedChars = tailStart - headEnd;
  const omittedLines = countNewlines(collapsed, headEnd, tailStart);
  return `${collapsed.slice(0, headEnd)}\n\n... [${omittedLines} lines / ${omittedChars} chars truncated] ...\n\n${collapsed.slice(tailStart)}`;
}

export function sanitizeMcpToolOutput(raw: string): string {
  let text = raw;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      text = JSON.stringify(stripLargeBase64Fields(parsed));
    } catch {
      // keep raw text if not valid JSON
    }
  }
  return truncateHeadTailText(text, MAX_TOOL_OUTPUT_CHARS);
}

export async function callLocalMcpTool(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> {
  const cfg = getConnectionConfig();
  try {
    const res = await fetch(`${cfg.localMcpUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name, arguments: args },
      }),
      signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        text: sanitizeMcpToolOutput(errText || `MCP HTTP ${res.status}`),
        isError: true,
      };
    }
    const json = (await res.json()) as McpCallToolResponse;
    if (json.error) {
      return {
        text: sanitizeMcpToolOutput(json.error.message || JSON.stringify(json.error)),
        isError: true,
      };
    }
    const contentArr = json.result?.content;
    const structured = json.result?.structuredContent;
    const contentText = Array.isArray(contentArr)
      ? contentArr
          .map((item) => (typeof item?.text === 'string' ? item.text : JSON.stringify(item)))
          .join('\n')
      : '';
    let rawText = contentText;
    if (structured !== undefined && structured !== null) {
      rawText =
        typeof structured === 'string' ? structured : JSON.stringify(structured);
    } else if (!rawText) {
      rawText = JSON.stringify(json.result ?? {});
    }
    const isError = Boolean(json.result?.isError);
    if (
      !isError &&
      typeof window !== 'undefined' &&
      (name === 'artifact_publish' ||
        name === 'artifact_blender_compile' ||
        name === 'artifact_delete' ||
        name === 'artifact_share')
    ) {
      window.dispatchEvent(new CustomEvent('mateone:artifacts-updated'));
    }
    return {
      text: sanitizeMcpToolOutput(rawText),
      isError,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    return {
      text: sanitizeMcpToolOutput(err instanceof Error ? err.message : String(err)),
      isError: true,
    };
  }
}

function estimateChars(messages: Array<Record<string, unknown>>): number {
  let total = 0;
  for (const m of messages) {
    const c = m.content;
    if (typeof c === 'string') total += c.length;
    else if (Array.isArray(c)) {
      for (const p of c) {
        if (p && typeof p === 'object' && (p as { type?: string }).type === 'text') {
          total += String((p as { text?: string }).text ?? '').length;
        } else {
          total += 1024;
        }
      }
    }
  }
  return total;
}

function isToolsUnsupportedResponse(status: number, bodyText: string): boolean {
  if (status === 404 || status === 405 || status === 501) return true;
  if (status === 400 || status === 422) {
    return /tool|function|unsupported/i.test(bodyText);
  }
  return false;
}

function mergeSystemAddendum(
  inputMessages: Array<{ role: string; content: ChatMessageContent }>,
  addendum: string,
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = inputMessages.map((m) => ({
    role: m.role,
    content: m.content,
  }));
  if (!addendum.trim()) return out;
  const sysIdx = out.findIndex((m) => m.role === 'system');
  if (sysIdx >= 0 && typeof out[sysIdx].content === 'string') {
    out[sysIdx] = {
      ...out[sysIdx],
      content: `${out[sysIdx].content}\n\n${addendum}`,
    };
  } else {
    out.unshift({ role: 'system', content: addendum });
  }
  return out;
}

function safeParseArgs(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function runOpenAiChatWithLocalMcpTools(params: {
  endpointUrl: string;
  headers: Record<string, string>;
  model: string;
  messages: Array<{ role: string; content: ChatMessageContent }>;
  tools: OpenAiToolDef[];
  systemToolAddendum: string;
  reasoningEffort?: string | null;
  permissionMode?: WorkspacePermissionMode;
  workspaceRoot?: string;
  userIntent?: string;
  sessionId?: string;
  onRequestToolApproval?: (
    item: PendingPermissionItem,
  ) => Promise<'allow_once' | 'allow_session' | 'reject'>;
  engine: string;
  maxRounds?: number;
  signal?: AbortSignal;
  onThinking?: (delta: string) => void;
  onDelta?: (delta: string) => void;
  onToolCall?: (ev: ToolLoopCallEvent) => void;
  onToolResult?: (ev: ToolLoopResultEvent) => void;
}): Promise<McpToolLoopResult> {
  const maxRounds = params.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const normalizedEffort =
    params.reasoningEffort && params.reasoningEffort !== 'auto'
      ? params.reasoningEffort
      : undefined;
  const messages = mergeSystemAddendum(params.messages, params.systemToolAddendum);
  const persistedTools: PersistedToolCallItem[] = [];
  let totalText = '';
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let needsParagraphBreak = false;

  for (let round = 0; round < maxRounds; round += 1) {
    const res = await fetch(params.endpointUrl, {
      method: 'POST',
      headers: params.headers,
      body: JSON.stringify({
        model: params.model,
        stream: true,
        messages,
        tools: params.tools,
        tool_choice: 'auto',
        ...(normalizedEffort ? { reasoning_effort: normalizedEffort } : {}),
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (round === 0 && isToolsUnsupportedResponse(res.status, errText)) {
        throw new ToolsUnsupportedError(errText || `HTTP ${res.status}`);
      }
      throw new Error(errText || `LLM HTTP ${res.status}`);
    }

    let roundText = '';
    let roundInTok = 0;
    let roundOutTok = 0;
    const callMap = new Map<number, AssembledToolCall>();

    const emitDelta = (delta: string) => {
      if (!delta) return;
      let chunk = delta;
      if (needsParagraphBreak) {
        needsParagraphBreak = false;
        if (totalText.length > 0 && !totalText.endsWith('\n\n') && !delta.startsWith('\n')) {
          chunk = `${totalText.endsWith('\n') ? '\n' : '\n\n'}${delta}`;
        }
      }
      roundText += delta;
      totalText += chunk;
      params.onDelta?.(chunk);
    };

    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/event-stream') || !res.body) {
      const json = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const msg = json.choices?.[0]?.message;
      if (msg?.content) emitDelta(msg.content);
      if (Array.isArray(msg?.tool_calls)) {
        msg.tool_calls.forEach((tc, idx) => {
          callMap.set(idx, {
            id: tc.id || `call_${round}_${idx}`,
            name: tc.function?.name || '',
            arguments: tc.function?.arguments || '',
          });
        });
      }
      roundInTok = json.usage?.prompt_tokens ?? 0;
      roundOutTok = json.usage?.completion_tokens ?? 0;
    } else {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      const processFrame = (frame: string) => {
        let currentEvent = 'message';
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          let parsed: {
            error?: { message?: string } | string;
            message?: string;
            choices?: Array<{
              delta?: {
                content?: string | null;
                reasoning?: string;
                reasoning_content?: string;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
              message?: { content?: string | null };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          try {
            parsed = JSON.parse(raw) as typeof parsed;
          } catch {
            continue;
          }
          if (parsed.error || currentEvent === 'error') {
            const errMsg =
              typeof parsed.error === 'string'
                ? parsed.error
                : parsed.error?.message || parsed.message || 'Upstream error';
            throw new Error(errMsg);
          }
          const deltaObj = parsed.choices?.[0]?.delta;
          const reasoningDelta = deltaObj?.reasoning ?? deltaObj?.reasoning_content ?? '';
          if (reasoningDelta) params.onThinking?.(reasoningDelta);
          const textDelta = deltaObj?.content ?? parsed.choices?.[0]?.message?.content ?? '';
          if (textDelta) emitDelta(textDelta);
          if (Array.isArray(deltaObj?.tool_calls)) {
            for (const tc of deltaObj.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              const entry = callMap.get(idx) ?? {
                id: '',
                name: '',
                arguments: '',
              };
              if (tc.id) entry.id = tc.id;
              if (tc.function?.name) entry.name += tc.function.name;
              if (tc.function?.arguments) entry.arguments += tc.function.arguments;
              callMap.set(idx, entry);
            }
          }
          if (parsed.usage?.prompt_tokens) roundInTok = parsed.usage.prompt_tokens;
          if (parsed.usage?.completion_tokens) roundOutTok = parsed.usage.completion_tokens;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let idx: number;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          processFrame(frame);
        }
      }
      buf += decoder.decode().replace(/\r\n/g, '\n');
      if (buf.trim()) processFrame(buf);
    }

    totalInputTokens += roundInTok;
    totalOutputTokens += roundOutTok;

    const assembledCalls = Array.from(callMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([idx, c]) => ({
        id: c.id || `call_${round}_${idx}`,
        name: c.name.trim(),
        arguments: c.arguments,
      }))
      .filter((c) => Boolean(c.name));

    if (assembledCalls.length === 0) {
      break;
    }

    messages.push({
      role: 'assistant',
      content: roundText || null,
      tool_calls: assembledCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: {
          name: c.name,
          arguments: c.arguments || '{}',
        },
      })),
    });

    for (const c of assembledCalls) {
      const parsedArgs = safeParseArgs(c.arguments);
      const inputPreview = (c.arguments || '{}').slice(0, TOOL_INPUT_PREVIEW_MAX_CHARS);
      const persisted: PersistedToolCallItem = {
        toolCallId: c.id,
        toolName: c.name,
        inputPreview,
        status: 'done',
      };
      persistedTools.push(persisted);
      params.onToolCall?.({
        toolCallId: c.id,
        toolName: c.name,
        inputPreview,
      });

      const effPerm = normalizeWorkspacePermissionMode(
        params.permissionMode ?? readSavedPermissionMode(),
      );
      const sessionKey = params.sessionId?.trim() || 'ephemeral';
      const argsPreview = c.arguments || '';
      const rejectWith = (msg: string) => {
        persisted.outputPreview = msg;
        persisted.status = 'error';
        params.onToolResult?.({
          toolCallId: c.id,
          toolName: c.name,
          outputPreview: msg,
          isError: true,
        });
        messages.push({ role: 'tool', tool_call_id: c.id, name: c.name, content: msg });
      };

      if (!isReadOnlyToolName(c.name)) {
        if (effPerm === 'plan') {
          rejectWith(
            `[Plan only] Blocked mutating tool '${c.name}'. Provide a read-only plan instead.`,
          );
          continue;
        }
        if (effPerm === 'default') {
          if (!hasSessionToolGrant(sessionKey, c.name)) {
            if (!params.onRequestToolApproval) {
              rejectWith(
                `[Permission required] Tool '${c.name}' requires interactive approval in Default permissions mode.`,
              );
              continue;
            }
            const decision = await params.onRequestToolApproval(
              buildLocalToolPermissionItem({
                toolCallId: c.id,
                toolName: c.name,
                argsPreview,
                engine: params.engine,
                sessionId: params.sessionId,
              }),
            );
            if (decision === 'reject') {
              rejectWith(`[Permission denied] User rejected tool '${c.name}'.`);
              continue;
            }
            if (decision === 'allow_session') {
              recordSessionToolGrant(sessionKey, c.name);
            }
          }
        } else if (effPerm === 'auto') {
          const review = await evaluateAutoPermissionViaRuntime({
            kind: c.name,
            title: c.name,
            detail: argsPreview,
            workspaceRoot: params.workspaceRoot ?? getStoredWorkspaceRoot(),
            userIntent: params.userIntent,
            harness: params.engine,
            signal: params.signal,
          });
          if (review.verdict === 'block') {
            rejectWith(
              `[Auto review · blocked] Tool '${c.name}' blocked: ${review.reason || 'policy violation'}`,
            );
            continue;
          }
          if (review.verdict === 'ask' && !hasSessionToolGrant(sessionKey, c.name)) {
            if (!params.onRequestToolApproval) {
              rejectWith(
                `[Auto review · ask] Tool '${c.name}' requires confirmation: ${review.reason || 'potentially sensitive action'}`,
              );
              continue;
            }
            const riskReasons = review.reason
              ? [`[AI Auto Review · ${review.source}] ${review.reason}`]
              : [];
            const decision = await params.onRequestToolApproval(
              buildLocalToolPermissionItem({
                toolCallId: c.id,
                toolName: c.name,
                argsPreview,
                engine: params.engine,
                sessionId: params.sessionId,
                riskLevel: inferLocalToolRiskLevel(c.name, review.risk),
                riskReasons,
              }),
            );
            if (decision === 'reject') {
              rejectWith(`[Auto review · rejected] User rejected tool '${c.name}'.`);
              continue;
            }
            if (decision === 'allow_session') {
              recordSessionToolGrant(sessionKey, c.name);
            }
          }
        }
        // 'bypassPermissions': run immediately without prompt or AI review overhead.
      }

      const result = await callLocalMcpTool(c.name, parsedArgs, params.signal);
      const outputPreview = result.text.slice(0, TOOL_OUTPUT_PREVIEW_MAX_CHARS);
      persisted.outputPreview = outputPreview;
      persisted.status = result.isError ? 'error' : 'done';
      params.onToolResult?.({
        toolCallId: c.id,
        toolName: c.name,
        outputPreview,
        isError: result.isError,
      });

      messages.push({
        role: 'tool',
        tool_call_id: c.id,
        name: c.name,
        content: result.text,
      });
    }

    needsParagraphBreak = true;
  }

  return {
    content: totalText,
    inputTokens: totalInputTokens || Math.max(1, Math.round(estimateChars(messages) / 4)),
    outputTokens: totalOutputTokens || Math.max(1, Math.round(totalText.length / 4)),
    toolCalls: persistedTools,
    engine: params.engine,
  };
}
