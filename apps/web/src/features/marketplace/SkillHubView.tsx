import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Plug,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
  UiTextarea,
} from '../../components/ui';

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
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [tab, setTab] = useState<'skills' | 'plugins' | 'mcp'>('skills');
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // On-demand create modals
  const [createOpen, setCreateOpen] = useState(false);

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
    void loadAll();
  }, [loadAll]);

  async function publishSkill() {
    if (!skillSlug.trim() || !skillName.trim()) return;
    setError(null);
    try {
      await apiRequest<SkillRecord>('/api/v1/skills', {
        method: 'POST',
        body: JSON.stringify({
          slug: skillSlug.trim(),
          name: skillName.trim(),
          summary: skillSummary.trim(),
          contentMarkdown: skillMarkdown,
          tagsJson: '["workspace"]',
        }),
      });
      setSkillSlug('');
      setSkillName('');
      setSkillSummary('');
      setCreateOpen(false);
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

  async function installPlugin() {
    if (!pluginId.trim() || !pluginName.trim()) return;
    setError(null);
    try {
      const manifestJson = JSON.stringify({
        id: pluginId.trim(),
        schemaVersion: 3,
        name: pluginName.trim(),
        version: pluginVersion.trim() || '1.0.0',
      });
      await apiRequest<PluginRecord>('/api/v1/plugins', {
        method: 'POST',
        body: JSON.stringify({
          pluginId: pluginId.trim(),
          name: pluginName.trim(),
          version: pluginVersion.trim() || '1.0.0',
          schemaVersion: 3,
          manifestJson,
          enabled: true,
        }),
      });
      setPluginId('');
      setPluginName('');
      setCreateOpen(false);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to install plugin');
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

  async function registerMcp() {
    if (!mcpName.trim() || !mcpEndpoint.trim()) return;
    setError(null);
    try {
      await apiRequest<McpServerView>('/api/v1/mcp/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: mcpName.trim(),
          transport: mcpTransport,
          endpointOrCommand: mcpEndpoint.trim(),
          envJson: mcpEnvJson.trim() || null,
          enabled: true,
        }),
      });
      setMcpName('');
      setMcpEndpoint('');
      setMcpEnvJson('');
      setCreateOpen(false);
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

  const primaryCtaLabel =
    tab === 'skills'
      ? isZh
        ? '新建技能'
        : 'New Skill'
      : tab === 'plugins'
        ? isZh
          ? '安装插件'
          : 'Install Plugin'
        : isZh
          ? '添加 MCP'
          : 'Add MCP Server';

  const modalTitle =
    tab === 'skills'
      ? isZh
        ? '发布 Markdown 技能'
        : 'Publish Markdown Skill'
      : tab === 'plugins'
        ? isZh
          ? '安装扩展插件 (v3)'
          : 'Install Extension Plugin (v3)'
        : isZh
          ? '连接自定义 MCP 服务'
          : 'Add Custom MCP Server';

  const filteredPlugins = query.trim()
    ? plugins.filter(
        (p) =>
          p.name.toLowerCase().includes(query.toLowerCase()) ||
          p.pluginId.toLowerCase().includes(query.toLowerCase()),
      )
    : plugins;

  const filteredServers = query.trim()
    ? servers.filter(
        (s) =>
          s.name.toLowerCase().includes(query.toLowerCase()) ||
          s.endpointOrCommand.toLowerCase().includes(query.toLowerCase()),
      )
    : servers;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Plug className="h-5 w-5 shrink-0" />}
        title={isZh ? '插件与技能' : 'Plugins & Skills'}
        subtitle={
          isZh
            ? '为 MateOne 扩展斜杠技能、应用插件与自定义 stdio / HTTP MCP 工具能力。'
            : 'Extend MateOne with reusable slash skills, extension plugins, and MCP servers.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={isZh ? '刷新' : 'Refresh'}
              title={isZh ? '刷新' : 'Refresh'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{primaryCtaLabel}</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {/* Segmented Switcher + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <UiSegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { id: 'skills', label: isZh ? '技能库' : 'Skills', count: skills.length },
            { id: 'plugins', label: isZh ? '扩展插件' : 'Plugins', count: plugins.length },
            { id: 'mcp', label: 'MCP', count: servers.length },
          ]}
        />

        <div
          className="flex h-8 w-full items-center gap-2 rounded-full border px-3 sm:w-72"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isZh ? '搜索技能、插件或 MCP...' : 'Search skills, plugins, or MCP...'}
            className="w-full min-w-0 bg-transparent text-xs outline-none"
          />
        </div>
      </div>

      {/* Skills Tab */}
      {tab === 'skills' && (
        skills.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Puzzle className="h-6 w-6" />}
            title={isZh ? '暂无已发布技能' : 'No skills published yet'}
            description={
              isZh
                ? '创建 Markdown 技能后，可在对话中直接输入 /技能名 调用执行。'
                : 'Publish reusable Markdown skills and invoke them via /slug in any conversation.'
            }
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryCtaLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {skills.map((skill) => (
              <div
                key={skill.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                      >
                        <Puzzle className="h-4 w-4" style={{ color: 'var(--mo-fg-primary)' }} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold">{skill.name}</div>
                        <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          /{skill.slug}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteSkill(skill.id)}
                      className="cursor-pointer rounded-lg p-1 text-red-500/80 hover:bg-red-500/10"
                      aria-label={`Delete ${skill.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {skill.summary || skill.contentMarkdown}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {skill.author} · {skill.downloads} {isZh ? '次安装' : 'installs'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void installSkill(skill.id)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <Download className="h-3 w-3" />
                    <span>{isZh ? '启用' : 'Install'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Plugins Tab */}
      {tab === 'plugins' && (
        filteredPlugins.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Plug className="h-6 w-6" />}
            title={isZh ? '尚未安装扩展插件' : 'No plugins installed'}
            description={
              isZh
                ? '安装 Ghost Manifest v3 插件包，一键增强工具链、面板与模型路由能力。'
                : 'Install Ghost Manifest v3 bundles to extend workflows and custom tools.'
            }
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryCtaLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPlugins.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                    >
                      <Plug className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold">{p.name}</div>
                      <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {p.pluginId}@{p.version}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void uninstallPlugin(p.id)}
                    className="cursor-pointer rounded-lg p-1 text-red-500/80 hover:bg-red-500/10"
                    aria-label={`Uninstall ${p.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    Schema v{p.schemaVersion}
                  </span>
                  <button
                    type="button"
                    onClick={() => void togglePlugin(p)}
                    className={`h-7 cursor-pointer rounded-full px-3 text-[11px] font-medium ${
                      p.enabled ? 'bg-emerald-500/15 text-emerald-500' : 'mo-hover border'
                    }`}
                    style={!p.enabled ? { borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' } : undefined}
                  >
                    {p.enabled ? (isZh ? '已启用' : 'Enabled') : isZh ? '已停用' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* MCP Tab */}
      {tab === 'mcp' && (
        filteredServers.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Server className="h-6 w-6" />}
            title={isZh ? '尚未接入 MCP 服务' : 'No MCP servers connected'}
            description={
              isZh
                ? '添加本地 stdio 或远程 HTTP/SSE MCP 服务，赋予智能体读取数据库、浏览器或业务接口的能力。'
                : 'Connect stdio, streamable HTTP, or SSE MCP servers for live tool access.'
            }
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryCtaLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredServers.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                      >
                        <Server className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold">{s.name}</div>
                        <span
                          className="mt-0.5 inline-block rounded-full px-2 py-0.5 font-mono text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {s.transport}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteMcp(s.id)}
                      className="cursor-pointer rounded-lg p-1 text-red-500/80 hover:bg-red-500/10"
                      aria-label={`Delete ${s.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-2.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }} title={s.endpointOrCommand}>
                    {s.endpointOrCommand}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {s.hasEnvSecret ? (isZh ? '已加密密钥' : 'Encrypted env') : isZh ? '无环境变量' : 'Standard'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void toggleMcp(s)}
                    className={`h-7 cursor-pointer rounded-full px-3 text-[11px] font-medium ${
                      s.enabled ? 'bg-emerald-500/15 text-emerald-500' : 'mo-hover border'
                    }`}
                    style={!s.enabled ? { borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' } : undefined}
                  >
                    {s.enabled ? (isZh ? '已启用' : 'Enabled') : isZh ? '已停用' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Contextual Create Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={modalTitle}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (tab === 'skills') void publishSkill();
                else if (tab === 'plugins') void installPlugin();
                else void registerMcp();
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{primaryCtaLabel}</span>
            </button>
          </>
        }
      >
        {tab === 'skills' && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Slug</span>
                <UiInput
                  value={skillSlug}
                  onChange={(e) => setSkillSlug(e.target.value)}
                  placeholder="rust-audit"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {isZh ? '显示名称' : 'Display Name'}
                </span>
                <UiInput
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Rust Audit"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '简介' : 'Summary'}
              </span>
              <UiInput
                value={skillSummary}
                onChange={(e) => setSkillSummary(e.target.value)}
                placeholder={isZh ? '一句话说明这个技能做什么...' : 'Short summary'}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                Markdown Instructions
              </span>
              <UiTextarea
                rows={5}
                value={skillMarkdown}
                onChange={(e) => setSkillMarkdown(e.target.value)}
                className="font-mono"
              />
            </label>
          </div>
        )}

        {tab === 'plugins' && (
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Plugin ID</span>
              <UiInput
                value={pluginId}
                onChange={(e) => setPluginId(e.target.value)}
                placeholder="github-pr-helper"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {isZh ? '插件名称' : 'Plugin Name'}
                </span>
                <UiInput
                  value={pluginName}
                  onChange={(e) => setPluginName(e.target.value)}
                  placeholder="GitHub PR Helper"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {isZh ? '版本号' : 'Version'}
                </span>
                <UiInput
                  value={pluginVersion}
                  onChange={(e) => setPluginVersion(e.target.value)}
                  placeholder="1.0.0"
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'mcp' && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {isZh ? '服务名称' : 'Server Name'}
                </span>
                <UiInput
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="postgres-ro"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {isZh ? '传输协议' : 'Transport'}
                </span>
                <UiSelect
                  variant="field"
                  ariaLabel="MCP Transport"
                  value={mcpTransport}
                  onChange={(next) => setMcpTransport(next as 'stdio' | 'streamable_http' | 'sse')}
                  options={[
                    { value: 'stdio', label: 'stdio' },
                    { value: 'streamable_http', label: 'streamable_http' },
                    { value: 'sse', label: 'sse' },
                  ]}
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '命令或端点 URL' : 'Command or HTTP URL'}
              </span>
              <UiInput
                value={mcpEndpoint}
                onChange={(e) => setMcpEndpoint(e.target.value)}
                placeholder="npx -y @modelcontextprotocol/server-filesystem ."
                className="font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '环境变量 JSON（加密存储，可选）' : 'Encrypted Env JSON (optional)'}
              </span>
              <UiTextarea
                rows={3}
                value={mcpEnvJson}
                onChange={(e) => setMcpEnvJson(e.target.value)}
                placeholder='{"API_KEY":"..."}'
                className="font-mono"
              />
            </label>
          </div>
        )}
      </UiModal>
    </div>
  );
}
