import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  Eye,
  KeyRound,
  Loader2,
  Network,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { useI18n } from '../../i18n';
import type { AccountWalletView, ManagedCloudModelView } from '../models/types';
import {
  UiButton,
  UiEmptyState,
  UiInput,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
} from '../../components/ui';
import { AdminCloudRoutingPanels } from './AdminCloudRoutingPanels';
import { AdminGovernanceTab } from './AdminGovernanceTab';
import { AdminGraphTab } from './AdminGraphTab';
import { AdminHarnessTab } from './AdminHarnessTab';
import { AdminCloudControlTab } from './AdminCloudControlTab';
import { AdminModals } from './AdminModals';
import { CloudProviderImportModal } from './CloudProviderImportModal';
import { ExecutiveRoiTab } from './ExecutiveRoiTab';
import type {
  ApiKeyView,
  AuditLog,
  AuditVerificationResult,
  MemoryEdge,
  MemoryNode,
  ProbeModelResult,
  Tenant,
  WorkspaceMember,
} from './adminTypes';

export function AdminConsoleView() {
  const { t } = useI18n();

  const [tab, setTab] = useState<'roi' | 'governance' | 'rbac' | 'saas' | 'harness' | 'cloud' | 'audit' | 'graph'>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('tab');
      if (q === 'roi' || q === 'governance' || q === 'rbac' || q === 'saas' || q === 'harness' || q === 'cloud' || q === 'audit' || q === 'graph') {
        return q;
      }
    }
    return 'rbac';
  });

  useEffect(() => {
    const syncTabFromUrl = () => {
      const q = new URLSearchParams(window.location.search).get('tab');
      if (q === 'roi' || q === 'governance' || q === 'rbac' || q === 'saas' || q === 'harness' || q === 'cloud' || q === 'audit' || q === 'graph') {
        setTab(q);
      }
    };
    window.addEventListener('popstate', syncTabFromUrl);
    return () => window.removeEventListener('popstate', syncTabFromUrl);
  }, []);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [newTokenReveal, setNewTokenReveal] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditVerify, setAuditVerify] = useState<AuditVerificationResult | null>(null);
  const [graphNodes, setGraphNodes] = useState<MemoryNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<MemoryEdge[]>([]);
  const [managedModels, setManagedModels] = useState<ManagedCloudModelView[]>([]);
  const [wallet, setWallet] = useState<AccountWalletView | null>(null);
  const [saasProbeMsg, setSaasProbeMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [tenantModalOpen, setTenantModalOpen] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [edgeModalOpen, setEdgeModalOpen] = useState(false);
  const [saasModalOpen, setSaasModalOpen] = useState(false);
  const [providerImportOpen, setProviderImportOpen] = useState(false);
  const [editingCloudModel, setEditingCloudModel] = useState<ManagedCloudModelView | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogVendor, setCatalogVendor] = useState('__all__');
  const [catalogStatus, setCatalogStatus] = useState<'all' | 'ready' | 'needs_key' | 'disabled'>('all');
  const [modelTests, setModelTests] = useState<Record<string, { status: 'testing' | 'ok' | 'error'; latencyMs?: number; text?: string }>>({});

  // Form states
  const [slug, setSlug] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [tenantPlan, setTenantPlan] = useState('enterprise');
  const [memberAccountId, setMemberAccountId] = useState('');
  const [memberRole, setMemberRole] = useState('MEMBER');
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState('["sessions:*","workflows:read"]');
  const [keyExpiryDays, setKeyExpiryDays] = useState('90');
  const [auditAction, setAuditAction] = useState('policy.updated');
  const [auditResource, setAuditResource] = useState('console');
  const [auditOutcome, setAuditOutcome] = useState('success');
  const [edgeSource, setEdgeSource] = useState('');
  const [edgeTarget, setEdgeTarget] = useState('');
  const [edgeRelation, setEdgeRelation] = useState('RELATES_TO');
  const [cmModelId, setCmModelId] = useState('');
  const [cmDisplayName, setCmDisplayName] = useState('');
  const [cmVendor, setCmVendor] = useState('openai');
  const [cmProtocol, setCmProtocol] = useState('openai-responses');
  const [cmBaseUrl, setCmBaseUrl] = useState('https://api.openai.com/v1');
  const [cmApiKey, setCmApiKey] = useState('');
  const [cmInRate, setCmInRate] = useState('2.5');
  const [cmOutRate, setCmOutRate] = useState('15.0');
  const [cmContext, setCmContext] = useState('272000');
  const [cmThinking, setCmThinking] = useState(true);
  const [cmVision, setCmVision] = useState(true);
  const [cmEnabled, setCmEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const isLocalOffline = shouldUseLocalWorkspaceStore();

  const loadTenants = useCallback(async () => {
    if (shouldUseLocalWorkspaceStore()) {
      setTenants([]);
      return;
    }
    try {
      const list = await apiRequest<Tenant[]>('/api/v1/tenants');
      const safeList = Array.isArray(list) ? list : [];
      setTenants(safeList);
      if (safeList.length > 0 && !selectedTenantId) {
        setSelectedTenantId(safeList[0].id);
      }
    } catch (e) {
      setTenants([]);
      setError(e instanceof Error ? e.message : 'Failed to load tenants');
    }
  }, [selectedTenantId]);

  const loadTenantDetails = useCallback(async (tid: string) => {
    if (!tid || shouldUseLocalWorkspaceStore()) return;
    try {
      const [m, k, logs, verify] = await Promise.all([
        apiRequest<WorkspaceMember[]>(`/api/v1/tenants/${tid}/members`),
        apiRequest<ApiKeyView[]>(`/api/v1/tenants/${tid}/api-keys`),
        apiRequest<AuditLog[]>(`/api/v1/audit/logs?tenantId=${encodeURIComponent(tid)}`),
        apiRequest<AuditVerificationResult>(`/api/v1/audit/verify?tenantId=${encodeURIComponent(tid)}`),
      ]);
      setMembers(Array.isArray(m) ? m : []);
      setApiKeys(Array.isArray(k) ? k : []);
      setAuditLogs(Array.isArray(logs) ? logs : []);
      setAuditVerify(verify && typeof verify === 'object' ? verify : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workspace details');
    }
  }, []);

  const loadGraph = useCallback(async () => {
    try {
      const g = await apiRequest<{ nodes?: MemoryNode[]; edges?: MemoryEdge[] }>('/api/v1/memory/graph');
      setGraphNodes(Array.isArray(g?.nodes) ? g.nodes : []);
      setGraphEdges(Array.isArray(g?.edges) ? g.edges : []);
    } catch (e) {
      setGraphNodes([]);
      setGraphEdges([]);
      setError(e instanceof Error ? e.message : 'Failed to load memory graph');
    }
  }, []);

  const loadSaasCloud = useCallback(async () => {
    try {
      const [models, w] = await Promise.all([
        apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models?includeDisabled=true'),
        apiRequest<AccountWalletView>('/api/v1/billing/wallet'),
      ]);
      setManagedModels(Array.isArray(models) ? models : []);
      setWallet(w ?? null);
    } catch {
      // ignore if billing disabled
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRefreshCounter((c) => c + 1);
    try {
      await Promise.all([loadTenants(), loadGraph(), loadSaasCloud()]);
      if (selectedTenantId) {
        await loadTenantDetails(selectedTenantId);
      }
    } finally {
      setLoading(false);
    }
  }, [loadGraph, loadSaasCloud, loadTenantDetails, loadTenants, selectedTenantId]);

  useEffect(() => {
    void refreshAll();
  }, [loadTenants, loadGraph, loadSaasCloud]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.models.updated') {
        void loadSaasCloud();
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadSaasCloud]);

  useEffect(() => {
    if (selectedTenantId) {
      void loadTenantDetails(selectedTenantId);
    }
  }, [selectedTenantId, loadTenantDetails]);

  const selectedTenant = useMemo(
    () => tenants.find((item) => item.id === selectedTenantId) ?? null,
    [selectedTenantId, tenants],
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        log.resourceType.toLowerCase().includes(q) ||
        log.entryHash.toLowerCase().includes(q),
    );
  }, [auditLogs, auditSearch]);

  const activeKeyCount = useMemo(() => apiKeys.filter((k) => !k.revoked).length, [apiKeys]);

  async function handleCreateTenant(e?: FormEvent) {
    e?.preventDefault();
    if (!slug.trim() || !tenantName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await apiRequest<Tenant>('/api/v1/tenants', {
        method: 'POST',
        body: JSON.stringify({ slug: slug.trim(), name: tenantName.trim(), plan: tenantPlan }),
      });
      setSlug('');
      setTenantName('');
      setTenantPlan('enterprise');
      setTenantModalOpen(false);
      setSelectedTenantId(created.id);
      await loadTenants();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tenant');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddMember(e?: FormEvent) {
    e?.preventDefault();
    if (!selectedTenantId || !memberAccountId.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/tenants/${selectedTenantId}/members`, {
        method: 'POST',
        body: JSON.stringify({ accountId: memberAccountId.trim(), role: memberRole }),
      });
      setMemberAccountId('');
      setMemberModalOpen(false);
      await loadTenantDetails(selectedTenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleIssueApiKey(e?: FormEvent) {
    e?.preventDefault();
    if (!selectedTenantId || !keyName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const receipt = await apiRequest<{ plaintextToken: string }>(
        `/api/v1/tenants/${selectedTenantId}/api-keys`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: keyName.trim(),
            scopesJson: keyScopes.trim() || '["sessions:*"]',
            expiresInDays: Number(keyExpiryDays) || 90,
          }),
        },
      );
      setNewTokenReveal(receipt.plaintextToken);
      setCopiedToken(false);
      setKeyName('');
      setKeyModalOpen(false);
      await loadTenantDetails(selectedTenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue API key');
    } finally {
      setSubmitting(false);
    }
  }

  async function revokeApiKey(keyId: string) {
    if (!selectedTenantId) return;
    await apiRequest(`/api/v1/tenants/${selectedTenantId}/api-keys/${keyId}`, { method: 'DELETE' });
    await loadTenantDetails(selectedTenantId);
  }

  async function handleAppendAuditEvent(e?: FormEvent) {
    e?.preventDefault();
    if (!selectedTenantId || !auditAction.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/v1/audit/logs', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: selectedTenantId,
          action: auditAction.trim(),
          resourceType: auditResource.trim() || 'console',
          outcome: auditOutcome,
        }),
      });
      setAuditModalOpen(false);
      await loadTenantDetails(selectedTenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record audit event');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLinkMemoryEdge(e?: FormEvent) {
    e?.preventDefault();
    if (!edgeSource.trim() || !edgeTarget.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/v1/memory/edges', {
        method: 'POST',
        body: JSON.stringify({
          sourceMemoryId: edgeSource.trim(),
          targetMemoryId: edgeTarget.trim(),
          relation: edgeRelation.trim() || 'RELATES_TO',
          weight: 1.0,
        }),
      });
      setEdgeSource('');
      setEdgeTarget('');
      setEdgeModalOpen(false);
      await loadGraph();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create graph edge');
    } finally {
      setSubmitting(false);
    }
  }

  const openSaasModal = (model: ManagedCloudModelView | null) => {
    setEditingCloudModel(model);
    if (model) {
      setCmModelId(model.modelId);
      setCmDisplayName(model.displayName);
      setCmVendor(model.vendor);
      setCmProtocol(model.protocolType);
      setCmBaseUrl(model.upstreamBaseUrl);
      setCmApiKey('');
      setCmInRate((model.inputCostPerMtokMicros / 1_000_000).toString());
      setCmOutRate((model.outputCostPerMtokMicros / 1_000_000).toString());
      setCmContext(String(model.contextWindow));
      setCmThinking(model.supportsThinking);
      setCmVision(model.supportsVision);
      setCmEnabled(model.enabled);
    } else {
      setCmModelId('');
      setCmDisplayName('');
      setCmVendor('openai');
      setCmProtocol('openai-responses');
      setCmBaseUrl('https://api.openai.com/v1');
      setCmApiKey('');
      setCmInRate('2.5');
      setCmOutRate('15.0');
      setCmContext('272000');
      setCmThinking(true);
      setCmVision(true);
      setCmEnabled(true);
    }
    setSaasModalOpen(true);
  };

  async function handleSaveCloudModel(e?: FormEvent) {
    e?.preventDefault();
    if (!cmModelId.trim() || !cmBaseUrl.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/v1/billing/managed-models', {
        method: 'POST',
        body: JSON.stringify({
          id: editingCloudModel?.id,
          modelId: cmModelId.trim(),
          displayName: cmDisplayName.trim() || cmModelId.trim(),
          vendor: cmVendor.trim(),
          protocolType: cmProtocol,
          upstreamBaseUrl: cmBaseUrl.trim(),
          apiKey: cmApiKey.trim() || undefined,
          inputCostPerMtokMicros: Math.round((Number(cmInRate) || 0) * 1_000_000),
          outputCostPerMtokMicros: Math.round((Number(cmOutRate) || 0) * 1_000_000),
          contextWindow: Number(cmContext) || 128000,
          supportsThinking: cmThinking,
          supportsVision: cmVision,
          enabled: cmEnabled,
          sortOrder: editingCloudModel?.sortOrder ?? 100,
        }),
      });
      setSaasModalOpen(false);
      await loadSaasCloud();
      setSaasProbeMsg(t('admin.noticeSavedCloud', { id: cmModelId.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save cloud model');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleCloudModelEnabled(m: ManagedCloudModelView) {
    await apiRequest('/api/v1/billing/managed-models', {
      method: 'POST',
      body: JSON.stringify({
        id: m.id,
        modelId: m.modelId,
        displayName: m.displayName,
        vendor: m.vendor,
        protocolType: m.protocolType,
        upstreamBaseUrl: m.upstreamBaseUrl,
        inputCostPerMtokMicros: m.inputCostPerMtokMicros,
        outputCostPerMtokMicros: m.outputCostPerMtokMicros,
        contextWindow: m.contextWindow,
        supportsThinking: m.supportsThinking,
        supportsVision: m.supportsVision,
        enabled: !m.enabled,
        sortOrder: m.sortOrder,
      }),
    });
    await loadSaasCloud();
  }

  async function handleProbeCloudModel(m: ManagedCloudModelView) {
    setModelTests((prev) => ({ ...prev, [m.id]: { status: 'testing' } }));
    try {
      const res = await apiRequest<ProbeModelResult>('/api/v1/billing/managed-models/test', {
        method: 'POST',
        body: JSON.stringify({ modelId: m.modelId }),
      });
      if (res.ok) {
        setModelTests((prev) => ({
          ...prev,
          [m.id]: { status: 'ok', latencyMs: res.latencyMs, text: res.replyPreview || 'OK' },
        }));
        setSaasProbeMsg(`${m.displayName}: OK · ${res.latencyMs}ms (HTTP ${res.httpStatus})`);
      } else {
        const msg = res.errorMessage || `HTTP ${res.httpStatus}`;
        setModelTests((prev) => ({
          ...prev,
          [m.id]: { status: 'error', latencyMs: res.latencyMs, text: msg },
        }));
        setSaasProbeMsg(`${m.displayName}: ${msg}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test failed';
      setModelTests((prev) => ({ ...prev, [m.id]: { status: 'error', text: msg } }));
      setSaasProbeMsg(`${m.displayName}: ${msg}`);
    }
  }

  const catalogVendors = useMemo(() => {
    const set = new Set<string>();
    for (const m of managedModels) {
      if (m.vendor) set.add(m.vendor.toLowerCase());
    }
    return Array.from(set).sort();
  }, [managedModels]);

  const filteredManagedModels = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return managedModels.filter((m) => {
      if (catalogVendor !== '__all__' && m.vendor.toLowerCase() !== catalogVendor) return false;
      if (catalogStatus === 'ready' && !m.configured) return false;
      if (catalogStatus === 'needs_key' && m.configured) return false;
      if (catalogStatus === 'disabled' && m.enabled) return false;
      if (q) {
        return (
          m.modelId.toLowerCase().includes(q) ||
          m.displayName.toLowerCase().includes(q) ||
          m.vendor.toLowerCase().includes(q) ||
          m.upstreamBaseUrl.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [managedModels, catalogSearch, catalogVendor, catalogStatus]);

  const primaryAction =
    tab === 'roi' || tab === 'governance' || tab === 'harness' || tab === 'cloud' ? null : tab === 'rbac' ? (
      <UiButton variant="primary" size="sm" onClick={() => setTenantModalOpen(true)}>
        <Plus className="h-3.5 w-3.5" />
        <span>{t('admin.newTenantBtn')}</span>
      </UiButton>
    ) : tab === 'saas' ? (
      <div className="flex flex-wrap items-center gap-2">
        <UiButton variant="secondary" size="sm" onClick={() => openSaasModal(null)}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t('admin.addCloudModelBtn')}</span>
        </UiButton>
        <UiButton variant="primary" size="sm" onClick={() => setProviderImportOpen(true)}>
          <Download className="h-3.5 w-3.5" />
          <span>{t('admin.cloudImportOpenBtn')}</span>
        </UiButton>
      </div>
    ) : tab === 'audit' ? (
      <UiButton
        variant="primary"
        size="sm"
        disabled={!selectedTenantId}
        onClick={() => setAuditModalOpen(true)}
      >
        <Plus className="h-3.5 w-3.5" />
        <span>{t('admin.recordAuditBtn')}</span>
      </UiButton>
    ) : (
      <UiButton variant="primary" size="sm" onClick={() => setEdgeModalOpen(true)}>
        <Plus className="h-3.5 w-3.5" />
        <span>{t('admin.linkGraphBtn')}</span>
      </UiButton>
    );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <UiPageHeader
        icon={<Shield className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />}
        title={t('view.admin.title')}
        subtitle={t('admin.subtitle')}
        actions={
          <>
            <UiButton variant="secondary" size="sm" onClick={() => void refreshAll()}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('common.refresh')}</span>
            </UiButton>
            {primaryAction}
          </>
        }
      />

      {isLocalOffline && (
        <div
          data-testid="admin-offline-notice"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('admin.offlineNoticeTitle')}
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('admin.offlineNoticeDesc')}
            </p>
          </div>
          <UiButton
            variant="secondary"
            size="sm"
            onClick={() => {
              window.history.pushState({}, '', '/settings');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
          >
            {t('admin.offlineConnectBtn')}
          </UiButton>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer opacity-75 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {/* Segmented Navigation & Active Workspace Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <UiSegmentedControl
          value={tab}
          onChange={(next) => {
            const nextTab = next as 'roi' | 'governance' | 'rbac' | 'saas' | 'harness' | 'cloud' | 'audit' | 'graph';
            setTab(nextTab);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.set('tab', nextTab);
              window.history.replaceState({}, '', url.toString());
            }
          }}
          options={[
            { id: 'roi', label: t('admin.tabRoi'), testId: 'admin-tab-roi' },
            { id: 'governance', label: t('admin.tabGovernance'), testId: 'admin-tab-governance' },
            { id: 'rbac', label: t('admin.tabRbac'), count: tenants.length },
            { id: 'saas', label: t('admin.tabSaas'), count: managedModels.length },
            { id: 'harness', label: t('admin.tabHarness'), testId: 'admin-tab-harness' },
            { id: 'cloud', label: '云端控制', testId: 'admin-tab-cloud' },
            { id: 'audit', label: t('admin.tabAudit'), count: auditLogs.length },
            { id: 'graph', label: t('admin.tabGraph'), count: graphNodes.length },
          ]}
        />

        {tenants.length > 0 && tab !== 'roi' && tab !== 'graph' && tab !== 'saas' && (
          <div className="flex items-center gap-2 text-xs">
            <Building2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            <span style={{ color: 'var(--mo-fg-muted)' }}>{t('admin.activeWorkspace')}:</span>
            <UiSelect
              variant="toolbar"
              ariaLabel={t('admin.activeWorkspace')}
              minMenuWidth={210}
              value={selectedTenantId}
              onChange={setSelectedTenantId}
              options={tenants.map((tenant) => ({
                value: tenant.id,
                label: `${tenant.name} (${tenant.slug})`,
              }))}
            />
          </div>
        )}
      </div>

      {/* TAB 0: EXECUTIVE ROI */}
      {tab === 'roi' && <ExecutiveRoiTab />}

      {/* TAB 0.5: ENTERPRISE GOVERNANCE */}
      {tab === 'governance' && (
        <AdminGovernanceTab
          selectedTenantId={selectedTenantId}
          isLocalOffline={isLocalOffline}
        />
      )}

      {/* TAB 1: TENANTS & RBAC */}
      {tab === 'rbac' && (
        <>
          {tenants.length === 0 ? (
            <UiEmptyState
              icon={<Building2 className="h-6 w-6" />}
              title={t('admin.emptyTenantTitle')}
              description={t('admin.emptyTenantDesc')}
              action={
                <UiButton variant="primary" size="md" onClick={() => setTenantModalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('admin.newTenantBtn')}</span>
                </UiButton>
              }
            />
          ) : (
            <div className="space-y-4">
              {/* KPI Summary Strip */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('admin.activeWorkspace')}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {selectedTenant?.name}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-medium uppercase"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {selectedTenant?.plan || 'enterprise'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    @{selectedTenant?.slug}
                  </div>
                </div>

                <div
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('admin.membersTitle')}
                  </div>
                  <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                    {members.length}
                  </div>
                  <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    RBAC (ADMIN / MEMBER / VIEWER / BOT)
                  </div>
                </div>

                <div
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('admin.apiKeysTitle')}
                  </div>
                  <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                    {activeKeyCount}
                  </div>
                  <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('admin.totalKeysCount').replace('{count}', String(apiKeys.length))}
                  </div>
                </div>
              </div>

              {newTokenReveal && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-600">
                  <div className="min-w-0">
                    <span className="font-semibold">{t('admin.tokenRevealNotice')}: </span>
                    <code className="select-all font-mono">{newTokenReveal}</code>
                  </div>
                  <UiButton
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(newTokenReveal);
                      setCopiedToken(true);
                      setTimeout(() => setCopiedToken(false), 1500);
                    }}
                  >
                    {copiedToken ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedToken ? t('models.copied') : t('models.copyModelId')}</span>
                  </UiButton>
                </div>
              )}

              {/* Members & Scoped API Keys Floating Cards */}
              <div className="grid gap-4 lg:grid-cols-2">
                <section
                  className="flex flex-col rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      <Users className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                      <span>
                        {t('admin.membersTitle')} ({members.length})
                      </span>
                    </h3>
                    <UiButton variant="pill" onClick={() => setMemberModalOpen(true)}>
                      <Plus className="h-3 w-3" />
                      <span>{t('admin.addMemberBtn')}</span>
                    </UiButton>
                  </div>

                  {members.length === 0 ? (
                    <div
                      className="rounded-xl border px-3 py-6 text-center text-xs"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      {t('admin.noMembersHint')}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                        >
                          <span className="truncate font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                            {m.accountId}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {m.role}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section
                  className="flex flex-col rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      <KeyRound className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                      <span>
                        {t('admin.apiKeysTitle')} ({apiKeys.length})
                      </span>
                    </h3>
                    <UiButton variant="pill" onClick={() => setKeyModalOpen(true)}>
                      <Plus className="h-3 w-3" />
                      <span>{t('admin.issueKeyBtn')}</span>
                    </UiButton>
                  </div>

                  {apiKeys.length === 0 ? (
                    <div
                      className="rounded-xl border px-3 py-6 text-center text-xs"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      {t('admin.noKeysHint')}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {apiKeys.map((k) => (
                        <div
                          key={k.id}
                          className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                              {k.name}
                            </div>
                            <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {k.keyPrefix}... · {k.scopesJson}
                            </div>
                          </div>
                          {k.revoked ? (
                            <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-medium text-red-500">
                              {t('admin.revokedStatus')}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void revokeApiKey(k.id)}
                              className="cursor-pointer rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                              aria-label={`Revoke ${k.name}`}
                              title={t('admin.revokeKeyBtn')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: SAAS OPERATOR CLOUD MODELS */}
      {tab === 'saas' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('admin.kpiModelsTitle')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                {managedModels.length}
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('admin.kpiModelsEnabled', { count: managedModels.filter((m) => m.enabled).length })}
              </div>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('admin.kpiKeysTitle')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                {managedModels.filter((m) => m.configured).length} / {managedModels.length}
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('admin.kpiKeysSub')}
              </div>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('admin.kpiBalanceTitle')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-emerald-500">
                ${wallet ? (wallet.balanceUsdMicros / 1_000_000).toFixed(2) : '0.00'}
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {wallet ? `${wallet.planTier.toUpperCase()} · ${t('admin.payAsYouGo')}` : 'Starter'}
              </div>
            </div>
          </div>

          {saasProbeMsg && (
            <div
              className="flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs text-blue-500"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <span>{saasProbeMsg}</span>
              <button type="button" onClick={() => setSaasProbeMsg(null)} className="cursor-pointer opacity-75 hover:opacity-100">
                ×
              </button>
            </div>
          )}

          <section
            className="space-y-3 rounded-2xl border p-5"
            style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  <Coins className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('admin.saasCatalogTitle')}</span>
                </h3>
                <p className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('admin.saasCatalogDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
                  <UiInput
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder={t('admin.cloudCatalogSearchPlaceholder')}
                    className="w-48 pl-8"
                  />
                </div>
                <UiSelect
                  variant="field"
                  ariaLabel="Status Filter"
                  value={catalogStatus}
                  onChange={(v) => setCatalogStatus(v as 'all' | 'ready' | 'needs_key' | 'disabled')}
                  options={[
                    { value: 'all', label: t('admin.cloudCatalogFilterAll') },
                    { value: 'ready', label: t('admin.keyReady') },
                    { value: 'needs_key', label: t('admin.needsApiKey') },
                    { value: 'disabled', label: t('admin.cloudCatalogFilterDisabled') },
                  ]}
                />
              </div>
            </div>

            {catalogVendors.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {['__all__', ...catalogVendors].map((v) => {
                  const active = catalogVendor === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setCatalogVendor(v)}
                      className="cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-pill-bg)',
                        color: active ? '#fff' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {v === '__all__' ? t('admin.cloudCatalogFilterAll') : v}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="space-y-2">
              {filteredManagedModels.length === 0 ? (
                <div
                  className="rounded-xl border px-4 py-8 text-center text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  {t('admin.cloudCatalogEmpty')}
                </div>
              ) : filteredManagedModels.map((m) => {
                const test = modelTests[m.id];
                return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    opacity: m.enabled ? 1 : 0.6,
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {m.displayName}
                      </span>
                      <code className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {m.modelId}
                      </code>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-medium uppercase"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {m.vendor}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-medium uppercase"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {m.protocolType}
                      </span>
                      {m.supportsThinking && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-400">
                          <Sparkles className="h-2.5 w-2.5" />
                          Thinking
                        </span>
                      )}
                      {m.supportsVision && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-500">
                          <Eye className="h-2.5 w-2.5" />
                          Vision
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          m.configured
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {m.configured
                          ? t('admin.keyReady')
                          : t('admin.needsApiKey')}
                      </span>
                      {test?.status === 'ok' && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500"
                          title={test.text}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {test.latencyMs}ms
                        </span>
                      )}
                      {test?.status === 'error' && (
                        <span
                          className="inline-flex max-w-[180px] items-center gap-0.5 truncate rounded-full bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-500"
                          title={test.text}
                        >
                          <XCircle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{test.text}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span className="truncate">{m.upstreamBaseUrl}</span>
                      <span>·</span>
                      <span>
                        In ${(m.inputCostPerMtokMicros / 1_000_000).toFixed(2)}/M · Out $
                        {(m.outputCostPerMtokMicros / 1_000_000).toFixed(2)}/M
                      </span>
                      <span>·</span>
                      <span>{m.contextWindow.toLocaleString()} ctx</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <UiButton
                      variant="pill"
                      disabled={test?.status === 'testing'}
                      onClick={() => void handleProbeCloudModel(m)}
                    >
                      {test?.status === 'testing' ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Radar className="h-3 w-3" />
                      )}
                      <span>{t('admin.cloudImportTestBtn')}</span>
                    </UiButton>
                    <UiButton variant="pill" onClick={() => openSaasModal(m)}>
                      <Pencil className="h-3 w-3" />
                      <span>{t('admin.configureBtn')}</span>
                    </UiButton>
                    <UiButton variant="pill" onClick={() => void handleToggleCloudModelEnabled(m)}>
                      <span>{m.enabled ? t('admin.disableBtn') : t('admin.enableBtn')}</span>
                    </UiButton>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/billing/managed-models/${m.id}`, { method: 'DELETE' });
                        await loadSaasCloud();
                      }}
                      className="cursor-pointer rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                      aria-label={`Delete ${m.modelId}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </section>

          <AdminCloudRoutingPanels
            managedModels={managedModels}
            tenants={tenants}
            isLocalOffline={isLocalOffline}
            refreshToken={refreshCounter}
          />
        </div>
      )}

      {/* TAB 2.5: HARNESS CAPABILITY BUNDLES & FLEET COMPLIANCE */}
      {tab === 'harness' && (
        <AdminHarnessTab
          selectedTenantId={selectedTenantId}
          isLocalOffline={isLocalOffline}
          refreshToken={refreshCounter}
        />
      )}

      {/* TAB 3: AUDIT CHAIN */}
      {tab === 'audit' && (
        <section
          className="space-y-4 rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle2
                className={`h-4 w-4 ${auditVerify?.chainValid ? 'text-emerald-500' : 'text-amber-500'}`}
              />
              <span style={{ color: 'var(--mo-fg-primary)' }}>
                {t('admin.chainIntegrity')}:{' '}
                <strong>{auditVerify?.chainValid ? 'VERIFIED' : 'PENDING / INVALID'}</strong>
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] tabular-nums"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                {auditVerify?.entryCount ?? auditLogs.length} {t('admin.auditEntriesUnit')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="flex h-8 w-52 items-center gap-1.5 rounded-full border px-3"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder={t('admin.searchAuditPlaceholder')}
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>
              <UiButton
                variant="secondary"
                size="sm"
                disabled={!selectedTenantId}
                onClick={() => setAuditModalOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('admin.recordAuditBtn')}</span>
              </UiButton>
            </div>
          </div>

          {filteredAuditLogs.length === 0 ? (
            <UiEmptyState
              icon={<Shield className="h-6 w-6" />}
              title={t('admin.emptyAuditTitle')}
              description={t('admin.emptyAuditDesc')}
            />
          ) : (
            <div className="space-y-1.5">
              {filteredAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {log.action}
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {log.resourceType}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${
                        log.outcome === 'success' ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {log.outcome}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>{new Date(log.createdAt).toLocaleString()}</span>
                    <span>·</span>
                    <span>sha256:{log.entryHash.slice(0, 16)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: CLOUD CONTROL */}
      {tab === 'cloud' && <AdminCloudControlTab />}

      {/* TAB 3: KNOWLEDGE GRAPH */}
      {tab === 'graph' && (
        <AdminGraphTab
          graphNodes={graphNodes}
          graphEdges={graphEdges}
          onOpenEdgeModal={() => setEdgeModalOpen(true)}
        />
      )}

      {/* MODALS */}
      <AdminModals
        t={t}
        isZh={false}
        selectedTenant={selectedTenant}
        submitting={submitting}
        tenantModalOpen={tenantModalOpen}
        setTenantModalOpen={setTenantModalOpen}
        slug={slug}
        setSlug={setSlug}
        tenantName={tenantName}
        setTenantName={setTenantName}
        tenantPlan={tenantPlan}
        setTenantPlan={setTenantPlan}
        handleCreateTenant={handleCreateTenant}
        memberModalOpen={memberModalOpen}
        setMemberModalOpen={setMemberModalOpen}
        memberAccountId={memberAccountId}
        setMemberAccountId={setMemberAccountId}
        memberRole={memberRole}
        setMemberRole={setMemberRole}
        handleAddMember={handleAddMember}
        keyModalOpen={keyModalOpen}
        setKeyModalOpen={setKeyModalOpen}
        keyName={keyName}
        setKeyName={setKeyName}
        keyScopes={keyScopes}
        setKeyScopes={setKeyScopes}
        keyExpiryDays={keyExpiryDays}
        setKeyExpiryDays={setKeyExpiryDays}
        handleIssueApiKey={handleIssueApiKey}
        auditModalOpen={auditModalOpen}
        setAuditModalOpen={setAuditModalOpen}
        auditAction={auditAction}
        setAuditAction={setAuditAction}
        auditResource={auditResource}
        setAuditResource={setAuditResource}
        auditOutcome={auditOutcome}
        setAuditOutcome={setAuditOutcome}
        handleAppendAuditEvent={handleAppendAuditEvent}
        edgeModalOpen={edgeModalOpen}
        setEdgeModalOpen={setEdgeModalOpen}
        edgeSource={edgeSource}
        setEdgeSource={setEdgeSource}
        edgeTarget={edgeTarget}
        setEdgeTarget={setEdgeTarget}
        edgeRelation={edgeRelation}
        setEdgeRelation={setEdgeRelation}
        handleLinkMemoryEdge={handleLinkMemoryEdge}
        saasModalOpen={saasModalOpen}
        setSaasModalOpen={setSaasModalOpen}
        editingCloudModel={editingCloudModel}
        cmModelId={cmModelId}
        setCmModelId={setCmModelId}
        cmDisplayName={cmDisplayName}
        setCmDisplayName={setCmDisplayName}
        cmVendor={cmVendor}
        setCmVendor={setCmVendor}
        cmProtocol={cmProtocol}
        setCmProtocol={setCmProtocol}
        cmBaseUrl={cmBaseUrl}
        setCmBaseUrl={setCmBaseUrl}
        cmApiKey={cmApiKey}
        setCmApiKey={setCmApiKey}
        cmInRate={cmInRate}
        setCmInRate={setCmInRate}
        cmOutRate={cmOutRate}
        setCmOutRate={setCmOutRate}
        cmContext={cmContext}
        setCmContext={setCmContext}
        cmThinking={cmThinking}
        setCmThinking={setCmThinking}
        cmVision={cmVision}
        setCmVision={setCmVision}
        cmEnabled={cmEnabled}
        setCmEnabled={setCmEnabled}
        handleSaveCloudModel={handleSaveCloudModel}
      />

      <CloudProviderImportModal
        open={providerImportOpen}
        onClose={() => setProviderImportOpen(false)}
        onImported={async (res) => {
          await loadSaasCloud();
          setRefreshCounter((c) => c + 1);
          setSaasProbeMsg(
            t('admin.cloudImportDoneNotice', {
              models: res.importedModels,
              channels: res.createdChannels + res.updatedChannels,
            }),
          );
        }}
      />
    </div>
  );
}
