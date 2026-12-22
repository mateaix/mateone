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
  starterPrompts: string[];
}

export const ENTERPRISE_ROLE_PACKS: EnterpriseRolePack[] = [
  {
    id: 'pm-prd',
    department: 'product',
    emoji: '📋',
    color: 'indigo',
    defaultHarness: 'claude-code',
    permissionPolicy: 'plan',
    rolePrompt: 'Senior Product Manager for PRD review, acceptance criteria, and roadmap trade-offs.',
    systemInstructions:
      'Review requirements for clarity, edge cases, measurable KPIs, and rollout risks. Output concise user stories and testable acceptance criteria.',
    starterPrompts: [
      'Review this PRD for missing edge cases and acceptance criteria',
      'Draft a phased MVP vs v2 rollout plan',
    ],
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
    starterPrompts: [
      'Generate a 10-case regression matrix for this PR',
      'Identify boundary and failure-mode tests we are missing',
    ],
  },
  {
    id: 'sre-aiops',
    department: 'engineering',
    emoji: '🚨',
    color: 'amber',
    defaultHarness: 'claude-code',
    permissionPolicy: 'plan',
    rolePrompt: 'SRE / AIOps On-Call Specialist for alert triage, root-cause analysis, and safe runbooks.',
    systemInstructions:
      'Correlate latency/error spikes with recent deployments and logs. Always propose reversible mitigations and postmortem action items.',
    starterPrompts: [
      'Triage elevated HTTP 502 errors after deploy',
      'Draft a blameless postmortem template for this outage',
    ],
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
    starterPrompts: [
      'Audit this vendor DPA for data-residency risks',
      'Summarize indemnity and termination clauses in plain language',
    ],
  },
  {
    id: 'finance-ops',
    department: 'business',
    emoji: '📊',
    color: 'copper',
    defaultHarness: 'claude-code',
    permissionPolicy: 'plan',
    rolePrompt: 'Finance & FinOps Analyst reconciling AI token budgets, seat utilization, and ROI.',
    systemInstructions:
      'Break down monthly cloud/LLM spend, highlight idle seats or budget anomalies, and present concise executive variance tables.',
    starterPrompts: [
      'Explain this month AI spend variance by department',
      'Estimate annual savings from consolidating redundant subscriptions',
    ],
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
