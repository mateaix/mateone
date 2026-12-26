import { apiRequest, getStoredToken } from './api';
import { getConnectionConfig, isTauriDesktop, resolveBackendUrl } from './connection';
import { costAutopilotApi, type AutopilotMode, type BudgetHardAction } from './costAutopilot';
import { dlpGuardApi, type DlpAction } from './dlpGuard';
import { getDesktopRuntimeInfo } from './localRuntime';
import { shouldUseLocalWorkspaceStore } from './localWorkspaceStore';

const POLICY_VERSION_KEY = 'mateone.enterprisePolicyVersion.v1';

export interface EnterprisePolicySnapshot {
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

export function resolvePublicWebhookUrl(webhookToken: string): string {
  const encoded = encodeURIComponent(webhookToken);
  if (shouldUseLocalWorkspaceStore()) {
    const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
    return `${base}/v1/webhooks/${encoded}`;
  }
  const path = `/api/v1/webhooks/${encoded}`;
  const resolved = resolveBackendUrl(path);
  if (/^https?:\/\//i.test(resolved)) {
    return resolved;
  }
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    return `${window.location.origin}${resolved}`;
  }
  return resolved;
}

export async function syncDesktopRuntimePorts(): Promise<void> {
  if (!isTauriDesktop() || typeof window === 'undefined') return;
  try {
    const info = await getDesktopRuntimeInfo();
    if (!info) return;
    (window as unknown as {
      __MATEONE_LOCAL_PORTS__?: {
        bridgePort: number;
        runtimePort: number;
        relayPort: number;
        mcpPort: number;
      };
    }).__MATEONE_LOCAL_PORTS__ = {
      bridgePort: info.bridgePort,
      runtimePort: info.runtimePort,
      relayPort: info.relayPort,
      mcpPort: info.mcpPort,
    };
  } catch {
    // ignore non-critical port probe failures
  }
}

export async function syncEnterpriseGovernanceIfNeeded(tenantId?: string): Promise<boolean> {
  if (shouldUseLocalWorkspaceStore() || !getStoredToken()) return false;
  try {
    const headers: Record<string, string> = {};
    if (tenantId?.trim()) {
      headers['X-Tenant-Id'] = tenantId.trim();
    }
    const policy = await apiRequest<EnterprisePolicySnapshot>(
      '/api/v1/enterprise/governance-policy',
      { headers },
    );
    const scopeKey = tenantId?.trim() || 'org-default';
    let lastVersion = 0;
    try {
      const raw = localStorage.getItem(`${POLICY_VERSION_KEY}:${scopeKey}`);
      lastVersion = raw ? Number(raw) : 0;
    } catch {
      lastVersion = 0;
    }
    if (policy.policyVersion <= lastVersion) {
      return false;
    }
    await Promise.all([
      costAutopilotApi.updateConfig({
        ...policy.autopilot,
        enterprisePolicySource: policy.organizationName,
        enterprisePolicySyncedAtMs: Date.now(),
      }),
      dlpGuardApi.updateConfig({ ...policy.dlp }),
    ]);
    try {
      localStorage.setItem(`${POLICY_VERSION_KEY}:${scopeKey}`, String(policy.policyVersion));
    } catch {
      // ignore storage quota errors
    }
    return true;
  } catch {
    return false;
  }
}

export async function reportLocalFinOpsTelemetryIfNeeded(tenantId?: string): Promise<boolean> {
  if (shouldUseLocalWorkspaceStore() || !getStoredToken()) return false;
  try {
    const [apRes, dlpRes] = await Promise.all([
      costAutopilotApi.getSummary(),
      dlpGuardApi.getSummary(),
    ]);
    const headers: Record<string, string> = {};
    if (tenantId?.trim()) {
      headers['X-Tenant-Id'] = tenantId.trim();
    }
    await apiRequest('/api/v1/enterprise/roi/telemetry', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        actualUsd: apRes.summary.totalActualUsd ?? 0,
        baselineUsd: apRes.summary.totalBaselineUsd ?? 0,
        savedUsd: apRes.summary.totalSavedUsd ?? 0,
        cacheHitRatePct: apRes.summary.cacheHitRatePct ?? 0,
        dlpHits: dlpRes.summary.totalHits ?? 0,
        dlpBlocked: dlpRes.summary.totalBlocked ?? 0,
      }),
    });
    return true;
  } catch {
    return false;
  }
}
