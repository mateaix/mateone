import { useState } from 'react';
import { Bug, Check, Copy, Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiButton } from '../../components/ui';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  fetchDiagnosticBundle,
  type DiagnosticBundleResponse,
} from '../../lib/engineeringApi';

export function redactClientSideText(input: string): string {
  return input
    .replace(/\b(?:sk-ant-|sk-proj-|sk-|ghp_|github_pat_|glpat-|xox[bp]-|AIza)[A-Za-z0-9._-]{8,}/g, '[redacted-secret]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{10,}/gi, 'Bearer [redacted-token]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted-jwt]');
}

export function formatDiagnosticSummaryText(bundle: DiagnosticBundleResponse): string {
  const installedClis = bundle.localCliSummary
    .filter((c) => c.installed)
    .map((c) => `${c.kind}(${c.version || 'unknown'}${c.loggedIn ? ', auth' : ''})`)
    .join(', ');

  return redactClientSideText(
    [
      `MateOne Diagnostic Summary`,
      `Generated: ${new Date(bundle.generatedAtMs).toISOString()}`,
      `App: v${bundle.appVersion} | OS: ${bundle.os}/${bundle.arch}`,
      `Daemon PID: ${bundle.daemonPid} | RSS: ${bundle.daemonMemoryMb.toFixed(1)} MB`,
      `Active turns: ${bundle.inFlightTurns} | Warm pools: ACP=${bundle.idleAcpProcesses}, Codex=${bundle.idleCodexProcesses}`,
      `Local sessions: ${bundle.localSessionsCount}`,
      `Detected CLIs: ${installedClis || 'none'}`,
      bundle.recentDaemonLogLines.length > 0
        ? `Recent daemon logs (${bundle.recentDaemonLogLines.length} lines):\n${bundle.recentDaemonLogLines.slice(-15).join('\n')}`
        : `Recent daemon logs: (none)`,
    ].join('\n'),
  );
}

export function SettingsDiagnosticsSection() {
  const { t } = useI18n();
  const [bundle, setBundle] = useState<DiagnosticBundleResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const loadBundle = async (): Promise<DiagnosticBundleResponse | null> => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDiagnosticBundle();
      setBundle(data);
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleCopySummary = async () => {
    const target = bundle ?? (await loadBundle());
    if (!target) return;
    const ok = await copyTextToClipboard(formatDiagnosticSummaryText(target));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownloadJson = async () => {
    const target = bundle ?? (await loadBundle());
    if (!target) return;
    const jsonText = redactClientSideText(JSON.stringify(target, null, 2));
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mateone-diagnostics-${new Date(target.generatedAtMs).toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      data-testid="settings-diagnostics-section"
      className="space-y-4 rounded-xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bug className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
          <div>
            <h2 className="text-sm font-medium">{t('settings.diagnostics.title')}</h2>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('settings.diagnostics.desc')}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-500">
          <ShieldCheck className="h-3 w-3" />
          <span>{t('settings.diagnostics.redactedBadge')}</span>
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <UiButton
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => {
            setPreviewOpen(true);
            void loadBundle();
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('settings.diagnostics.collectBtn')}</span>
        </UiButton>

        <UiButton
          variant="secondary"
          size="sm"
          data-testid="diagnostics-copy-btn"
          disabled={loading}
          onClick={() => void handleCopySummary()}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? t('settings.diagnostics.copiedBtn') : t('settings.diagnostics.copyBtn')}</span>
        </UiButton>

        <UiButton
          variant="primary"
          size="sm"
          data-testid="diagnostics-download-btn"
          disabled={loading}
          onClick={() => void handleDownloadJson()}
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t('settings.diagnostics.downloadBtn')}</span>
        </UiButton>
      </div>

      {previewOpen && bundle && (
        <pre
          data-testid="diagnostics-preview"
          className="max-h-56 overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {formatDiagnosticSummaryText(bundle)}
        </pre>
      )}
    </section>
  );
}
