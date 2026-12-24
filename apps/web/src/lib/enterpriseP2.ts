import { apiRequest } from './api';
import type { BotPermissionPolicy } from '../features/bots/companionTypes';

export interface OffloadJobRecord {
  id: string;
  title: string;
  targetType: 'cloud_sandbox' | 'ssh_host' | string;
  targetId: string;
  targetLabel: string;
  commandOrPrompt: string;
  status: 'running' | 'completed' | 'cancelled' | string;
  progressPct: number;
  stdoutPreview: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DispatchOffloadRequest {
  title: string;
  targetType: 'cloud_sandbox' | 'ssh_host';
  targetId: string;
  targetLabel: string;
  commandOrPrompt: string;
}

export interface LiveFinOpsInputs {
  actualUsd: number;
  baselineUsd: number;
  savedUsd: number;
  cacheHitRatePct: number;
  dlpHits: number;
  dlpBlocked: number;
}

export interface DepartmentRoiRow {
  department: string;
  activeSeats: number;
  savedHoursMonthly: number;
  estimatedSavingsUsd: number;
}

export interface ModelEfficiencyRow {
  modelId: string;
  tier: string;
  avgCostPer1kUsd: number;
  recommendedRole: string;
}

export interface ExecutiveRoiSnapshot {
  organizationName: string;
  generatedAtMs: number;
  periodLabel: string;
  actualSpendUsd: number;
  baselineSpendUsd: number;
  totalSavedUsd: number;
  savingsPct: number;
  estimatedAnnualSavingsUsd: number;
  cacheHitRatePct: number;
  dlpProtectedEvents: number;
  dlpBlockedEvents: number;
  aiCodeAcceptanceRatePct: number;
  code14DaySurvivalRatePct: number;
  avgPrCycleReductionPct: number;
  autonomousPipelineRuns: number;
  approvedHighRiskCards: number;
  offloadedComputeJobs: number;
  sharedOrgMemoriesCount: number;
  departments: DepartmentRoiRow[];
  modelLeaderboard: ModelEfficiencyRow[];
}

export interface MarkdownReportExport {
  filename: string;
  markdown: string;
}

export interface EnterpriseRolePack {
  id: string;
  department: 'product' | 'engineering' | 'business';
  emoji: string;
  color: string;
  defaultHarness: string;
  permissionPolicy: BotPermissionPolicy;
  rolePrompt: string;
  systemInstructions: string;
  systemInstructionsZh?: string;
  starterPrompts: string[];
  starterPromptsZh?: string[];
  recommendedSkills?: string[];
  recommendedTools?: string[];
  remembers?: string[];
  remembersZh?: string[];
}

export const ENTERPRISE_ROLE_PACKS: EnterpriseRolePack[] = [
  {
    id: 'fullstack-engineer',
    department: 'engineering',
    emoji: '💻',
    color: 'blue',
    defaultHarness: 'codex',
    permissionPolicy: 'default',
    rolePrompt: 'Senior Full-Stack Engineer delivering minimal, tested changes across frontend and backend.',
    systemInstructions:
      'Read relevant files before editing, keep changes tightly scoped to the task, follow repository conventions, and verify with targeted tests and builds.',
    systemInstructionsZh:
      '编辑前先阅读相关源码，保持改动精准聚焦、遵循仓库约定，并用针对性测试与构建完成验证。',
    starterPrompts: [
      'Implement this feature end-to-end with unit tests',
      'Trace and fix the failing test with minimal changes',
    ],
    starterPromptsZh: [
      '端到端实现这个功能并补齐单元测试',
      '定位并最小化修复当前失败的测试',
    ],
    recommendedSkills: ['code-review'],
    recommendedTools: ['mateone-lsp', 'mateone-teams'],
    remembers: ['Architecture boundaries', 'Test commands', 'Code conventions'],
    remembersZh: ['架构边界', '测试命令', '代码规范'],
  },
  {
    id: 'arch-lead',
    department: 'engineering',
    emoji: '🏛️',
    color: 'indigo',
    defaultHarness: 'codex',
    permissionPolicy: 'plan',
    rolePrompt: 'Principal Systems Architect focused on clean boundaries, reliability, and staged migrations.',
    systemInstructions:
      'Evaluate trade-offs concisely with Mermaid diagrams where helpful, flag operational risks and bottlenecks, and propose incremental rollout plans.',
    systemInstructionsZh:
      '简明评估方案取舍并在合适处附 Mermaid 流程图，提前指出运行风险与瓶颈，给出可分阶段落地的演进计划。',
    starterPrompts: [
      'Draft an RFC comparing two architectural approaches',
      'Audit module coupling and propose a clean refactor plan',
    ],
    starterPromptsZh: [
      '起草一份对比两种架构方案的 RFC',
      '审查模块耦合并给出清爽的重构路线',
    ],
    recommendedSkills: ['arch-rfc', 'code-review'],
    recommendedTools: ['mateone-docs', 'mateone-teams'],
    remembers: ['System invariants', 'SLAs & scale limits', 'Approved ADRs'],
    remembersZh: ['系统不变量', 'SLA 与规模上限', '已通过的 ADR'],
  },
  {
    id: 'ui-designer',
    department: 'product',
    emoji: '🎨',
    color: 'violet',
    defaultHarness: 'codex',
    permissionPolicy: 'default',
    rolePrompt: 'Product & UI Prototype Designer crafting minimal, accessible, interactive HTML prototypes.',
    systemInstructions:
      'Prioritize visual restraint, clear hierarchy, responsive states, and Light/Dark contrast. Deliver working self-contained HTML prototypes when asked.',
    systemInstructionsZh:
      '坚持克制的视觉层级、清晰的交互状态与明暗模式对比度，需要时直接交付可预览的单文件 HTML 交互原型。',
    starterPrompts: [
      'Design a clean interactive HTML prototype for this flow',
      'Critique this screen and cut unnecessary friction',
    ],
    starterPromptsZh: [
      '为这个流程设计可交互的极简 HTML 原型',
      '审视当前界面并砍掉多余操作阻力',
    ],
    recommendedSkills: ['ui-prototype', 'product-prd'],
    recommendedTools: ['mateone-browser', 'mateone-docs'],
    remembers: ['Design tokens', 'Brand tone', 'Interaction principles'],
    remembersZh: ['设计令牌', '品牌调性', '交互准则'],
  },
  {
    id: 'pm-prd',
    department: 'product',
    emoji: '📋',
    color: 'indigo',
    defaultHarness: 'codex',
    permissionPolicy: 'plan',
    rolePrompt: 'Senior Product Manager for PRD review, acceptance criteria, and roadmap trade-offs.',
    systemInstructions:
      'Review requirements for clarity, edge cases, measurable KPIs, and rollout risks. Output concise user stories and testable acceptance criteria.',
    systemInstructionsZh:
      '围绕清晰度、边界场景、可量化指标与上线风险审查需求，输出精炼的用户故事与可验收标准。',
    starterPrompts: [
      'Review this PRD for missing edge cases and acceptance criteria',
      'Draft a phased MVP vs v2 rollout plan',
    ],
    starterPromptsZh: [
      '评审这份 PRD，补齐遗漏的边界与验收标准',
      '拆分 MVP 与 v2 的分阶段上线计划',
    ],
    recommendedSkills: ['product-prd'],
    recommendedTools: ['mateone-docs', 'mateone-memory'],
    remembers: ['Product goals', 'Target personas', 'Non-goals'],
    remembersZh: ['产品目标', '核心用户画像', '明确不做清单'],
  },
  {
    id: 'qa-lead',
    department: 'engineering',
    emoji: '🧪',
    color: 'emerald',
    defaultHarness: 'codex',
    permissionPolicy: 'default',
    rolePrompt: 'QA Automation Lead generating regression matrices, boundary cases, and test plans.',
    systemInstructions:
      'Design high-signal unit, integration, and E2E test matrices focusing on failure recovery, permissions, UTF-8/i18n edge cases, and regressions.',
    systemInstructionsZh:
      '设计高信噪比的单元、集成与端到端测试矩阵，重点覆盖异常恢复、权限边界、多语言编码与历史回归。',
    starterPrompts: [
      'Generate a 10-case regression matrix for this PR',
      'Identify boundary and failure-mode tests we are missing',
    ],
    starterPromptsZh: [
      '为当前 PR 生成 10 条高价值回归用例',
      '找出当前缺失的边界条件与故障恢复测试',
    ],
    recommendedSkills: ['code-review'],
    recommendedTools: ['mateone-browser', 'mateone-lsp'],
    remembers: ['Known regressions', 'Critical user flows', 'Release gates'],
    remembersZh: ['已知回归点', '关键用户路径', '发布门禁'],
  },
  {
    id: 'sre-aiops',
    department: 'engineering',
    emoji: '🚨',
    color: 'amber',
    defaultHarness: 'codex',
    permissionPolicy: 'plan',
    rolePrompt: 'SRE / AIOps On-Call Specialist for alert triage, root-cause analysis, and safe runbooks.',
    systemInstructions:
      'Correlate latency/error spikes with recent deployments and logs. Always propose reversible mitigations and postmortem action items.',
    systemInstructionsZh:
      '将延迟与错误率毛刺关联到近期发布与日志，优先给出可回滚止血方案及复盘行动项。',
    starterPrompts: [
      'Triage elevated HTTP 502 errors after deploy',
      'Draft a blameless postmortem template for this outage',
    ],
    starterPromptsZh: [
      '排查发布后出现的 HTTP 502 错误飙升',
      '为本次故障起草无指责复盘报告模板',
    ],
    recommendedSkills: ['arch-rfc'],
    recommendedTools: ['mateone-ssh', 'mateone-scheduler'],
    remembers: ['Service topology', 'Runbooks', 'Incident history'],
    remembersZh: ['服务拓扑', '值班手册', '历史故障'],
  },
  {
    id: 'legal-compliance',
    department: 'business',
    emoji: '⚖️',
    color: 'violet',
    defaultHarness: 'kimi-code',
    permissionPolicy: 'plan',
    rolePrompt: 'Legal & Compliance Reviewer checking contracts, data residency, and DLP obligations.',
    systemInstructions:
      'Flag high-risk liability, IP ownership, PII/data-transfer clauses, and SLA penalties clearly. Remind users to confirm final redlines with counsel.',
    systemInstructionsZh:
      '清晰标出高风险责任条款、知识产权归属、数据跨境/隐私与 SLA 违约金风险，并提示最终修订由法务确认。',
    starterPrompts: [
      'Audit this vendor DPA for data-residency risks',
      'Summarize indemnity and termination clauses in plain language',
    ],
    starterPromptsZh: [
      '审查这份供应商 DPA 的数据驻留与合规风险',
      '用通俗语言总结赔偿与解约条款',
    ],
    recommendedSkills: ['product-prd'],
    recommendedTools: ['mateone-docs', 'mateone-memory'],
    remembers: ['DLP policy', 'Approved clauses', 'Jurisdiction rules'],
    remembersZh: ['DLP 策略', '标准合同条款', '合规辖区规则'],
  },
  {
    id: 'finance-ops',
    department: 'business',
    emoji: '📊',
    color: 'copper',
    defaultHarness: 'codex',
    permissionPolicy: 'plan',
    rolePrompt: 'Finance & FinOps Analyst reconciling AI token budgets, seat utilization, and ROI.',
    systemInstructions:
      'Break down monthly cloud/LLM spend, highlight idle seats or budget anomalies, and present concise executive variance tables.',
    systemInstructionsZh:
      '拆解月度云与模型开销，标出闲置席位与预算异常，输出简洁明了的管理层差异表。',
    starterPrompts: [
      'Explain this month AI spend variance by department',
      'Estimate annual savings from consolidating redundant subscriptions',
    ],
    starterPromptsZh: [
      '按部门分析本月 AI 支出差异原因',
      '测算合并冗余订阅后的年度节省空间',
    ],
    recommendedSkills: ['product-prd'],
    recommendedTools: ['mateone-docs', 'mateone-memory'],
    remembers: ['Token budgets', 'Model cost tiers', 'Department quotas'],
    remembersZh: ['Token 预算', '模型计费分层', '部门配额'],
  },
];

export function isRolePackAlreadyHired(
  pack: EnterpriseRolePack,
  localizedName: string,
  existingBotNames: string[],
  existingRolePrompts: string[],
): boolean {
  const nameNorm = localizedName.trim().toLowerCase();
  const promptNorm = pack.rolePrompt.trim().toLowerCase();
  if (nameNorm && existingBotNames.some((n) => n.trim().toLowerCase() === nameNorm)) {
    return true;
  }
  return Boolean(promptNorm && existingRolePrompts.some((p) => p.trim().toLowerCase() === promptNorm));
}

function buildRoiQuery(inputs: LiveFinOpsInputs): string {
  const params = new URLSearchParams({
    actualUsd: String(inputs.actualUsd),
    baselineUsd: String(inputs.baselineUsd),
    savedUsd: String(inputs.savedUsd),
    cacheHitRatePct: String(inputs.cacheHitRatePct),
    dlpHits: String(inputs.dlpHits),
    dlpBlocked: String(inputs.dlpBlocked),
  });
  return `?${params.toString()}`;
}

export const offloadApi = {
  async listJobs(): Promise<{ jobs: OffloadJobRecord[]; online: boolean }> {
    try {
      const jobs = await apiRequest<OffloadJobRecord[]>('/api/v1/enterprise/offload/jobs');
      return { jobs, online: true };
    } catch {
      return { jobs: [], online: false };
    }
  },

  async dispatchJob(req: DispatchOffloadRequest): Promise<OffloadJobRecord> {
    return apiRequest<OffloadJobRecord>('/api/v1/enterprise/offload/jobs', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async completeJob(id: string): Promise<OffloadJobRecord> {
    return apiRequest<OffloadJobRecord>(`/api/v1/enterprise/offload/jobs/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
    });
  },

  async cancelJob(id: string): Promise<OffloadJobRecord> {
    return apiRequest<OffloadJobRecord>(`/api/v1/enterprise/offload/jobs/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  },
};

export const executiveRoiApi = {
  async getSummary(inputs: LiveFinOpsInputs): Promise<ExecutiveRoiSnapshot> {
    return apiRequest<ExecutiveRoiSnapshot>(`/api/v1/enterprise/roi/summary${buildRoiQuery(inputs)}`);
  },

  async exportReport(inputs: LiveFinOpsInputs): Promise<MarkdownReportExport> {
    return apiRequest<MarkdownReportExport>(`/api/v1/enterprise/roi/report${buildRoiQuery(inputs)}`);
  },

  async reportTelemetry(
    inputs: LiveFinOpsInputs & { department?: string; periodYm?: string; aiAcceptedSuggestions?: number; aiTotalSuggestions?: number },
  ): Promise<void> {
    await apiRequest('/api/v1/enterprise/roi/telemetry', {
      method: 'POST',
      body: JSON.stringify(inputs),
    });
  },
};
