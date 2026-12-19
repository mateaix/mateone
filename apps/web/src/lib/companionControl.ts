import { apiRequest } from './api';
import { collabHubApi, type CompanionMemoryCategory } from './collabHubApi';
import { translate } from '../i18n/translate';
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type RawBotProfile,
} from '../features/bots/companionTypes';
import { addLearningReceipt } from '../features/bots/companionUxStore';
import type { SetupDraftPlan, SetupExecutionResult } from './setupConcierge';

export const COMPANION_CONTROL_KINDS = [
  'bot_list',
  'bot_update',
  'bot_toggle_status',
  'bot_memory_add',
  'bot_delete',
] as const;

export type CompanionControlKind = (typeof COMPANION_CONTROL_KINDS)[number];

export function isCompanionControlKind(kind: string): kind is CompanionControlKind {
  return (COMPANION_CONTROL_KINDS as readonly string[]).includes(kind);
}

const LOCALE_STORAGE_KEY = 'mateone.locale';

function resolveControlLocale(explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  }
  return 'zh-CN';
}

function makePlanId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function stripQuotes(val: string): string {
  return val.trim().replace(/^[「“"'`]+|[」”"'`]+$/g, '').trim();
}

export function isCompanionControlPrompt(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;

  if (
    /^\/(?:bot|companion)\s+(?:list|ls|status|pause|disable|resume|enable|update|model|harness|role|remember|delete|remove)\b/i.test(
      text,
    )
  ) {
    return true;
  }

  const isConceptualQuestion = /(怎么|如何|什么是|解释|原理|对比|why\b|how does|explain\b)/i.test(text);
  if (isConceptualQuestion) return false;

  // List companions
  if (
    /^(?:请|帮我)?\s*(?:查看|列出|显示|看看)(?:所有|全部|我的)?\s*(?:伙伴|数字员工)(?:列表|状态)?[？?。!！]?$/i.test(text) ||
    /^伙伴列表$/i.test(text) ||
    /^(?:please\s+)?(?:list|show)\s+(?:all\s+|my\s+)?(?:companions?|bots?)[?.!]*$/i.test(text)
  ) {
    return true;
  }

  // Pause / resume
  if (
    /^(?:请|帮我)?\s*(?:暂停|停用|休眠|恢复|启用|唤醒)\s*(?:伙伴|数字员工)?\s*\S+/i.test(text) &&
    !/(定时|自动化|任务|目标|schedule|task|goal|cron)/i.test(text)
  ) {
    return true;
  }
  if (/^(?:please\s+)?(?:pause|disable|resume|enable)\s+(?:companion|bot)\s+\S+/i.test(text)) {
    return true;
  }

  // Update model / harness / role
  if (
    /(?:把|将)\s*\S+?\s*的?\s*(?:模型|引擎|harness|角色|提示词)\s*(?:换成|改为|切换为|切换成|设为|更新为|改成)\s*\S+/i.test(
      text,
    ) ||
    /(?:change|switch|update|set)\s+(?:companion|bot)\s+.+\s+(?:model|harness|role)\s+/i.test(text)
  ) {
    return true;
  }

  // Add memory
  if (
    /^(?:请|帮我)?\s*让\s*\S+?\s*记住\s+.+/i.test(text) ||
    /^(?:please\s+)?(?:tell|have)\s+\S+\s+(?:to\s+)?remember\s+.+/i.test(text)
  ) {
    return true;
  }

  // Delete companion
  if (
    /^(?:请|帮我)?\s*(?:删除|移除|解雇)\s*(?:伙伴|数字员工)\s*\S+/i.test(text) ||
    /^(?:please\s+)?(?:delete|remove)\s+(?:companion|bot)\s+\S+/i.test(text)
  ) {
    return true;
  }

  return false;
}

function findMatchingBot(bots: RawBotProfile[], hint: string, fullText: string): RawBotProfile | null {
  const cleanHint = stripQuotes(hint).toLowerCase();
  if (cleanHint) {
    const exact = bots.find((b) => b.name.toLowerCase() === cleanHint);
    if (exact) return exact;
    const byId = bots.find((b) => b.id.toLowerCase() === cleanHint);
    if (byId) return byId;
    const partial = bots
      .filter((b) => b.name.toLowerCase().includes(cleanHint) || cleanHint.includes(b.name.toLowerCase()))
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (partial) return partial;
  }
  const lowerText = fullText.toLowerCase();
  return (
    [...bots]
      .sort((a, b) => b.name.length - a.name.length)
      .find((b) => b.name.trim() && lowerText.includes(b.name.toLowerCase())) ?? null
  );
}

function buildTogglePlan(
  targetName: string,
  targetStatus: 'paused' | 'active',
  bots: RawBotProfile[],
  loc: string,
): SetupDraftPlan {
  const matched = findMatchingBot(bots, targetName, targetName);
  const resolvedName = matched?.name ?? stripQuotes(targetName);
  const titleKey =
    targetStatus === 'paused' ? 'companionUx2.control.pauseTitle' : 'companionUx2.control.resumeTitle';
  return {
    id: makePlanId('bot_toggle'),
    kind: 'bot_toggle_status',
    title: translate(loc, titleKey, { name: resolvedName }),
    summary: translate(loc, 'companionUx2.control.toggleSummary', {
      name: resolvedName,
      status: translate(loc, `companionUx2.status.${targetStatus}`),
    }),
    fields: [
      {
        key: 'botName',
        label: translate(loc, 'companionUx2.control.fieldCompanion'),
        value: resolvedName,
        editable: false,
      },
      {
        key: 'targetStatus',
        label: translate(loc, 'companionUx2.control.fieldStatus'),
        value: targetStatus,
        editable: true,
      },
    ],
    payload: {
      botId: matched?.id ?? '',
      botName: resolvedName,
      targetStatus,
    },
    missingHint: matched ? undefined : translate(loc, 'companionUx2.control.notFoundHint', { name: resolvedName }),
  };
}

function buildUpdatePlan(
  targetHint: string,
  patch: { defaultModel?: string; defaultHarness?: string; rolePrompt?: string },
  bots: RawBotProfile[],
  loc: string,
): SetupDraftPlan {
  const matched = findMatchingBot(bots, targetHint, targetHint);
  const norm = matched ? normalizeBotProfile(matched) : null;
  const resolvedName = norm?.name ?? stripQuotes(targetHint);
  const nextModel = patch.defaultModel ?? norm?.defaultModel ?? '';
  const nextHarness = patch.defaultHarness ?? norm?.defaultHarness ?? 'codex';
  const nextRole = patch.rolePrompt ?? norm?.rolePrompt ?? '';
  return {
    id: makePlanId('bot_update'),
    kind: 'bot_update',
    title: translate(loc, 'companionUx2.control.updateTitle', { name: resolvedName }),
    summary: translate(loc, 'companionUx2.control.updateSummary', { name: resolvedName }),
    fields: [
      {
        key: 'botName',
        label: translate(loc, 'companionUx2.control.fieldCompanion'),
        value: resolvedName,
        editable: false,
      },
      {
        key: 'defaultModel',
        label: translate(loc, 'concierge.plan.bot.field.model'),
        value: nextModel,
        editable: true,
        placeholder: 'e.g. claude-sonnet-5-5',
      },
      {
        key: 'defaultHarness',
        label: translate(loc, 'concierge.plan.bot.field.harness'),
        value: nextHarness,
        editable: true,
      },
      {
        key: 'rolePrompt',
        label: translate(loc, 'concierge.plan.bot.field.role'),
        value: nextRole,
        editable: true,
      },
    ],
    payload: {
      botId: matched?.id ?? '',
      botName: resolvedName,
      defaultModel: nextModel,
      defaultHarness: nextHarness,
      rolePrompt: nextRole,
    },
    missingHint: matched ? undefined : translate(loc, 'companionUx2.control.notFoundHint', { name: resolvedName }),
  };
}

function buildMemoryPlan(
  targetHint: string,
  content: string,
  bots: RawBotProfile[],
  loc: string,
  category: CompanionMemoryCategory = 'preferences',
): SetupDraftPlan {
  const matched = findMatchingBot(bots, targetHint, targetHint);
  const resolvedName = matched?.name ?? stripQuotes(targetHint);
  const cleanContent = content.trim();
  return {
    id: makePlanId('bot_mem'),
    kind: 'bot_memory_add',
    title: translate(loc, 'companionUx2.control.memoryTitle', { name: resolvedName }),
    summary: translate(loc, 'companionUx2.control.memorySummary', { name: resolvedName }),
    fields: [
      {
        key: 'botName',
        label: translate(loc, 'companionUx2.control.fieldCompanion'),
        value: resolvedName,
        editable: false,
      },
      {
        key: 'category',
        label: translate(loc, 'companionUx2.control.fieldCategory'),
        value: category,
        editable: true,
      },
      {
        key: 'content',
        label: translate(loc, 'companionUx2.control.fieldMemoryContent'),
        value: cleanContent,
        editable: true,
      },
    ],
    payload: {
      botId: matched?.id ?? '',
      botName: resolvedName,
      category,
      content: cleanContent,
    },
    missingHint: matched ? undefined : translate(loc, 'companionUx2.control.notFoundHint', { name: resolvedName }),
  };
}

function buildDeletePlan(targetHint: string, bots: RawBotProfile[], loc: string): SetupDraftPlan {
  const matched = findMatchingBot(bots, targetHint, targetHint);
  const resolvedName = matched?.name ?? stripQuotes(targetHint);
  return {
    id: makePlanId('bot_del'),
    kind: 'bot_delete',
    title: translate(loc, 'companionUx2.control.deleteTitle', { name: resolvedName }),
    summary: translate(loc, 'companionUx2.control.deleteSummary', { name: resolvedName }),
    destructive: true,
    confirmFieldKey: 'confirmName',
    expectedConfirmValue: resolvedName,
    fields: [
      {
        key: 'confirmName',
        label: translate(loc, 'companionUx2.control.deleteConfirmLabel', { name: resolvedName }),
        value: '',
        editable: true,
        placeholder: resolvedName,
      },
    ],
    payload: {
      botId: matched?.id ?? '',
      botName: resolvedName,
      expectedName: resolvedName,
      confirmName: '',
    },
    missingHint: matched ? undefined : translate(loc, 'companionUx2.control.notFoundHint', { name: resolvedName }),
  };
}

export function parseCompanionControlIntent(
  rawInput: string,
  bots: RawBotProfile[],
  explicitLocale?: string,
): SetupDraftPlan | null {
  const loc = resolveControlLocale(explicitLocale);
  const text = rawInput.trim();
  if (!text || !isCompanionControlPrompt(text)) return null;

  // 1. List companions (auto-executable read operation)
  if (
    /^\/(?:bot|companion)\s+(?:list|ls|status)\b/i.test(text) ||
    /^(?:请|帮我)?\s*(?:查看|列出|显示|看看)(?:所有|全部|我的)?\s*(?:伙伴|数字员工)(?:列表|状态)?[？?。!！]?$/i.test(text) ||
    /^伙伴列表$/i.test(text) ||
    /^(?:please\s+)?(?:list|show)\s+(?:all\s+|my\s+)?(?:companions?|bots?)[?.!]*$/i.test(text)
  ) {
    return {
      id: makePlanId('bot_list'),
      kind: 'bot_list',
      title: translate(loc, 'companionUx2.control.listTitle'),
      summary: translate(loc, 'companionUx2.control.listSummary'),
      autoExecutable: true,
      fields: [],
      payload: {},
    };
  }

  // 2. Slash subcommands
  const slashPause = text.match(/^\/(?:bot|companion)\s+(?:pause|disable)\s+(.+)$/i);
  if (slashPause) return buildTogglePlan(slashPause[1], 'paused', bots, loc);

  const slashResume = text.match(/^\/(?:bot|companion)\s+(?:resume|enable)\s+(.+)$/i);
  if (slashResume) return buildTogglePlan(slashResume[1], 'active', bots, loc);

  const slashDelete = text.match(/^\/(?:bot|companion)\s+(?:delete|remove)\s+(.+)$/i);
  if (slashDelete) return buildDeletePlan(slashDelete[1], bots, loc);

  const slashRemember = text.match(/^\/(?:bot|companion)\s+remember\s+(\S+)\s+(.+)$/i);
  if (slashRemember) return buildMemoryPlan(slashRemember[1], slashRemember[2], bots, loc);

  const slashModel = text.match(/^\/(?:bot|companion)\s+model\s+(\S+)\s+(.+)$/i);
  if (slashModel) return buildUpdatePlan(slashModel[1], { defaultModel: stripQuotes(slashModel[2]) }, bots, loc);

  const slashHarness = text.match(/^\/(?:bot|companion)\s+harness\s+(\S+)\s+(.+)$/i);
  if (slashHarness) return buildUpdatePlan(slashHarness[1], { defaultHarness: stripQuotes(slashHarness[2]) }, bots, loc);

  const slashRole = text.match(/^\/(?:bot|companion)\s+role\s+(\S+)\s+(.+)$/i);
  if (slashRole) return buildUpdatePlan(slashRole[1], { rolePrompt: slashRole[2].trim() }, bots, loc);

  const slashUpdate = text.match(/^\/(?:bot|companion)\s+update\s+(\S+)\s+(model|harness|role)\s+(.+)$/i);
  if (slashUpdate) {
    const field = slashUpdate[2].toLowerCase();
    const val = stripQuotes(slashUpdate[3]);
    if (field === 'model') return buildUpdatePlan(slashUpdate[1], { defaultModel: val }, bots, loc);
    if (field === 'harness') return buildUpdatePlan(slashUpdate[1], { defaultHarness: val }, bots, loc);
    return buildUpdatePlan(slashUpdate[1], { rolePrompt: slashUpdate[3].trim() }, bots, loc);
  }

  // 3. Natural language: Delete
  const zhDel = text.match(/^(?:请|帮我)?\s*(?:删除|移除|解雇)\s*(?:伙伴|数字员工)\s*(.+?)[。!！]?$/i);
  if (zhDel) return buildDeletePlan(zhDel[1], bots, loc);

  const enDel = text.match(/^(?:please\s+)?(?:delete|remove)\s+(?:companion|bot)\s+(.+?)[.!]*$/i);
  if (enDel) return buildDeletePlan(enDel[1], bots, loc);

  // 4. Natural language: Pause / Resume
  const zhPause = text.match(/^(?:请|帮我)?\s*(?:暂停|停用|休眠)\s*(?:伙伴|数字员工)?\s*(.+?)[。!！]?$/i);
  if (zhPause) return buildTogglePlan(zhPause[1], 'paused', bots, loc);

  const zhResume = text.match(/^(?:请|帮我)?\s*(?:恢复|启用|唤醒)\s*(?:伙伴|数字员工)?\s*(.+?)[。!！]?$/i);
  if (zhResume) return buildTogglePlan(zhResume[1], 'active', bots, loc);

  const enPause = text.match(/^(?:please\s+)?(?:pause|disable)\s+(?:companion|bot)\s+(.+?)[.!]*$/i);
  if (enPause) return buildTogglePlan(enPause[1], 'paused', bots, loc);

  const enResume = text.match(/^(?:please\s+)?(?:resume|enable)\s+(?:companion|bot)\s+(.+?)[.!]*$/i);
  if (enResume) return buildTogglePlan(enResume[1], 'active', bots, loc);

  // 5. Natural language: Update model / harness / role
  const zhUpdate = text.match(
    /(?:把|将)\s*(?:伙伴|数字员工)?\s*(.+?)\s*的?\s*(模型|引擎|harness|角色|提示词)\s*(?:换成|改为|切换为|切换成|设为|更新为|改成)\s*(.+?)[。!！]?$/i,
  );
  if (zhUpdate) {
    const field = zhUpdate[2].toLowerCase();
    const val = stripQuotes(zhUpdate[3]);
    if (field === '模型') return buildUpdatePlan(zhUpdate[1], { defaultModel: val }, bots, loc);
    if (field === '引擎' || field === 'harness') return buildUpdatePlan(zhUpdate[1], { defaultHarness: val }, bots, loc);
    return buildUpdatePlan(zhUpdate[1], { rolePrompt: zhUpdate[3].trim() }, bots, loc);
  }

  const enUpdate = text.match(
    /(?:change|switch|update|set)\s+(?:companion|bot)\s+(.+?)(?:'s)?\s+(model|harness|role)\s+(?:to\s+)?(.+?)[.!]*$/i,
  );
  if (enUpdate) {
    const field = enUpdate[2].toLowerCase();
    const val = stripQuotes(enUpdate[3]);
    if (field === 'model') return buildUpdatePlan(enUpdate[1], { defaultModel: val }, bots, loc);
    if (field === 'harness') return buildUpdatePlan(enUpdate[1], { defaultHarness: val }, bots, loc);
    return buildUpdatePlan(enUpdate[1], { rolePrompt: enUpdate[3].trim() }, bots, loc);
  }

  // 6. Natural language: Remember
  const zhRemember = text.match(/^(?:请|帮我)?\s*让\s*(?:伙伴|数字员工)?\s*(\S+?)\s*记住\s+(.+)$/i);
  if (zhRemember) return buildMemoryPlan(zhRemember[1], zhRemember[2], bots, loc);

  const enRemember = text.match(/^(?:please\s+)?(?:tell|have)\s+(\S+)\s+(?:to\s+)?remember\s+(.+)$/i);
  if (enRemember) return buildMemoryPlan(enRemember[1], enRemember[2], bots, loc);

  return null;
}

function buildPayloadFromNorm(
  raw: RawBotProfile,
  overrides: { status?: 'active' | 'paused'; defaultModel?: string | null; defaultHarness?: string; rolePrompt?: string | null },
) {
  const norm = normalizeBotProfile(raw);
  return buildBotUpsertPayload({
    name: norm.name,
    rolePrompt: overrides.rolePrompt !== undefined ? overrides.rolePrompt : norm.rolePrompt,
    systemInstructions: norm.systemInstructions,
    defaultHarness: overrides.defaultHarness ?? norm.defaultHarness,
    defaultModel: overrides.defaultModel !== undefined ? overrides.defaultModel : norm.defaultModel,
    emoji: norm.avatar.emoji,
    color: norm.avatar.color,
    status: overrides.status ?? (norm.avatar.status === 'paused' ? 'paused' : 'active'),
    canonicalSessionId: norm.avatar.canonicalSessionId,
    linkedWorkspace: norm.avatar.linkedWorkspace,
    starterPrompts: norm.avatar.starterPrompts,
    pinned: norm.avatar.pinned,
    hidden: norm.avatar.hidden,
    skills: norm.skills,
    permissionPolicy: norm.capabilities.permissionPolicy,
    memoryEnabled: norm.capabilities.memoryEnabled,
    fallbackModels: norm.capabilities.fallbackModels,
    allowedTools: norm.capabilities.allowedTools,
    allowedMcpServers: norm.capabilities.allowedMcpServers,
    inputHandoffEnabled: norm.capabilities.inputHandoffEnabled,
  });
}

function notifyBotsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('mateone:bots-updated'));
  }
}

export async function executeCompanionControlPlan(
  plan: SetupDraftPlan,
  editedValues: Record<string, string> = {},
  explicitLocale?: string,
): Promise<SetupExecutionResult> {
  const loc = resolveControlLocale(explicitLocale);
  const merged = { ...plan.payload, ...editedValues };

  if (plan.kind === 'bot_list') {
    const bots = await apiRequest<RawBotProfile[]>('/api/v1/bots');
    const list = Array.isArray(bots) ? bots : [];
    if (list.length === 0) {
      return {
        ok: true,
        kind: 'bot_list',
        message: translate(loc, 'companionUx2.control.listEmpty'),
        details: [],
      };
    }
    const details = list.map((b) => {
      const n = normalizeBotProfile(b);
      const st = translate(loc, n.avatar.status === 'paused' ? 'companionUx2.status.paused' : 'companionUx2.status.active');
      const modelPart = n.defaultModel ? `/${n.defaultModel}` : '';
      return `${n.name} · ${st} · ${n.defaultHarness}${modelPart}`;
    });
    return {
      ok: true,
      kind: 'bot_list',
      message: translate(loc, 'companionUx2.control.listResult', { count: list.length }),
      details,
    };
  }

  if (plan.kind === 'bot_delete') {
    const expectedName = (plan.expectedConfirmValue || merged.expectedName || merged.botName || '').trim();
    const typedConfirm = (editedValues.confirmName ?? merged.confirmName ?? '').trim();
    if (!expectedName || typedConfirm !== expectedName) {
      return {
        ok: false,
        kind: 'bot_delete',
        message: translate(loc, 'companionUx2.control.deleteNameMismatch', { name: expectedName || '?' }),
      };
    }
    let botId = (merged.botId || '').trim();
    if (!botId) {
      const bots = await apiRequest<RawBotProfile[]>('/api/v1/bots');
      const found = findMatchingBot(Array.isArray(bots) ? bots : [], expectedName, expectedName);
      if (!found) {
        return {
          ok: false,
          kind: 'bot_delete',
          message: translate(loc, 'companionUx2.control.notFoundHint', { name: expectedName }),
        };
      }
      botId = found.id;
    }
    await apiRequest(`/api/v1/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' });
    notifyBotsUpdated();
    return {
      ok: true,
      kind: 'bot_delete',
      createdId: botId,
      message: translate(loc, 'companionUx2.control.deleteDone', { name: expectedName }),
    };
  }

  const bots = await apiRequest<RawBotProfile[]>('/api/v1/bots');
  const list = Array.isArray(bots) ? bots : [];
  const targetBot =
    list.find((b) => b.id === merged.botId) ??
    findMatchingBot(list, merged.botName || '', merged.botName || '');
  if (!targetBot) {
    return {
      ok: false,
      kind: plan.kind,
      message: translate(loc, 'companionUx2.control.notFoundHint', { name: merged.botName || '?' }),
    };
  }

  if (plan.kind === 'bot_toggle_status') {
    const targetStatus: 'paused' | 'active' =
      (merged.targetStatus || '').trim().toLowerCase() === 'paused' ? 'paused' : 'active';
    const payload = buildPayloadFromNorm(targetBot, { status: targetStatus });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(targetBot.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    notifyBotsUpdated();
    return {
      ok: true,
      kind: 'bot_toggle_status',
      createdId: targetBot.id,
      message: translate(loc, 'companionUx2.control.toggleDone', {
        name: targetBot.name,
        status: translate(loc, `companionUx2.status.${targetStatus}`),
      }),
    };
  }

  if (plan.kind === 'bot_update') {
    const nextModel = (merged.defaultModel ?? '').trim() || null;
    const nextHarness = (merged.defaultHarness ?? '').trim() || targetBot.defaultHarness;
    const nextRole = (merged.rolePrompt ?? '').trim() || null;
    const payload = buildPayloadFromNorm(targetBot, {
      defaultModel: nextModel,
      defaultHarness: nextHarness,
      rolePrompt: nextRole,
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(targetBot.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    notifyBotsUpdated();
    return {
      ok: true,
      kind: 'bot_update',
      createdId: targetBot.id,
      message: translate(loc, 'companionUx2.control.updateDone', { name: targetBot.name }),
      details: [
        `Harness: ${nextHarness}`,
        ...(nextModel ? [`Model: ${nextModel}`] : []),
      ],
    };
  }

  if (plan.kind === 'bot_memory_add') {
    const rawCat = (merged.category || 'preferences').trim().toLowerCase();
    const category: CompanionMemoryCategory =
      rawCat === 'about_user' || rawCat === 'projects' || rawCat === 'references'
        ? rawCat
        : 'preferences';
    const content = (merged.content || '').trim();
    const saved = await collabHubApi.upsertCompanionMemory(targetBot.id, {
      category,
      content,
    });
    addLearningReceipt({
      id: `rcpt_${Date.now()}`,
      botId: targetBot.id,
      messageId: 'chat_control',
      memoryId: saved.id,
      category,
      summary: content.slice(0, 60),
      content,
      createdAtMs: Date.now(),
    });
    notifyBotsUpdated();
    return {
      ok: true,
      kind: 'bot_memory_add',
      createdId: saved.id,
      message: translate(loc, 'companionUx2.control.memoryDone', { name: targetBot.name }),
      details: [category, content.slice(0, 80)],
    };
  }

  return {
    ok: false,
    kind: plan.kind,
    message: plan.summary,
  };
}
