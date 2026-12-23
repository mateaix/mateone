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
    lead: 'claude-code',
  },
  {
    id: 'fullstack',
    lead: 'claude-code',
  },
];

export function defaultPermissionForRole(role: string): 'default' | 'plan' | 'acceptEdits' {
  const lower = role.toLowerCase();
  if (lower.includes('review') || lower.includes('arch') || lower.includes('research')) {
    return 'plan';
  }
  return 'default';
}

export interface OrcaLaunchParams {
  teamId: string | null;
  newTitle: string | null;
  sessionId: string | null;
}

export function parseOrcaLaunchParams(search: string): OrcaLaunchParams {
  const params = new URLSearchParams(search);
  const rawTeam = params.get('team')?.trim() || null;
  const rawTitle = params.get('newTitle')?.trim() || null;
  const rawSession = params.get('session')?.trim() || null;
  const safeSession =
    rawSession && rawSession !== 'draft-session' && rawSession !== 'sess_orca_ui'
      ? rawSession
      : null;
  return { teamId: rawTeam, newTitle: rawTitle, sessionId: safeSession };
}
