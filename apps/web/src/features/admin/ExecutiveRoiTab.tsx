import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { costAutopilotApi } from '../../lib/costAutopilot';
import { dlpGuardApi } from '../../lib/dlpGuard';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import {
  executiveRoiApi,
  type ExecutiveRoiSnapshot,
  type LiveFinOpsInputs,
  type MarkdownReportExport,
} from '../../lib/enterpriseP2';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useI18n } from '../../i18n';

export function ExecutiveRoiTab() {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<ExecutiveRoiSnapshot | null>(null);
  const [inputsCache, setInputsCache] = useState<LiveFinOpsInputs>({
    actualUsd: 0,
    baselineUsd: 0,
    savedUsd: 0,
    cacheHitRatePct: 0,
    dlpHits: 0,
    dlpBlocked: 0,
  });
  const [report, setReport] = useState<MarkdownReportExport | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadRoi = useCallback(async (opts?: { reportTelemetry?: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const [apRes, dlpRes] = await Promise.all([
        costAutopilotApi.getSummary(),
        dlpGuardApi.getSummary(),
      ]);
      const liveInputs: LiveFinOpsInputs = {
        actualUsd: apRes.summary.totalActualUsd ?? 0,
        baselineUsd: apRes.summary.totalBaselineUsd ?? 0,
        savedUsd: apRes.summary.totalSavedUsd ?? 0,
        cacheHitRatePct: apRes.summary.cacheHitRatePct ?? 0,
        dlpHits: dlpRes.summary.totalHits ?? 0,
        dlpBlocked: dlpRes.summary.totalBlocked ?? 0,
      };
      setInputsCache(liveInputs);
      if (opts?.reportTelemetry !== false) {
        void executiveRoiApi.reportTelemetry(liveInputs).catch(() => {});
      }
      const snap = await executiveRoiApi.getSummary(liveInputs);
      setSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Executive ROI');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoi({ reportTelemetry: true });
  }, [loadRoi]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.roi.updated' || detail?.topic === 'enterprise.governance.updated') {
        void loadRoi({ reportTelemetry: false });
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadRoi]);

  const handleExportReport = async () => {
    setExporting(true);
    setError(null);
    try {
      const exported = await executiveRoiApi.exportReport(inputsCache);
      setReport(exported);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleDownload = () => {
    if (!report) return;
    const blob = new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div data-testid="executive-roi-tab" className="space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Sparkles className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('roi.title')}</span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('roi.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadRoi({ reportTelemetry: true })}
            disabled={loading}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </button>
          <button
            type="button"
            data-testid="roi-export-btn"
            disabled={exporting}
            onClick={() => void handleExportReport()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{exporting ? t('roi.exportingBtn') : t('roi.exportBtn')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {/* 4 Executive KPI Cards */}
      <div data-testid="roi-kpi-grid" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: t('roi.kpiAnnualSavings'),
            value: `$${(snapshot?.estimatedAnnualSavingsUsd ?? 0).toFixed(2)}`,
            sub: t('roi.kpiSavingsRate', { pct: snapshot?.savingsPct ?? 0 }),
            icon: TrendingDown,
            color: '#059669',
          },
          {
            label: t('roi.kpiSurvival'),
            value: `${snapshot?.code14DaySurvivalRatePct ?? 0}%`,
            sub: t('roi.kpiAcceptance', { pct: snapshot?.aiCodeAcceptanceRatePct ?? 0 }),
            icon: Zap,
            color: 'var(--mo-fg-primary)',
          },
          {
            label: t('roi.kpiPrCycle'),
            value: `-${snapshot?.avgPrCycleReductionPct ?? 0}%`,
            sub: t('roi.kpiPipelines', {
              runs: snapshot?.autonomousPipelineRuns ?? 0,
              offload: snapshot?.offloadedComputeJobs ?? 0,
            }),
            icon: Sparkles,
            color: '#2563eb',
          },
          {
            label: t('roi.kpiSecurity'),
            value: `${snapshot?.dlpProtectedEvents ?? 0} / ${snapshot?.dlpBlockedEvents ?? 0}`,
            sub: t('roi.kpiOrgBrain', { count: snapshot?.sharedOrgMemoriesCount ?? 0 }),
            icon: ShieldCheck,
            color: '#059669',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border p-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <span>{kpi.label}</span>
                <Icon className="h-3.5 w-3.5" style={{ color: kpi.color }} />
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold" style={{ color: kpi.color }}>
                {kpi.value}
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {kpi.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Department ROI Table */}
      <div
        data-testid="roi-dept-table"
        className="overflow-hidden rounded-2xl border"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="border-b px-4 py-3 text-xs font-semibold" style={{ borderColor: 'var(--mo-border-default)' }}>
          {t('roi.deptTitle')}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
              <tr>
                <th className="px-4 py-2 font-medium">{t('roi.colDept')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colSeats')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colHours')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colValue')}</th>
              </tr>
            </thead>
            <tbody>
              {(snapshot?.departments ?? []).map((row) => (
                <tr key={row.department} className="border-t" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <td className="px-4 py-2.5 font-medium">{row.department}</td>
                  <td className="px-4 py-2.5 font-mono">{row.activeSeats}</td>
                  <td className="px-4 py-2.5 font-mono">{row.savedHoursMonthly.toFixed(1)} h</td>
                  <td className="px-4 py-2.5 font-mono text-emerald-600">${row.estimatedSavingsUsd.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Model Cost-Effectiveness Leaderboard */}
      <div
        data-testid="roi-model-table"
        className="overflow-hidden rounded-2xl border"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="border-b px-4 py-3 text-xs font-semibold" style={{ borderColor: 'var(--mo-border-default)' }}>
          {t('roi.modelTitle')}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
              <tr>
                <th className="px-4 py-2 font-medium">{t('roi.colModel')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colTier')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colCost')}</th>
                <th className="px-4 py-2 font-medium">{t('roi.colRole')}</th>
              </tr>
            </thead>
            <tbody>
              {(snapshot?.modelLeaderboard ?? []).map((row) => (
                <tr key={row.modelId} className="border-t" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <td className="px-4 py-2.5 font-mono font-medium">{row.modelId}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded-full px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                      {row.tier}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono">${row.avgCostPer1kUsd.toFixed(5)}</td>
                  <td className="px-4 py-2.5" style={{ color: 'var(--mo-fg-secondary)' }}>{row.recommendedRole}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Markdown Report Preview */}
      {report && (
        <div
          data-testid="roi-report-preview"
          className="space-y-2 rounded-2xl border p-4"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-accent-primary)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold">{report.filename}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await copyTextToClipboard(report.markdown);
                  setCopied(true);
                  if (copyTimerRef.current !== null) {
                    window.clearTimeout(copyTimerRef.current);
                  }
                  copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
                }}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px]"
                style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t('roi.copiedBtn') : t('roi.copyBtn')}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px]"
                style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
              >
                <Download className="h-3 w-3" />
                <span>{t('roi.downloadBtn')}</span>
              </button>
            </div>
          </div>
          <pre
            className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          >
            {report.markdown}
          </pre>
        </div>
      )}
    </div>
  );
}
