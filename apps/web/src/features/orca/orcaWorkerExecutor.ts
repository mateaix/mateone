import { translate } from '../../i18n';
import { getConnectionConfig } from '../../lib/connection';
import {
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { getStoredWorkspaceRoot, type DiscoveredLocalModel } from '../workspace/workspaceTypes';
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
  isZh?: boolean;
  locale?: string;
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
    locale,
    signal,
    onDelta,
    onToolActivity,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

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

  throw new Error(translate(effLocale, 'orca.exec.noLocalCli', { harness: preferredHarness }));
}

export async function runOrcaWorkerTask(params: {
  worker: OrcaWorkerRunInput;
  prompt: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  isZh?: boolean;
  locale?: string;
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
    locale,
    signal,
    onDelta,
    onToolActivity,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

  const targetCwd = worker.worktreePath?.trim() || getStoredWorkspaceRoot();
  const perm =
    worker.permissionMode === 'plan' || worker.permissionMode === 'acceptEdits'
      ? worker.permissionMode
      : 'default';

  const persona = worker.systemPrompt?.trim()
    ? translate(effLocale, 'orca.exec.personaPrefix', { text: worker.systemPrompt.trim() })
    : '';
  const systemPrompt = translate(effLocale, 'orca.exec.workerSystem', {
    team: worker.teamTitle,
    worker: worker.workerName,
    role: worker.workerRole,
    perm,
    cwd: targetCwd,
    persona,
  });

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
    locale: effLocale,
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
  isZh?: boolean;
  locale?: string;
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
    locale,
    signal,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

  const fallbackAssignments: Record<string, string> = {};
  for (const w of workers) {
    fallbackAssignments[w.id] = translate(effLocale, 'orca.exec.fallbackAssign', {
      role: w.role,
      mission,
    });
  }

  if (workers.length <= 1) {
    return {
      assignments: fallbackAssignments,
      planSummary: translate(effLocale, 'orca.exec.directDispatch', { mission }),
    };
  }

  const workerSpecs = workers
    .map((w) => `- id: "${w.id}", name: "${w.name}", role: "${w.role}", harness: "${w.harnessKind}"`)
    .join('\n');

  const systemPrompt = translate(effLocale, 'orca.exec.leadPlanSystem');

  const userPrompt = `Team: ${teamTitle}\nMission: ${mission}\nWorkers:\n${workerSpecs}`;

  try {
    const res = await runSingleEnginePrompt({
      preferredHarness: leadHarness,
      cwd: getStoredWorkspaceRoot(),
      permissionMode: 'plan',
      systemPrompt,
      userPrompt,
      cliHarnesses,
      cliPrefsMap,
      localModels,
      locale: effLocale,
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
    planSummary: translate(effLocale, 'orca.exec.decomposedSummary', { count: workers.length }),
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
  isZh?: boolean;
  locale?: string;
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
    locale,
    signal,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

  const compiled = workers
    .map((w) => `### ${w.name} (${w.role} · ${w.harnessKind})\n${w.reportText.slice(0, 1800)}`)
    .join('\n\n');

  const systemPrompt = translate(effLocale, 'orca.exec.leadSynthesisSystem');

  const userPrompt = `Team: ${teamTitle}\nMission: ${mission || 'Team Summary'}\n\nWorker Reports:\n${compiled}`;

  try {
    const res = await runSingleEnginePrompt({
      preferredHarness: leadHarness,
      cwd: getStoredWorkspaceRoot(),
      permissionMode: 'plan',
      systemPrompt,
      userPrompt,
      cliHarnesses,
      cliPrefsMap,
      localModels,
      locale: effLocale,
      signal,
    });
    return res.text;
  } catch {
    return translate(effLocale, 'orca.exec.synthesisFallback', { teamTitle, compiled });
  }
}
