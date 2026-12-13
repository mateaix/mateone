import { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, KeyRound, Network, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface Tenant {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: string;
}

interface WorkspaceMember {
  id: string;
  tenantId: string;
  accountId: string;
  role: string;
}

interface ApiKeyView {
  id: string;
  name: string;
  keyPrefix: string;
  scopesJson: string;
  revoked: boolean;
}

interface AuditLog {
  id: string;
  action: string;
  resourceType: string;
  outcome: string;
  entryHash: string;
  createdAt: number;
}

interface AuditVerificationResult {
  tenantId: string;
  entryCount: number;
  chainValid: boolean;
}

interface MemoryNode {
  id: string;
  title: string;
  scope: string;
}

interface MemoryEdge {
  id: string;
  sourceMemoryId: string;
  targetMemoryId: string;
  relation: string;
  weight: number;
}

export function AdminConsoleView() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'rbac' | 'audit' | 'graph'>('rbac');
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [newTokenReveal, setNewTokenReveal] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditVerify, setAuditVerify] = useState<AuditVerificationResult | null>(null);
  const [graphNodes, setGraphNodes] = useState<MemoryNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<MemoryEdge[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Forms
  const [slug, setSlug] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [memberAccountId, setMemberAccountId] = useState('');
  const [memberRole, setMemberRole] = useState('MEMBER');
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState('["sessions:*","workflows:read"]');
  const [auditAction, setAuditAction] = useState('policy.updated');
  const [edgeSource, setEdgeSource] = useState('');
  const [edgeTarget, setEdgeTarget] = useState('');
  const [edgeRelation, setEdgeRelation] = useState('RELATES_TO');

  const loadTenants = useCallback(async () => {
    try {
      const list = await apiRequest<Tenant[]>('/api/v1/tenants');
      setTenants(list);
      if (list.length > 0 && !selectedTenantId) {
        setSelectedTenantId(list[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load tenants');
    }
  }, [selectedTenantId]);

  const loadTenantDetails = useCallback(async (tid: string) => {
    if (!tid) return;
    try {
      const [m, k, logs, verify] = await Promise.all([
        apiRequest<WorkspaceMember[]>(`/api/v1/tenants/${tid}/members`),
        apiRequest<ApiKeyView[]>(`/api/v1/tenants/${tid}/api-keys`),
        apiRequest<AuditLog[]>(`/api/v1/audit/logs?tenantId=${encodeURIComponent(tid)}`),
        apiRequest<AuditVerificationResult>(`/api/v1/audit/verify?tenantId=${encodeURIComponent(tid)}`),
      ]);
      setMembers(m);
      setApiKeys(k);
      setAuditLogs(logs);
      setAuditVerify(verify);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workspace details');
    }
  }, []);

  const loadGraph = useCallback(async () => {
    try {
      const g = await apiRequest<{ nodes: MemoryNode[]; edges: MemoryEdge[] }>('/api/v1/memory/graph');
      setGraphNodes(g.nodes);
      setGraphEdges(g.edges);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load memory graph');
    }
  }, []);

  useEffect(() => {
    void loadTenants();
    void loadGraph();
  }, [loadTenants, loadGraph]);

  useEffect(() => {
    if (selectedTenantId) {
      void loadTenantDetails(selectedTenantId);
    }
  }, [selectedTenantId, loadTenantDetails]);

  async function createTenant(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const created = await apiRequest<Tenant>('/api/v1/tenants', {
      method: 'POST',
      body: JSON.stringify({ slug, name: tenantName, plan: 'enterprise' }),
    });
    setSlug('');
    setTenantName('');
    setSelectedTenantId(created.id);
    await loadTenants();
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    await apiRequest(`/api/v1/tenants/${selectedTenantId}/members`, {
      method: 'POST',
      body: JSON.stringify({ accountId: memberAccountId, role: memberRole }),
    });
    setMemberAccountId('');
    await loadTenantDetails(selectedTenantId);
  }

  async function issueApiKey(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    const receipt = await apiRequest<{ plaintextToken: string }>(
      `/api/v1/tenants/${selectedTenantId}/api-keys`,
      {
        method: 'POST',
        body: JSON.stringify({ name: keyName, scopesJson: keyScopes, expiresInDays: 90 }),
      },
    );
    setNewTokenReveal(receipt.plaintextToken);
    setKeyName('');
    await loadTenantDetails(selectedTenantId);
  }

  async function revokeApiKey(keyId: string) {
    if (!selectedTenantId) return;
    await apiRequest(`/api/v1/tenants/${selectedTenantId}/api-keys/${keyId}`, { method: 'DELETE' });
    await loadTenantDetails(selectedTenantId);
  }

  async function appendAuditEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    await apiRequest('/api/v1/audit/logs', {
      method: 'POST',
      body: JSON.stringify({
        tenantId: selectedTenantId,
        action: auditAction,
        resourceType: 'console',
        outcome: 'success',
      }),
    });
    await loadTenantDetails(selectedTenantId);
  }

  async function linkMemoryEdge(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/v1/memory/edges', {
      method: 'POST',
      body: JSON.stringify({
        sourceMemoryId: edgeSource,
        targetMemoryId: edgeTarget,
        relation: edgeRelation,
        weight: 1.0,
      }),
    });
    setEdgeSource('');
    setEdgeTarget('');
    await loadGraph();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Shield className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.admin.title')}
          </h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Multi-tenant workspace administration, scoped API keys, tamper-evident SHA-256 logs, and graph memory links.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['rbac', 'audit', 'graph'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium capitalize"
              style={{
                backgroundColor: tab === t ? 'var(--mo-accent-primary)' : 'var(--mo-bg-surface)',
                color: tab === t ? '#ffffff' : 'var(--mo-fg-primary)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              {t === 'rbac' ? 'Tenants & RBAC' : t === 'audit' ? 'Audit Chain' : 'Knowledge Graph'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              void loadTenants();
              void loadGraph();
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          className="rounded-lg border px-3 py-2 text-xs"
          style={{ backgroundColor: 'rgba(239,68,68,0.12)', borderColor: 'rgba(239,68,68,0.35)', color: '#fca5a5' }}
        >
          {error}
        </div>
      )}

      {tenants.length > 0 && tab !== 'graph' && (
        <div className="flex items-center gap-2 text-xs">
          <Building2 className="h-4 w-4" style={{ color: 'var(--mo-fg-muted)' }} />
          <span>Active Workspace:</span>
          <select
            value={selectedTenantId}
            onChange={(e) => setSelectedTenantId(e.target.value)}
            className="rounded-lg border px-2.5 py-1 text-xs outline-none"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.slug})
              </option>
            ))}
          </select>
        </div>
      )}

      {tab === 'rbac' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <form
              onSubmit={createTenant}
              className="space-y-2.5 rounded-xl border p-4"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <h3 className="text-sm font-semibold">Create Workspace Tenant</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="slug (e.g. acme-ai)"
                  className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                />
                <input
                  required
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  placeholder="Organization Name"
                  className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                />
              </div>
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                Create Tenant
              </button>
            </form>

            <div
              className="space-y-3 rounded-xl border p-4"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <h3 className="text-sm font-semibold">Workspace Members ({members.length})</h3>
              <form onSubmit={addMember} className="flex gap-2">
                <input
                  required
                  value={memberAccountId}
                  onChange={(e) => setMemberAccountId(e.target.value)}
                  placeholder="Account ID"
                  className="flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                />
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  className="rounded-lg border px-2 py-1.5 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="MEMBER">MEMBER</option>
                  <option value="VIEWER">VIEWER</option>
                  <option value="BOT">BOT</option>
                </select>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  Add
                </button>
              </form>
              <div className="space-y-1.5">
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                  >
                    <span className="font-mono">{m.accountId}</span>
                    <span className="rounded px-2 py-0.5 text-[10px] font-semibold">{m.role}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div
            className="space-y-3 rounded-xl border p-4"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <KeyRound className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
              Scoped API Keys ({apiKeys.length})
            </h3>
            <form onSubmit={issueApiKey} className="space-y-2">
              <input
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Key label (e.g. GitHub Runner)"
                className="w-full rounded-lg border px-3 py-1.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <input
                required
                value={keyScopes}
                onChange={(e) => setKeyScopes(e.target.value)}
                className="w-full rounded-lg border px-3 py-1.5 font-mono text-xs outline-none"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                Issue Scoped Key
              </button>
            </form>
            {newTokenReveal && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] text-emerald-600">
                Save once: <code className="select-all">{newTokenReveal}</code>
              </div>
            )}
            <div className="space-y-2">
              {apiKeys.map((k) => (
                <div
                  key={k.id}
                  className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <div>
                    <div className="font-medium">{k.name}</div>
                    <div className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {k.keyPrefix}... • {k.scopesJson}
                    </div>
                  </div>
                  {k.revoked ? (
                    <span className="text-[10px] text-rose-400">REVOKED</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void revokeApiKey(k.id)}
                      className="rounded p-1"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div
          className="space-y-4 rounded-xl border p-4"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle2
                className={`h-4 w-4 ${auditVerify?.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}
              />
              <span>
                Chain Integrity: <strong>{auditVerify?.chainValid ? 'VERIFIED' : 'INVALID'}</strong> ({auditVerify?.entryCount ?? 0} entries)
              </span>
            </div>
            <form onSubmit={appendAuditEvent} className="flex gap-2">
              <input
                required
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
                className="rounded-lg border px-3 py-1.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <button
                type="submit"
                className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                Record Event
              </button>
            </form>
          </div>
          <div className="space-y-2">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <div>
                  <span className="font-semibold">{log.action}</span>{' '}
                  <span style={{ color: 'var(--mo-fg-muted)' }}>({log.resourceType})</span>
                </div>
                <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  sha256:{log.entryHash.slice(0, 16)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'graph' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div
            className="space-y-3 rounded-xl border p-4 lg:col-span-2"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Network className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
              Memory Knowledge Graph ({graphNodes.length} nodes · {graphEdges.length} edges)
            </h3>
            <div
              className="overflow-x-auto rounded-lg border p-3"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
            >
              <svg viewBox="0 0 640 260" className="min-w-[520px] w-full">
                {graphEdges.map((edge) => {
                  const sIdx = graphNodes.findIndex((n) => n.id === edge.sourceMemoryId);
                  const tIdx = graphNodes.findIndex((n) => n.id === edge.targetMemoryId);
                  if (sIdx < 0 || tIdx < 0) return null;
                  const sx = 65 + (sIdx % 4) * 145;
                  const sy = 40 + Math.floor(sIdx / 4) * 75;
                  const tx = 65 + (tIdx % 4) * 145;
                  const ty = 40 + Math.floor(tIdx / 4) * 75;
                  return (
                    <line
                      key={edge.id}
                      x1={sx + 50}
                      y1={sy + 14}
                      x2={tx + 50}
                      y2={ty + 14}
                      stroke="var(--mo-accent-primary)"
                      strokeWidth={1.5}
                      strokeDasharray="4 2"
                    />
                  );
                })}
                {graphNodes.slice(0, 12).map((node, idx) => {
                  const x = 65 + (idx % 4) * 145;
                  const y = 40 + Math.floor(idx / 4) * 75;
                  return (
                    <g key={node.id} transform={`translate(${x}, ${y})`}>
                      <rect
                        width={116}
                        height={30}
                        rx={8}
                        fill="var(--mo-bg-surface)"
                        stroke="var(--mo-border-default)"
                      />
                      <text x={8} y={13} fill="var(--mo-fg-primary)" fontSize="9.5" fontWeight="600">
                        {node.title.slice(0, 17)}
                      </text>
                      <text x={8} y={24} fill="var(--mo-fg-muted)" fontSize="8">
                        {node.scope} · {node.id.slice(0, 8)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          <form
            onSubmit={linkMemoryEdge}
            className="space-y-3 rounded-xl border p-4"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <h3 className="text-sm font-semibold">Link Memory Nodes</h3>
            <input
              required
              value={edgeSource}
              onChange={(e) => setEdgeSource(e.target.value)}
              placeholder="Source Memory ID"
              className="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              required
              value={edgeTarget}
              onChange={(e) => setEdgeTarget(e.target.value)}
              placeholder="Target Memory ID"
              className="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              required
              value={edgeRelation}
              onChange={(e) => setEdgeRelation(e.target.value)}
              placeholder="RELATES_TO / DEPENDS_ON"
              className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="submit"
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Graph Edge
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
