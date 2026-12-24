export type BotStatus = 'active' | 'paused' | 'archived';
export type BotPermissionPolicy = 'default' | 'plan' | 'acceptEdits';

export interface BotAvatarMeta {
  emoji: string | null;
  color: string;
  status: BotStatus;
  canonicalSessionId: string | null;
  linkedWorkspace: string | null;
  starterPrompts: string[];
  pinned?: boolean;
  hidden?: boolean;
  mainHostLabel?: string | null;
}

export interface BotCapabilitiesMeta {
  permissionPolicy: BotPermissionPolicy;
  memoryEnabled: boolean;
  fallbackModels?: string[];
  allowedTools?: string[];
  allowedMcpServers?: string[];
  equippedAppIds?: string[];
  inputHandoffEnabled?: boolean;
}

export interface RawBotProfile {
  id: string;
  name: string;
  avatarJson?: string | null;
  avatarEmoji?: string | null;
  rolePrompt?: string | null;
  systemInstructions?: string | null;
  systemPrompt?: string | null;
  defaultHarness: string;
  defaultModel?: string | null;
  skillsJson?: string | null;
  toolsJson?: string | null;
  version?: number;
  isCloud?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface NormalizedBotProfile {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemInstructions: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  version: number;
  isCloud: boolean;
  createdAt: number;
  updatedAt: number;
  avatar: BotAvatarMeta;
  capabilities: BotCapabilitiesMeta;
  skills: string[];
  raw: RawBotProfile;
}

export interface BotGroup {
  id: string;
  accountId: string;
  name: string;
  description: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BotGroupMember {
  groupId: string;
  botId: string;
  role: string;
  joinedAt: number;
}

export interface BotGroupMessage {
  id: string;
  groupId: string;
  threadRootId: string | null;
  senderType: string;
  senderId: string;
  contentText: string;
  metadataJson: string;
  createdAt: number;
}

export interface BotGroupPlan {
  id: string;
  groupId: string;
  title: string;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export interface BotGroupPlanStep {
  id: string;
  planId: string;
  seq: number;
  description: string;
  assigneeBotId: string | null;
  status: string;
  updatedAt: number;
}

export interface BotGroupPlanWithSteps {
  plan: BotGroupPlan;
  steps: BotGroupPlanStep[];
}

export interface CompanionColorPreset {
  id: string;
  bg: string;
  light: string;
  mid: string;
  dark: string;
}

function tone(id: string, light: string, mid: string, dark: string): CompanionColorPreset {
  return { id, light, mid, dark, bg: `${mid}29` };
}

export const COMPANION_AVATAR_COLORS = [
  tone('slate', '#f2f2ef', '#a8acb1', '#24272d'),
  tone('indigo', '#dceaff', '#8aa8dd', '#1a304f'),
  tone('emerald', '#cff6e8', '#78c4b0', '#103d37'),
  tone('amber', '#fff0ca', '#ddaf72', '#51371c'),
  tone('rose', '#ffe3e6', '#d798a5', '#522933'),
  tone('violet', '#eee6ff', '#b3a0df', '#392953'),
  tone('copper', '#ffe2cf', '#de9879', '#552c20'),
  tone('olive', '#edf3ce', '#acbd85', '#313e21'),
];

export function resolveCompanionColorPreset(colorId?: string | null): CompanionColorPreset {
  return COMPANION_AVATAR_COLORS.find((c) => c.id === colorId) ?? COMPANION_AVATAR_COLORS[0];
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeBotProfile(raw: RawBotProfile): NormalizedBotProfile {
  const avatarObj = safeParseJson<Partial<BotAvatarMeta>>(raw.avatarJson, {});
  const toolsObj = safeParseJson<Partial<BotCapabilitiesMeta>>(raw.toolsJson, {});
  const skillsArr = safeParseJson<unknown[]>(raw.skillsJson, []);

  const status: BotStatus =
    avatarObj.status === 'paused' || avatarObj.status === 'archived' ? avatarObj.status : 'active';
  const permissionPolicy: BotPermissionPolicy =
    toolsObj.permissionPolicy === 'plan' || toolsObj.permissionPolicy === 'acceptEdits'
      ? toolsObj.permissionPolicy
      : 'default';

  const starterPrompts = Array.isArray(avatarObj.starterPrompts)
    ? avatarObj.starterPrompts
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 6)
    : [];

  const skills = Array.isArray(skillsArr)
    ? skillsArr.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];

  const instructions =
    (typeof raw.systemInstructions === 'string' && raw.systemInstructions.trim()
      ? raw.systemInstructions
      : null) ??
    (typeof raw.systemPrompt === 'string' && raw.systemPrompt.trim() ? raw.systemPrompt : null);

  return {
    id: raw.id,
    name: raw.name,
    rolePrompt: raw.rolePrompt ?? null,
    systemInstructions: instructions,
    defaultHarness: raw.defaultHarness || 'claude-code',
    defaultModel: raw.defaultModel ?? null,
    version: raw.version ?? 1,
    isCloud: Boolean(raw.isCloud),
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
    avatar: {
      emoji:
        (typeof avatarObj.emoji === 'string' && avatarObj.emoji.trim() ? avatarObj.emoji.trim() : null) ??
        (typeof raw.avatarEmoji === 'string' && raw.avatarEmoji.trim() ? raw.avatarEmoji.trim() : null),
      color: typeof avatarObj.color === 'string' && avatarObj.color ? avatarObj.color : 'slate',
      status,
      canonicalSessionId:
        typeof avatarObj.canonicalSessionId === 'string' && avatarObj.canonicalSessionId.trim()
          ? avatarObj.canonicalSessionId.trim()
          : null,
      linkedWorkspace:
        typeof avatarObj.linkedWorkspace === 'string' && avatarObj.linkedWorkspace.trim()
          ? avatarObj.linkedWorkspace.trim()
          : null,
      starterPrompts,
      pinned: Boolean(avatarObj.pinned),
      hidden: Boolean(avatarObj.hidden),
      mainHostLabel:
        typeof avatarObj.mainHostLabel === 'string' && avatarObj.mainHostLabel.trim()
          ? avatarObj.mainHostLabel.trim()
          : null,
    },
    capabilities: {
      permissionPolicy,
      memoryEnabled: toolsObj.memoryEnabled !== false,
      fallbackModels: Array.isArray(toolsObj.fallbackModels)
        ? toolsObj.fallbackModels
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .slice(0, 5)
        : [],
      allowedTools: Array.isArray(toolsObj.allowedTools)
        ? toolsObj.allowedTools.filter((t): t is string => typeof t === 'string')
        : ['shell', 'files', 'git', 'search'],
      allowedMcpServers: Array.isArray(toolsObj.allowedMcpServers)
        ? toolsObj.allowedMcpServers.filter((s): s is string => typeof s === 'string')
        : [],
      equippedAppIds: Array.isArray(toolsObj.equippedAppIds)
        ? Array.from(
            new Set(
              toolsObj.equippedAppIds
                .filter((id): id is string => typeof id === 'string')
                .map((id) => id.trim())
                .filter(Boolean),
            ),
          ).slice(0, 12)
        : [],
      inputHandoffEnabled: toolsObj.inputHandoffEnabled !== false,
    },
    skills,
    raw,
  };
}

export function buildBotUpsertPayload(input: {
  name: string;
  rolePrompt?: string | null;
  systemInstructions?: string | null;
  defaultHarness: string;
  defaultModel?: string | null;
  emoji?: string | null;
  color?: string;
  status?: BotStatus;
  canonicalSessionId?: string | null;
  linkedWorkspace?: string | null;
  starterPrompts?: string[];
  pinned?: boolean;
  hidden?: boolean;
  mainHostLabel?: string | null;
  skills?: string[];
  permissionPolicy?: BotPermissionPolicy;
  memoryEnabled?: boolean;
  fallbackModels?: string[];
  allowedTools?: string[];
  allowedMcpServers?: string[];
  equippedAppIds?: string[];
  inputHandoffEnabled?: boolean;
  isCloud?: boolean;
}): Record<string, unknown> {
  const instructions = input.systemInstructions?.trim() ?? '';
  const emoji = input.emoji?.trim() || null;
  const avatarMeta: BotAvatarMeta = {
    emoji,
    color: input.color || 'slate',
    status: input.status ?? 'active',
    canonicalSessionId: input.canonicalSessionId?.trim() || null,
    linkedWorkspace: input.linkedWorkspace?.trim() || null,
    starterPrompts: (input.starterPrompts ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
    pinned: Boolean(input.pinned),
    hidden: Boolean(input.hidden),
    mainHostLabel: input.mainHostLabel?.trim() || null,
  };
  const toolsMeta: BotCapabilitiesMeta = {
    permissionPolicy: input.permissionPolicy ?? 'default',
    memoryEnabled: input.memoryEnabled !== false,
    fallbackModels: (input.fallbackModels ?? []).map((m) => m.trim()).filter(Boolean).slice(0, 5),
    allowedTools: input.allowedTools ?? ['shell', 'files', 'git', 'search'],
    allowedMcpServers: input.allowedMcpServers ?? [],
    equippedAppIds: Array.from(
      new Set(
        (input.equippedAppIds ?? []).map((id) => id.trim()).filter(Boolean),
      ),
    ).slice(0, 12),
    inputHandoffEnabled: input.inputHandoffEnabled !== false,
  };
  return {
    name: input.name.trim(),
    rolePrompt: input.rolePrompt?.trim() ?? '',
    systemInstructions: instructions,
    systemPrompt: instructions,
    defaultHarness: input.defaultHarness.trim() || 'claude-code',
    defaultModel: input.defaultModel?.trim() ?? '',
    avatarEmoji: emoji ?? '',
    avatarJson: JSON.stringify(avatarMeta),
    skillsJson: JSON.stringify(Array.from(new Set(input.skills ?? []))),
    toolsJson: JSON.stringify(toolsMeta),
    isCloud: Boolean(input.isCloud),
  };
}

export function exportBotToMarkdown(bot: NormalizedBotProfile): string {
  const fmLines = [
    '---',
    `name: ${JSON.stringify(bot.name)}`,
    `harness: ${bot.defaultHarness}`,
  ];
  if (bot.defaultModel) fmLines.push(`model: ${JSON.stringify(bot.defaultModel)}`);
  if (bot.rolePrompt) fmLines.push(`role: ${JSON.stringify(bot.rolePrompt)}`);
  if (bot.avatar.emoji) fmLines.push(`emoji: ${JSON.stringify(bot.avatar.emoji)}`);
  if (bot.avatar.color) fmLines.push(`color: ${bot.avatar.color}`);
  if (bot.capabilities.permissionPolicy !== 'default') {
    fmLines.push(`permission: ${bot.capabilities.permissionPolicy}`);
  }
  if (bot.avatar.linkedWorkspace) {
    fmLines.push(`workspace: ${JSON.stringify(bot.avatar.linkedWorkspace)}`);
  }
  if (bot.skills.length > 0) {
    fmLines.push(`skills: ${bot.skills.join(', ')}`);
  }
  fmLines.push('---', '');
  if (bot.systemInstructions) {
    fmLines.push(bot.systemInstructions);
  }
  return fmLines.join('\n').trim() + '\n';
}

export function parseBotMarkdownImport(
  markdown: string,
  fallbackHarness = 'codex',
): Record<string, unknown> {
  const raw = markdown.trim();
  let name = '';
  let harness = fallbackHarness;
  let model: string | null = null;
  let rolePrompt: string | null = null;
  let emoji: string | null = null;
  let color = 'slate';
  let permissionPolicy: BotPermissionPolicy = 'default';
  let linkedWorkspace: string | null = null;
  let skills: string[] = [];
  let body = raw;

  if (raw.startsWith('---')) {
    const endIdx = raw.indexOf('\n---', 3);
    if (endIdx > 0) {
      const fm = raw.slice(3, endIdx).trim();
      body = raw.slice(endIdx + 4).trim();
      for (const line of fm.split(/\r?\n/)) {
        const colon = line.indexOf(':');
        if (colon <= 0) continue;
        const key = line.slice(0, colon).trim().toLowerCase();
        let val = line.slice(colon + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key === 'name' || key === 'title') name = val;
        else if (key === 'harness' || key === 'defaultharness') harness = val || harness;
        else if (key === 'model' || key === 'defaultmodel') model = val || null;
        else if (key === 'role' || key === 'roleprompt' || key === 'description') rolePrompt = val || null;
        else if (key === 'emoji') emoji = val || null;
        else if (key === 'color') color = val || 'slate';
        else if (key === 'permission' && (val === 'plan' || val === 'acceptEdits' || val === 'default')) {
          permissionPolicy = val;
        } else if (key === 'workspace') linkedWorkspace = val || null;
        else if (key === 'skills') {
          skills = val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }
    }
  }
  if (!name) {
    name = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || 'Imported Companion';
  }
  return buildBotUpsertPayload({
    name,
    rolePrompt: rolePrompt ?? (body.slice(0, 240) || null),
    systemInstructions: body || null,
    defaultHarness: harness,
    defaultModel: model,
    emoji,
    color,
    permissionPolicy,
    linkedWorkspace,
    skills,
  });
}

export interface CompanionTemplatePreset {
  id: string;
  harness: string;
  emoji: string;
  color: string;
  permissionPolicy: BotPermissionPolicy;
  instructions: string;
}

export const COMPANION_TEMPLATES: CompanionTemplatePreset[] = [
  {
    id: 'arch',
    harness: 'codex',
    emoji: '🏗️',
    color: 'indigo',
    permissionPolicy: 'plan',
    instructions:
      'Always inspect actual module structure before proposing changes. Enforce clean layering, surface trade-offs clearly, and highlight concrete file paths.',
  },
  {
    id: 'pr',
    harness: 'codex',
    emoji: '🛡️',
    color: 'emerald',
    permissionPolicy: 'default',
    instructions:
      'Inspect git status and git diff before answering. Flag regressions, edge cases, missing test coverage, and security boundaries first.',
  },
  {
    id: 'analyst',
    harness: 'kimi-code',
    emoji: '🔬',
    color: 'violet',
    permissionPolicy: 'plan',
    instructions:
      'Structure findings with comparison tables, verified code citations, pros/cons, and concrete action items.',
  },
  {
    id: 'proto',
    harness: 'codex',
    emoji: '🎨',
    color: 'rose',
    permissionPolicy: 'default',
    instructions:
      'Use clean component primitives, semantic CSS variables (--mo-*), high contrast accessibility, and keep component files modular.',
  },
];
