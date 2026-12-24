import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import type { DiscoveredLocalModel } from './workspaceTypes';

export const INLINE_SQUAD_LAUNCH_EVENT = 'mateone:inline-squad-launch';

export type InlineSquadPresetId = 'engineering' | 'product-design' | 'proposal';

export interface InlineSquadRoleDef {
  id: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  systemPrompt: string;
  permissionMode: 'default' | 'plan' | 'acceptEdits';
}

export interface InlineSquadPreset {
  id: InlineSquadPresetId;
  titleZh: string;
  titleEn: string;
  shortZh: string;
  shortEn: string;
  roles: InlineSquadRoleDef[];
}

export interface InlineSquadMemberState {
  id: string;
  roleTitle: string;
  roleDesc: string;
  engineLabel: string;
  preferredHarness: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'aborted';
  buffer: string;
  error?: string;
  elapsedMs?: number;
  toolCount: number;
}

export interface InlineSquadRunState {
  runId: string;
  presetId: InlineSquadPresetId;
  presetTitle: string;
  goal: string;
  status: 'running' | 'done' | 'error' | 'aborted';
  startedAt: number;
  members: InlineSquadMemberState[];
}

export interface InlineSquadLaunchEventDetail {
  presetId: InlineSquadPresetId;
  goal: string;
}

export const INLINE_SQUAD_PRESETS: ReadonlyArray<InlineSquadPreset> = [
  {
    id: 'engineering',
    titleZh: '研发小队',
    titleEn: 'Engineering Squad',
    shortZh: '研发',
    shortEn: 'Eng',
    roles: [
      {
        id: 'architect',
        titleZh: '架构与实现',
        titleEn: 'Architect & Impl',
        descZh: '拆解边界与最小改动方案',
        descEn: 'Scope boundaries and minimal implementation steps',
        permissionMode: 'plan',
        systemPrompt:
          'You are the Lead Architect & Implementer in a 2-agent parallel engineering squad. Inspect the problem concisely and deliver concrete architecture decisions, target modules, and minimal implementation steps in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
      {
        id: 'reviewer',
        titleZh: '测试与风控',
        titleEn: 'QA & Risk Reviewer',
        descZh: '识别边界条件、风险与验证清单',
        descEn: 'Identify edge cases, risks, and verification checklist',
        permissionMode: 'plan',
        systemPrompt:
          'You are the QA & Risk Reviewer in a 2-agent parallel engineering squad. Focus on edge cases, failure modes, security/performance risks, and a crisp verification checklist in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
    ],
  },
  {
    id: 'product-design',
    titleZh: '产品与设计',
    titleEn: 'Product & Design',
    shortZh: '产设',
    shortEn: 'P&D',
    roles: [
      {
        id: 'pm',
        titleZh: '产品经理',
        titleEn: 'Product Manager',
        descZh: '梳理价值、范围、验收标准与非目标',
        descEn: 'Define value, scope, acceptance criteria, and non-goals',
        permissionMode: 'plan',
        systemPrompt:
          'You are the Product Manager in a 2-agent parallel squad. Deliver user value, crisp scope, explicit non-goals, key user stories, and acceptance criteria in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
      {
        id: 'ux',
        titleZh: '交互设计师',
        titleEn: 'UX Designer',
        descZh: '规划信息层级、交互状态与极简路径',
        descEn: 'Plan layout hierarchy, states, and minimal flows',
        permissionMode: 'plan',
        systemPrompt:
          'You are the UX Designer in a 2-agent parallel squad. Focus on minimal interaction steps, layout hierarchy, empty/error states, and visual polish recommendations in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
    ],
  },
  {
    id: 'proposal',
    titleZh: '方案评审',
    titleEn: 'Proposal Review',
    shortZh: '评审',
    shortEn: 'Review',
    roles: [
      {
        id: 'author',
        titleZh: '主笔架构师',
        titleEn: 'Proposal Author',
        descZh: '输出结论先行方案与分期落地',
        descEn: 'Draft executive proposal and phased rollout',
        permissionMode: 'plan',
        systemPrompt:
          'You are the Proposal Author in a 2-agent parallel review squad. Write a crisp recommendation covering core benefits, key architecture choices, and phased rollout in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
      {
        id: 'critic',
        titleZh: '对抗评审官',
        titleEn: 'Adversarial Critic',
        descZh: '挑战假设、定位瓶颈与缓解措施',
        descEn: 'Stress-test assumptions, bottlenecks, and mitigations',
        permissionMode: 'plan',
        systemPrompt:
          'You are the Adversarial Critic in a 2-agent parallel review squad. Challenge hidden assumptions, identify operational risks, migration pitfalls, and propose concrete mitigations in Markdown. Reply directly in the same language as the user prompt; avoid unnecessary tool calls or skill preambles.',
      },
    ],
  },
];

export interface AssignedSquadEngine {
  preferredHarness: string;
  preferredModel?: string | null;
  engineLabel: string;
}

const SQUAD_CLI_ORDER = [
  'codex',
  'kimi-code',
  'opencode',
  'gemini-cli',
  'claude-code',
  'deepseek-harness',
  'qwen-code',
  'taiyi',
];

export function assignReadyEnginesForSquad(
  roleCount: number,
  cliHarnesses: readonly LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref>,
  localModels: readonly DiscoveredLocalModel[],
): AssignedSquadEngine[] {
  const candidates: AssignedSquadEngine[] = [];
  const seen = new Set<string>();

  const enabledClis = cliHarnesses.filter(
    (h) =>
      (h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim())) &&
      cliPrefsMap[h.kind]?.enabled !== false,
  );
  const rankCli = (h: LocalCliHarnessInfo): number => {
    const pref = cliPrefsMap[h.kind];
    if (h.loggedIn) return 0;
    if (pref?.credentialMode !== 'native' && h.capabilities?.customBaseUrl !== false) return 1;
    return 2;
  };
  const readyClis = enabledClis
    .filter((h) => rankCli(h) <= 1)
    .sort((a, b) => {
      const ra = rankCli(a);
      const rb = rankCli(b);
      if (ra !== rb) return ra - rb;
      const ia = SQUAD_CLI_ORDER.indexOf(a.kind);
      const ib = SQUAD_CLI_ORDER.indexOf(b.kind);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  for (const h of readyClis) {
    if (seen.has(h.kind)) continue;
    seen.add(h.kind);
    candidates.push({
      preferredHarness: h.kind,
      preferredModel: cliPrefsMap[h.kind]?.defaultModel || null,
      engineLabel: h.displayName || h.kind,
    });
  }

  for (const m of localModels) {
    const key = `local:${m.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({
      preferredHarness: '__local_model__',
      preferredModel: m.id,
      engineLabel: m.displayName || m.id,
    });
  }

  if (candidates.length === 0) {
    return Array.from({ length: roleCount }, () => ({
      preferredHarness: 'codex',
      preferredModel: null,
      engineLabel: 'Codex CLI',
    }));
  }

  return Array.from({ length: roleCount }, (_, idx) => candidates[idx % candidates.length]);
}

export function buildSquadSynthesisMarkdown(run: InlineSquadRunState, isZh = false): string {
  const completed = run.members.filter((m) => m.status === 'done' && m.buffer.trim());
  if (completed.length === 0) return '';

  const header = `# ${run.presetTitle}：${run.goal}`;
  const sections = completed.map(
    (m) => `## ${m.roleTitle}（${m.engineLabel}）\n\n${m.buffer.trim()}`,
  );
  const footer = isZh
    ? `> 由 MateOne 并行小队（${completed.length}/${run.members.length} 位成员）协同产出`
    : `> Synthesized by MateOne parallel squad (${completed.length}/${run.members.length} completed)`;

  return [header, ...sections, footer].join('\n\n');
}
