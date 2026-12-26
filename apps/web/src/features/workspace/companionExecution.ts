import { translate } from '../../i18n';
import { filterMemoriesForWorkspace } from '../../lib/localMemoryStore';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { resolveScenarioApps } from '../apps/appsCatalog';
import {
  normalizeBotProfile,
  type BotPermissionPolicy,
  type NormalizedBotProfile,
  type RawBotProfile,
} from '../bots/companionTypes';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import type { AttachedContextChip, BotSummary, MemorySummary, SkillSummary } from './composerPalette';
import { mergeCatalogWithBuiltinSkills } from './proactiveCapabilities';
import {
  HARNESS_OPTIONS,
  findLastCompanionName,
  type ResolvedRoute,
  type SessionMessage,
} from './workspaceTypes';

export interface ResolvedCompanionExecution {
  companion: BotSummary;
  normalized: NormalizedBotProfile;
  effectiveRoute: ResolvedRoute;
  effectiveSelection: string;
  systemPrompt: string;
  routeSource: 'companion-harness' | 'user-cli' | 'fallback-cli' | 'base-route';
  routeBadge: string;
  modelOverride?: string;
  permissionOverride?: BotPermissionPolicy;
  workspaceOverride?: string;
}

const CLI_FALLBACK_ORDER = [
  'codex',
  'claude-code',
  'kimi-code',
  'deepseek-harness',
  'gemini-cli',
  'opencode',
  'qwen-code',
  'qoder',
  'codebuddy',
  'workbuddy',
  'taiyi',
  'iflow',
  'trae',
  'cursor-agent',
  'pi',
];

function normalizeHarnessKind(raw?: string | null): string {
  const clean = (raw ?? '').trim().toLowerCase();
  if (!clean) return 'claude-code';
  if (clean === 'claude' || clean === 'claude_code') return 'claude-code';
  if (clean === 'kimi' || clean === 'kimi_code') return 'kimi-code';
  if (clean === 'deepseek' || clean === 'deepseek_harness' || clean === 'dsh') {
    return 'deepseek-harness';
  }
  if (clean === 'gemini' || clean === 'gemini_cli') return 'gemini-cli';
  if (clean === 'qwen' || clean === 'qwen_code') return 'qwen-code';
  if (clean === 'codebuddy-code' || clean === 'codebuddy_cli' || clean === 'cbc') return 'codebuddy';
  if (clean === 'workbuddy' || clean === 'workbuddy-cli' || clean === 'workbuddy-acp' || clean === 'wb') return 'workbuddy';
  if (clean === 'taiyi' || clean === 'taiyi-work' || clean === 'taiyi-cli' || clean === '太一工作' || clean === '太一') return 'taiyi';
  if (clean === 'qodercli' || clean === 'qoderclicn') return 'qoder';
  if (clean === 'cursor') return 'cursor-agent';
  return clean;
}

export function formatCliBadgeLabel(kind: string, cliHarnesses: LocalCliHarnessInfo[] = []): string {
  const matched =
    HARNESS_OPTIONS.find((item) => item.id === kind)?.label ??
    cliHarnesses.find((item) => item.kind === kind)?.displayName ??
    kind;
  return /cli|agent|code|pi/i.test(matched) ? matched : `${matched} CLI`;
}

export function stripCompanionXmlTags(text: string): string {
  return text
    .replace(/<companion\b[^>]*>[\s\S]*?<\/companion>\s*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function resolveActiveCompanions(params: {
  activeChips: AttachedContextChip[];
  bots: BotSummary[];
  selectedCompanion: BotSummary | null;
  priorMessages: SessionMessage[];
}): { companions: BotSummary[]; explicit: boolean } {
  const { activeChips, bots, selectedCompanion, priorMessages } = params;
  const botChips = activeChips.filter((chip) => chip.type === 'bot');

  if (botChips.length > 0) {
    const resolved: BotSummary[] = [];
    const seen = new Set<string>();
    for (const chip of botChips) {
      const idFromKey = chip.key.startsWith('bot:') ? chip.key.slice(4) : chip.key;
      const found =
        bots.find((b) => b.id === idFromKey || b.id === chip.key) ??
        bots.find((b) => b.name.trim().toLowerCase() === chip.label.trim().toLowerCase());
      const item: BotSummary = found ?? {
        id: idFromKey,
        name: chip.label,
        rolePrompt: chip.content ?? null,
        defaultHarness: 'claude-code',
      };
      if (!seen.has(item.id)) {
        seen.add(item.id);
        resolved.push(item);
      }
    }
    return { companions: resolved, explicit: true };
  }

  if (selectedCompanion) {
    const hydrated = bots.find((b) => b.id === selectedCompanion.id) ?? selectedCompanion;
    return { companions: [hydrated], explicit: true };
  }

  const lastName = findLastCompanionName(priorMessages);
  if (lastName) {
    const found = bots.find(
      (b) => b.name.trim().toLowerCase() === lastName.trim().toLowerCase(),
    );
    if (found) {
      return { companions: [found], explicit: false };
    }
  }

  return { companions: [], explicit: false };
}

export function buildCompanionSystemPrompt(params: {
  bot: BotSummary;
  normalized?: NormalizedBotProfile;
  workspaceRoot: string;
  skills?: Array<Pick<SkillSummary, 'id' | 'slug' | 'name' | 'summary' | 'contentMarkdown'>>;
  memories?: Array<
    Pick<MemorySummary, 'title' | 'content'> & {
      id?: string;
      scope?: string;
      scopeId?: string | null;
      tags?: string[];
      summary?: string;
    }
  >;
  locale?: string;
  isZh?: boolean;
}): string {
  const { bot, workspaceRoot, skills = [], memories = [], locale, isZh } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  const norm = params.normalized ?? normalizeBotProfile(bot);
  const roleDesc = norm.rolePrompt?.trim();
  const instructions = norm.systemInstructions?.trim();
  const rootPath = norm.avatar.linkedWorkspace || workspaceRoot.trim() || '.';

  const sections: string[] = [
    `## Role\n${translate(effLocale, 'ws.comp.intro', { name: norm.name })}`,
  ];
  if (roleDesc && roleDesc !== instructions) {
    sections.push(roleDesc);
  } else if (!roleDesc && !instructions) {
    sections.push(translate(effLocale, 'ws.comp.defaultRole', { harness: norm.defaultHarness }));
  }
  if (instructions) {
    sections.push(`## Instructions\n${instructions}`);
  }
  sections.push(translate(effLocale, 'ws.comp.rules', { name: norm.name }));

  if (norm.skills.length > 0) {
    const mergedSkills = mergeCatalogWithBuiltinSkills(
      skills.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        summary: s.summary,
        contentMarkdown: s.contentMarkdown,
      })),
      effLocale.toLowerCase().startsWith('zh'),
    );
    const wanted = new Set(norm.skills.map((s) => s.trim().toLowerCase()).filter(Boolean));
    const matchedSkills = mergedSkills
      .filter((s) => wanted.has(s.id.toLowerCase()) || wanted.has(s.slug.toLowerCase()))
      .slice(0, 6)
      .map((s) => {
        const detail = (s.contentMarkdown || s.summary || '').trim().slice(0, 2400);
        return `### ${s.name} (/${s.slug})\n${detail}`;
      });
    if (matchedSkills.length > 0) {
      sections.push(`## Skills\n${matchedSkills.join('\n\n')}`);
    }
  }

  const equippedApps = resolveScenarioApps(norm.capabilities.equippedAppIds ?? []);
  const preferredTools = Array.from(
    new Set(
      equippedApps
        .flatMap((app) => app.mcpTools ?? [])
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  const preferredServers = Array.from(
    new Set(
      (norm.capabilities.allowedMcpServers ?? [])
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
  if (preferredTools.length > 0 || preferredServers.length > 0) {
    const lines: string[] = [
      'When available via the local MateOne MCP gateway (:8084/mcp), prefer native calls to these bound capabilities:',
    ];
    if (preferredTools.length > 0) {
      lines.push(`- Tools: ${preferredTools.map((t) => `\`${t}\``).join(', ')}`);
    }
    if (preferredServers.length > 0) {
      lines.push(`- Plugins / MCP servers: ${preferredServers.map((s) => `\`${s}\``).join(', ')}`);
    }
    sections.push(`## MCP Capabilities\n${lines.join('\n')}`);
  }

  if (norm.capabilities.memoryEnabled) {
    const cleanMemories = filterMemoriesForWorkspace(memories, rootPath)
      .filter((m) => m.content?.trim())
      .slice(0, 5)
      .map((m) => {
        const excerpt = (m.summary?.trim() || m.content.replace(/\s+/g, ' ').trim()).slice(0, 140);
        return m.title ? `- **${m.title}**: ${excerpt}` : `- ${excerpt}`;
      });

    if (cleanMemories.length > 0) {
      sections.push(`## Memory\n${cleanMemories.join('\n')}`);
    }
  }

  return sections.join('\n\n');
}

export function resolveCompanionFallbackModels(bot: BotSummary): string[] {
  const norm = normalizeBotProfile(bot as unknown as RawBotProfile);
  const list: string[] = [];
  if (norm.defaultModel?.trim()) list.push(norm.defaultModel.trim());
  for (const fb of norm.capabilities.fallbackModels ?? []) {
    if (fb.trim() && !list.includes(fb.trim())) list.push(fb.trim());
  }
  return list.slice(0, 6);
}

export function buildCliCompanionPrompt(systemPrompt: string, cleanUserPrompt: string): string {
  const body =
    cleanUserPrompt.trim() || 'Follow the instructions above and inspect the active workspace.';
  const sys = systemPrompt.trim();
  if (!sys) return body;
  return `${sys}\n\n---\n\n${body}`;
}

function pickCompanionCliSelection(params: {
  bot: BotSummary;
  explicit: boolean;
  baseRoute: ResolvedRoute;
  baseSelection: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
}): { selection: string; source: ResolvedCompanionExecution['routeSource'] } {
  const { bot, explicit, baseRoute, baseSelection, cliHarnesses, cliPrefsMap } = params;

  const isEnabled = (h: LocalCliHarnessInfo) =>
    h.available && cliPrefsMap[h.kind]?.enabled !== false;
  const isReady = (h: LocalCliHarnessInfo) =>
    isEnabled(h) && (h.loggedIn || cliPrefsMap[h.kind]?.credentialMode === 'bridge');

  if (!explicit || (bot.defaultHarness ?? '').trim().toLowerCase() === 'auto') {
    return {
      selection: baseSelection,
      source: baseRoute.route === 'cli' ? 'user-cli' : 'base-route',
    };
  }

  const preferredKind = normalizeHarnessKind(bot.defaultHarness);
  const preferred = cliHarnesses.find((h) => h.kind.toLowerCase() === preferredKind);

  if (preferred && isReady(preferred)) {
    return { selection: `cli::${preferred.kind}`, source: 'companion-harness' };
  }

  if (baseRoute.route === 'cli' && baseRoute.cliHarnessKind) {
    return { selection: baseSelection, source: 'user-cli' };
  }

  if (preferred && isEnabled(preferred)) {
    return { selection: `cli::${preferred.kind}`, source: 'companion-harness' };
  }

  const orderedReady =
    CLI_FALLBACK_ORDER.map((kind) => cliHarnesses.find((h) => h.kind === kind && isReady(h))).find(
      Boolean,
    ) ?? cliHarnesses.find((h) => isReady(h));

  if (orderedReady) {
    return { selection: `cli::${orderedReady.kind}`, source: 'fallback-cli' };
  }

  const orderedAvailable =
    CLI_FALLBACK_ORDER.map((kind) => cliHarnesses.find((h) => h.kind === kind && isEnabled(h))).find(
      Boolean,
    ) ?? cliHarnesses.find((h) => isEnabled(h));

  if (
    orderedAvailable &&
    (baseSelection === 'auto' || baseSelection === 'none' || baseRoute.route !== 'local')
  ) {
    return { selection: `cli::${orderedAvailable.kind}`, source: 'fallback-cli' };
  }

  return { selection: baseSelection, source: 'base-route' };
}

export function resolveCompanionExecution(params: {
  bot: BotSummary;
  explicit: boolean;
  baseRoute: ResolvedRoute;
  baseSelection: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  workspaceRoot: string;
  skills?: Array<Pick<SkillSummary, 'id' | 'slug' | 'name' | 'summary' | 'contentMarkdown'>>;
  memories?: Array<Pick<MemorySummary, 'title' | 'content'>>;
  resolveRoute: (sel: string) => ResolvedRoute;
  describeSelectionLabel: (sel: string) => string;
  locale?: string;
  isZh?: boolean;
}): ResolvedCompanionExecution {
  const {
    bot,
    explicit,
    baseRoute,
    baseSelection,
    cliHarnesses,
    cliPrefsMap,
    workspaceRoot,
    skills,
    memories,
    resolveRoute,
    describeSelectionLabel,
    locale,
    isZh,
  } = params;

  const normalized = normalizeBotProfile(bot);
  const picked = pickCompanionCliSelection({
    bot,
    explicit,
    baseRoute,
    baseSelection,
    cliHarnesses,
    cliPrefsMap,
  });

  const effectiveRoute =
    picked.selection === baseSelection ? baseRoute : resolveRoute(picked.selection);

  const routeBadge = effectiveRoute.cliHarnessKind
    ? formatCliBadgeLabel(effectiveRoute.cliHarnessKind, cliHarnesses)
    : describeSelectionLabel(picked.selection);

  const systemPrompt = buildCompanionSystemPrompt({
    bot,
    normalized,
    workspaceRoot,
    skills,
    memories,
    locale,
    isZh,
  });

  return {
    companion: bot,
    normalized,
    effectiveRoute,
    effectiveSelection: picked.selection,
    systemPrompt,
    routeSource: picked.source,
    routeBadge,
    modelOverride: normalized.defaultModel ?? undefined,
    permissionOverride:
      normalized.capabilities.permissionPolicy !== 'default'
        ? normalized.capabilities.permissionPolicy
        : undefined,
    workspaceOverride: normalized.avatar.linkedWorkspace ?? undefined,
  };
}

export function describeCompanionChipRoute(params: {
  chip: AttachedContextChip;
  bots: BotSummary[];
  baseRoute: ResolvedRoute;
  baseSelection: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveRoute: (sel: string) => ResolvedRoute;
  describeSelectionLabel: (sel: string) => string;
}): string | null {
  const {
    chip,
    bots,
    baseRoute,
    baseSelection,
    cliHarnesses,
    cliPrefsMap,
    resolveRoute,
    describeSelectionLabel,
  } = params;
  if (chip.type !== 'bot') return null;

  const idFromKey = chip.key.startsWith('bot:') ? chip.key.slice(4) : chip.key;
  const bot: BotSummary = bots.find((b) => b.id === idFromKey || b.name === chip.label) ?? {
    id: idFromKey,
    name: chip.label,
    rolePrompt: chip.content ?? null,
    defaultHarness: 'claude-code',
  };

  const picked = pickCompanionCliSelection({
    bot,
    explicit: true,
    baseRoute,
    baseSelection,
    cliHarnesses,
    cliPrefsMap,
  });

  const route = picked.selection === baseSelection ? baseRoute : resolveRoute(picked.selection);
  return route.cliHarnessKind
    ? formatCliBadgeLabel(route.cliHarnessKind, cliHarnesses)
    : describeSelectionLabel(picked.selection);
}

export function buildCompanionRouteLabelsMap(params: {
  attachedChips: AttachedContextChip[];
  bots: BotSummary[];
  modelSelection: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveRoute: (sel: string) => ResolvedRoute;
  describeSelectionLabel: (sel: string) => string;
}): Record<string, string> | undefined {
  const botChips = params.attachedChips.filter((c) => c.type === 'bot');
  if (botChips.length === 0) return undefined;
  const baseRoute = params.resolveRoute(params.modelSelection);
  const map: Record<string, string> = {};
  for (const chip of botChips) {
    const label = describeCompanionChipRoute({
      chip,
      bots: params.bots,
      baseRoute,
      baseSelection: params.modelSelection,
      cliHarnesses: params.cliHarnesses,
      cliPrefsMap: params.cliPrefsMap,
      resolveRoute: params.resolveRoute,
      describeSelectionLabel: params.describeSelectionLabel,
    });
    if (label) map[chip.key] = label;
  }
  return map;
}
