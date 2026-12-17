import { translate } from '../../i18n/translate';

export interface ModelCapabilitiesView {
  vision?: boolean;
  toolUse?: boolean;
  thinking?: boolean;
  effortLevels?: string[];
  defaultEffort?: string | null;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputCostPerMtok?: number;
  outputCostPerMtok?: number;
  wireProtocol?: string;
}

export interface ModelDescriptor {
  id: string;
  displayName?: string;
  providerId?: string;
  vendor?: string;
  modality?: string;
  vision?: boolean;
  toolUse?: boolean;
  thinking?: boolean;
  effortLevels?: string[];
  defaultEffort?: string | null;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputCostPerMtok?: number;
  outputCostPerMtok?: number;
  wireProtocol?: string;
  sourceLabel?: string;
}

export interface ProviderDescriptor {
  id: string;
  name: string;
  nameEn?: string;
  category?: string;
  protocol: string;
  defaultBaseUrl: string;
  docsUrl?: string | null;
  brandKind?: string;
  isLocal?: boolean;
  supportsSharing?: boolean;
  supportsFastMode?: boolean;
  supportsSubscription?: boolean;
  runtimes?: Record<string, string>;
  models?: ModelDescriptor[];
}

export interface CustomProviderView {
  id: string;
  name: string;
  protocolType: string;
  baseUrl: string;
  apiKeyMasked: string;
  modelsJson: string;
  shareEnabled: boolean;
  enabled: boolean;
  ownedByCaller: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface ModelFavorite {
  id: string;
  providerId: string;
  modelId: string;
}

export interface SubscriptionView {
  id: string;
  providerType: string;
  label: string;
  credentialsMasked: string;
  planTier: string;
  quotaRemainingPct: number;
  cooldownUntil: number;
  priority: number;
  enabled: boolean;
}

export interface UsageSummaryView {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  totalCostUsdMicros: number;
}

export interface AccountWalletView {
  accountId: string;
  planTier: string;
  balanceUsdMicros: number;
  monthlyGrantUsdMicros: number;
  totalSpentUsdMicros: number;
  totalRechargedUsdMicros: number;
  updatedAt: number;
}

export interface CreditLedgerEntryView {
  id: string;
  accountId: string;
  entryType: string;
  amountUsdMicros: number;
  balanceAfterMicros: number;
  providerId: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  description: string | null;
  createdAt: number;
}

export interface ManagedCloudModelView {
  id: string;
  modelId: string;
  displayName: string;
  vendor: string;
  protocolType: string;
  upstreamBaseUrl: string;
  configured: boolean;
  inputCostPerMtokMicros: number;
  outputCostPerMtokMicros: number;
  contextWindow: number;
  supportsThinking: boolean;
  supportsVision: boolean;
  enabled: boolean;
  sortOrder: number;
}

export interface ModelCatalogView {
  rustBridgeHealthy: boolean;
  builtinProviders: ProviderDescriptor[];
  customProviders: CustomProviderView[];
  sharedProviders: CustomProviderView[];
  favorites: ModelFavorite[];
}

export interface LocalEndpointStatus {
  runtime: string;
  baseUrl: string;
  reachable: boolean;
  modelCount: number;
}

export interface DiscoveredLocalModel {
  id: string;
  displayName: string;
  runtime: string;
  baseUrl: string;
  sizeBytes?: number | null;
  parameterSize?: string | null;
  ownedBy?: string | null;
  magpieLabel?: string | null;
  discoveredName?: string | null;
  supplierLabel?: string | null;
  opaqueModelId?: boolean;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  supportsVision?: boolean | null;
  supportsTools?: boolean | null;
  supportsReasoning?: boolean | null;
  supportedEfforts?: string[] | null;
  nativeProtocol?: string | null;
  inputCostPerMtok?: number | null;
  outputCostPerMtok?: number | null;
  cacheReadCostPerMtok?: number | null;
  cacheWriteCostPerMtok?: number | null;
}

export interface LocalDiscoveryReport {
  endpoints: LocalEndpointStatus[];
  models: DiscoveredLocalModel[];
}

export interface ProbeProviderResult {
  reachable: boolean;
  detectedProtocol: string;
  statusCode: number | null;
  modelsCount: number;
  isMagpie: boolean;
  models: DiscoveredLocalModel[];
}

export const CURATED_RAIL_IDS = [
  'mateone-personal',
  'openai',
  'magpie',
  'anthropic',
  'google',
  'deepseek',
  'xai',
  'openrouter',
  'zhipu-glm-cn',
  'moonshot-kimi-cn',
  'aliyun-bailian-coding',
  'minimax-cn',
  'volcengine-agent-plan',
  'siliconflow-cn',
  'ollama',
] as const;

export function inferVendorLabel(modelId: string, fallback = 'OTHER'): string {
  const low = modelId.toLowerCase();
  if (low.startsWith('gpt-') || low.startsWith('o1') || low.startsWith('o3') || low.startsWith('o4') || low.includes('codex') || low.startsWith('openai/') || low === 'chat-latest') {
    return 'OPENAI';
  }
  if (low.startsWith('claude') || low.includes('anthropic/')) return 'ANTHROPIC';
  if (low.startsWith('gemini') || low.includes('nano banana') || low.startsWith('deep-research') || low.includes('google/')) return 'GOOGLE';
  if (low.includes('deepseek')) return 'DEEPSEEK';
  if (low.includes('qwen') || low.includes('qwq')) return 'QWEN';
  if (low.includes('glm') || low.includes('z-ai/')) return 'GLM';
  if (low.includes('kimi') || low.includes('moonshot')) return 'KIMI';
  if (low.includes('minimax')) return 'MINIMAX';
  if (low.includes('grok') || low.includes('x-ai/')) return 'XAI';
  if (low.includes('llama') || low.includes('meta-llama/')) return 'META';
  if (low.includes('mistral') || low.includes('codestral') || low.includes('devstral')) return 'MISTRAL';
  return fallback.toUpperCase();
}

export function formatContextWindow(tokens?: number | null): string {
  if (!tokens || tokens <= 0) return '—';
  return tokens.toLocaleString('en-US');
}

export function resolvePriceTier(inputCost?: number, outputCost?: number, isLocal?: boolean): 'free' | '$' | '$$' | '$$$' | null {
  if (isLocal) return 'free';
  const basis = outputCost && outputCost > 0 ? outputCost : (inputCost ?? 0);
  if (!basis || basis <= 0) return null;
  if (basis <= 3.0) return '$';
  if (basis <= 18.0) return '$$';
  return '$$$';
}

export function effortDisplayLabel(
  effort: string,
  locale: string,
  t?: (key: string) => string,
): string {
  const norm = effort.toLowerCase();
  const keyMap: Record<string, string> = {
    minimal: 'models.effort.min',
    low: 'models.effort.low',
    medium: 'models.effort.med',
    high: 'models.effort.high',
    xhigh: 'models.effort.xhigh',
    max: 'models.effort.max',
  };
  if (t && keyMap[norm]) {
    return t(keyMap[norm]);
  }
  if (keyMap[norm]) {
    return translate(locale, keyMap[norm]);
  }
  return effort;
}

export function parseModelsJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore malformed json
  }
  return [];
}
