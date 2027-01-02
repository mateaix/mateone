import { translate } from '../../i18n';
import { formatCompactTokens } from './sessionTelemetry';
import type { TurnEndRecord } from './turnEndClassifier';

export interface UsageBadgeDetails {
  live: boolean;
  engine: string;
  model?: string;
  supplier?: string;
  fallbackReason?: string;
  cloudUnconfigured?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  costUsdMicros?: number;
  companionName?: string;
  processNotes?: string[];
  stopped?: boolean;
  interrupted?: boolean;
  externalSessionId?: string;
  turnEnd?: TurnEndRecord;
}

const CLI_LABEL_MAP: Record<string, string> = {
  codex: 'Codex',
  'claude-code': 'Claude Code',
  'gemini-cli': 'Gemini CLI',
  'kimi-code': 'Kimi Code',
  'deepseek-harness': 'DeepSeek Harness',
  opencode: 'OpenCode',
  qoder: 'Qoder',
  'qwen-code': 'Qwen Code',
  codebuddy: 'CodeBuddy',
  workbuddy: 'WorkBuddy',
  taiyi: '太一工作',
  iflow: 'iFlow',
  trae: 'Trae',
  goose: 'Goose',
  aider: 'Aider',
};

const BRAND_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['gemini', 'Gemini'],
  ['deepseek', 'DeepSeek'],
  ['kimi', 'Kimi'],
  ['grok', 'Grok'],
  ['glm', 'GLM'],
  ['mimo', 'MiMo'],
  ['minimax', 'MiniMax'],
  ['llama', 'Llama'],
  ['qwen', 'Qwen'],
  ['gemma', 'Gemma'],
  ['mistral', 'Mistral'],
  ['mixtral', 'Mixtral'],
];

function formatTokenWords(raw: string): string {
  return raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^[0-9]+(\.[0-9]+)?[bmkt]?$/i.test(part)) {
        return part.toUpperCase();
      }
      if (/^r[0-9]+$/i.test(part) || /^v[0-9]+(\.[0-9]+)?$/i.test(part)) {
        return part.toUpperCase();
      }
      return part[0].toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export function formatModelShort(raw: string, locale = 'zh-CN'): string {
  if (typeof raw !== 'string' || !raw.trim()) return raw;

  let text = raw.trim();
  const isArena = /\s*\(Arena\)$/i.test(text);
  if (isArena) {
    text = text.replace(/\s*\(Arena\)$/i, '').trim();
  }

  if (text.startsWith('@') && text.includes(' · ')) {
    text = text.split(' · ').slice(1).join(' · ').trim();
  }

  text = text
    .replace(/^local-cli\//i, '')
    .replace(/^rust-llm-bridge\/local\//i, '')
    .replace(/^rust-llm-bridge\//i, '')
    .replace(/^custom-provider\//i, '')
    .replace(/^(?:local|ollama|magpie)::[0-9]+::/i, '')
    .replace(/^custom::[^:]+::/i, '')
    .replace(/^(?:cloud|cli)::/i, '')
    .replace(/^(?:local|ollama|magpie|openai|anthropic|google|deepseek|kimi-code|moonshot|volcengine|zhipu)\//i, '')
    .replace(/^(?:Ollama|Magpie):\s*/i, '')
    .replace(/\+bridge$/i, '')
    .replace(/#billing=(?:api|subscription)$/i, '')
    .replace(/:latest$/i, '')
    .replace(/\s*\(CLI\)$/i, '')
    .trim();

  const lower = text.toLowerCase();

  let formatted = text;
  if (lower === 'consensus-debate') {
    formatted = translate(locale, 'ws.usage.consensusDebate');
  } else if (lower === 'cloud-unconfigured') {
    formatted = translate(locale, 'ws.usage.cloudUnconfigured');
  } else if (CLI_LABEL_MAP[lower]) {
    formatted = CLI_LABEL_MAP[lower];
  } else {
    const cleanModel = lower.replace(/-\d{8}$/, '');
    const claudeMatch = /^claude-(opus|sonnet|haiku|mythos)(?:-([0-9]+)(?:[-.]([0-9]+))?)?(.*)$/.exec(
      cleanModel,
    );
    if (claudeMatch) {
      const [, family, major, minor, tail] = claudeMatch;
      const head = family[0].toUpperCase() + family.slice(1);
      const ver = major ? ` ${major}${minor ? `.${minor}` : ''}` : '';
      const suffix = tail ? ` ${formatTokenWords(tail.replace(/^-/, ''))}` : '';
      formatted = `${head}${ver}${suffix}`.trim();
    } else if (cleanModel.startsWith('gpt-')) {
      formatted = `GPT-${text.slice(4).replace(/-\d{4}-\d{2}-\d{2}$/, '')}`;
    } else {
      let matchedBrand = false;
      for (const [prefix, label] of BRAND_PREFIXES) {
        if (cleanModel === prefix) {
          formatted = label;
          matchedBrand = true;
          break;
        }
        if (cleanModel.startsWith(`${prefix}-`) || cleanModel.startsWith(`${prefix}:`)) {
          const rest = text.slice(prefix.length + 1).replace(/:/g, ' ');
          formatted = `${label} ${formatTokenWords(rest)}`.trim();
          matchedBrand = true;
          break;
        }
        const attachedVer = new RegExp(`^${prefix}([0-9]+(?:\\.[0-9]+)?)(.*)$`, 'i').exec(
          text,
        );
        if (attachedVer) {
          const [, ver, rest] = attachedVer;
          const tail = rest.replace(/^[:\-_\s]+/, '').replace(/:/g, ' ');
          formatted = `${label} ${ver}${tail ? ` ${formatTokenWords(tail)}` : ''}`.trim();
          matchedBrand = true;
          break;
        }
      }
      if (!matchedBrand && text.includes(':')) {
        formatted = text.replace(/:/g, ' ');
      }
    }
  }

  return isArena ? `${formatted} · PK` : formatted;
}

export function formatTurnCostUsd(costUsd: number): string {
  if (costUsd >= 0.01) return `$${costUsd.toFixed(2)}`;
  return '<$0.01';
}

export function formatTurnTokensText(totalTokens: number): string {
  return `${formatCompactTokens(Math.max(0, Math.floor(totalTokens)))} tokens`;
}

export function formatAbsoluteTimestamp(createdAt: number, locale: string): string {
  const d = new Date(createdAt);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  if (locale === 'zh-CN' || locale === 'ko') {
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function extractCliHarnessKind(engine: string): string | null {
  const cleaned = engine
    .trim()
    .replace(/\s*\(Arena\)$/i, '')
    .replace(/^local-cli\//i, '')
    .replace(/\+bridge$/i, '')
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned === 'consensus-debate' || cleaned === 'cloud-unconfigured') {
    return null;
  }
  return CLI_LABEL_MAP[cleaned] ? cleaned : null;
}

export function buildDetectedCliModelMap(
  harnesses: Array<{ kind: string; detectedModel?: string | null; defaultModels?: string[] }>,
  prefs: Record<string, { defaultModel?: string | null } | undefined>,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of harnesses) {
    const manual = prefs[h.kind]?.defaultModel?.trim();
    const detected = h.detectedModel?.trim();
    const chosen = manual || detected;
    if (chosen) {
      map[h.kind] = chosen;
    }
  }
  return map;
}

export function buildUsageTooltipLines(
  badge: UsageBadgeDetails,
  locale: string,
  detectedCliModels?: Record<string, string>,
): string[] {
  const lines: string[] = [];

  const cliKind = extractCliHarnessKind(badge.engine);
  const exactRaw = badge.model?.trim() || (cliKind ? detectedCliModels?.[cliKind] : undefined);
  const shortExact = exactRaw ? formatModelShort(exactRaw, locale) : '';
  const shortEngine = formatModelShort(badge.engine, locale);
  const supplierSuffix = badge.supplier?.trim() || shortEngine;
  const modelLabel =
    shortExact && supplierSuffix && shortExact.toLowerCase() !== supplierSuffix.toLowerCase()
      ? `${shortExact} · ${supplierSuffix}`
      : shortExact || shortEngine;

  if (modelLabel) {
    lines.push(translate(locale, 'ws.usage.model', { model: modelLabel }));
  }

  if (badge.companionName) {
    lines.push(translate(locale, 'ws.usage.companion', { name: badge.companionName }));
  }

  const costUsd = (badge.costUsdMicros ?? 0) / 1_000_000;
  if (costUsd > 0) {
    const costStr = formatTurnCostUsd(costUsd);
    lines.push(translate(locale, 'ws.usage.costTurn', { cost: costStr }));
  }

  const inTok = Math.max(0, badge.inputTokens ?? 0);
  const outTok = Math.max(0, badge.outputTokens ?? 0);
  const totalTok = inTok + outTok;
  if (totalTok > 0) {
    const totalStr = formatCompactTokens(totalTok);
    if (inTok > 0 && outTok > 0) {
      const inStr = formatCompactTokens(inTok);
      const outStr = formatCompactTokens(outTok);
      lines.push(
        translate(locale, 'ws.usage.tokensSplit', {
          total: totalStr,
          input: inStr,
          output: outStr,
        }),
      );
    } else {
      lines.push(translate(locale, 'ws.usage.tokensTotal', { total: totalStr }));
    }
  }

  if (!badge.live && badge.fallbackReason) {
    lines.push(translate(locale, 'ws.usage.fallback', { reason: badge.fallbackReason }));
  } else if (badge.live && costUsd === 0 && totalTok > 0) {
    lines.push(translate(locale, 'ws.usage.noBilledCost'));
  }

  return lines;
}
