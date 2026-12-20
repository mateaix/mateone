import { stripThinkingTags, type SessionMessage } from './workspaceTypes';

export interface ClarificationOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface ClarificationQuestion {
  id: string;
  prompt: string;
  multiSelect: boolean;
  options: ClarificationOption[];
}

export interface ParsedClarificationCard {
  messageId: string;
  source: 'structured' | 'inferred';
  questions: ClarificationQuestion[];
}

const RECOMMENDED_RE =
  /^\s*(?:\((Recommended|推荐|推奨|추천|Recomendado)\)|\[(Recommended|推荐|推奨|추천|Recomendado)\]|（推荐）)\s*|\s*(?:\((Recommended|推荐|推奨|추천|Recomendado)\)|\[(Recommended|推荐|推奨|추천|Recomendado)\]|（推荐）)\s*$/i;

export function parseRecommendedBadge(raw: string): {
  label: string;
  recommended: boolean;
} {
  const recommended = RECOMMENDED_RE.test(raw);
  const label = raw.replace(RECOMMENDED_RE, '').trim();
  return { label: label || raw.trim(), recommended };
}

function normalizeStructuredOptions(rawOpts: unknown): ClarificationOption[] {
  if (!Array.isArray(rawOpts)) return [];
  const options: ClarificationOption[] = [];
  rawOpts.forEach((opt, idx) => {
    if (typeof opt === 'string') {
      const cleaned = parseRecommendedBadge(opt);
      if (cleaned.label) {
        options.push({ id: `opt-${idx}`, label: cleaned.label, recommended: cleaned.recommended });
      }
      return;
    }
    if (!opt || typeof opt !== 'object') return;
    const rec = opt as Record<string, unknown>;
    const rawLabel = String(rec.label ?? rec.title ?? rec.text ?? '').trim();
    if (!rawLabel) return;
    const cleaned = parseRecommendedBadge(rawLabel);
    options.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `opt-${idx}`,
      label: cleaned.label,
      description: typeof rec.description === 'string' && rec.description.trim() ? rec.description.trim() : undefined,
      recommended: Boolean(rec.recommended) || cleaned.recommended,
    });
  });
  return options;
}

export function parseAskUserFromStructuredBlock(content: string): ClarificationQuestion[] | null {
  const clean = stripThinkingTags(content);
  const blockRe = /```(?:ask-user|questions)\s*\n([\s\S]*?)```/gi;
  let lastBlock: string | null = null;
  let match: RegExpExecArray | null = null;
  while ((match = blockRe.exec(clean)) !== null) {
    lastBlock = match[1];
  }
  if (!lastBlock) return null;

  try {
    const parsed = JSON.parse(lastBlock) as unknown;
    const rawQuestions: unknown[] =
      parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).questions)
        ? ((parsed as Record<string, unknown>).questions as unknown[])
        : Array.isArray(parsed)
          ? parsed
          : [parsed];

    const questions: ClarificationQuestion[] = [];
    rawQuestions.forEach((q, idx) => {
      if (!q || typeof q !== 'object') return;
      const rec = q as Record<string, unknown>;
      const prompt = String(rec.question ?? rec.prompt ?? rec.title ?? '').trim();
      const options = normalizeStructuredOptions(rec.options);
      if (!prompt || options.length < 2) return;
      questions.push({
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `q-${idx}`,
        prompt,
        multiSelect: Boolean(rec.multiSelect ?? rec.multi_select ?? rec.multiple),
        options,
      });
    });
    return questions.length > 0 ? questions : null;
  } catch {
    return null;
  }
}

const MULTI_SELECT_HINT_RE = /(select all|multiple|more than one|多选|多项|複数選択|복수 선택|varias opciones)/i;
const CHOICE_LINE_RE = /^\s*(?:[-*+]\s+|\d+[.)]\s+|[A-F][.)]\s+)(.+)$/;

function splitOptionLabelAndDesc(body: string): { label: string; description?: string } {
  const boldMatch = /^\*\*(.+?)\*\*\s*(?:[:：\-–—]\s*(.*))?$/.exec(body.trim());
  if (boldMatch) {
    return {
      label: boldMatch[1].trim(),
      description: boldMatch[2]?.trim() || undefined,
    };
  }
  return { label: body.trim() };
}

export function parseAskUserFromMarkdown(content: string): {
  source: 'structured' | 'inferred';
  questions: ClarificationQuestion[];
} | null {
  const structured = parseAskUserFromStructuredBlock(content);
  if (structured) {
    return { source: 'structured', questions: structured };
  }

  const clean = stripThinkingTags(content).replace(/```[\s\S]*?```/g, '\n');
  const lines = clean.split(/\r?\n/);

  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (!/[?？]$/.test(trimmed)) continue;

    // Look ahead up to 2 blank lines for consecutive options
    let optStart = i + 1;
    while (optStart < lines.length && !lines[optStart].trim() && optStart <= i + 2) {
      optStart += 1;
    }

    const options: ClarificationOption[] = [];
    for (let j = optStart; j < lines.length && options.length < 7; j += 1) {
      const line = lines[j];
      if (!line.trim()) break;
      const m = CHOICE_LINE_RE.exec(line);
      if (!m) break;
      const body = m[1].trim();
      if (!body || body.length > 160) break;
      const { label: rawLabel, description } = splitOptionLabelAndDesc(body);
      const badge = parseRecommendedBadge(rawLabel);
      options.push({
        id: `opt-${options.length}`,
        label: badge.label,
        description,
        recommended: badge.recommended,
      });
    }

    if (options.length >= 2 && options.length <= 6) {
      return {
        source: 'inferred',
        questions: [
          {
            id: 'q-0',
            prompt: trimmed.replace(/\*\*/g, ''),
            multiSelect: MULTI_SELECT_HINT_RE.test(trimmed),
            options,
          },
        ],
      };
    }
  }

  return null;
}

export function extractLatestClarificationCard(
  messages: SessionMessage[],
): ParsedClarificationCard | null {
  if (messages.length === 0) return null;
  const last = messages[messages.length - 1];
  if (last.role !== 'assistant' || !last.contentText) return null;
  const parsed = parseAskUserFromMarkdown(last.contentText);
  if (!parsed) return null;
  return {
    messageId: last.id,
    source: parsed.source,
    questions: parsed.questions,
  };
}

export function formatClarificationAnswer(
  questions: ClarificationQuestion[],
  selections: Record<string, string[]>,
  customNotes: Record<string, string>,
): string {
  const parts: string[] = [];
  for (const q of questions) {
    const pickedIds = selections[q.id] ?? [];
    const pickedLabels = pickedIds
      .map((id) => q.options.find((o) => o.id === id)?.label)
      .filter((v): v is string => Boolean(v));
    const note = (customNotes[q.id] ?? '').trim();
    const combined = [...pickedLabels, ...(note ? [note] : [])].join(', ');
    if (!combined) continue;
    if (questions.length === 1) {
      parts.push(combined);
    } else {
      parts.push(`- ${q.prompt}\n  -> ${combined}`);
    }
  }
  return parts.join('\n');
}
