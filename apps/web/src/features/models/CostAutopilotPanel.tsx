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
    titleZh: '均衡自动驾驶',
    descEn: 'Simple Q&A runs locally ($0); standard tasks use economy cloud; complex tasks use frontier.',
    descZh: '简单问答走本地免费 ($0)，常规任务走经济云，复杂架构保留旗舰模型。',
    badgeEn: 'Recommended',
    badgeZh: '推荐',
  },
  {
    id: 'max_savings',
    titleEn: 'Max Savings',
    titleZh: '极致省钱',
    descEn: 'Aggressively prioritizes local runtimes and lowest-cost economy tiers (~90% cheaper).',
    descZh: '优先全量卸载至本地与高性价比经济云模型，综合成本直降约 90%。',
    badgeEn: '~90% off',
    badgeZh: '省 ~90%',
  },
  {
    id: 'privacy_first',
    titleEn: 'Privacy First',
    titleZh: '隐私优先',
    descEn: 'Keeps workloads on local runtimes whenever online and strictly locks keys/PII offline.',
    descZh: '本地引擎在线即优先本地执行，检测到密钥或内网 IP 强制锁死离线。',
    badgeEn: 'Zero Leak',
    badgeZh: '零外泄',
  },
  {
    id: 'max_quality',
    titleEn: 'Max Quality',
    titleZh: '旗舰质量',
    descEn: 'Keeps requested frontier models while still blocking accidental plaintext secrets.',
    descZh: '始终保留所选旗舰模型质量，同时保留明文密钥防外泄保护。',
    badgeEn: 'Frontier',
    badgeZh: '旗舰优先',
  },
];

const SIMULATOR_MODELS = ['claude-sonnet-4-6', 'gpt-5', 'claude-opus-4-6'];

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
  const [simModel, setSimModel] = useState<string>('claude-sonnet-4-6');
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

  const handleSimulate = async (overridePrompt?: string, overrideTools?: boolean) => {
    const promptText = overridePrompt ?? simPrompt;
    const toolsFlag = overrideTools ?? simHasTools;
    if (!promptText.trim()) return;
    setSimulating(true);
    try {
      const result = await costAutopilotApi.decideRoute({
        prompt: promptText,
        requestedModel: simModel,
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
        return isZh ? '本地免费 · $0' : 'Local Free · $0';
      case 'semantic-cache':
        return isZh ? '语义缓存 · $0' : 'Semantic Cache · $0';
      case 'economy-cloud':
        return isZh ? '经济云 · 低成本' : 'Economy Cloud';
      default:
        return isZh ? '旗舰云' : 'Frontier Cloud';
    }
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
                {isZh ? 'AI 算力成本自动驾驶 & 节省看板' : 'AI Compute & Cost Autopilot'}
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
                ? '按提示词复杂度与隐私信号自动在本地引擎、经济云与旗舰模型间分流，并复用 Rust 语义缓存降本。'
                : 'Automatically routes prompts across local runtimes, economy tiers, and frontier models while pinning secrets offline.'}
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
                ? '自动驾驶运行中'
                : 'Autopilot On'
              : isZh
                ? '自动驾驶已暂停'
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
            <span>{isZh ? '累计为您节省' : 'Cumulative Saved'}</span>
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
            <span>{isZh ? '实际花费 vs 旗舰基线' : 'Actual vs Frontier Baseline'}</span>
            <Activity className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {formatUsdCost(totalActualUsd)}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              / {formatUsdCost(totalBaselineUsd)}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {summary?.totalTurns ?? 0} {isZh ? '轮已统计调用' : 'metered turns'}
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
            <span>{isZh ? '本地零成本 & 缓存分流' : 'Local & Cache Offload'}</span>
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
            <span>{isZh ? '隐私离线锁保护' : 'Privacy Lock Shield'}</span>
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          </div>
          <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {summary?.privacyPinnedTurns ?? 0}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '次防外泄拦截' : 'protected turns'}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
            {config?.privacyPinLocal
              ? isZh
                ? '密钥/内网IP自动锁本地'
                : 'Keys & private IPs pinned local'
              : isZh
                ? '密钥防外泄已关闭'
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
              {isZh ? '月度云端预算水位' : 'Monthly Cloud Budget Cap'}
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
          {isZh ? '自动驾驶路由模式（修改后实时持久化到 Rust 引擎）' : 'Autopilot Routing Mode (Persisted in Rust Bridge)'}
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
            labelZh: '简单任务优先走本地免费引擎',
          },
          {
            key: 'privacyPinLocal' as const,
            active: config?.privacyPinLocal ?? true,
            labelEn: 'Pin secrets & private IPs offline',
            labelZh: '密钥与内网 IP 强制锁死本地',
          },
          {
            key: 'semanticCacheEnabled' as const,
            active: config?.semanticCacheEnabled ?? true,
            labelEn: 'Reuse Rust semantic cache',
            labelZh: '命中语义缓存免扣 Token',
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
            <span className="truncate">{isZh ? rule.labelZh : rule.labelEn}</span>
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
              {isZh ? '实时路由决策模拟器' : 'Live Route & Cost Simulator'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh
                ? '测试输入一段提示词，实时查看 Rust Autopilot 的目标模型选择、隐私触发信号和单轮预估省钱比例。'
                : 'Preview which model Rust Autopilot picks, whether privacy pinning triggers, and how much you save per turn.'}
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
                onClick={() => setSimModel(m)}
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
                  complexity: {decision.complexity}
                </span>
              </div>
              <div className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                {formatUsdCost(decision.estimatedActualCostUsd)}{' '}
                <span style={{ color: 'var(--mo-fg-muted)' }}>
                  vs {formatUsdCost(decision.estimatedBaselineCostUsd)} ({isZh ? '省' : 'save'}{' '}
                  {formatUsdCost(decision.estimatedSavedUsd)})
                </span>
              </div>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
              {decision.reason}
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
                    {ev.reason}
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
