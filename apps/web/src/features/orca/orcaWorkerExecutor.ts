import { getConnectionConfig } from '../../lib/connection';
import {
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { DEFAULT_CWD, type DiscoveredLocalModel } from '../workspace/workspaceTypes';
import type { OrcaWorkerView } from './orcaTypes';

const CLI_PREFERENCE_ORDER = [
  'codex',
  'claude-code',
  'kimi-code',
  'deepseek-harness',
  'gemini-cli',
  'opencode',
  'qwen-code',
  'qoder',
  'codebuddy',
  'workbuddy',
  'taiyi',
];

export interface OrcaWorkerRunInput {
  teamTitle: string;
  workerName: string;
  workerRole: string;
  harnessKind: string;
  modelId: string | null;
  worktreePath: string | null;
  permissionMode?: 'default' | 'plan' | 'acceptEdits' | string;
  systemPrompt?: string;
}

export interface OrcaWorkerRunResult {
  text: string;
  engine: string;
  inputTokens: number;
  outputTokens: number;
}

function pickReadyEngine(
  preferredHarness: string,
  cliHarnesses: LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref>,
  localModels: DiscoveredLocalModel[],
): { cli?: LocalCliHarnessInfo; localModel?: DiscoveredLocalModel } {
  const isEnabled = (h: LocalCliHarnessInfo) =>
    h.available && cliPrefsMap[h.kind]?.enabled !== false;
  const isReady = (h: LocalCliHarnessInfo) =>
    isEnabled(h) && (h.loggedIn || cliPrefsMap[h.kind]?.credentialMode === 'bridge');

  const preferred = cliHarnesses.find((h) => h.kind === preferredHarness);
  const chosenCli =
    (preferred && isReady(preferred) ? preferred : null) ??
    (preferred && isEnabled(preferred) ? preferred : null) ??
    CLI_PREFERENCE_ORDER.map((k) => cliHarnesses.find((h) => h.kind === k && isReady(h))).find(
      Boolean,
    ) ??
    cliHarnesses.find((h) => isReady(h));

  if (chosenCli) return { cli: chosenCli };
  return { localModel: localModels[0] };
}

export async function runSingleEnginePrompt(params: {
  preferredHarness: string;
  preferredModel?: string | null;
  cwd: string;
  permissionMode?: 'default' | 'plan' | 'acceptEdits';
  systemPrompt: string;
  userPrompt: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  isZh: boolean;
  signal: AbortSignal;
  onDelta?: (delta: string) => void;
  onToolActivity?: () => void;
}): Promise<OrcaWorkerRunResult> {
  const {
    preferredHarness,
    preferredModel,
    cwd,
    permissionMode = 'default',
    systemPrompt,
    userPrompt,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    isZh,
    signal,
    onDelta,
    onToolActivity,
  } = params;

  const picked = pickReadyEngine(preferredHarness, cliHarnesses, cliPrefsMap, localModels);
  if (picked.cli) {
    const pref = cliPrefsMap[picked.cli.kind];
    const credMode = pref?.credentialMode === 'bridge' ? 'bridge' : 'native';
    let collected = '';
    const combinedPrompt = systemPrompt.trim() ? `${systemPrompt.trim()}\n\n${userPrompt}` : userPrompt;
    const summary = await streamLocalCliTurn(
      {
        harnessKind: picked.cli.kind,
        cwd,
        prompt: combinedPrompt,
        interactivePermissions: false,
        model: preferredModel || pref?.defaultModel || undefined,
        binaryPath: pref?.customBinaryPath?.trim() || undefined,
        permissionMode,
        credentialMode: credMode,
        baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
        signal,
      },
      {
        onDelta: (d) => {
          collected += d;
          onDelta?.(d);
        },
        onToolCall: () => onToolActivity?.(),
      },
    );
    const finalOut = (collected || summary.finalText).trim();
    if (!finalOut) {
      throw new Error(`${picked.cli.kind} finished without text output.`);
    }
    return {
      text: finalOut,
      engine: `local-cli/${picked.cli.kind}`,
      inputTokens: summary.inputTokens,
      outputTokens: summary.outputTokens,
    };
  }

  if (picked.localModel) {
    const res = await streamLocalModelChat({
      baseUrl: picked.localModel.baseUrl,
      model: preferredModel || picked.localModel.id,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      signal,
      onDelta,
    });
    return {
      text: res.content.trim(),
      engine: res.engine,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  }

  throw new Error(
    isZh
      ? `未检测到可用的本地 CLI（${preferredHarness}）或本地模型。`
      : `No ready local CLI (${preferredHarness}) or local model found.`,
  );
}

export async function runOrcaWorkerTask(params: {
  worker: OrcaWorkerRunInput;
  prompt: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  isZh: boolean;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onToolActivity?: () => void;
}): Promise<OrcaWorkerRunResult> {
  const { worker, prompt, cliHarnesses, cliPrefsMap, localModels, isZh, signal, onDelta, onToolActivity } =
    params;

  const targetCwd = worker.worktreePath?.trim() || DEFAULT_CWD;
  const perm =
    worker.permissionMode === 'plan' || worker.permissionMode === 'acceptEdits'
      ? worker.permissionMode
      : 'default';

  const systemPrompt = isZh
    ? `[Orca 多智能体协同任务]\n团队：${worker.teamTitle}\n你的代号：${worker.workerName}（角色：${worker.workerRole} · 权限：${perm}）\n工作目录：${targetCwd}${worker.systemPrompt?.trim() ? `\n补充角色设定：${worker.systemPrompt.trim()}` : ''}\n请基于真实代码与上下文完成任务，并以清晰简洁的工程汇报格式输出结果。`
    : `[Orca Multi-Agent Task]\nTeam: ${worker.teamTitle}\nWorker: ${worker.workerName} (Role: ${worker.workerRole} · Mode: ${perm})\nWorking directory: ${targetCwd}${worker.systemPrompt?.trim() ? `\nPersona: ${worker.systemPrompt.trim()}` : ''}\nReturn a crisp, concrete engineering status report.`;

  return runSingleEnginePrompt({
    preferredHarness: worker.harnessKind,
    preferredModel: worker.modelId,
    cwd: targetCwd,
    permissionMode: perm,
    systemPrompt,
    userPrompt: prompt,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    isZh,
    signal,
    onDelta,
    onToolActivity,
  });
}

export async function runOrcaLeadPlan(params: {
  teamTitle: string;
  leadHarness: string;
  mission: string;
  workers: OrcaWorkerView[];
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  isZh: boolean;
  signal: AbortSignal;
}): Promise<{ assignments: Record<string, string>; planSummary: string }> {
  const {
    teamTitle,
    leadHarness,
    mission,
    workers,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    isZh,
    signal,
  } = params;

  const fallbackAssignments: Record<string, string> = {};
  for (const w of workers) {
    fallbackAssignments[w.id] = isZh
      ? `请以「${w.role}」视角完成以下总任务中属于你的部分：${mission}`
      : `Execute the ${w.role} portion of this mission: ${mission}`;
  }

  if (workers.length <= 1) {
    return {
      assignments: fallbackAssignments,
      planSummary: isZh ? `单兵直派：${mission}` : `Direct dispatch: ${mission}`,
    };
  }

  const workerSpecs = workers
    .map((w) => `- id: "${w.id}", name: "${w.name}", role: "${w.role}", harness: "${w.harnessKind}"`)
    .join('\n');

  const systemPrompt = isZh
    ? '你是 Orca 团队主控协调官（Lead Coordinator）。请将总目标拆解为互不重叠、职责明确的子任务 JSON，仅返回 JSON 对象：{"planSummary":"一句话总策略","tasks":{"workerId":"具体可执行子任务"}}。'
    : 'You are the Orca Team Lead Coordinator. Split the mission into crisp, non-overlapping subtasks per worker. Return ONLY JSON: {"planSummary":"short overview","tasks":{"workerId":"actionable subtask"}}.';

  const userPrompt = `Team: ${teamTitle}\nMission: ${mission}\nWorkers:\n${workerSpecs}`;

  try {
    const res = await runSingleEnginePrompt({
      preferredHarness: leadHarness,
      cwd: DEFAULT_CWD,
      permissionMode: 'plan',
      systemPrompt,
      userPrompt,
      cliHarnesses,
      cliPrefsMap,
      localModels,
      isZh,
      signal,
    });
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        planSummary?: string;
        tasks?: Record<string, string>;
      };
      if (parsed.tasks && typeof parsed.tasks === 'object') {
        const merged = { ...fallbackAssignments };
        for (const w of workers) {
          const t = parsed.tasks[w.id] ?? parsed.tasks[w.name];
          if (typeof t === 'string' && t.trim()) merged[w.id] = t.trim();
        }
        return {
          assignments: merged,
          planSummary: parsed.planSummary?.trim() || res.text.slice(0, 240),
        };
      }
    }
  } catch {
    // Graceful role-based decomposition fallback if lead CLI is unavailable or non-JSON
  }

  return {
    assignments: fallbackAssignments,
    planSummary: isZh
      ? `按角色自动拆解为 ${workers.length} 项并行子任务`
      : `Decomposed mission into ${workers.length} parallel role subtasks`,
  };
}

export async function runOrcaLeadSynthesis(params: {
  teamTitle: string;
  leadHarness: string;
  mission: string;
  workers: Array<{ name: string; role: string; harnessKind: string; reportText: string }>;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  isZh: boolean;
  signal: AbortSignal;
}): Promise<string> {
  const {
    teamTitle,
    leadHarness,
    mission,
    workers,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    isZh,
    signal,
  } = params;

  const compiled = workers
    .map((w) => `### ${w.name} (${w.role} · ${w.harnessKind})\n${w.reportText.slice(0, 1800)}`)
    .join('\n\n');

  const systemPrompt = isZh
    ? '你是 Orca 团队主控协调官（Lead Coordinator）。请汇总各 Worker 的实际汇报，去除重复与冲突，输出精炼可交付的 Markdown 总结（包含：1. 总体结论 2. 各成员核心产出 3. 风险与下一步）。'
    : 'You are the Orca Lead Coordinator. Synthesize all worker reports into one crisp, actionable Markdown delivery summary (Conclusion, Key Outputs, Risks & Next Steps).';

  const userPrompt = `Team: ${teamTitle}\nMission: ${mission || 'Team Summary'}\n\nWorker Reports:\n${compiled}`;

  try {
    const res = await runSingleEnginePrompt({
      preferredHarness: leadHarness,
      cwd: DEFAULT_CWD,
      permissionMode: 'plan',
      systemPrompt,
      userPrompt,
      cliHarnesses,
      cliPrefsMap,
      localModels,
      isZh,
      signal,
    });
    return res.text;
  } catch {
    return isZh
      ? `### 团队汇总（${teamTitle}）\n\n${compiled}`
      : `### Team Synthesis (${teamTitle})\n\n${compiled}`;
  }
}
