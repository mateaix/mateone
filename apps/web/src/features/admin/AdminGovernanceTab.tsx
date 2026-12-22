import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { costAutopilotApi, type AutopilotMode, type BudgetHardAction } from '../../lib/costAutopilot';
import { dlpGuardApi, type DlpAction } from '../../lib/dlpGuard';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import type { EnterprisePolicySnapshot } from '../../lib/enterpriseSync';
import { useI18n } from '../../i18n';
import { UiButton, UiInput, UiSelect } from '../../components/ui';

interface SharedMemoryItem {
  id: string;
  scopeId: string;
  category: string;
  title: string;
  content: string;
  tags: string[];
  importance: number;
  pinned: boolean;
  authorName: string;
  updatedAtMs: number;
}

export function AdminGovernanceTab({
  selectedTenantId,
  isLocalOffline,
}: {
  selectedTenantId?: string;
  isLocalOffline: boolean;
}) {
  const { t } = useI18n();
  const [policy, setPolicy] = useState<EnterprisePolicySnapshot | null>(null);
  const [memories, setMemories] = useState<SharedMemoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [orgName, setOrgName] = useState('');
  const [apEnabled, setApEnabled] = useState(true);
  const [apMode, setApMode] = useState<AutopilotMode>('balanced');
  const [apBudget, setApBudget] = useState('120');
  const [apWarnPct, setApWarnPct] = useState('80');
  const [apHardAction, setApHardAction] = useState<BudgetHardAction>('downgrade');
  const [dlpEnabled, setDlpEnabled] = useState(true);
  const [dlpAction, setDlpAction] = useState<DlpAction>('redact');
  const [dlpStrictLocal, setDlpStrictLocal] = useState(false);
  const [dlpTerms, setDlpTerms] = useState('');

  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [publishingMem, setPublishingMem] = useState(false);

  const tenantHeaders = useCallback((): Record<string, string> => {
    const clean = selectedTenantId?.trim();
    return clean ? { 'X-Tenant-Id': clean } : {};
  }, [selectedTenantId]);

  const applyPolicyToForm = (snap: EnterprisePolicySnapshot) => {
    setPolicy(snap);
    setOrgName(snap.organizationName);
    setApEnabled(snap.autopilot.enabled);
    setApMode(snap.autopilot.mode);
    setApBudget(String(snap.autopilot.monthlyBudgetUsd));
    setApWarnPct(String(snap.autopilot.budgetWarningPct));
    setApHardAction(snap.autopilot.budgetHardAction);
    setDlpEnabled(snap.dlp.enabled);
    setDlpAction(snap.dlp.action);
    setDlpStrictLocal(snap.dlp.strictLocalOnly);
    setDlpTerms((snap.dlp.customTerms ?? []).join(', '));
  };

  const loadAll = useCallback(async () => {
    if (isLocalOffline) {
      setPolicy(null);
      setMemories([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const headers = tenantHeaders();
      const [p, m] = await Promise.all([
        apiRequest<EnterprisePolicySnapshot>('/api/v1/enterprise/governance-policy', { headers }),
        apiRequest<SharedMemoryItem[]>('/api/v1/enterprise/shared-memories', { headers }),
      ]);
      applyPolicyToForm(p);
      setMemories(Array.isArray(m) ? m : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [isLocalOffline, tenantHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.governance.updated') {
        void loadAll();
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadAll]);

  const handlePublishPolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!policy || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const customTerms = dlpTerms
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const updated = await apiRequest<EnterprisePolicySnapshot>(
        '/api/v1/enterprise/governance-policy',
        {
          method: 'PUT',
          headers: tenantHeaders(),
          body: JSON.stringify({
            organizationName: orgName.trim() || policy.organizationName,
            autopilot: {
              ...policy.autopilot,
              enabled: apEnabled,
              mode: apMode,
              monthlyBudgetUsd: Number(apBudget) || 0,
              budgetWarningPct: Number(apWarnPct) || 80,
              budgetHardAction: apHardAction,
            },
            dlp: {
              ...policy.dlp,
              enabled: dlpEnabled,
              action: dlpAction,
              strictLocalOnly: dlpStrictLocal,
              customTerms,
            },
          }),
        },
      );
      applyPolicyToForm(updated);
      setNotice(t('admin.gov.publishedNotice', { version: updated.policyVersion }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToLocalBridge = async () => {
    if (!policy) return;
    setError(null);
    try {
      await Promise.all([
        costAutopilotApi.updateConfig({
          ...policy.autopilot,
          enterprisePolicySource: policy.organizationName,
          enterprisePolicySyncedAtMs: Date.now(),
        }),
        dlpGuardApi.updateConfig({ ...policy.dlp }),
      ]);
      setNotice(t('admin.gov.syncedBridgeNotice'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim() || publishingMem) return;
    setPublishingMem(true);
    setError(null);
    try {
      await apiRequest<SharedMemoryItem>('/api/v1/enterprise/shared-memories', {
        method: 'POST',
        headers: tenantHeaders(),
        body: JSON.stringify({
          scopeId: selectedTenantId?.trim() || 'org-default',
          category: 'project_rule',
          title: memTitle.trim(),
          content: memContent.trim(),
          tags: ['shared-org'],
          importance: 8,
          pinned: true,
        }),
      });
      setMemTitle('');
      setMemContent('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishingMem(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/enterprise/shared-memories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: tenantHeaders(),
      });
      setMemories((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-governance-tab">
      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-600 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handlePublishPolicy(e)}
        className="space-y-4 rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-composer-border)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('admin.gov.dlpTitle')} &amp; {t('admin.gov.autopilotTitle')}
            </h3>
            {policy && (
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                {t('admin.gov.versionBadge', { version: policy.policyVersion })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={!policy || loading}
              onClick={() => void handleSyncToLocalBridge()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('admin.gov.syncBridgeBtn')}</span>
            </UiButton>
            <UiButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={!policy || saving || isLocalOffline}
            >
              <span>{t('admin.gov.publishBtn')}</span>
            </UiButton>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.orgNameLabel')}</span>
              <UiInput value={orgName} onChange={(e) => setOrgName(e.target.value)} disabled={isLocalOffline} />
            </label>
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <input type="checkbox" checked={apEnabled} onChange={(e) => setApEnabled(e.target.checked)} disabled={isLocalOffline} />
              <span>{t('admin.gov.autopilotTitle')} · {t('admin.gov.enabledLabel')}</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.modeLabel')}</span>
                <UiSelect
                  value={apMode}
                  onChange={(v) => setApMode(v as AutopilotMode)}
                  disabled={isLocalOffline}
                  options={[
                    { value: 'balanced', label: 'balanced' },
                    { value: 'max_savings', label: 'max_savings' },
                    { value: 'privacy_first', label: 'privacy_first' },
                    { value: 'max_quality', label: 'max_quality' },
                  ]}
                />
              </div>
              <div className="space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.hardActionLabel')}</span>
                <UiSelect
                  value={apHardAction}
                  onChange={(v) => setApHardAction(v as BudgetHardAction)}
                  disabled={isLocalOffline}
                  options={[
                    { value: 'warn_only', label: 'warn_only' },
                    { value: 'downgrade', label: 'downgrade' },
                    { value: 'block_cloud', label: 'block_cloud' },
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.budgetLabel')}</span>
                <UiInput type="number" min="0" value={apBudget} onChange={(e) => setApBudget(e.target.value)} disabled={isLocalOffline} />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.warnPctLabel')}</span>
                <UiInput type="number" min="10" max="99" value={apWarnPct} onChange={(e) => setApWarnPct(e.target.value)} disabled={isLocalOffline} />
              </label>
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <input type="checkbox" checked={dlpEnabled} onChange={(e) => setDlpEnabled(e.target.checked)} disabled={isLocalOffline} />
              <span>{t('admin.gov.dlpTitle')} · {t('admin.gov.enabledLabel')}</span>
            </label>
            <div className="space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.dlpActionLabel')}</span>
              <UiSelect
                value={dlpAction}
                onChange={(v) => setDlpAction(v as DlpAction)}
                disabled={isLocalOffline}
                options={[
                  { value: 'off', label: 'off' },
                  { value: 'audit_only', label: 'audit_only' },
                  { value: 'redact', label: 'redact' },
                  { value: 'route_local', label: 'route_local' },
                  { value: 'block', label: 'block' },
                ]}
              />
            </div>
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <input type="checkbox" checked={dlpStrictLocal} onChange={(e) => setDlpStrictLocal(e.target.checked)} disabled={isLocalOffline} />
              <span>{t('admin.gov.strictLocalLabel')}</span>
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('admin.gov.customTermsLabel')}</span>
              <UiInput value={dlpTerms} onChange={(e) => setDlpTerms(e.target.value)} placeholder="CONFIDENTIAL, INTERNAL-ONLY" disabled={isLocalOffline} />
            </label>
          </div>
        </div>
      </form>

      <div
        className="space-y-3 rounded-2xl border p-5"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-composer-border)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('admin.gov.sharedMemoriesTitle')}
          </h3>
          <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {memories.length}
          </span>
        </div>

        <form onSubmit={(e) => void handleAddMemory(e)} className="grid gap-2 md:grid-cols-[1fr_2fr_auto]">
          <UiInput
            value={memTitle}
            onChange={(e) => setMemTitle(e.target.value)}
            placeholder={t('admin.gov.memTitlePlaceholder')}
            disabled={isLocalOffline}
          />
          <UiInput
            value={memContent}
            onChange={(e) => setMemContent(e.target.value)}
            placeholder={t('admin.gov.memContentPlaceholder')}
            disabled={isLocalOffline}
          />
          <UiButton type="submit" variant="primary" size="sm" disabled={isLocalOffline || publishingMem || !memTitle.trim() || !memContent.trim()}>
            <Plus className="h-3.5 w-3.5" />
            <span>{t('admin.gov.addMemoryBtn')}</span>
          </UiButton>
        </form>

        {memories.length === 0 ? (
          <div className="py-6 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('admin.gov.noMemories')}
          </div>
        ) : (
          <div className="divide-y rounded-xl border" style={{ borderColor: 'var(--mo-border-default)' }}>
            {memories.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {item.title}
                  </div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {item.content}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMemory(item.id)}
                  aria-label={t('common.delete')}
                  className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
