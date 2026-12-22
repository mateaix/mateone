import { useState } from 'react';
import { Building2, CheckCircle2, ExternalLink, Laptop, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiRequest, probeBackendHealth } from '../../lib/api';
import { getConnectionConfig, isLoopbackUrl, normalizeEndpointUrl, saveConnectionConfig } from '../../lib/connection';
import {
  costAutopilotApi,
  type AutopilotMode,
  type BudgetHardAction,
} from '../../lib/costAutopilot';
import { dlpGuardApi, type DlpAction } from '../../lib/dlpGuard';
import { useI18n } from '../../i18n';
import { UiButton, UiInput } from '../../components/ui';

interface GovernancePolicySnapshot {
  organizationName: string;
  policyVersion: number;
  updatedAtMs: number;
  autopilot: {
    enabled: boolean;
    mode: AutopilotMode;
    monthlyBudgetUsd: number;
    budgetWarningPct: number;
    budgetHardAction: BudgetHardAction;
    preferLocalForSimple: boolean;
    privacyPinLocal: boolean;
    semanticCacheEnabled: boolean;
    baselineModel: string;
  };
  dlp: {
    enabled: boolean;
    action: DlpAction;
    reversibleRedaction: boolean;
    strictLocalOnly: boolean;
    exemptLocalUpstreams: boolean;
    detectApiKeys: boolean;
    detectPrivateKeys: boolean;
    detectCredentialsAndJwts: boolean;
    detectPrivateIps: boolean;
    detectPii: boolean;
    customTerms: string[];
  };
}

interface SyncReceipt {
  orgName: string;
  policyVersion: number;
  latencyMs: number;
  budgetUsd: number;
  dlpAction: string;
  bridgeSynced: boolean;
}

export function SettingsEnterpriseConnectSection({ onSynced }: { onSynced?: () => void }) {
  const { t } = useI18n();
  const initialCfg = getConnectionConfig();
  const [urlDraft, setUrlDraft] = useState(initialCfg.backendUrl || 'http://127.0.0.1:8080');
  const [syncing, setSyncing] = useState(false);
  const [receipt, setReceipt] = useState<SyncReceipt | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConnectAndSync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    setReceipt(null);
    const prevCfg = getConnectionConfig();
    let switchedConfig = false;
    try {
      const targetUrl = normalizeEndpointUrl(urlDraft);
      const health = await probeBackendHealth(targetUrl);
      if (!health.ok) {
        setErrorMsg(t('enterprise.errUnreachable', { url: targetUrl || '/api' }));
        return;
      }

      saveConnectionConfig({
        backendUrl: targetUrl,
        mode: isLoopbackUrl(targetUrl) ? 'hybrid' : 'backend',
      });
      switchedConfig = true;

      const policy = await apiRequest<GovernancePolicySnapshot>('/api/v1/enterprise/governance-policy');
      const [apRes, dlpRes] = await Promise.all([
        costAutopilotApi.updateConfig({
          ...policy.autopilot,
          enterprisePolicySource: policy.organizationName,
          enterprisePolicySyncedAtMs: Date.now(),
        }),
        dlpGuardApi.updateConfig({ ...policy.dlp }),
      ]);

      setReceipt({
        orgName: policy.organizationName,
        policyVersion: policy.policyVersion,
        latencyMs: health.latencyMs,
        budgetUsd: policy.autopilot.monthlyBudgetUsd,
        dlpAction: policy.dlp.action,
        bridgeSynced: apRes.fromBridge && dlpRes.fromBridge,
      });
      onSynced?.();
    } catch (err) {
      if (switchedConfig) {
        saveConnectionConfig(prevCfg);
      }
      const message = err instanceof Error ? err.message : String(err);
      setErrorMsg(t('enterprise.errSyncFailed', { message }));
    } finally {
      setSyncing(false);
    }
  };

  const handleSwitchPersonalLocal = () => {
    saveConnectionConfig({ mode: 'local' });
    setReceipt(null);
    setErrorMsg(null);
    onSynced?.();
  };

  return (
    <section
      data-testid="enterprise-connect-section"
      className="space-y-4 rounded-2xl border p-5"
      style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Building2 className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('enterprise.title')}</span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('enterprise.subtitle')}
          </p>
        </div>

        <UiButton
          variant="secondary"
          size="sm"
          onClick={handleSwitchPersonalLocal}
        >
          <Laptop className="h-3.5 w-3.5" />
          <span>{t('enterprise.personalLocalBtn')}</span>
        </UiButton>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <UiInput
          data-testid="enterprise-url-input"
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          placeholder="http://127.0.0.1:8080"
          className="min-w-[240px] flex-1 font-mono"
        />
        <UiButton
          data-testid="enterprise-sync-btn"
          variant="primary"
          size="md"
          disabled={syncing}
          onClick={() => void handleConnectAndSync()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? t('enterprise.syncingBtn') : t('enterprise.syncBtn')}</span>
        </UiButton>
      </div>

      {errorMsg && (
        <div
          role="alert"
          data-testid="enterprise-sync-error"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-500"
        >
          {errorMsg}
        </div>
      )}

      {receipt && (
        <div
          role="status"
          aria-live="polite"
          data-testid="enterprise-sync-receipt"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs"
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {t('enterprise.syncedTitle', {
                  org: receipt.orgName,
                  version: receipt.policyVersion,
                })}
              </span>
              <span className="font-mono text-[11px] font-normal">({receipt.latencyMs} ms)</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                {t('enterprise.syncedMeta', {
                  budget: receipt.budgetUsd.toFixed(0),
                  dlp: receipt.dlpAction,
                })}
              </span>
              <span>
                {receipt.bridgeSynced
                  ? t('enterprise.bridgeApplied')
                  : t('enterprise.bridgeFallbackNotice')}
              </span>
            </div>
          </div>

          <a
            href="/models?tab=routing"
            onClick={(e) => {
              e.preventDefault();
              window.history.pushState({ section: 'models', sessionId: null }, '', '/models?tab=routing');
              window.dispatchEvent(new PopStateEvent('popstate', { state: { section: 'models', sessionId: null } }));
            }}
            className="mo-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <span>{t('enterprise.openRoutingLink')}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
    </section>
  );
}
