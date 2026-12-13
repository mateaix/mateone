import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Download, Plus, Radar, RefreshCw, ShieldCheck, Star, Trash2, Zap } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface ModelDescriptor {
  id: string;
  displayName?: string;
  providerId?: string;
  vision?: boolean;
  toolUse?: boolean;
  thinking?: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputCostPerMtok?: number;
  outputCostPerMtok?: number;
}

interface ProviderDescriptor {
  id: string;
  name: string;
  protocol: string;
  defaultBaseUrl: string;
  supportsSharing?: boolean;
  models?: ModelDescriptor[];
  defaultModels?: string[];
}

function resolveProviderModels(provider: ProviderDescriptor): ModelDescriptor[] {
  if (Array.isArray(provider.models)) {
    return provider.models;
  }
  if (Array.isArray(provider.defaultModels)) {
    return provider.defaultModels.map((id) => ({ id, displayName: id, providerId: provider.id }));
  }
  return [];
}

interface CustomProviderView {
  id: string;
  name: string;
  protocolType: string;
  baseUrl: string;
  apiKeyMasked: string;
  modelsJson: string;
  shareEnabled: boolean;
  enabled: boolean;
  ownedByCaller: boolean;
}

interface ModelFavorite {
  id: string;
  providerId: string;
  modelId: string;
}

interface SubscriptionView {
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

interface UsageSummaryView {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  totalCostUsdMicros: number;
}

interface ModelCatalogView {
  rustBridgeHealthy: boolean;
  builtinProviders: ProviderDescriptor[];
  customProviders: CustomProviderView[];
  sharedProviders: CustomProviderView[];
  favorites: ModelFavorite[];
}

interface LocalEndpointStatus {
  runtime: string;
  baseUrl: string;
  reachable: boolean;
  modelCount: number;
}

interface DiscoveredLocalModel {
  id: string;
  displayName: string;
  runtime: string;
  baseUrl: string;
  sizeBytes?: number | null;
  parameterSize?: string | null;
}

interface LocalDiscoveryReport {
  endpoints: LocalEndpointStatus[];
  models: DiscoveredLocalModel[];
}

export function ModelsView() {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<ModelCatalogView | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionView[]>([]);
  const [usage, setUsage] = useState<UsageSummaryView | null>(null);
  const [localDiscovery, setLocalDiscovery] = useState<LocalDiscoveryReport | null>(null);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [provName, setProvName] = useState('');
  const [provProtocol, setProvProtocol] = useState('openai-responses');
  const [provUrl, setProvUrl] = useState('http://127.0.0.1:11434/v1');
  const [provKey, setProvKey] = useState('');

  const [subProvider, setSubProvider] = useState('anthropic');
  const [subLabel, setSubLabel] = useState('');
  const [subTier, setSubTier] = useState('max');
  const [subQuota, setSubQuota] = useState(100);
  const [selectedSub, setSelectedSub] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cat, subs, usg] = await Promise.all([
        apiRequest<ModelCatalogView>('/api/v1/models/catalog'),
        apiRequest<SubscriptionView[]>('/api/v1/models/subscriptions'),
        apiRequest<UsageSummaryView>('/api/v1/models/usage/summary'),
      ]);
      setCatalog(cat);
      setSubscriptions(subs);
      setUsage(usg);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load model catalog');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const isFav = (providerId: string, modelId: string) =>
    (catalog?.favorites ?? []).some((f) => f.providerId === providerId && f.modelId === modelId);

  const toggleFavorite = async (providerId: string, modelId: string) => {
    setError(null);
    try {
      if (isFav(providerId, modelId)) {
        await apiRequest<void>(
          `/api/v1/models/favorites?providerId=${encodeURIComponent(providerId)}&modelId=${encodeURIComponent(modelId)}`,
          { method: 'DELETE' },
        );
      } else {
        await apiRequest<ModelFavorite>('/api/v1/models/favorites', {
          method: 'POST',
          body: JSON.stringify({ providerId, modelId }),
        });
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update favorite model');
    }
  };

  const handleAddProvider = async () => {
    if (!provName.trim() || !provUrl.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/models/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: provName.trim(),
          protocolType: provProtocol,
          baseUrl: provUrl.trim(),
          apiKey: provKey,
          modelsJson: '[]',
          shareEnabled: false,
          enabled: true,
        }),
      });
      setProvName('');
      setProvKey('');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add custom provider');
    }
  };

  const handleDeleteProvider = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/models/providers/${id}`, { method: 'DELETE' });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete custom provider');
    }
  };

  const handleAddSubscription = async () => {
    if (!subLabel.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/models/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          providerType: subProvider,
          label: subLabel.trim(),
          credentials: 'oauth-session-token',
          planTier: subTier,
          quotaRemainingPct: subQuota,
          cooldownUntil: 0,
          priority: 50,
          enabled: true,
        }),
      });
      setSubLabel('');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add subscription');
    }
  };

  const handleDeleteSubscription = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/models/subscriptions/${id}`, { method: 'DELETE' });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete subscription');
    }
  };

  const handleSelectBestSub = async (providerType: string) => {
    try {
      const best = await apiRequest<SubscriptionView>('/api/v1/models/subscriptions/select', {
        method: 'POST',
        body: JSON.stringify({ providerType }),
      });
      setSelectedSub(`${best.label} (${best.planTier}, ${best.quotaRemainingPct}% quota)`);
    } catch (e) {
      setSelectedSub(e instanceof Error ? e.message : 'No healthy subscription');
    }
  };

  const handleScanLocal = async () => {
    setScanningLocal(true);
    setError(null);
    try {
      const report = await apiRequest<LocalDiscoveryReport>('/api/v1/models/discovery/local');
      setLocalDiscovery(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to scan local runtimes');
    } finally {
      setScanningLocal(false);
    }
  };

  const handleImportLocalModel = async (m: DiscoveredLocalModel) => {
    setError(null);
    try {
      await apiRequest('/api/v1/models/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: `${m.runtime}: ${m.id}`,
          protocolType: 'openai-chat',
          baseUrl: `${m.baseUrl.replace(/\/+$/, '')}/v1`,
          apiKey: '',
          modelsJson: JSON.stringify([m.id]),
          shareEnabled: false,
          enabled: true,
        }),
      });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import local model');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('models.title')}</h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
              catalog?.rustBridgeHealthy
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-400'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Rust LLM Bridge: {catalog?.rustBridgeHealthy ? 'Connected (:8081)' : 'Fallback Catalog'}
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
          {error}
        </div>
      )}

      {/* Daily Usage Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: t('models.usage.requests'), value: usage?.totalRequests ?? 0 },
          { label: t('models.usage.input'), value: (usage?.totalInputTokens ?? 0).toLocaleString() },
          { label: t('models.usage.output'), value: (usage?.totalOutputTokens ?? 0).toLocaleString() },
          {
            label: t('models.usage.cost'),
            value: `$${((usage?.totalCostUsdMicros ?? 0) / 1_000_000).toFixed(4)}`,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <span>{stat.label}</span>
              <Activity className="h-3.5 w-3.5" />
            </div>
            <div className="mt-2 text-lg font-semibold">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Local Model Discovery (Ollama / LM Studio / llama.cpp) */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Radar className="h-4 w-4 text-emerald-400" />
            {t('models.local.title')}
          </h3>
          <button
            type="button"
            disabled={scanningLocal}
            onClick={() => void handleScanLocal()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-accent-primary)', color: 'var(--mo-accent-primary)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanningLocal ? 'animate-spin' : ''}`} />
            {t('models.local.scan')}
          </button>
        </div>
        {!localDiscovery ? (
          <div
            className="rounded-lg border border-dashed px-3 py-3 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {t('models.local.empty')}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {localDiscovery.endpoints.map((ep) => (
                <span
                  key={`${ep.runtime}-${ep.baseUrl}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                    ep.reachable
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                      : 'border-zinc-500/30 bg-zinc-500/10 text-zinc-400'
                  }`}
                >
                  <span className="font-semibold">{ep.runtime}</span>
                  <span>{ep.baseUrl}</span>
                  <span>· {ep.reachable ? `${ep.modelCount} model(s)` : 'offline'}</span>
                </span>
              ))}
            </div>
            {localDiscovery.models.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {localDiscovery.models.map((m) => {
                  const alreadyImported = (catalog?.customProviders ?? []).some(
                    (cp) => cp.baseUrl.startsWith(m.baseUrl) && cp.modelsJson.includes(m.id),
                  );
                  return (
                    <div
                      key={`${m.runtime}-${m.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{m.displayName}</div>
                        <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {m.runtime} {m.parameterSize ? `· ${m.parameterSize}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyImported}
                        onClick={() => void handleImportLocalModel(m)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[10px] disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        <Download className="h-3 w-3" />
                        {alreadyImported ? t('models.local.imported') : t('models.local.import')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 12 Built-in Providers */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Cpu className="h-4 w-4" />
          {t('models.builtin.title')} ({(catalog?.builtinProviders ?? []).length})
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(catalog?.builtinProviders ?? []).map((p) => {
            const models = resolveProviderModels(p);
            return (
              <div
                key={p.id}
                className="rounded-lg border p-3.5"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{p.name}</span>
                  <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
                    {p.protocol}
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {p.defaultBaseUrl}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {models.length === 0 ? (
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      Configure models via Custom Providers below
                    </span>
                  ) : (
                    models.map((m) => {
                      const starred = isFav(p.id, m.id);
                      const ctxLabel =
                        typeof m.contextWindow === 'number' && m.contextWindow > 0
                          ? `${Math.round(m.contextWindow / 1000)}K`
                          : null;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void toggleFavorite(p.id, m.id)}
                          title={m.id}
                          className="inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px]"
                          style={{
                            borderColor: starred ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                            color: starred ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                          }}
                        >
                          <Star className={`h-2.5 w-2.5 ${starred ? 'fill-current' : ''}`} />
                          <span>{m.displayName || m.id}</span>
                          {ctxLabel && (
                            <span className="opacity-65">· {ctxLabel}</span>
                          )}
                          {m.thinking && (
                            <span className="rounded bg-purple-500/15 px-1 text-[9px] text-purple-400">
                              thinking
                            </span>
                          )}
                          {m.vision && (
                            <span className="rounded bg-emerald-500/15 px-1 text-[9px] text-emerald-400">
                              vision
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Custom Providers + Subscription Pool */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4" />
            {t('models.custom.title')}
          </h3>
          <div className="mb-4 grid gap-2 sm:grid-cols-2">
            <input
              value={provName}
              onChange={(e) => setProvName(e.target.value)}
              placeholder="Provider Name (e.g. Local Ollama)"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <select
              value={provProtocol}
              onChange={(e) => setProvProtocol(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <option value="openai-responses">openai-responses</option>
              <option value="openai-chat">openai-chat</option>
              <option value="anthropic">anthropic</option>
            </select>
            <input
              value={provUrl}
              onChange={(e) => setProvUrl(e.target.value)}
              placeholder="Base URL"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              type="password"
              value={provKey}
              onChange={(e) => setProvKey(e.target.value)}
              placeholder="API Key (AES-GCM encrypted)"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </div>
          <button
            type="button"
            onClick={() => void handleAddProvider()}
            className="mb-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            {t('models.custom.add')}
          </button>

          <div className="space-y-2">
            {(catalog?.customProviders ?? []).length === 0 ? (
              <div
                className="rounded-lg border border-dashed px-3 py-4 text-center text-xs"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('models.custom.empty')}
              </div>
            ) : (
              (catalog?.customProviders ?? []).map((cp) => (
                <div
                  key={cp.id}
                  className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div>
                    <div className="font-medium">{cp.name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {cp.protocolType} · {cp.baseUrl} · key: {cp.apiKeyMasked || 'none'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProvider(cp.id)}
                    className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                    aria-label={`Delete ${cp.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t('models.subs.title')}</h3>
            <button
              type="button"
              onClick={() => void handleSelectBestSub(subProvider)}
              className="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {t('models.subs.testBest')} ({subProvider})
            </button>
          </div>
          {selectedSub && (
            <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              Selected: {selectedSub}
            </div>
          )}
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            <select
              value={subProvider}
              onChange={(e) => setSubProvider(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <option value="anthropic">anthropic</option>
              <option value="openai">openai</option>
              <option value="google">google</option>
            </select>
            <input
              value={subLabel}
              onChange={(e) => setSubLabel(e.target.value)}
              placeholder="Account Label (e.g. Claude Max #1)"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <select
              value={subTier}
              onChange={(e) => setSubTier(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <option value="max">max</option>
              <option value="pro">pro</option>
              <option value="team">team</option>
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={subQuota}
              onChange={(e) => setSubQuota(Number(e.target.value))}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </div>
          <button
            type="button"
            onClick={() => void handleAddSubscription()}
            className="mb-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            {t('models.subs.add')}
          </button>

          <div className="space-y-2">
            {subscriptions.length === 0 ? (
              <div
                className="rounded-lg border border-dashed px-3 py-4 text-center text-xs"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('models.subs.empty')}
              </div>
            ) : (
              subscriptions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="min-w-0">
                    <div className="font-medium">
                      {s.label} · <span className="uppercase text-blue-400">{s.planTier}</span>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {s.providerType} · quota {s.quotaRemainingPct}% · priority {s.priority}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-400">
                      {s.enabled ? 'active' : 'disabled'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSubscription(s.id)}
                      className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                      aria-label={`Delete ${s.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
