import {
  parsePersistedToolCalls,
  stripThinkingTags,
  type SessionMessage,
} from './workspaceTypes';

export type PlanTodoStatus = 'pending' | 'in_progress' | 'completed';

export interface PlanTodoItem {
  id: string;
  text: string;
  status: PlanTodoStatus;
}

export interface SessionPlanSnapshot {
  source: 'tool' | 'markdown';
  items: PlanTodoItem[];
  completedCount: number;
  inProgressCount: number;
  totalCount: number;
  allDone: boolean;
  originKey: string;
}

const PLAN_TOOL_RE = /(todo|plan|task_list)/i;

export function normalizeTodoStatus(raw: unknown): PlanTodoStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (/^(completed|done|finished|success|checked)$/.test(s)) return 'completed';
  if (/^(in_progress|in-progress|running|active|working|doing)$/.test(s)) return 'in_progress';
  return 'pending';
}

export function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*]+)\*(?=\s|$|[.,;:!?，。；：！？])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTodoArray(rawArr: unknown[]): PlanTodoItem[] {
  const items: PlanTodoItem[] = [];
  rawArr.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const rec = entry as Record<string, unknown>;
    const text = stripInlineMarkdown(
      String(rec.content ?? rec.text ?? rec.step ?? rec.title ?? rec.label ?? ''),
    );
    if (!text) return;
    items.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `step-${idx}`,
      text,
      status: normalizeTodoStatus(rec.status),
    });
  });
  return items;
}

function parseJsonTodoPayload(raw?: string | null): PlanTodoItem[] | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    let arr: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      arr = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      for (const key of ['todos', 'plan', 'steps', 'items']) {
        if (Array.isArray(obj[key])) {
          arr = obj[key] as unknown[];
          break;
        }
      }
    }
    if (!arr || arr.length === 0) return null;
    const items = parseTodoArray(arr);
    return items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

export function extractTodosFromToolCall(
  toolName: string,
  inputPreview?: string,
  outputPreview?: string,
): PlanTodoItem[] | null {
  if (!PLAN_TOOL_RE.test(toolName)) return null;
  return parseJsonTodoPayload(inputPreview) ?? parseJsonTodoPayload(outputPreview);
}

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, '\n');
}

export function extractTodosFromMarkdown(content: string): PlanTodoItem[] | null {
  const clean = stripThinkingTags(content);
  if (!clean.trim()) return null;

  const fencedPlanRe = /```(?:plan|todo)\s*\n([\s\S]*?)```/gi;
  let lastStructured: PlanTodoItem[] | null = null;
  let fm: RegExpExecArray | null = null;
  while ((fm = fencedPlanRe.exec(clean)) !== null) {
    const parsed = parseJsonTodoPayload(fm[1]);
    if (parsed && parsed.length > 0) {
      lastStructured = parsed;
    }
  }
  if (lastStructured) return lastStructured;

  const withoutFences = stripFencedCodeBlocks(clean);
  const lines = withoutFences.split(/\r?\n/);
  const checkboxRe = /^\s*[-*+]\s+\[([ xX~-])\]\s+(.+)$/;
  const extracted: PlanTodoItem[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = checkboxRe.exec(lines[i]);
    if (!m) continue;
    const marker = m[1].toLowerCase();
    const text = stripInlineMarkdown(m[2]);
    if (!text) continue;
    const status: PlanTodoStatus =
      marker === 'x' ? 'completed' : marker === '~' || marker === '-' ? 'in_progress' : 'pending';
    extracted.push({ id: `md-${i}`, text, status });
  }
  return extracted.length >= 2 ? extracted : null;
}

function buildSnapshot(
  source: 'tool' | 'markdown',
  items: PlanTodoItem[],
  originPrefix: string,
): SessionPlanSnapshot {
  const completedCount = items.filter((i) => i.status === 'completed').length;
  const inProgressCount = items.filter((i) => i.status === 'in_progress').length;
  const totalCount = items.length;
  return {
    source,
    items,
    completedCount,
    inProgressCount,
    totalCount,
    allDone: totalCount > 0 && completedCount === totalCount,
    originKey: `${originPrefix}:${totalCount}:${items[0]?.text.slice(0, 24) ?? ''}`,
  };
}

export function deriveLatestSessionPlan(params: {
  persistedMessages: SessionMessage[];
  liveTools: Array<{ id?: string; name: string; status: string; preview?: string }>;
  streamBuffer: string;
}): SessionPlanSnapshot | null {
  const { persistedMessages, liveTools, streamBuffer } = params;

  for (let i = liveTools.length - 1; i >= 0; i -= 1) {
    const tool = liveTools[i];
    const items = extractTodosFromToolCall(tool.name, tool.preview);
    if (items) {
      return buildSnapshot('tool', items, `live:${tool.id ?? tool.name}`);
    }
  }

  if (streamBuffer.trim()) {
    const mdItems = extractTodosFromMarkdown(streamBuffer);
    if (mdItems) {
      return buildSnapshot('markdown', mdItems, 'stream');
    }
  }

  let seenLatestAssistant = false;
  for (let i = persistedMessages.length - 1; i >= 0; i -= 1) {
    const msg = persistedMessages[i];
    if (msg.role !== 'assistant') continue;

    const toolCalls = parsePersistedToolCalls(msg.toolCallsJson);
    for (let t = toolCalls.length - 1; t >= 0; t -= 1) {
      const tc = toolCalls[t];
      const items = extractTodosFromToolCall(tc.toolName, tc.inputPreview, tc.outputPreview);
      if (items) {
        return buildSnapshot('tool', items, `msg:${msg.id}:tool:${tc.toolCallId}`);
      }
    }

    if (!seenLatestAssistant && msg.contentText) {
      const mdItems = extractTodosFromMarkdown(msg.contentText);
      if (mdItems) {
        return buildSnapshot('markdown', mdItems, `msg:${msg.id}:md`);
      }
    }
    seenLatestAssistant = true;
  }

  return null;
}
