import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  costAutopilotApi,
  type AutopilotMode,
  type AutopilotRouteDecision,
  type AutopilotSummary,
  type BudgetHardAction,
  type CostAutopilotConfig,
} from '../../lib/costAutopilot';
import type { LocalEndpointStatus } from './types';
import { formatUsdCost } from '../workspace/sessionTelemetry';

const USD_TO_CNY = 7.2;

const MODE_OPTIONS: Array<{
  id: AutopilotMode;
  titleKey: string;
  descKey: string;
  badgeKey: string;
}> = [
  {
    id: 'balanced',
    titleKey: 'autopilot.mode.balanced.title',
    descKey: 'autopilot.mode.balanced.desc',
    badgeKey: 'autopilot.mode.balanced.badge',
  },
  {
    id: 'max_savings',
    titleKey: 'autopilot.mode.max_savings.title',
    descKey: 'autopilot.mode.max_savings.desc',
    badgeKey: 'autopilot.mode.max_savings.badge',
  },
  {
    id: 'privacy_first',
    titleKey: 'autopilot.mode.privacy_first.title',
    descKey: 'autopilot.mode.privacy_first.desc',
    badgeKey: 'autopilot.mode.privacy_first.badge',
  },
  {
    id: 'max_quality',
    titleKey: 'autopilot.mode.max_quality.title',
    descKey: 'autopilot.mode.max_quality.desc',
    badgeKey: 'autopilot.mode.max_quality.badge',
  },
];

const SIMULATOR_MODELS = ['claude-opus-5-5', 'gpt-6.3-astra', 'claude-sonnet-5-5'];
const HARD_ACTION_OPTIONS: Array<{ id: BudgetHardAction; labelKey: string }> = [
  { id: 'warn_only', labelKey: 'autopilot.hardAction.warnOnly' },
  { id: 'downgrade', labelKey: 'autopilot.hardAction.downgrade' },
  { id: 'block_cloud', labelKey: 'autopilot.hardAction.blockCloud' },
];
const WARNING_THRESHOLDS = [70, 80, 90];

export function CostAutopilotPanel({
  rustBridgeHealthy,
  localEndpoints,
}: {
  rustBridgeHealthy: boolean;
  localEndpoints: LocalEndpointStatus[];
}) {
  const { t } = useI18n();

  const [summary, setSummary] = useState<AutopilotSummary | null>(null);
  const [fromBridge, setFromBridge] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [budgetDraft, setBudgetDraft] = useState<string>('30');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [simPrompt, setSimPrompt] = useState<string>('Say hello in three words');
  const [simModel, setSimModel] = useState<string>('claude-opus-5-5');
  const [simHasTools, setSimHasTools] = useState<boolean>(false);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [decision, setDecision] = useState<AutopilotRouteDecision | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await costAutopilotApi.getSummary();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
      setBudgetDraft(String(res.summary.config.monthlyBudgetUsd));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const applyConfigPatch = async (patch: Partial<CostAutopilotConfig>) => {
    if (!summary) return;
    const previousSummary = summary;
    const nextConfig: CostAutopilotConfig = {
      ...summary.config,
      ...patch,
    };
    setSaving(true);
    setErrorMsg(null);
    setSummary((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    try {
      const res = await costAutopilotApi.updateConfig(nextConfig);
      setFromBridge(res.fromBridge);
      const fresh = await costAutopilotApi.getSummary();
      setSummary(fresh.summary);
      setFromBridge(fresh.fromBridge);
    } catch (err) {
      setSummary(previousSummary);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBudget = async () => {
    const parsed = Number.parseFloat(budgetDraft);
    const clamped = Number.isFinite(parsed) && parsed >= 0 ? Math.min(100_000, Math.round(parsed * 100) / 100) : 30;
    setBudgetDraft(String(clamped));
    await applyConfigPatch({ monthlyBudgetUsd: clamped });
  };

  const handleSimulate = async (overridePrompt?: string, overrideTools?: boolean, overrideModel?: string) => {
    const promptText = overridePrompt ?? simPrompt;
    const toolsFlag = overrideTools ?? simHasTools;
    const modelId = overrideModel ?? simModel;
    if (!promptText.trim()) return;
    setSimulating(true);
    setErrorMsg(null);
    try {
      const result = await costAutopilotApi.decideRoute({
        prompt: promptText,
        requestedModel: modelId,
        hasTools: toolsFlag,
        hasImages: false,
      });
      setDecision(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSimulating(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await costAutopilotApi.resetLedger();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const config = summary?.config;
  const totalSavedUsd = summary?.totalSavedUsd ?? 0;
  const totalActualUsd = summary?.totalActualUsd ?? 0;
  const totalBaselineUsd = summary?.totalBaselineUsd ?? 0;
  const savedCny = (totalSavedUsd * USD_TO_CNY).toFixed(2);
  const reachableLocals = localEndpoints.filter((e) => e.reachable).length;

  const tierBadge = (tier: string) => {
    switch (tier) {
      case 'local-free':
        return t('autopilot.tier.localFree');
      case 'semantic-cache':
        return t('autopilot.tier.cache');
      case 'economy-cloud':
        return t('autopilot.tier.economy');
      default:
        return t('autopilot.tier.frontier');
    }
  };

  const complexityLabel = (c: string) => {
    if (c === 'simple') return t('autopilot.comp.simple');
    if (c === 'medium') return t('autopilot.comp.medium');
    if (c === 'complex') return t('autopilot.comp.complex');
    return c;
  };

  const localizeReason = (raw: string): string => {
    if (raw.startsWith('Privacy lock engaged')) {
      const m = raw.match(/\(([^)]+)\)/);
      return t('autopilot.reason.privacyEngaged', { signal: m?.[1] ?? 'sensitive' });
    }
    if (raw.startsWith('Privacy lock triggered')) {
      const m = raw.match(/\(([^)]+)\)/);
      return t('autopilot.reason.privacySuggested', { signal: m?.[1] ?? 'sensitive' });
    }
    const keyMap: Record<string, string> = {
      'Cost Autopilot is paused; honoring requested model directly.': 'autopilot.r.paused',
      'Matched Rust semantic cache; zero upstream token spend.': 'autopilot.r.cacheHit',
      'Served from Rust semantic cache ($0)': 'autopilot.r.cacheShort',
      'Privacy lock pinned sensitive turn to local runtime': 'autopilot.r.privacyPinned',
      'Executed on local runtime ($0 cloud spend)': 'autopilot.r.localExec',
      'Routed via economy cloud tier (~85% cheaper than frontier)': 'autopilot.r.economyShort',
      'Dispatched on frontier model tier': 'autopilot.r.frontierShort',
      'Max Quality mode keeps your selected frontier model without cost downgrade.': 'autopilot.r.maxQuality',
      'Privacy-First mode routes workloads through your local model runtime at $0 cost.': 'autopilot.r.privacyFirst',
      'No local runtime online; falling back to lowest-cost economy cloud tier.': 'autopilot.r.noLocalFallback',
      'Max Savings offloaded prompt to discovered local runtime ($0 upstream cost).': 'autopilot.r.maxSavLocal',
      'Max Savings routed multi-step/tool prompt to high-value economy cloud tier.': 'autopilot.r.maxSavTools',
      'Max Savings selected economy cloud tier (10x cheaper than frontier baseline).': 'autopilot.r.maxSavEco',
      'Balanced Autopilot matched a simple prompt to your local runtime at $0 cost.': 'autopilot.r.balLocal',
      'Balanced Autopilot routed simple prompt to economy cloud tier (no local runtime online).': 'autopilot.r.balSimpleEco',
      'Balanced Autopilot preserved high-reasoning frontier tier for complex/tool workload.': 'autopilot.r.balComplex',
      'Balanced Autopilot selected economy cloud tier for standard reasoning with ~85% savings.': 'autopilot.r.balStandardEco',
      'Monthly budget reached 100%; cloud dispatch blocked, falling back to local runtime.': 'autopilot.r.budgetBlockedLocal',
      'Monthly budget reached 100%; cloud dispatch is blocked by FinOps circuit breaker.': 'autopilot.r.budgetBlocked',
      'Monthly budget reached 100%; auto-downgraded request to local runtime ($0).': 'autopilot.r.budgetDowngradeLocal',
      'Monthly budget reached 100%; auto-downgraded request to economy cloud tier.': 'autopilot.r.budgetDowngradeEco',
      'Monthly budget exceeded; auto-downgraded turn': 'autopilot.r.budgetDowngradedTurn',
    };
    const matched = keyMap[raw];
    return matched ? t(matched) : raw;
  };

  return (
    <section
      data-testid="cost-autopilot-panel"
      className="space-y-4 rounded-2xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Wallet className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('autopilot.title')}
              </h3>
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  borderColor: 'var(--mo-border-default)',
                  color: fromBridge || rustBridgeHealthy ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      fromBridge || rustBridgeHealthy ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                  }}
                />
                {fromBridge ? t('autopilot.rustSynced') : t('autopilot.offlineCache')}
              </span>
              {config?.enterprisePolicySource && (
                <span
                  data-testid="autopilot-enterprise-badge"
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'rgba(59,130,246,0.1)',
                    borderColor: 'rgba(59,130,246,0.3)',
                    color: '#2563eb',
                  }}
                >
                  {t('autopilot.enterpriseSynced', { org: config.enterprisePolicySource })}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="autopilot-enabled-toggle"
            disabled={!config || saving}
            onClick={() => config && void applyConfigPatch({ enabled: !config.enabled })}
            className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              backgroundColor: config?.enabled ? 'var(--mo-accent-primary)' : 'var(--mo-bg-elevated)',
              borderColor: config?.enabled ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              color: config?.enabled ? '#ffffff' : 'var(--mo-fg-secondary)',
            }}
          >
            <Zap className="h-3.5 w-3.5" />
            {config?.enabled ? t('autopilot.enabledOn') : t('autopilot.enabledOff')}
          </button>
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={t('autopilot.refreshTitle')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            data-testid="autopilot-reset-btn"
            onClick={() => void handleReset()}
            disabled={saving}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={t('autopilot.resetTitle')}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('autopilot.resetBtn')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-500">
          {errorMsg}
        </div>
      )}

      {/* Savings Hero KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div
          className="rounded-xl border p-3.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>{t('autopilot.kpiSavings')}</span>
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          </div>
          <div
            data-testid="autopilot-saved-usd"
            className="mt-1.5 font-mono text-lg font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {formatUsdCost(totalSavedUsd)}
            <span className="ml-2 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              ≈ ¥{savedCny}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {summary && summary.totalBaselineUsd > 0
              ? t('autopilot.savedVsBaseline', {
                  pct: summary.savingsPct,
                  model: config?.baselineModel ?? 'baseline',
                })
              : t('autopilot.awaitingTurns')}
          </div>
        </div>

        <div
          className="rounded-xl border p-3.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>{t('autopilot.kpiActualCost')}</span>
            <Activity className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {formatUsdCost(totalActualUsd)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              / {formatUsdCost(totalBaselineUsd)}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {summary?.totalTurns ?? 0} {t('autopilot.meteredTurns')}
          </div>
        </div>

        <div
          className="rounded-xl border p-3.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>{t('autopilot.kpiOffload')}</span>
            <Cpu className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {(summary?.localTurns ?? 0) + (summary?.cacheHitTurns ?? 0)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.zeroCostRuns')}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('autopilot.offloadMeta', {
              local: reachableLocals,
              cache: summary?.cacheStats.entries ?? 0,
            })}
            {' · '}
            {t('autopilot.cacheHitRate', { pct: summary?.cacheHitRatePct ?? 0 })}
          </div>
        </div>

        <div
          className="rounded-xl border p-3.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>{t('autopilot.kpiPrivacy')}</span>
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {(summary?.privacyPinnedTurns ?? 0) + (summary?.dlpProtectedTurns ?? 0)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.ruleMatches')}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('autopilot.guardMeta', {
              downgraded: summary?.budgetDowngradedTurns ?? 0,
              saved30d: formatUsdCost(summary?.estimatedMonthlySavingsUsd ?? 0),
            })}
          </div>
        </div>
      </div>

      {/* Monthly Budget Bar & Circuit Breaker */}
      <div
        className="space-y-3 rounded-xl border px-3.5 py-3"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor:
            summary?.budgetState === 'exceeded'
              ? 'rgba(239,68,68,0.5)'
              : summary?.budgetState === 'warning'
                ? 'rgba(245,158,11,0.5)'
                : 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[220px] flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('autopilot.budgetLabel')}
                </span>
                <span
                  data-testid="autopilot-budget-state"
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor:
                      summary?.budgetState === 'exceeded'
                        ? 'rgba(239,68,68,0.14)'
                        : summary?.budgetState === 'warning'
                          ? 'rgba(245,158,11,0.14)'
                          : 'rgba(16,185,129,0.14)',
                    color:
                      summary?.budgetState === 'exceeded'
                        ? '#ef4444'
                        : summary?.budgetState === 'warning'
                          ? '#d97706'
                          : '#059669',
                  }}
                >
                  {summary?.budgetState === 'exceeded'
                    ? t('autopilot.budgetState.exceeded')
                    : summary?.budgetState === 'warning'
                      ? t('autopilot.budgetState.warning')
                      : t('autopilot.budgetState.healthy')}
                </span>
              </div>
              <span className="font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                {formatUsdCost(totalActualUsd)} / ${(config?.monthlyBudgetUsd ?? 30).toFixed(2)} (
                {summary?.budgetUsedPct ?? 0}%)
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, Math.max(2, summary?.budgetUsedPct ?? 0))}%`,
                  backgroundColor:
                    summary?.budgetState === 'exceeded'
                      ? '#ef4444'
                      : summary?.budgetState === 'warning'
                        ? '#f59e0b'
                        : 'var(--mo-accent-primary)',
                }}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.capLabel')}
            </label>
            <input
              type="number"
              min={0}
              step={5}
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              className="h-7 w-20 rounded-lg border px-2 font-mono text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void handleSaveBudget()}
              disabled={saving}
              className="mo-hover h-7 cursor-pointer rounded-lg border px-2.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-elevated)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {t('autopilot.saveCapBtn')}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-2.5 text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span style={{ color: 'var(--mo-fg-muted)' }}>{t('autopilot.hardActionLabel')}</span>
            {HARD_ACTION_OPTIONS.map((opt) => {
              const active = (config?.budgetHardAction ?? 'downgrade') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`autopilot-hard-action-${opt.id}`}
                  aria-pressed={active}
                  disabled={!config || saving}
                  onClick={() => config && void applyConfigPatch({ budgetHardAction: opt.id })}
                  className="mo-hover cursor-pointer rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-bg-surface)',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: active ? '#ffffff' : 'var(--mo-fg-secondary)',
                  }}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <span style={{ color: 'var(--mo-fg-muted)' }}>{t('autopilot.warnAtLabel')}</span>
            {WARNING_THRESHOLDS.map((pct) => {
              const active = Math.round(config?.budgetWarningPct ?? 80) === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={active}
                  disabled={!config || saving}
                  onClick={() => config && void applyConfigPatch({ budgetWarningPct: pct })}
                  className="mo-hover cursor-pointer rounded-lg border px-2 py-0.5 font-mono text-[11px]"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4 Routing Modes */}
      <div className="space-y-2">
        <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          {t('autopilot.routingPrefTitle')}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {MODE_OPTIONS.map((item) => {
            const selected = config?.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`autopilot-mode-${item.id}`}
                aria-pressed={selected}
                disabled={saving}
                onClick={() => void applyConfigPatch({ mode: item.id })}
                className="mo-hover flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t(item.titleKey)}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-pill-bg)',
                      color: selected ? '#ffffff' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {t(item.badgeKey)}
                  </span>
                </div>
                <span className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t(item.descKey)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3 Guardrail Policy Toggles */}
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          {
            key: 'preferLocalForSimple' as const,
            active: config?.preferLocalForSimple ?? true,
            labelKey: 'autopilot.rule.simpleLocal',
          },
          {
            key: 'privacyPinLocal' as const,
            active: config?.privacyPinLocal ?? true,
            labelKey: 'autopilot.rule.privacyPin',
          },
          {
            key: 'semanticCacheEnabled' as const,
            active: config?.semanticCacheEnabled ?? true,
            labelKey: 'autopilot.rule.semanticCache',
          },
        ].map((rule) => (
          <button
            key={rule.key}
            type="button"
            disabled={!config || saving}
            onClick={() => config && void applyConfigPatch({ [rule.key]: !rule.active })}
            className="mo-hover flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <span className="min-w-0 leading-snug">{t(rule.labelKey)}</span>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: rule.active ? 'var(--mo-accent-primary)' : 'var(--mo-bg-elevated)',
                color: rule.active ? '#ffffff' : 'var(--mo-fg-muted)',
              }}
            >
              {rule.active ? 'ON' : 'OFF'}
            </span>
          </button>
        ))}
      </div>

      {/* Interactive Route Simulator */}
      <div
        className="space-y-3 rounded-xl border p-4"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('autopilot.simTitle')}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.simSubtitle')}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="autopilot-preset-simple"
              onClick={() => {
                const p = 'Say hello in three words';
                setSimPrompt(p);
                setSimHasTools(false);
                void handleSimulate(p, false);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('autopilot.presetSimple')}
            </button>
            <button
              type="button"
              data-testid="autopilot-preset-privacy"
              onClick={() => {
                const p = 'Debug API key sk-live-9876543210 on internal server 192.168.10.22';
                setSimPrompt(p);
                setSimHasTools(false);
                void handleSimulate(p, false);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('autopilot.presetSecret')}
            </button>
            <button
              type="button"
              data-testid="autopilot-preset-complex"
              onClick={() => {
                const p = 'Design a distributed architecture and multi-file refactor plan for our Rust workspace';
                setSimPrompt(p);
                setSimHasTools(true);
                void handleSimulate(p, true);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('autopilot.presetComplex')}
            </button>
          </div>
        </div>

        <textarea
          data-testid="autopilot-sim-input"
          rows={2}
          value={simPrompt}
          onChange={(e) => setSimPrompt(e.target.value)}
          placeholder={t('autopilot.simPlaceholder')}
          className="w-full rounded-xl border p-2.5 text-xs outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('autopilot.requestedLabel')}
            </span>
            {SIMULATOR_MODELS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setSimModel(m);
                  if (decision) {
                    void handleSimulate(undefined, undefined, m);
                  }
                }}
                className="mo-hover cursor-pointer rounded-lg border px-2 py-1 font-mono text-[11px]"
                style={{
                  backgroundColor: simModel === m ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor: simModel === m ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  color: simModel === m ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {m}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSimHasTools((v) => !v)}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: simHasTools ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                borderColor: simHasTools ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                color: simHasTools ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {t('autopilot.toolsToggle', {
                state: simHasTools ? t('autopilot.toolsYes') : t('autopilot.toolsNo'),
              })}
            </button>
          </div>

          <button
            type="button"
            data-testid="autopilot-sim-run"
            onClick={() => void handleSimulate()}
            disabled={simulating || !simPrompt.trim()}
            className="mo-hover cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            {simulating ? t('autopilot.simulatingBtn') : t('autopilot.simulateBtn')}
          </button>
        </div>

        {decision && (
          <div
            data-testid="autopilot-sim-result"
            className="space-y-2 rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: decision.privacyTriggered ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {decision.privacyTriggered && <Lock className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />}
                <span className="font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {decision.recommendedModel}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {tierBadge(decision.tier)}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('autopilot.complexityLabel', { level: complexityLabel(decision.complexity) })}
                </span>
                {decision.budgetEnforced && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'rgba(239,68,68,0.14)', color: '#ef4444' }}
                  >
                    {t('autopilot.budgetEnforcedBadge')}
                  </span>
                )}
                {decision.dlpAction && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'rgba(59,130,246,0.14)', color: '#2563eb' }}
                  >
                    DLP: {decision.dlpAction}
                  </span>
                )}
              </div>
              <div className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                {formatUsdCost(decision.estimatedActualCostUsd)}{' '}
                <span style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('autopilot.vsBaseline', {
                    baseline: formatUsdCost(decision.estimatedBaselineCostUsd),
                    saved: formatUsdCost(decision.estimatedSavedUsd),
                  })}
                </span>
              </div>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
              {localizeReason(decision.reason)}
            </p>
            {decision.privacySignals.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {decision.privacySignals.map((sig) => (
                  <span
                    key={sig}
                    className="rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--mo-bg-elevated)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {sig}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent Ledger Events */}
      {summary && summary.recentEvents.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('autopilot.recentEvents')}
          </div>
          <div className="space-y-1.5">
            {summary.recentEvents.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {ev.model}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px]"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {tierBadge(ev.tier)}
                  </span>
                  <span className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {localizeReason(ev.reason)}
                  </span>
                </div>
                <div className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                  {formatUsdCost(ev.actualCostUsd)}{' '}
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    (-{formatUsdCost(ev.savedUsd)})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
