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
  type CostAutopilotConfig,
} from '../../lib/costAutopilot';
import type { LocalEndpointStatus } from './types';
import { formatUsdCost } from '../workspace/sessionTelemetry';

const USD_TO_CNY = 7.2;

const MODE_OPTIONS: Array<{
  id: AutopilotMode;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  badgeEn: string;
  badgeZh: string;
}> = [
  {
    id: 'balanced',
    titleEn: 'Balanced Autopilot',
    titleZh: '均衡',
    descEn: 'Choose a local, economy or frontier model based on task complexity.',
    descZh: '按任务复杂度选择本地模型、经济型云模型或旗舰模型。',
    badgeEn: 'Recommended',
    badgeZh: '推荐',
  },
  {
    id: 'max_savings',
    titleEn: 'Max Savings',
    titleZh: '成本优先',
    descEn: 'Prefer local and lower-cost cloud models. Costs depend on usage and provider rates.',
    descZh: '优先使用本地模型或价格较低的云模型。实际费用取决于用量和供应商定价。',
    badgeEn: 'Economy',
    badgeZh: '经济',
  },
  {
    id: 'privacy_first',
    titleEn: 'Privacy First',
    titleZh: '隐私优先',
    descEn: 'Prefer an available local model. Remove secrets and check the endpoint before sending.',
    descZh: '优先使用可用的本地模型。发送前请移除密钥，并确认实际调用的服务。',
    badgeEn: 'Local first',
    badgeZh: '本地优先',
  },
  {
    id: 'max_quality',
    titleEn: 'Max Quality',
    titleZh: '质量优先',
    descEn: 'Prefer the selected frontier model. Check local routing rules for sensitive content.',
    descZh: '优先使用所选旗舰模型。需要限制敏感内容的去向时，请检查下方的本地处理设置。',
    badgeEn: 'Frontier',
    badgeZh: '旗舰优先',
  },
];

const SIMULATOR_MODELS = ['claude-opus-5-5', 'gpt-6.3-astra', 'claude-sonnet-5-5'];

export function CostAutopilotPanel({
  rustBridgeHealthy,
  localEndpoints,
}: {
  rustBridgeHealthy: boolean;
  localEndpoints: LocalEndpointStatus[];
}) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [summary, setSummary] = useState<AutopilotSummary | null>(null);
  const [fromBridge, setFromBridge] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [budgetDraft, setBudgetDraft] = useState<string>('30');

  const [simPrompt, setSimPrompt] = useState<string>('Say hello in three words');
  const [simModel, setSimModel] = useState<string>('claude-opus-5-5');
  const [simHasTools, setSimHasTools] = useState<boolean>(false);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [decision, setDecision] = useState<AutopilotRouteDecision | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await costAutopilotApi.getSummary();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
      setBudgetDraft(String(res.summary.config.monthlyBudgetUsd));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const applyConfigPatch = async (patch: Partial<CostAutopilotConfig>) => {
    if (!summary) return;
    const nextConfig: CostAutopilotConfig = {
      ...summary.config,
      ...patch,
    };
    setSaving(true);
    setSummary((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    try {
      const res = await costAutopilotApi.updateConfig(nextConfig);
      setFromBridge(res.fromBridge);
      const fresh = await costAutopilotApi.getSummary();
      setSummary(fresh.summary);
      setFromBridge(fresh.fromBridge);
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
    try {
      const result = await costAutopilotApi.decideRoute({
        prompt: promptText,
        requestedModel: modelId,
        hasTools: toolsFlag,
        hasImages: false,
      });
      setDecision(result);
    } finally {
      setSimulating(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const res = await costAutopilotApi.resetLedger();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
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
        return isZh ? '本地模型 · $0' : 'Local model · $0';
      case 'semantic-cache':
        return isZh ? '语义缓存 · $0' : 'Semantic Cache · $0';
      case 'economy-cloud':
        return isZh ? '经济云 · 低成本' : 'Economy Cloud';
      default:
        return isZh ? '旗舰云' : 'Frontier Cloud';
    }
  };

  const complexityLabel = (c: string) => {
    if (!isZh) return c;
    if (c === 'simple') return '简单';
    if (c === 'medium') return '中等';
    if (c === 'complex') return '复杂';
    return c;
  };

  const localizeReason = (raw: string): string => {
    if (!isZh) return raw;
    if (raw.startsWith('Privacy lock engaged')) {
      const m = raw.match(/\(([^)]+)\)/);
      return `已触发隐私保护锁定（${m?.[1] ?? '敏感信号'}）：强制路由至本地运行时处理。`;
    }
    if (raw.startsWith('Privacy lock triggered')) {
      const m = raw.match(/\(([^)]+)\)/);
      return `检测到隐私信号（${m?.[1] ?? '敏感内容'}）：建议启动本地 Ollama / LM Studio 后执行。`;
    }
    const table: Record<string, string> = {
      'Cost Autopilot is paused; honoring requested model directly.':
        '智能算力路由已暂停，直接沿用当前所选模型执行。',
      'Matched Rust semantic cache; zero upstream token spend.':
        '命中本地语义缓存，本次调用零云端 Token 开销。',
      'Served from Rust semantic cache ($0)':
        '命中本地语义缓存（$0 开销）',
      'Privacy lock pinned sensitive turn to local runtime':
        '隐私锁定已将敏感轮次固定至本地模型运行',
      'Executed on local runtime ($0 cloud spend)':
        '由本地模型直接执行（$0 云端费用）',
      'Routed via economy cloud tier (~85% cheaper than frontier)':
        '已分流至高性价比经济云端层（较旗舰模型节省约 85%）',
      'Dispatched on frontier model tier':
        '已分配至旗舰推理云端模型层处理',
      'Max Quality mode keeps your selected frontier model without cost downgrade.':
        '质量优先模式：保留所选旗舰模型，不进行降档分流。',
      'Privacy-First mode routes workloads through your local model runtime at $0 cost.':
        '隐私优先模式：工作负载全部路由至本地模型执行（$0 开销）。',
      'No local runtime online; falling back to lowest-cost economy cloud tier.':
        '当前未检测到在线本地运行时，自动回落至最低成本经济云端层。',
      'Max Savings offloaded prompt to discovered local runtime ($0 upstream cost).':
        '极限省费模式：已将简单请求分流至已发现的本地模型（零云端费用）。',
      'Max Savings routed multi-step/tool prompt to high-value economy cloud tier.':
        '极限省费模式：将多步工具请求路由至高性价比经济云端层。',
      'Max Savings selected economy cloud tier (10x cheaper than frontier baseline).':
        '极限省费模式：已启用经济云端层（成本约为旗舰基线的 1/10）。',
      'Balanced Autopilot matched a simple prompt to your local runtime at $0 cost.':
        '均衡路由模式：简单问答已匹配到本地模型直接处理（$0 费用）。',
      'Balanced Autopilot routed simple prompt to economy cloud tier (no local runtime online).':
        '均衡路由模式：未检测到本地在线运行时，简单问答分流至经济云端层。',
      'Balanced Autopilot preserved high-reasoning frontier tier for complex/tool workload.':
        '均衡路由模式：复杂任务或工具调用已自动保留旗舰高精度推理模型。',
      'Balanced Autopilot selected economy cloud tier for standard reasoning with ~85% savings.':
        '均衡路由模式：标准推理已选定高性价比经济云端层，预计节省约 85% 费用。',
    };
    return table[raw] ?? raw;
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
                {isZh ? '自动路由与费用估算' : 'Automatic routing and cost estimates'}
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
                {fromBridge
                  ? isZh
                    ? 'Rust 账本实时同步'
                    : 'Rust Ledger Synced'
                  : isZh
                    ? '离线策略缓存'
                    : 'Offline Policy Cache'}
              </span>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh
                ? '根据任务和下方规则选择模型。节省金额按旗舰模型的估算费用计算，实际扣费请查看供应商账单。'
                : 'Choose a routing policy for each type of task. Savings compare estimated costs with a frontier model. Check your provider’s invoice for charges.'}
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
            {config?.enabled
              ? isZh
                ? '自动路由已开启'
                : 'Autopilot On'
              : isZh
                ? '自动路由已暂停'
                : 'Autopilot Paused'}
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
            title={isZh ? '刷新账本' : 'Refresh ledger'}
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
            title={isZh ? '清空累计统计' : 'Reset savings ledger'}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isZh ? '清零统计' : 'Reset'}</span>
          </button>
        </div>
      </div>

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
            <span>{isZh ? '预计累计节省' : 'Estimated savings'}</span>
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
              ? isZh
                ? `较旗舰基线节省 ${summary.savingsPct}%`
                : `${summary.savingsPct}% saved vs ${config?.baselineModel ?? 'baseline'}`
              : isZh
                ? '等待首次桥接对话计费'
                : 'Awaiting bridged turns'}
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
            <span>{isZh ? '估算费用与旗舰模型对比' : 'Estimated cost vs frontier baseline'}</span>
            <Activity className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {formatUsdCost(totalActualUsd)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              / {formatUsdCost(totalBaselineUsd)}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {summary?.totalTurns ?? 0} {isZh ? '次调用' : 'metered turns'}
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
            <span>{isZh ? '本地运行与缓存命中' : 'Local & Cache Offload'}</span>
            <Cpu className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {(summary?.localTurns ?? 0) + (summary?.cacheHitTurns ?? 0)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '次 $0 执行' : 'zero-cost runs'}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh
              ? `本地在线 ${reachableLocals} · 缓存条目 ${summary?.cacheStats.entries ?? 0}`
              : `${reachableLocals} local online · ${summary?.cacheStats.entries ?? 0} cache entries`}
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
            <span>{isZh ? '敏感内容本地处理' : 'Local routing for sensitive data'}</span>
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {summary?.privacyPinnedTurns ?? 0}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '次触发本地处理规则' : 'rule matches'}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {config?.privacyPinLocal
              ? isZh
                ? '已启用密钥和内网 IP 检测'
                : 'Keys & private IPs pinned local'
              : isZh
                ? '本地处理规则已关闭'
                : 'Secret pinning disabled'}
          </div>
        </div>
      </div>

      {/* Monthly Budget Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="min-w-[220px] flex-1 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '本月云端预算使用情况' : 'Monthly Cloud Budget Cap'}
            </span>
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
                backgroundColor: 'var(--mo-accent-primary)',
              }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh ? '预算上限 ($)' : 'Cap ($)'}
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
            {isZh ? '应用' : 'Save'}
          </button>
        </div>
      </div>

      {/* 4 Routing Modes */}
      <div className="space-y-2">
        <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          {isZh ? '选择路由策略' : 'Routing preference'}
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
                    {isZh ? item.titleZh : item.titleEn}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-pill-bg)',
                      color: selected ? '#ffffff' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {isZh ? item.badgeZh : item.badgeEn}
                  </span>
                </div>
                <span className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {isZh ? item.descZh : item.descEn}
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
            labelEn: 'Offload simple prompts locally',
            labelZh: '简单任务优先使用本地模型',
          },
          {
            key: 'privacyPinLocal' as const,
            active: config?.privacyPinLocal ?? true,
            labelEn: 'Pin secrets & private IPs offline',
            labelZh: '检测到密钥或内网 IP 时仅在本地处理',
          },
          {
            key: 'semanticCacheEnabled' as const,
            active: config?.semanticCacheEnabled ?? true,
            labelEn: 'Reuse Rust semantic cache',
            labelZh: '复用已缓存的相似回答',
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
            <span className="min-w-0 leading-snug">{isZh ? rule.labelZh : rule.labelEn}</span>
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
              {isZh ? '试算一次请求' : 'Live Route & Cost Simulator'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh
                ? '用一段不含敏感信息的示例试算，查看会选哪个模型、触发了哪些规则，以及预计费用。'
                : 'Try a sample without private data to see the selected model, matching rules and estimated savings.'}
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
              {isZh ? '简单问答' : 'Simple Q&A'}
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
              {isZh ? '含密钥/内网IP' : 'Secret / IP Key'}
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
              {isZh ? '复杂架构 + 工具' : 'Complex + Tools'}
            </button>
          </div>
        </div>

        <textarea
          data-testid="autopilot-sim-input"
          rows={2}
          value={simPrompt}
          onChange={(e) => setSimPrompt(e.target.value)}
          placeholder={isZh ? '输入测试提示词...' : 'Enter a prompt to preview routing decision...'}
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
              {isZh ? '原计划模型:' : 'Requested:'}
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
              {isZh ? `工具调用: ${simHasTools ? '有' : '无'}` : `Tools: ${simHasTools ? 'Yes' : 'No'}`}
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
            {simulating
              ? isZh
                ? '评估中...'
                : 'Simulating...'
              : isZh
                ? '预览路由决策'
                : 'Simulate Route'}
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
                  {isZh ? `复杂度：${complexityLabel(decision.complexity)}` : `complexity: ${decision.complexity}`}
                </span>
              </div>
              <div className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                {formatUsdCost(decision.estimatedActualCostUsd)}{' '}
                <span style={{ color: 'var(--mo-fg-muted)' }}>
                  {isZh ? '对比基线' : 'vs'} {formatUsdCost(decision.estimatedBaselineCostUsd)} ({isZh ? '省' : 'save'}{' '}
                  {formatUsdCost(decision.estimatedSavedUsd)})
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
            {isZh ? '最近自动分流明细 (最近 6 条)' : 'Recent Metered Turns (Latest 6)'}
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
