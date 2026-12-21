import { apiRequest } from '../../lib/api';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { CustomProviderOption, DiscoveredLocalModel } from '../workspace/workspaceTypes';
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type NormalizedBotProfile,
  type RawBotProfile,
} from './companionTypes';

export interface CompanionModelIssue {
  kind: 'missing_harness' | 'missing_model';
  configuredHarness: string;
  configuredModel: string | null;
  recommendedHarness: string;
  recommendedModel: string | null;
}

export interface CompanionModelHealthEnv {
  cliHarnesses: LocalCliHarnessInfo[];
  localModels: DiscoveredLocalModel[];
  providers: CustomProviderOption[];
}

const PREFERRED_HARNESS_ORDER = [
  'claude-code',
  'codex',
  'kimi-code',
  'opencode',
  'gemini-cli',
  'deepseek-harness',
  'qwen-code',
  'qoder',
];

const KNOWN_HEALTHY_MODEL_FAMILY =
  /^(?:gpt-|o[134]-|claude-|gemini-|kimi-|deepseek-|qwen|glm-|llama|gemma|mistral|minimax|command-|sonar|grok-|doubao|ernie|step-|yi-)/i;

function collectKnownModelIds(env: CompanionModelHealthEnv): Set<string> {
  const known = new Set<string>();
  for (const m of env.localModels) {
    if (m?.id) known.add(m.id);
    if (m?.id && m?.runtime) known.add(`local::${m.runtime}::${m.id}`);
  }
  for (const h of env.cliHarnesses) {
    if (Array.isArray(h?.defaultModels)) {
      for (const mid of h.defaultModels) {
        if (mid) known.add(mid);
      }
    }
  }
  for (const p of env.providers) {
    if (!p?.enabled) continue;
    const rawModels = (p as { modelsJson?: string }).modelsJson;
    if (!rawModels) continue;
    try {
      const parsed = JSON.parse(rawModels) as Array<string | { id?: string }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) known.add(item.trim());
          else if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
            known.add(item.id.trim());
          }
        }
      }
    } catch {
      // ignore malformed modelsJson
    }
  }
  return known;
}

function pickRecommendedHarness(available: LocalCliHarnessInfo[]): string {
  const availIds = available.map((h) => h.kind);
  for (const pref of PREFERRED_HARNESS_ORDER) {
    if (availIds.includes(pref)) return pref;
  }
  return availIds[0] ?? 'codex';
}

export function detectCompanionModelIssue(
  bot: RawBotProfile | NormalizedBotProfile,
  env: CompanionModelHealthEnv,
): CompanionModelIssue | null {
  const norm = 'capabilities' in bot ? bot : normalizeBotProfile(bot);
  const availableHarnesses = env.cliHarnesses.filter((h) => h.available);
  const availableSet = new Set(availableHarnesses.map((h) => h.kind));
  const recommendedHarness = pickRecommendedHarness(availableHarnesses);
  const recommendedModel = env.localModels[0]?.id ?? null;
  const knownModelIds = collectKnownModelIds(env);

  const configuredHarness = (norm.defaultHarness || '').trim();
  const configuredModel = norm.defaultModel?.trim() || null;
  const hasKnownModel = Boolean(configuredModel && knownModelIds.has(configuredModel));

  if (
    env.cliHarnesses.length > 0 &&
    configuredHarness &&
    configuredHarness.toLowerCase() !== 'auto' &&
    !availableSet.has(configuredHarness) &&
    !hasKnownModel
  ) {
    return {
      kind: 'missing_harness',
      configuredHarness,
      configuredModel,
      recommendedHarness,
      recommendedModel,
    };
  }

  const hasAnyCatalog =
    env.localModels.length > 0 || env.providers.length > 0 || env.cliHarnesses.length > 0;
  if (
    hasAnyCatalog &&
    configuredModel &&
    configuredModel.toLowerCase() !== 'auto' &&
    !knownModelIds.has(configuredModel) &&
    (configuredModel.includes('::') || !KNOWN_HEALTHY_MODEL_FAMILY.test(configuredModel))
  ) {
    return {
      kind: 'missing_model',
      configuredHarness: configuredHarness || recommendedHarness,
      configuredModel,
      recommendedHarness: availableSet.has(configuredHarness) ? configuredHarness : recommendedHarness,
      recommendedModel,
    };
  }

  return null;
}

export async function applyCompanionModelFix(
  raw: RawBotProfile,
  fix: { harness: string; model: string | null },
): Promise<void> {
  const norm = normalizeBotProfile(raw);
  const payload = buildBotUpsertPayload({
    name: norm.name,
    rolePrompt: norm.rolePrompt,
    systemInstructions: norm.systemInstructions,
    defaultHarness: fix.harness,
    defaultModel: fix.model,
    emoji: norm.avatar.emoji,
    color: norm.avatar.color,
    status: norm.avatar.status === 'paused' ? 'paused' : 'active',
    canonicalSessionId: norm.avatar.canonicalSessionId,
    linkedWorkspace: norm.avatar.linkedWorkspace,
    starterPrompts: norm.avatar.starterPrompts,
    pinned: norm.avatar.pinned,
    hidden: norm.avatar.hidden,
    skills: norm.skills,
    permissionPolicy: norm.capabilities.permissionPolicy,
    memoryEnabled: norm.capabilities.memoryEnabled,
    fallbackModels: norm.capabilities.fallbackModels,
    allowedTools: norm.capabilities.allowedTools,
    allowedMcpServers: norm.capabilities.allowedMcpServers,
    inputHandoffEnabled: norm.capabilities.inputHandoffEnabled,
  });
  await apiRequest(`/api/v1/bots/${encodeURIComponent(raw.id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('mateone:bots-updated'));
  }
}
