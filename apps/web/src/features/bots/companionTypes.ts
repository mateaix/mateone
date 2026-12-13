export type BotStatus = 'active' | 'paused' | 'archived';
export type BotPermissionPolicy = 'default' | 'plan' | 'acceptEdits';

export interface BotAvatarMeta {
  emoji: string | null;
  color: string;
  status: BotStatus;
  canonicalSessionId: string | null;
  linkedWorkspace: string | null;
  starterPrompts: string[];
}

export interface BotCapabilitiesMeta {
  permissionPolicy: BotPermissionPolicy;
  memoryEnabled: boolean;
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
  labelZh: string;
  labelEn: string;
  bg: string;
  fg: string;
}

export const COMPANION_AVATAR_COLORS: CompanionColorPreset[] = [
  { id: 'slate', labelZh: '石板灰', labelEn: 'Slate', bg: 'rgba(100,116,139,0.16)', fg: '#94a3b8' },
  { id: 'indigo', labelZh: '靛蓝', labelEn: 'Indigo', bg: 'rgba(99,102,241,0.18)', fg: '#818cf8' },
  { id: 'emerald', labelZh: '翡翠绿', labelEn: 'Emerald', bg: 'rgba(16,185,129,0.18)', fg: '#34d399' },
  { id: 'amber', labelZh: '琥珀金', labelEn: 'Amber', bg: 'rgba(245,158,11,0.18)', fg: '#fbbf24' },
  { id: 'rose', labelZh: '玫瑰红', labelEn: 'Rose', bg: 'rgba(244,63,94,0.18)', fg: '#fb7185' },
  { id: 'violet', labelZh: '紫罗兰', labelEn: 'Violet', bg: 'rgba(139,92,246,0.18)', fg: '#a78bfa' },
];

export const COMPANION_AVATAR_EMOJIS = [
  '🏗️',
  '🛡️',
  '🔬',
  '🎨',
  '⚡',
  '🧠',
  '🔍',
  '🛠️',
  '🧭',
  '📐',
  '🤖',
  '🚀',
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
    },
    capabilities: {
      permissionPolicy,
      memoryEnabled: toolsObj.memoryEnabled !== false,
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
  skills?: string[];
  permissionPolicy?: BotPermissionPolicy;
  memoryEnabled?: boolean;
  isCloud?: boolean;
}): Record<string, unknown> {
  const instructions = input.systemInstructions?.trim() || null;
  const emoji = input.emoji?.trim() || null;
  const avatarMeta: BotAvatarMeta = {
    emoji,
    color: input.color || 'slate',
    status: input.status ?? 'active',
    canonicalSessionId: input.canonicalSessionId?.trim() || null,
    linkedWorkspace: input.linkedWorkspace?.trim() || null,
    starterPrompts: (input.starterPrompts ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
  };
  const toolsMeta: BotCapabilitiesMeta = {
    permissionPolicy: input.permissionPolicy ?? 'default',
    memoryEnabled: input.memoryEnabled !== false,
  };
  return {
    name: input.name.trim(),
    rolePrompt: input.rolePrompt?.trim() || null,
    systemInstructions: instructions,
    systemPrompt: instructions,
    defaultHarness: input.defaultHarness.trim() || 'claude-code',
    defaultModel: input.defaultModel?.trim() || null,
    avatarEmoji: emoji,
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

export function parseBotMarkdownImport(markdown: string): Record<string, unknown> {
  const raw = markdown.trim();
  let name = '';
  let harness = 'claude-code';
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
  nameZh: string;
  nameEn: string;
  harness: string;
  emoji: string;
  color: string;
  permissionPolicy: BotPermissionPolicy;
  roleZh: string;
  roleEn: string;
  instructions: string;
  starterPromptsZh: string[];
  starterPromptsEn: string[];
}

export const COMPANION_TEMPLATES: CompanionTemplatePreset[] = [
  {
    id: 'arch',
    nameZh: '架构顾问',
    nameEn: 'Architecture Advisor',
    harness: 'claude-code',
    emoji: '🏗️',
    color: 'indigo',
    permissionPolicy: 'plan',
    roleZh: '专注模块边界、重构演进与性能审计。',
    roleEn: 'Reviews module boundaries, refactors, and performance bottlenecks.',
    instructions:
      'Always inspect actual module structure before proposing changes. Enforce clean layering, surface trade-offs clearly, and highlight concrete file paths.',
    starterPromptsZh: ['分析当前仓库的分层架构与瓶颈', '为下一次模块拆分制定演进方案'],
    starterPromptsEn: ['Analyze current repo architecture and bottlenecks', 'Propose a modular refactor plan'],
  },
  {
    id: 'pr',
    nameZh: 'PR 审查守护者',
    nameEn: 'PR Guardian',
    harness: 'codex',
    emoji: '🛡️',
    color: 'emerald',
    permissionPolicy: 'default',
    roleZh: '逐行把关变更安全性、测试覆盖与发布规范。',
    roleEn: 'Audits diffs for regressions, missing tests, and release readiness.',
    instructions:
      'Inspect git status and git diff before answering. Flag regressions, edge cases, missing test coverage, and security boundaries first.',
    starterPromptsZh: ['审查当前未提交的 Git Diff', '检查近期改动是否遗漏测试或边界处理'],
    starterPromptsEn: ['Review current working tree Git diff', 'Audit recent changes for edge cases and missing tests'],
  },
  {
    id: 'analyst',
    nameZh: '研报与资料分析师',
    nameEn: 'Research Analyst',
    harness: 'kimi-code',
    emoji: '🔬',
    color: 'violet',
    permissionPolicy: 'plan',
    roleZh: '整理技术方案对比、结构化依据与行动结论。',
    roleEn: 'Synthesizes technical comparisons, trade-offs, and concise decision briefs.',
    instructions:
      'Structure findings with comparison tables, verified code citations, pros/cons, and concrete action items.',
    starterPromptsZh: ['对比当前两个实现方案的优劣并给建议', '总结本仓库核心能力矩阵'],
    starterPromptsEn: ['Compare trade-offs between two approaches', 'Summarize core capabilities in a table'],
  },
  {
    id: 'proto',
    nameZh: '前端交互设计师',
    nameEn: 'UI Craft Companion',
    harness: 'claude-code',
    emoji: '🎨',
    color: 'rose',
    permissionPolicy: 'default',
    roleZh: '擅长现代极简组件化布局与细节像素对齐。',
    roleEn: 'Focuses on minimalist UI craft, component primitives, and accessible layout.',
    instructions:
      'Use clean component primitives, semantic CSS variables (--mo-*), high contrast accessibility, and keep component files modular.',
    starterPromptsZh: ['排查当前页面的对齐与排版一致性', '设计一个简洁的新页面交互草图'],
    starterPromptsEn: ['Audit current page alignment and visual hierarchy', 'Design a clean component interaction layout'],
  },
];
