import { useCallback, useEffect, useState } from 'react';
import { Download, Plug, Plus, Puzzle, RefreshCw, Search, Server, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface SkillRecord {
  id: string;
  slug: string;
  name: string;
  summary: string;
  contentMarkdown: string;
  tagsJson: string | null;
  author: string;
  downloads: number;
  createdAt: number;
}

interface PluginRecord {
  id: string;
  pluginId: string;
  name: string;
  version: string;
  schemaVersion: number;
  manifestJson: string;
  enabled: boolean;
  createdAt: number;
}

interface McpServerView {
  id: string;
  name: string;
  transport: string;
  endpointOrCommand: string;
  hasEnvSecret: boolean;
  enabled: boolean;
  createdAt: number;
}

export function SkillHubView() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'skills' | 'plugins' | 'mcp'>('skills');
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Skill publish form
  const [skillSlug, setSkillSlug] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillSummary, setSkillSummary] = useState('');
  const [skillMarkdown, setSkillMarkdown] = useState('# Skill Instructions\n- Verify inputs\n');

  // Ghost plugin v3 form
  const [pluginId, setPluginId] = useState('');
  const [pluginName, setPluginName] = useState('');
  const [pluginVersion, setPluginVersion] = useState('1.0.0');

  // Custom MCP server form
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'streamable_http' | 'sse'>('stdio');
  const [mcpEndpoint, setMcpEndpoint] = useState('');
  const [mcpEnvJson, setMcpEnvJson] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, p, m] = await Promise.all([
        apiRequest<SkillRecord[]>(`/api/v1/skills${query ? `?q=${encodeURIComponent(query)}` : ''}`),
        apiRequest<PluginRecord[]>('/api/v1/plugins'),
        apiRequest<McpServerView[]>('/api/v1/mcp/servers'),
      ]);
      setSkills(s);
      setPlugins(p);
      setServers(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load marketplace data');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function publishSkill(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest<SkillRecord>('/api/v1/skills', {
        method: 'POST',
        body: JSON.stringify({
          slug: skillSlug,
          name: skillName,
          summary: skillSummary,
          contentMarkdown: skillMarkdown,
          tagsJson: '["workspace"]',
        }),
      });
      setSkillSlug('');
      setSkillName('');
      setSkillSummary('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to publish skill');
    }
  }

  async function installSkill(id: string) {
    await apiRequest<SkillRecord>(`/api/v1/skills/${id}/install`, { method: 'POST' });
    await loadAll();
  }

  async function deleteSkill(id: string) {
    await apiRequest<void>(`/api/v1/skills/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  async function installPlugin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const manifestJson = JSON.stringify({
        id: pluginId,
        schemaVersion: 3,
        name: pluginName,
        version: pluginVersion,
      });
      await apiRequest<PluginRecord>('/api/v1/plugins', {
        method: 'POST',
        body: JSON.stringify({
          pluginId,
          name: pluginName,
          version: pluginVersion,
          schemaVersion: 3,
          manifestJson,
          enabled: true,
        }),
      });
      setPluginId('');
      setPluginName('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to install Ghost plugin');
    }
  }

  async function togglePlugin(p: PluginRecord) {
    await apiRequest<PluginRecord>(`/api/v1/plugins/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !p.enabled }),
    });
    await loadAll();
  }

  async function uninstallPlugin(id: string) {
    await apiRequest<void>(`/api/v1/plugins/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  async function registerMcp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest<McpServerView>('/api/v1/mcp/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: mcpName,
          transport: mcpTransport,
          endpointOrCommand: mcpEndpoint,
          envJson: mcpEnvJson || null,
          enabled: true,
        }),
      });
      setMcpName('');
      setMcpEndpoint('');
      setMcpEnvJson('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to register MCP server');
    }
  }

  async function toggleMcp(s: McpServerView) {
    await apiRequest<McpServerView>(`/api/v1/mcp/servers/${s.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !s.enabled }),
    });
    await loadAll();
  }

  async function deleteMcp(id: string) {
    await apiRequest<void>(`/api/v1/mcp/servers/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('view.skills.title')}
          </h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Manage Markdown skills, Ghost Manifest v3 extensions, and custom stdio/HTTP MCP servers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['skills', 'plugins', 'mcp'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition"
              style={{
                backgroundColor: tab === t ? 'var(--mo-accent-primary)' : 'var(--mo-bg-surface)',
                color: tab === t ? '#ffffff' : 'var(--mo-fg-primary)',
                border: '1px solid var(--mo-border-default)',
              }}
            >
              {t === 'skills' ? `Skills (${skills.length})` : t === 'plugins' ? `Ghost Plugins (${plugins.length})` : `MCP Servers (${servers.length})`}
            </button>
          ))}
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              border: '1px solid var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          className="rounded-lg px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#fca5a5',
          }}
        >
          {error}
        </div>
      )}

      {tab === 'skills' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4"
                style={{ color: 'var(--mo-fg-muted)' }}
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Markdown skills by slug, name, or tag..."
                className="w-full rounded-lg py-2 pl-9 pr-3 text-sm outline-none"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  border: '1px solid var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
            </div>

            <div className="space-y-3">
              {skills.map((skill) => (
                <div
                  key={skill.id}
                  className="rounded-xl p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    border: '1px solid var(--mo-border-default)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Puzzle className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                        <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {skill.name}
                        </span>
                        <span className="text-xs font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                          /{skill.slug}
                        </span>
                      </div>
                      <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                        {skill.summary} • by {skill.author} • {skill.downloads} installs
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => installSkill(skill.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Install
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSkill(skill.id)}
                        className="rounded-md p-1.5 text-xs"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        title="Delete skill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {skills.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  No skills published yet. Create one using the form on the right.
                </p>
              )}
            </div>
          </div>

          <form
            onSubmit={publishSkill}
            className="space-y-3 rounded-xl p-4"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              border: '1px solid var(--mo-border-default)',
            }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              Publish Skill
            </h3>
            <input
              required
              value={skillSlug}
              onChange={(e) => setSkillSlug(e.target.value)}
              placeholder="slug (e.g. rust-audit)"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <input
              required
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              placeholder="Display Name"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <input
              value={skillSummary}
              onChange={(e) => setSkillSummary(e.target.value)}
              placeholder="Short summary"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <textarea
              required
              rows={5}
              value={skillMarkdown}
              onChange={(e) => setSkillMarkdown(e.target.value)}
              className="w-full rounded-lg px-3 py-2 font-mono text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Publish Markdown Skill
            </button>
          </form>
        </div>
      )}

      {tab === 'plugins' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {plugins.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl p-4"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  border: '1px solid var(--mo-border-default)',
                }}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Plug className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                    <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      {p.name}
                    </span>
                    <span className="text-xs font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                      {p.pluginId}@{p.version} (v{p.schemaVersion})
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => togglePlugin(p)}
                    className="rounded-md px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: p.enabled ? 'rgba(34,197,94,0.16)' : 'var(--mo-bg-canvas)',
                      color: p.enabled ? '#86efac' : 'var(--mo-fg-muted)',
                      border: '1px solid var(--mo-border-default)',
                    }}
                  >
                    {p.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => uninstallPlugin(p.id)}
                    className="rounded-md p-1.5 text-xs"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {plugins.length === 0 && (
              <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                No Ghost plugins installed yet.
              </p>
            )}
          </div>

          <form
            onSubmit={installPlugin}
            className="space-y-3 rounded-xl p-4"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              border: '1px solid var(--mo-border-default)',
            }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              Install Ghost Plugin (v3)
            </h3>
            <input
              required
              value={pluginId}
              onChange={(e) => setPluginId(e.target.value)}
              placeholder="plugin-id (kebab-case)"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <input
              required
              value={pluginName}
              onChange={(e) => setPluginName(e.target.value)}
              placeholder="Plugin Name"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <input
              required
              value={pluginVersion}
              onChange={(e) => setPluginVersion(e.target.value)}
              placeholder="1.0.0"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Install Ghost Plugin
            </button>
          </form>
        </div>
      )}

      {tab === 'mcp' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {servers.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-xl p-4"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  border: '1px solid var(--mo-border-default)',
                }}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                    <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      {s.name}
                    </span>
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-mono" style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}>
                      {s.transport}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {s.endpointOrCommand} {s.hasEnvSecret ? '• encrypted env' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleMcp(s)}
                    className="rounded-md px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: s.enabled ? 'rgba(34,197,94,0.16)' : 'var(--mo-bg-canvas)',
                      color: s.enabled ? '#86efac' : 'var(--mo-fg-muted)',
                      border: '1px solid var(--mo-border-default)',
                    }}
                  >
                    {s.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMcp(s.id)}
                    className="rounded-md p-1.5 text-xs"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {servers.length === 0 && (
              <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                No custom MCP servers registered yet.
              </p>
            )}
          </div>

          <form
            onSubmit={registerMcp}
            className="space-y-3 rounded-xl p-4"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              border: '1px solid var(--mo-border-default)',
            }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              Add Custom MCP Server
            </h3>
            <input
              required
              value={mcpName}
              onChange={(e) => setMcpName(e.target.value)}
              placeholder="Server Name"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <select
              value={mcpTransport}
              onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'streamable_http' | 'sse')}
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <option value="stdio">stdio</option>
              <option value="streamable_http">streamable_http</option>
              <option value="sse">sse</option>
            </select>
            <input
              required
              value={mcpEndpoint}
              onChange={(e) => setMcpEndpoint(e.target.value)}
              placeholder="Command or HTTP URL"
              className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <input
              value={mcpEnvJson}
              onChange={(e) => setMcpEnvJson(e.target.value)}
              placeholder='Optional encrypted env JSON (e.g. {"TOKEN":"..."})'
              className="w-full rounded-lg px-3 py-2 font-mono text-xs outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                border: '1px solid var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Register MCP Server
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
