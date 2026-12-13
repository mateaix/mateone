import { getConnectionConfig } from '../../lib/connection';
import {
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { DEFAULT_CWD, type DiscoveredLocalModel } from '../workspace/workspaceTypes';

const CLI_PREFERENCE_ORDER = [
  'codex',
  'claude-code',
  'kimi-code',
  'deepseek-harness',
  'gemini-cli',
  'opencode',
  'qwen-code',
  'qoder',
];

export interface OrcaWorkerRunInput {
  teamTitle: string;
  workerName: string;
  workerRole: string;
  harnessKind: string;
  modelId: string | null;
  worktreePath: string | null;
}

export interface OrcaWorkerRunResult {
  text: string;
  engine: string;
  inputTokens: number;
  outputTokens: number;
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
  const {
    worker,
    prompt,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    isZh,
    signal,
    onDelta,
    onToolActivity,
  } = params;

  const targetCwd = worker.worktreePath?.trim() || DEFAULT_CWD;
  const sysPrefix = isZh
    ? `[Orca 多智能体协同任务]\n团队：${worker.teamTitle}\n你的代号：${worker.workerName}（角色：${worker.workerRole}）\n工作目录：${targetCwd}\n请基于真实代码/文件完成任务，并以简明清晰的工程汇报格式输出结果。\n\n[分配任务]\n${prompt}`
    : `[Orca Multi-Agent Task]\nTeam: ${worker.teamTitle}\nWorker: ${worker.workerName} (Role: ${worker.workerRole})\nWorking directory: ${targetCwd}\nInspect real repository files where applicable and return a crisp engineering status report.\n\n[Mission]\n${prompt}`;

  const isEnabled = (h: LocalCliHarnessInfo) =>
    h.available && cliPrefsMap[h.kind]?.enabled !== false;
  const isReady = (h: LocalCliHarnessInfo) =>
    isEnabled(h) && (h.loggedIn || cliPrefsMap[h.kind]?.credentialMode === 'bridge');

  const preferred = cliHarnesses.find((h) => h.kind === worker.harnessKind);
  const chosenCli =
    (preferred && isReady(preferred) ? preferred : null) ??
    (preferred && isEnabled(preferred) ? preferred : null) ??
    CLI_PREFERENCE_ORDER.map((k) => cliHarnesses.find((h) => h.kind === k && isReady(h))).find(
      Boolean,
    ) ??
    cliHarnesses.find((h) => isReady(h));

  if (chosenCli) {
    const pref = cliPrefsMap[chosenCli.kind];
    const credMode = pref?.credentialMode === 'bridge' ? 'bridge' : 'native';
    let collected = '';
    const summary = await streamLocalCliTurn(
      {
        harnessKind: chosenCli.kind,
        cwd: targetCwd,
        prompt: sysPrefix,
        interactivePermissions: false,
        model: worker.modelId || pref?.defaultModel || undefined,
        binaryPath: pref?.customBinaryPath?.trim() || undefined,
        permissionMode: 'default',
        credentialMode: credMode,
        baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
        signal,
      },
      {
        onDelta: (d) => {
          collected += d;
          onDelta(d);
        },
        onToolCall: () => onToolActivity?.(),
      },
    );
    const finalOut = (collected || summary.finalText).trim();
    if (!finalOut) {
      throw new Error(`${chosenCli.kind} finished without text output.`);
    }
    return {
      text: finalOut,
      engine: `local-cli/${chosenCli.kind}`,
      inputTokens: summary.inputTokens,
      outputTokens: summary.outputTokens,
    };
  }

  const localModel = localModels[0];
  if (localModel) {
    const res = await streamLocalModelChat({
      baseUrl: localModel.baseUrl,
      model: worker.modelId || localModel.id,
      messages: [
        {
          role: 'system',
          content: `You are Orca worker "${worker.workerName}" (role: ${worker.workerRole}) in team "${worker.teamTitle}".`,
        },
        { role: 'user', content: prompt },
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
      ? `未检测到可用的本地 CLI（${worker.harnessKind}）或本地模型。`
      : `No ready local CLI (${worker.harnessKind}) or local model found.`,
  );
}
