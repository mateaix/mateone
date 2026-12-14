export interface OrcaTeam {
  id: string;
  sessionId: string;
  accountId: string;
  title: string;
  leadHarness: string;
  status: string;
  lastSynthesis?: string | null;
  lastSynthesisAtMs?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface OrcaWorkerView {
  id: string;
  teamId: string;
  name: string;
  role: string;
  harnessKind: string;
  modelId: string | null;
  worktreePath: string | null;
  worktreeBranch?: string | null;
  hostDeviceId: string | null;
  permissionMode?: 'default' | 'plan' | 'acceptEdits' | string;
  companionId?: string | null;
  status: string;
  assignedTask?: string | null;
  attentionAckAt: number | null;
  lastReportText: string | null;
  needsAttention: boolean;
  createdAt: number;
  updatedAt: number;
}

export type OrcaMessageKind =
  | 'plan'
  | 'dispatch'
  | 'report'
  | 'question'
  | 'gate'
  | 'synthesis'
  | 'system';

export interface OrcaMessage {
  id: string;
  teamId: string;
  workerId?: string | null;
  senderName: string;
  kind: OrcaMessageKind;
  content: string;
  gateStatus?: 'pending' | 'approved' | 'rejected' | null;
  createdAtMs: number;
}

export interface OrcaTeamDetailView {
  team: OrcaTeam;
  workers: OrcaWorkerView[];
  messages?: OrcaMessage[];
  lastSynthesis?: string | null;
  lastSynthesisAtMs?: number | null;
}

export interface OrcaSavedTeam {
  id: string;
  accountId: string;
  name: string;
  topologyJson: string;
  createdAt: number;
}

export const HARNESS_OPTIONS = [
  'claude-code',
  'codex',
  'kimi-code',
  'deepseek-harness',
  'qoder',
  'qwen-code',
  'codebuddy',
  'workbuddy',
  'taiyi',
  'gemini-cli',
  'cursor-agent',
  'opencode',
  'pi',
  'agentscope',
  'mateone',
];

export const ORCA_STARTERS = [
  {
    id: 'pr-squad',
    titleZh: 'PR 审查与修复小队',
    titleEn: 'PR Audit & Fix Squad',
    lead: 'claude-code',
    descZh: '主控自动拆解任务：实现者专注补丁开发，架构/审查员以 Plan 只读审计并汇总交付。',
    descEn: 'Lead decomposes review & patch subtasks across read-only auditors and implementers.',
  },
  {
    id: 'fullstack',
    titleZh: 'Rust + Java 全栈开发组',
    titleEn: 'Full-Stack Feature Team',
    lead: 'claude-code',
    descZh: '先为成员分配独立工作树，再并行修改各模块。检查差异后合入原仓库当前分支。',
    descEn: 'Assign separate worktrees, review each change and merge into the active branch.',
  },
];

export function defaultPermissionForRole(role: string): 'default' | 'plan' | 'acceptEdits' {
  const lower = role.toLowerCase();
  if (lower.includes('review') || lower.includes('arch') || lower.includes('research')) {
    return 'plan';
  }
  return 'default';
}
