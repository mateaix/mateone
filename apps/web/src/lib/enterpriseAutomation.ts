import { apiRequest } from './api';

export interface PipelineTemplate {
  id: string;
  name: string;
  triggerType: string;
  riskLevel: 'low' | 'medium' | 'high' | string;
  requiresApproval: boolean;
  defaultChannel: string;
  webhookPath: string;
  description: string;
  promptTemplate: string;
}

export interface PipelineRunRecord {
  id: string;
  pipelineId: string;
  pipelineName: string;
  eventSource: string;
  summary: string;
  status: 'awaiting_approval' | 'approved_executed' | 'rejected_cancelled' | 'completed' | string;
  riskLevel: string;
  approvalId: string | null;
  outputPreview: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ImApprovalCard {
  id: string;
  title: string;
  summary: string;
  channel: string;
  riskLevel: string;
  requestedBy: string;
  pipelineRunId: string | null;
  commandPreview: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  decidedBy: string | null;
  decisionNote: string | null;
  createdAtMs: number;
  decidedAtMs: number | null;
}

export const OFFLINE_PIPELINE_TEMPLATES: PipelineTemplate[] = [
  {
    id: 'pr-auto-review',
    name: 'PR Auto-Review & Patch Draft',
    triggerType: 'github_pr',
    riskLevel: 'high',
    requiresApproval: true,
    defaultChannel: 'feishu',
    webhookPath: '/api/v1/webhooks/pipeline/pr-auto-review',
    description: 'Inspects incoming PR diff in an isolated worktree and requests IM approval.',
    promptTemplate: 'Review PR diff against repository architecture guards and draft minimal test-backed patch.',
  },
  {
    id: 'incident-auto-triage',
    name: 'Incident Root-Cause Triage & Hotfix PR',
    triggerType: 'sentry_alert',
    riskLevel: 'high',
    requiresApproval: true,
    defaultChannel: 'wecom',
    webhookPath: '/api/v1/webhooks/pipeline/incident-auto-triage',
    description: 'Correlates alert stack trace with recent commits and awaits IM approval.',
    promptTemplate: 'Triage alert root cause, add failing regression test, and prepare draft hotfix PR.',
  },
  {
    id: 'nightly-cost-quality-digest',
    name: 'Daily FinOps & Quality Briefing',
    triggerType: 'cron_digest',
    riskLevel: 'low',
    requiresApproval: false,
    defaultChannel: 'slack',
    webhookPath: '/api/v1/webhooks/pipeline/nightly-cost-quality-digest',
    description: 'Publishes a read-only summary of token savings, DLP hits, and PR blockers.',
    promptTemplate: 'Summarize daily FinOps savings, cache hit rate, DLP hits, and open PR blockers.',
  },
];

export const enterpriseAutomationApi = {
  async listPipelines(): Promise<{ pipelines: PipelineTemplate[]; online: boolean }> {
    try {
      const pipelines = await apiRequest<PipelineTemplate[]>('/api/v1/enterprise/pipelines');
      return { pipelines, online: true };
    } catch {
      return { pipelines: OFFLINE_PIPELINE_TEMPLATES, online: false };
    }
  },

  async listRuns(): Promise<PipelineRunRecord[]> {
    try {
      return await apiRequest<PipelineRunRecord[]>('/api/v1/enterprise/pipelines/runs');
    } catch {
      return [];
    }
  },

  async listApprovals(status: 'all' | 'pending' | 'resolved' = 'all'): Promise<ImApprovalCard[]> {
    try {
      const qs = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
      return await apiRequest<ImApprovalCard[]>(`/api/v1/enterprise/approvals${qs}`);
    } catch {
      return [];
    }
  },

  async triggerPipeline(
    pipelineId: string,
    payload: { eventSource?: string; summary?: string; requestedBy?: string; channel?: string } = {},
  ): Promise<PipelineRunRecord> {
    return apiRequest<PipelineRunRecord>(`/api/v1/enterprise/pipelines/${encodeURIComponent(pipelineId)}/trigger`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async decideApproval(
    approvalId: string,
    decision: 'approve' | 'reject',
    note = '',
  ): Promise<ImApprovalCard> {
    return apiRequest<ImApprovalCard>(`/api/v1/enterprise/approvals/${encodeURIComponent(approvalId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        decidedBy: 'workbench-reviewer',
        note,
      }),
    });
  },
};
