import { getConnectionConfig } from './connection';

export type CompanionMemoryCategory = 'about_user' | 'preferences' | 'projects' | 'references';

export interface CompanionMemoryItem {
  id: string;
  botId: string;
  category: CompanionMemoryCategory;
  content: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CompanionFolderSyncResult {
  folderPath: string;
  files: string[];
  syncedAtMs: number;
}

export interface ThreadMessage {
  id: string;
  role: string;
  senderName?: string | null;
  contentText: string;
  createdAtMs: number;
}

export interface SessionThread {
  id: string;
  sessionId: string;
  rootMessageId: string;
  title: string;
  messages: ThreadMessage[];
  promotedSessionId?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CompanionTodo {
  id: string;
  botId: string;
  title: string;
  dueAt?: string | null;
  status: 'open' | 'done' | string;
  source: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CompanionOutput {
  id: string;
  botId: string;
  title: string;
  pathOrUrl: string;
  kind: string;
  sessionId?: string | null;
  createdAtMs: number;
}

export interface CompanionGlanceState {
  botId: string;
  hostDeviceLabel: string;
  dailyTodoCheckEnabled: boolean;
  lastTodoScanAtMs?: number | null;
  todos: CompanionTodo[];
  outputs: CompanionOutput[];
}

export interface CollabSettings {
  softLimit: number;
  hardLimit: number;
  idleReleaseMinutes: number;
  defaultPermissionMode: string;
  allowRemoteHosts: boolean;
}

export interface CollabHostTarget {
  id: string;
  label: string;
  kind: 'local' | 'remote_device' | 'ssh' | string;
  address: string;
  workspaceRoot: string;
  online: boolean;
  worktreeLedgerCount: number;
  createdAtMs: number;
}

export interface WorkerChatMessage {
  id: string;
  workerId: string;
  sender: string;
  content: string;
  createdAtMs: number;
}

export interface SubagentTranscriptEntry {
  id: string;
  sessionId: string;
  workerId: string;
  workerName: string;
  title: string;
  content: string;
  toolSummary?: string | null;
  fenceEpoch: number;
  fenced: boolean;
  createdAtMs: number;
}

export interface SessionCollabState {
  sessionId: string;
  teamId?: string | null;
  rewindFenceEpoch: number;
  rewoundBeforeSeq?: number | null;
  workerMessages: WorkerChatMessage[];
  workerLastActiveMs: Record<string, number>;
  subagentTranscripts: SubagentTranscriptEntry[];
}

export interface BotGroupGovernance {
  groupId: string;
  unmentionedPolicy: 'anyone' | 'mentions_only' | string;
  maxPassesPerRound: number;
  maxMessagesPerRound: number;
  currentRoundPasses: number;
  currentRoundMessages: number;
  pausedForContinue: boolean;
  projectDir?: string | null;
  autoWorktreePerStep: boolean;
  stepHandoffs: boolean;
  inviteCode: string;
  externalMemberAccess: 'owner_only' | 'group_chat_only' | 'owner_authorized_tools' | string;
  scheduledDeliveryAutomationId?: string | null;
  updatedAtMs: number;
}

export interface CompanionImBinding {
  id: string;
  botId: string;
  platform: string;
  botName: string;
  ownerId: string;
  ownerOnlyDm: boolean;
  groupReplyPolicy: 'mentions_only' | 'always' | string;
  credentialMasked: string;
  enabled: boolean;
  contextEpoch: number;
  updatedAtMs: number;
}

export interface InputHandoffRequest {
  id: string;
  sessionId?: string | null;
  botId?: string | null;
  kind: 'password' | 'otp_2fa' | 'api_token' | 'qr_scan' | string;
  targetLabel: string;
  prompt: string;
  status: 'pending' | 'submitted' | 'cancelled' | string;
  maskedReceipt?: string | null;
  taintHash?: string | null;
  secretTainted: boolean;
  createdAtMs: number;
  resolvedAtMs?: number | null;
}

function runtimeBase(): string {
  return (getConnectionConfig().localRuntimeUrl || 'http://127.0.0.1:8082').replace(/\/+$/, '');
}

async function reqJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${runtimeBase()}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export const collabHubApi = {
  listCompanionMemories(botId: string, category?: string, q?: string): Promise<CompanionMemoryItem[]> {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q) params.set('q', q);
    const qs = params.toString();
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/memories${qs ? `?${qs}` : ''}`);
  },
  upsertCompanionMemory(botId: string, payload: { id?: string; category: string; content: string }): Promise<CompanionMemoryItem> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/memories`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteCompanionMemory(botId: string, id: string): Promise<{ deleted: boolean }> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  syncCompanionFolder(botId: string, payload: { botName: string; rolePrompt?: string | null; systemInstructions?: string | null }): Promise<CompanionFolderSyncResult> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/folder/sync`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getGlance(botId: string): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/glance`);
  },
  updateGlance(botId: string, payload: { hostDeviceLabel?: string; dailyTodoCheckEnabled?: boolean }): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/glance`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  addTodo(botId: string, payload: { title: string; dueAt?: string; source?: string }): Promise<CompanionTodo> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/todos`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  toggleTodo(botId: string, todoId: string, done?: boolean): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/todos/${encodeURIComponent(todoId)}`, {
      method: 'POST',
      body: JSON.stringify({ done }),
    });
  },
  deleteTodo(botId: string, todoId: string): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/todos/${encodeURIComponent(todoId)}`, { method: 'DELETE' });
  },
  scanTodos(botId: string, hints?: string[]): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/todos/scan`, {
      method: 'POST',
      body: JSON.stringify({ hints }),
    });
  },
  addOutput(botId: string, payload: { title: string; pathOrUrl: string; kind?: string; sessionId?: string }): Promise<CompanionGlanceState> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/outputs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listCompanionIm(botId: string): Promise<CompanionImBinding[]> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/im-bindings`);
  },
  upsertCompanionIm(botId: string, payload: {
    platform: string;
    botName: string;
    ownerId: string;
    ownerOnlyDm: boolean;
    groupReplyPolicy: string;
    credential?: string;
  }): Promise<CompanionImBinding> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/im-bindings`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  resetCompanionIm(botId: string, bindingId: string): Promise<CompanionImBinding> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/im-bindings/${encodeURIComponent(bindingId)}/reset`, { method: 'POST' });
  },
  deleteCompanionIm(botId: string, bindingId: string): Promise<{ deleted: boolean }> {
    return reqJson(`/v1/companions/${encodeURIComponent(botId)}/im-bindings/${encodeURIComponent(bindingId)}`, { method: 'DELETE' });
  },

  listThreads(sessionId: string): Promise<SessionThread[]> {
    return reqJson(`/v1/sessions/${encodeURIComponent(sessionId)}/threads`);
  },
  createThread(sessionId: string, payload: { rootMessageId: string; title?: string; seedText?: string }): Promise<SessionThread> {
    return reqJson(`/v1/sessions/${encodeURIComponent(sessionId)}/threads`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  appendThreadMessage(sessionId: string, threadId: string, payload: { role?: string; senderName?: string; contentText: string }): Promise<SessionThread> {
    return reqJson(`/v1/sessions/${encodeURIComponent(sessionId)}/threads/${encodeURIComponent(threadId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  promoteThread(sessionId: string, threadId: string): Promise<{ sessionId: string; threadId: string }> {
    return reqJson(`/v1/sessions/${encodeURIComponent(sessionId)}/threads/${encodeURIComponent(threadId)}/promote`, { method: 'POST' });
  },

  getCollabSettings(): Promise<CollabSettings> {
    return reqJson('/v1/collab/settings');
  },
  updateCollabSettings(next: CollabSettings): Promise<CollabSettings> {
    return reqJson('/v1/collab/settings', { method: 'PUT', body: JSON.stringify(next) });
  },
  listHosts(): Promise<CollabHostTarget[]> {
    return reqJson('/v1/collab/hosts');
  },
  addHost(payload: { label: string; kind: string; address: string; workspaceRoot?: string }): Promise<CollabHostTarget> {
    return reqJson('/v1/collab/hosts', { method: 'POST', body: JSON.stringify(payload) });
  },
  deleteHost(hostId: string): Promise<{ deleted: boolean }> {
    return reqJson(`/v1/collab/hosts/${encodeURIComponent(hostId)}`, { method: 'DELETE' });
  },
  getSessionCollab(sessionId: string): Promise<SessionCollabState> {
    return reqJson(`/v1/collab/sessions/${encodeURIComponent(sessionId)}`);
  },
  setSessionTeam(sessionId: string, teamId: string | null): Promise<SessionCollabState> {
    return reqJson(`/v1/collab/sessions/${encodeURIComponent(sessionId)}/team`, {
      method: 'PUT',
      body: JSON.stringify({ teamId }),
    });
  },
  appendWorkerChat(sessionId: string, payload: { workerId: string; sender: string; content: string }): Promise<SessionCollabState> {
    return reqJson(`/v1/collab/sessions/${encodeURIComponent(sessionId)}/worker-chat`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  recordTranscript(sessionId: string, payload: {
    workerId: string;
    workerName: string;
    title: string;
    content: string;
    toolSummary?: string;
    observedEpoch?: number;
  }): Promise<SessionCollabState> {
    return reqJson(`/v1/collab/sessions/${encodeURIComponent(sessionId)}/transcripts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  tripRewindFence(sessionId: string, beforeSeq?: number): Promise<SessionCollabState> {
    return reqJson(`/v1/collab/sessions/${encodeURIComponent(sessionId)}/rewind-fence`, {
      method: 'POST',
      body: JSON.stringify({ beforeSeq }),
    });
  },

  getGroupGovernance(groupId: string): Promise<BotGroupGovernance> {
    return reqJson(`/v1/bot-groups/${encodeURIComponent(groupId)}/governance`);
  },
  updateGroupGovernance(groupId: string, gov: BotGroupGovernance): Promise<BotGroupGovernance> {
    return reqJson(`/v1/bot-groups/${encodeURIComponent(groupId)}/governance`, {
      method: 'PUT',
      body: JSON.stringify(gov),
    });
  },
  recordGroupTurn(groupId: string, isNewPass = true): Promise<BotGroupGovernance> {
    return reqJson(`/v1/bot-groups/${encodeURIComponent(groupId)}/governance/turn`, {
      method: 'POST',
      body: JSON.stringify({ isNewPass }),
    });
  },
  continueGroupRound(groupId: string): Promise<BotGroupGovernance> {
    return reqJson(`/v1/bot-groups/${encodeURIComponent(groupId)}/governance/continue`, { method: 'POST' });
  },

  listInputHandoffs(): Promise<InputHandoffRequest[]> {
    return reqJson('/v1/input-handoff');
  },
  createInputHandoff(payload: { sessionId?: string; botId?: string; kind: string; targetLabel: string; prompt: string }): Promise<InputHandoffRequest> {
    return reqJson('/v1/input-handoff', { method: 'POST', body: JSON.stringify(payload) });
  },
  submitInputHandoff(id: string, secret: string): Promise<InputHandoffRequest> {
    return reqJson(`/v1/input-handoff/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    });
  },
  cancelInputHandoff(id: string): Promise<InputHandoffRequest> {
    return reqJson(`/v1/input-handoff/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },
};
