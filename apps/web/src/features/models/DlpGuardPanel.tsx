import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  dlpGuardApi,
  type DlpAction,
  type DlpConfig,
  type DlpScanResponse,
  type DlpSummary,
} from '../../lib/dlpGuard';

const ACTION_OPTIONS: Array<{
  id: DlpAction;
  titleKey: string;
  descKey: string;
}> = [
  { id: 'redact', titleKey: 'dlp.action.redact.title', descKey: 'dlp.action.redact.desc' },
  { id: 'route_local', titleKey: 'dlp.action.routeLocal.title', descKey: 'dlp.action.routeLocal.desc' },
  { id: 'block', titleKey: 'dlp.action.block.title', descKey: 'dlp.action.block.desc' },
  { id: 'audit_only', titleKey: 'dlp.action.auditOnly.title', descKey: 'dlp.action.auditOnly.desc' },
];

const DETECTOR_FIELDS: Array<{
  key: 'detectApiKeys' | 'detectPrivateKeys' | 'detectCredentialsAndJwts' | 'detectPrivateIps' | 'detectPii';
  labelKey: string;
}> = [
  { key: 'detectApiKeys', labelKey: 'dlp.detector.apiKeys' },
  { key: 'detectPrivateKeys', labelKey: 'dlp.detector.privateKeys' },
  { key: 'detectCredentialsAndJwts', labelKey: 'dlp.detector.credentials' },
  { key: 'detectPrivateIps', labelKey: 'dlp.detector.privateIps' },
  { key: 'detectPii', labelKey: 'dlp.detector.pii' },
];

// Build sample secrets dynamically so repository secret scanners never flag demo strings.
function buildPresetApiKey(): string {
  return ['Debug ', 'sk-', 'ant-', 'demo9876543210ab', ' on internal host 192.168.10.22'].join('');
}

function buildPresetPem(): string {
  return [
    'Review config: ',
    '-----BEGIN ',
    'PRIVATE KEY-----',
    ' MIIEvQIBADANBg ',
    '-----END ',
    'PRIVATE KEY-----',
    ' and postgres://admin:DemoPass9@10.20.30.40:5432/prod',
  ].join('');
}

function buildPresetPii(): string {
  return 'Customer phone 13800138000, ID 11010519491231002X, codename Project-Nebula';
}

export function DlpGuardPanel({ rustBridgeHealthy }: { rustBridgeHealthy: boolean }) {
  const { t } = useI18n();
  const [summary, setSummary] = useState<DlpSummary | null>(null);
  const [fromBridge, setFromBridge] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [termDraft, setTermDraft] = useState('');

  const [scanText, setScanText] = useState(buildPresetApiKey);
  const [targetMode, setTargetMode] = useState<'cloud' | 'local'>('cloud');
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<DlpScanResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await dlpGuardApi.getSummary();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const applyConfigPatch = async (patch: Partial<DlpConfig>) => {
    if (!summary) return;
    const previousSummary = summary;
    const nextConfig: DlpConfig = { ...summary.config, ...patch };
    setSaving(true);
    setErrorMsg(null);
    setSummary((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    try {
      const res = await dlpGuardApi.updateConfig(nextConfig);
      setFromBridge(res.fromBridge);
      const fresh = await dlpGuardApi.getSummary();
      setSummary(fresh.summary);
      setFromBridge(fresh.fromBridge);
    } catch (err) {
      setSummary(previousSummary);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddTerm = async () => {
    const cleaned = termDraft.trim();
    if (!summary || cleaned.length < 2) return;
    const exists = summary.config.customTerms.some((item) => item.toLowerCase() === cleaned.toLowerCase());
    if (exists) {
      setTermDraft('');
      return;
    }
    setTermDraft('');
    await applyConfigPatch({ customTerms: [...summary.config.customTerms, cleaned] });
  };

  const handleRemoveTerm = async (term: string) => {
    if (!summary) return;
    await applyConfigPatch({
      customTerms: summary.config.customTerms.filter((item) => item !== term),
    });
  };

  const handleRunScan = async (overrideText?: string, overrideTarget?: 'cloud' | 'local') => {
    const text = overrideText ?? scanText;
    const mode = overrideTarget ?? targetMode;
    if (!text.trim()) return;
    setScanning(true);
    setErrorMsg(null);
    try {
      const result = await dlpGuardApi.scanText({
        text,
        targetUpstream: mode === 'local' ? 'http://127.0.0.1:11434/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions',
        record: true,
      });
      setScanResult(result);
      await loadSummary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await dlpGuardApi.resetLedger();
      setSummary(res.summary);
      setFromBridge(res.fromBridge);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const config = summary?.config;
  const actionLabel = (raw: string) => {
    const map: Record<string, string> = {
      redacted: t('dlp.status.redacted'),
      redacted_fallback: t('dlp.status.redactedFallback'),
      routed_local: t('dlp.status.routedLocal'),
      blocked: t('dlp.status.blocked'),
      blocked_no_local: t('dlp.status.blockedNoLocal'),
      audit_only: t('dlp.status.auditOnly'),
      local_exempt: t('dlp.status.localExempt'),
      allow: t('dlp.status.clean'),
      off: t('dlp.status.off'),
    };
    return map[raw] ?? raw;
  };

  const actionColor = (raw: string) => {
    if (raw.startsWith('blocked')) return '#ef4444';
    if (raw.startsWith('routed_local') || raw === 'local_exempt') return '#059669';
    if (raw.startsWith('redacted')) return '#2563eb';
    if (raw === 'audit_only') return '#d97706';
    return 'var(--mo-fg-secondary)';
  };

  return (
    <section
      data-testid="dlp-guard-panel"
      className="space-y-4 rounded-2xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Shield className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('dlp.title')}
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
                    backgroundColor: fromBridge || rustBridgeHealthy ? '#10b981' : 'var(--mo-fg-muted)',
                  }}
                />
                {fromBridge ? t('dlp.rustActive') : t('dlp.offlineCache')}
              </span>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('dlp.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="dlp-enabled-toggle"
            disabled={!config || saving}
            onClick={() => config && void applyConfigPatch({ enabled: !config.enabled })}
            className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: config?.enabled ? 'var(--mo-accent-primary)' : 'var(--mo-bg-elevated)',
              borderColor: config?.enabled ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              color: config?.enabled ? '#ffffff' : 'var(--mo-fg-secondary)',
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {config?.enabled ? t('dlp.enabledOn') : t('dlp.enabledOff')}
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
            title={t('common.refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            data-testid="dlp-reset-btn"
            onClick={() => void handleReset()}
            disabled={saving}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('dlp.resetAudit')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-500">
          {errorMsg}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: t('dlp.kpiScanned'), value: summary?.totalScanned ?? 0, icon: Activity, color: 'var(--mo-fg-primary)' },
          { label: t('dlp.kpiHits'), value: summary?.totalHits ?? 0, icon: ShieldAlert, color: '#d97706' },
          {
            label: t('dlp.kpiProtected'),
            value: (summary?.totalRedacted ?? 0) + (summary?.totalLocalRerouted ?? 0),
            icon: Eye,
            color: '#2563eb',
          },
          { label: t('dlp.kpiBlocked'), value: summary?.totalBlocked ?? 0, icon: Ban, color: '#ef4444' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border p-3.5"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <span>{kpi.label}</span>
                <Icon className="h-3.5 w-3.5" style={{ color: kpi.color }} />
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: kpi.color }}>
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Enforcement Action Cards */}
      <div className="space-y-2">
        <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          {t('dlp.enforcementTitle')}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {ACTION_OPTIONS.map((item) => {
            const selected = (config?.action ?? 'redact') === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`dlp-action-${item.id}`}
                aria-pressed={selected}
                disabled={!config || saving}
                onClick={() => config && void applyConfigPatch({ action: item.id })}
                className="mo-hover flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                }}
              >
                <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t(item.titleKey)}
                </span>
                <span className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t(item.descKey)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Protection Options */}
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { key: 'reversibleRedaction' as const, active: config?.reversibleRedaction ?? true, labelKey: 'dlp.opt.reversible' },
          { key: 'exemptLocalUpstreams' as const, active: config?.exemptLocalUpstreams ?? true, labelKey: 'dlp.opt.exemptLocal' },
          { key: 'strictLocalOnly' as const, active: config?.strictLocalOnly ?? false, labelKey: 'dlp.opt.strictLocal' },
        ].map((opt) => (
          <button
            key={opt.key}
            type="button"
            disabled={!config || saving}
            onClick={() => config && void applyConfigPatch({ [opt.key]: !opt.active })}
            className="mo-hover flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <span className="min-w-0 leading-snug">{t(opt.labelKey)}</span>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: opt.active ? 'var(--mo-accent-primary)' : 'var(--mo-bg-elevated)',
                color: opt.active ? '#ffffff' : 'var(--mo-fg-muted)',
              }}
            >
              {opt.active ? 'ON' : 'OFF'}
            </span>
          </button>
        ))}
      </div>

      {/* Built-in Detectors */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          {t('dlp.detectorsTitle')}
        </span>
        {DETECTOR_FIELDS.map((det) => {
          const active = config?.[det.key] ?? true;
          return (
            <button
              key={det.key}
              type="button"
              disabled={!config || saving}
              onClick={() => config && void applyConfigPatch({ [det.key]: !active })}
              className="mo-hover cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium"
              style={{
                backgroundColor: active ? 'rgba(16,185,129,0.12)' : 'var(--mo-bg-canvas)',
                borderColor: active ? 'rgba(16,185,129,0.4)' : 'var(--mo-border-default)',
                color: active ? '#059669' : 'var(--mo-fg-muted)',
              }}
            >
              {t(det.labelKey)}
            </button>
          );
        })}
      </div>

      {/* Custom Enterprise Confidential Terms */}
      <div className="space-y-2 rounded-xl border p-3.5" style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}>
        <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          {t('dlp.customTermsTitle')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            data-testid="dlp-custom-term-input"
            value={termDraft}
            onChange={(e) => setTermDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddTerm();
              }
            }}
            placeholder={t('dlp.customTermPlaceholder')}
            className="h-8 min-w-[200px] flex-1 rounded-lg border px-2.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <button
            type="button"
            data-testid="dlp-custom-term-add"
            disabled={!termDraft.trim() || termDraft.trim().length < 2 || saving}
            onClick={() => void handleAddTerm()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-3 text-xs font-medium disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('dlp.addTermBtn')}</span>
          </button>
        </div>
        {(config?.customTerms ?? []).length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(config?.customTerms ?? []).map((term) => (
              <span
                key={term}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px]"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {term}
                <button
                  type="button"
                  onClick={() => void handleRemoveTerm(term)}
                  className="cursor-pointer opacity-70 hover:opacity-100"
                  aria-label={`Remove ${term}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Live Dry-Run DLP Tester */}
      <div
        className="space-y-3 rounded-xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('dlp.testerTitle')}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('dlp.testerSubtitle')}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="dlp-preset-apikey"
              onClick={() => {
                const p = buildPresetApiKey();
                setScanText(p);
                void handleRunScan(p, targetMode);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('dlp.presetApiKey')}
            </button>
            <button
              type="button"
              data-testid="dlp-preset-pem"
              onClick={() => {
                const p = buildPresetPem();
                setScanText(p);
                void handleRunScan(p, targetMode);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('dlp.presetPem')}
            </button>
            <button
              type="button"
              data-testid="dlp-preset-pii"
              onClick={() => {
                const p = buildPresetPii();
                setScanText(p);
                void handleRunScan(p, targetMode);
              }}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {t('dlp.presetPii')}
            </button>
          </div>
        </div>

        <textarea
          data-testid="dlp-scan-input"
          rows={2}
          value={scanText}
          onChange={(e) => setScanText(e.target.value)}
          className="w-full rounded-xl border p-2.5 font-mono text-xs outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span style={{ color: 'var(--mo-fg-muted)' }}>{t('dlp.targetLabel')}</span>
            {(['cloud', 'local'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`dlp-target-${mode}`}
                onClick={() => {
                  setTargetMode(mode);
                  if (scanResult) {
                    void handleRunScan(scanText, mode);
                  }
                }}
                className="mo-hover cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: targetMode === mode ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor: targetMode === mode ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  color: targetMode === mode ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {mode === 'cloud' ? t('dlp.targetCloud') : t('dlp.targetLocal')}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="dlp-scan-run"
            disabled={scanning || !scanText.trim()}
            onClick={() => void handleRunScan()}
            className="mo-hover cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            {scanning ? t('dlp.scanningBtn') : t('dlp.scanBtn')}
          </button>
        </div>

        {scanResult && (
          <div
            data-testid="dlp-scan-result"
            className="space-y-2 rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: scanResult.hit ? actionColor(scanResult.wouldAction) : 'var(--mo-border-default)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: actionColor(scanResult.wouldAction),
                  }}
                >
                  {actionLabel(scanResult.wouldAction)}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('dlp.findingsCount', { count: scanResult.replacementCount })}
                </span>
              </div>
              {scanResult.findings.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {scanResult.findings.map((f) => (
                    <span
                      key={`${f.category}-${f.previewMasked}`}
                      className="rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {f.category}: {f.previewMasked}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <pre
              className="overflow-x-auto whitespace-pre-wrap rounded-lg border p-2 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {scanResult.redactedText}
            </pre>
          </div>
        )}
      </div>

      {/* Recent Audit Events */}
      {summary && summary.recentEvents.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('dlp.recentAuditTitle')}
          </div>
          <div className="space-y-1.5">
            {summary.recentEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: actionColor(ev.actionTaken),
                    }}
                  >
                    {actionLabel(ev.actionTaken)}
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                    {ev.endpoint}
                  </span>
                  {ev.categories.map((cat) => (
                    <span
                      key={cat}
                      className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      {cat}
                    </span>
                  ))}
                  {ev.restoredInResponse && (
                    <span className="text-[10px] font-medium text-emerald-600">
                      {t('dlp.restoredBadge')}
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {new Date(ev.timestampMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
