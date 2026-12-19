import { useState } from 'react';
import { Activity, ArrowDownUp, Coins, Cpu, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { CostAutopilotPanel } from './CostAutopilotPanel';
import { DlpGuardPanel } from './DlpGuardPanel';
import { ProviderLogo } from './ProviderLogo';
import type { LocalEndpointStatus, UsageSummaryView } from './types';

export interface RailRouteSummary {
  id: string;
  name: string;
  brand: string;
  modelCount: number;
  connected: boolean;
}

const STRATEGY_STORAGE_KEY = 'mateone.models.routingStrategy';

export function SmartRoutingPane({
  rustBridgeHealthy,
  orderedProviders,
  localEndpoints,
  usage,
  onSelectProvider,
}: {
  rustBridgeHealthy: boolean;
  orderedProviders: RailRouteSummary[];
  localEndpoints: LocalEndpointStatus[];
  usage: UsageSummaryView | null;
  onSelectProvider: (id: string) => void;
}) {
  const { t } = useI18n();
  const [strategy, setStrategy] = useState<'balanced' | 'latency' | 'cost' | 'round_robin'>(() => {
    try {
      const saved = localStorage.getItem(STRATEGY_STORAGE_KEY);
      if (saved === 'balanced' || saved === 'latency' || saved === 'cost' || saved === 'round_robin') {
        return saved;
      }
    } catch {
      // ignore storage failures
    }
    return 'balanced';
  });

  const chooseStrategy = (next: 'balanced' | 'latency' | 'cost' | 'round_robin') => {
    setStrategy(next);
    try {
      localStorage.setItem(STRATEGY_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  };

  const strategies: Array<{ id: 'balanced' | 'latency' | 'cost' | 'round_robin'; label: string; desc: string }> = [
    { id: 'balanced', label: t('models.routeBalanced'), desc: t('models.routeBalancedDesc') },
    { id: 'latency', label: t('models.routeLatency'), desc: t('models.routeLatencyDesc') },
    { id: 'cost', label: t('models.routeCost'), desc: t('models.routeCostDesc') },
    { id: 'round_robin', label: t('models.routeRoundRobin'), desc: t('models.routeRoundRobinDesc') },
  ];

  const totalCostUsd = usage ? (usage.totalCostUsdMicros / 1_000_000).toFixed(4) : '0.0000';

  return (
    <div className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl border"
            style={{ backgroundColor: 'var(--mo-pill-bg)', borderColor: 'var(--mo-border-default)' }}
          >
            <Sparkles className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
          </span>
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('models.smartRouting')}
            </h2>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.smartRoutingSubtitle')}
            </p>
          </div>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${rustBridgeHealthy ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {rustBridgeHealthy ? t('models.bridgeOnline') : t('models.bridgeFallback')}
        </span>
      </div>

      {/* Cost Autopilot & Live Savings Dashboard */}
      <CostAutopilotPanel rustBridgeHealthy={rustBridgeHealthy} localEndpoints={localEndpoints} />

      {/* Outbound DLP Gateway */}
      <DlpGuardPanel rustBridgeHealthy={rustBridgeHealthy} />

      {/* Strategy selector */}
      <div
        className="rounded-xl border p-4"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="mb-2.5 flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
          <ArrowDownUp className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>{t('models.routeStrategyTitle')}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {strategies.map((s) => {
            const active = strategy === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => chooseStrategy(s.id)}
                className="cursor-pointer rounded-xl border p-3 text-left transition-colors"
                style={{
                  borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-composer-bg)',
                }}
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {s.label}
                </div>
                <div className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {s.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Failover Priority Order synced with Left Rail */}
      <div
        className="rounded-xl border p-4"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="mb-2.5 flex items-center justify-between text-xs">
          <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('models.failoverOrder')}
          </span>
          <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.dragHint')}
          </span>
        </div>
        <div className="space-y-1.5">
          {orderedProviders.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectProvider(item.id)}
              className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
            >
              <span className="flex items-center gap-2.5">
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                >
                  {idx + 1}
                </span>
                <ProviderLogo brand={item.brand} label={item.name} size={16} />
                <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {item.name}
                </span>
              </span>
              <span className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <span>{item.modelCount} {t('models.modelsUnit')}</span>
                <span className={`h-1.5 w-1.5 rounded-full ${item.connected ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Runtime endpoints + Token usage */}
      <div className="grid gap-4 md:grid-cols-2">
        <div
          className="rounded-xl border p-4"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="mb-2.5 flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            <Cpu className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('models.localRuntimes')}</span>
          </div>
          {localEndpoints.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.noLocalDetected')}
            </p>
          ) : (
            <div className="space-y-1.5">
              {localEndpoints.map((ep) => (
                <div
                  key={`${ep.runtime}-${ep.baseUrl}`}
                  className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                >
                  <div className="min-w-0">
                    <span className="font-medium uppercase">{ep.runtime}</span>
                    <span className="ml-2 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {ep.baseUrl}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                    <span className={`h-1.5 w-1.5 rounded-full ${ep.reachable ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                    {ep.reachable ? `${ep.modelCount}` : t('models.offline')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="mb-2.5 flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            <Coins className="h-3.5 w-3.5 text-amber-500" />
            <span>{t('models.usageCostTitle')}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}>
              <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>{t('models.requestsLabel')}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums">
                {usage?.totalRequests ?? 0}
              </div>
            </div>
            <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}>
              <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>{t('models.estimatedCost')}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums">${totalCostUsd}</div>
            </div>
            <div className="col-span-2 flex items-center justify-between rounded-lg border px-2.5 py-2 text-[11px]" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}>
              <span className="flex items-center gap-1.5" style={{ color: 'var(--mo-fg-muted)' }}>
                <Activity className="h-3 w-3" />
                In {(usage?.totalInputTokens ?? 0).toLocaleString()} · Out {(usage?.totalOutputTokens ?? 0).toLocaleString()}
              </span>
              <span className="tabular-nums" style={{ color: 'var(--mo-fg-secondary)' }}>
                Cache {(usage?.totalCacheReadTokens ?? 0).toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
