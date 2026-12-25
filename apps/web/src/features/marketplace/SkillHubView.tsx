import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  MessageSquare,
  Pencil,
  Play,
  Plug,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { McpToolPlaygroundModal, type PlaygroundMcpTool } from './McpToolPlaygroundModal';
import { PluginDetailModal, type PluginDetailData } from './PluginDetailModal';
import { PluginCardLinkedApps } from './PluginLinkedAppsStrip';
import { SkillHubCreateModal } from './SkillHubCreateModal';
import { normalizeMcpDisplayEndpoint, parseSkillMarkdownFile } from './skillMarkdownParser';
import { findAppsUsingPlugin, normalizeAppPluginId, type ScenarioAppDef } from '../apps/appsCatalog';
import { APPS_UPDATED_EVENT, readCustomApps } from '../apps/appsStore';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiStatusBadge,
  UiStatusToggle,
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

interface CatalogPluginItem {
  pluginId: string;
  name: string;
  nameZh: string;
  version: string;
  schemaVersion: number;
  category: string;
  description: string;
  descriptionZh: string;
  sourceModule: string;
  license: string;
  tools: string[];
  permissions: string[];
  defaultSeed: boolean;
  manifestJson: string;
}

interface CatalogSkillItem {
  slug: string;
  name: string;
  nameZh: string;
  category: string;
  summary: string;
  summaryZh: string;
  sourceModule: string;
  license: string;
  tags: string[];
  author: string;
  defaultSeed: boolean;
  contentMarkdown: string;
}

interface CatalogMcpItem {
  id: string;
  name: string;
  nameZh: string;
  category: string;
  description: string;
  descriptionZh: string;
  transport: string;
  endpointOrCommand: string;
  license: string;
  envHint: string;
  defaultSeed: boolean;
}

interface OpenSourceCatalogView {
  plugins: CatalogPluginItem[];
  skills: CatalogSkillItem[];
  mcpTemplates: CatalogMcpItem[];
}

interface RustMcpToolInfo extends PlaygroundMcpTool {
  serverId?: string;
  server_id?: string;
}

function parseManifestMeta(raw: string): {
  description?: string;
  category?: string;
  license?: string;
  sourceModule?: string;
  tools?: string[];
  permissions?: string[];
} {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    return {
      description: typeof obj.description === 'string' ? obj.description : undefined,
      category: typeof obj.category === 'string' ? obj.category : undefined,
      license: typeof obj.license === 'string' ? obj.license : undefined,
      sourceModule: typeof obj.sourceModule === 'string' ? obj.sourceModule : undefined,
      tools: Array.isArray(obj.tools) ? obj.tools.map(String) : undefined,
      permissions: Array.isArray(obj.permissions) ? obj.permissions.map(String) : undefined,
    };
  } catch {
    return {};
  }
}

export function SkillHubView({
  onLaunchInChat,
  onLaunchAppInChat,
}: {
  onLaunchInChat?: (params: { skillSlug?: string; mcpTool?: string; mcpServerId?: string }) => void;
  onLaunchAppInChat?: (app: ScenarioAppDef) => void;
} = {}) {
  const { locale, t } = useI18n();
  const preferZh = locale.startsWith('zh');
  const skillFileInputRef = useRef<HTMLInputElement | null>(null);
  const deepLinkOpenedRef = useRef<string | null>(null);
  const [customApps, setCustomApps] = useState<ScenarioAppDef[]>(() => readCustomApps());
  useEffect(() => {
    const syncApps = () => setCustomApps(readCustomApps());
    window.addEventListener(APPS_UPDATED_EVENT, syncApps);
    return () => window.removeEventListener(APPS_UPDATED_EVENT, syncApps);
  }, []);

  const [tab, setTab] = useState<'plugins' | 'skills' | 'mcp'>('plugins');
  const [pluginCategory, setPluginCategory] = useState<string>('all');
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [catalog, setCatalog] = useState<OpenSourceCatalogView>({
    plugins: [],
    skills: [],
    mcpTemplates: [],
  });
  const [rustMcpTools, setRustMcpTools] = useState<RustMcpToolInfo[]>([]);
  const [rustMcpOnline, setRustMcpOnline] = useState(false);

  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [detailPlugin, setDetailPlugin] = useState<PluginDetailData | null>(null);

  // Markdown preview modal
  const [previewSkill, setPreviewSkill] = useState<{
    title: string;
    subtitle: string;
    markdown: string;
    slug?: string;
  } | null>(null);
  const [editingSkillSlug, setEditingSkillSlug] = useState<string | null>(null);
  const [playgroundOpen, setPlaygroundOpen] = useState(false);
  const [playgroundToolName, setPlaygroundToolName] = useState('');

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
      const mcpBase = getConnectionConfig().localMcpUrl;
      const [s, p, m, cat, liveTools] = await Promise.all([
        apiRequest<SkillRecord[]>(`/api/v1/skills${query ? `?q=${encodeURIComponent(query)}` : ''}`),
        apiRequest<PluginRecord[]>('/api/v1/plugins'),
        apiRequest<McpServerView[]>('/api/v1/mcp/servers'),
        apiRequest<OpenSourceCatalogView>('/api/v1/marketplace/catalog').catch(() => ({
          plugins: [],
          skills: [],
          mcpTemplates: [],
        })),
        fetch(`${mcpBase}/v1/tools`, { signal: AbortSignal.timeout(1500) })
          .then(async (res) => (res.ok ? ((await res.json()) as RustMcpToolInfo[]) : null))
          .catch(() => null),
      ]);
      setSkills(s);
      setPlugins(p);
      setServers(m);
      setCatalog(cat);
      if (Array.isArray(liveTools)) {
        setRustMcpOnline(true);
        setRustMcpTools(liveTools);
      } else {
        setRustMcpOnline(false);
        setRustMcpTools([]);
      }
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
      setEditingSkillSlug(null);
      setCreateOpen(false);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to publish skill');
    }
  }

  function openEditSkill(skill: SkillRecord) {
    setTab('skills');
    setEditingSkillSlug(skill.slug);
    setSkillSlug(skill.slug);
    setSkillName(skill.name);
    setSkillSummary(skill.summary || '');
    setSkillMarkdown(skill.contentMarkdown || '');
    setCreateOpen(true);
  }

  async function handleImportSkillFile(file: File | null) {
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = parseSkillMarkdownFile(raw, file.name);
      setTab('skills');
      setEditingSkillSlug(null);
      setSkillSlug(parsed.slug);
      setSkillName(parsed.name);
      setSkillSummary(parsed.summary);
      setSkillMarkdown(parsed.contentMarkdown);
      setCreateOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to read SKILL.md');
    }
  }

  async function importCatalogSkill(item: CatalogSkillItem) {
    setBusyKey(`skill:${item.slug}`);
    setError(null);
    try {
      await apiRequest<SkillRecord>('/api/v1/skills', {
        method: 'POST',
        body: JSON.stringify({
          slug: item.slug,
          name: preferZh ? item.nameZh : item.name,
          summary: preferZh ? item.summaryZh : item.summary,
          contentMarkdown: item.contentMarkdown,
          tagsJson: JSON.stringify(item.tags),
          author: item.author,
        }),
      });
      setNotice(
        t('marketplace.noticeImportedSkill', {
          name: preferZh ? item.nameZh : item.name,
          slug: item.slug,
        }),
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import skill');
    } finally {
      setBusyKey(null);
    }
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

  async function installCatalogPlugin(item: CatalogPluginItem) {
    setBusyKey(`plugin:${item.pluginId}`);
    setError(null);
    try {
      await apiRequest<PluginRecord>('/api/v1/plugins', {
        method: 'POST',
        body: JSON.stringify({
          pluginId: item.pluginId,
          name: preferZh ? item.nameZh : item.name,
          version: item.version,
          schemaVersion: item.schemaVersion,
          manifestJson: item.manifestJson,
          enabled: true,
        }),
      });
      setNotice(
        t('marketplace.noticeInstalledPlugin', {
          name: preferZh ? item.nameZh : item.name,
          id: item.pluginId,
        }),
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to install plugin');
    } finally {
      setBusyKey(null);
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

  async function syncServerToRustGateway(payload: {
    id?: string;
    name: string;
    transport: string;
    endpointOrCommand: string;
    enabled: boolean;
  }): Promise<boolean> {
    try {
      const mcpBase = getConnectionConfig().localMcpUrl.replace(/\/+$/, '');
      const res = await fetch(`${mcpBase}/v1/servers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: payload.id || payload.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-'),
          name: payload.name,
          transport: payload.transport,
          endpoint_or_command: payload.endpointOrCommand,
          enabled: payload.enabled,
        }),
        signal: AbortSignal.timeout(2000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function registerMcp() {
    if (!mcpName.trim() || !mcpEndpoint.trim()) return;
    setError(null);
    try {
      const created = await apiRequest<McpServerView>('/api/v1/mcp/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: mcpName.trim(),
          transport: mcpTransport,
          endpointOrCommand: mcpEndpoint.trim(),
          envJson: mcpEnvJson.trim() || null,
          enabled: true,
        }),
      });
      const synced = await syncServerToRustGateway(created);
      setNotice(
        t(synced ? 'marketplace.mcpSyncedGateway' : 'marketplace.mcpSavedLocalOnly', {
          name: created.name,
        }),
      );
      setMcpName('');
      setMcpEndpoint('');
      setMcpEnvJson('');
      setCreateOpen(false);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to register MCP server');
    }
  }

  async function connectCatalogMcp(item: CatalogMcpItem) {
    if (item.envHint) {
      setTab('mcp');
      setMcpName(preferZh ? item.nameZh : item.name);
      setMcpTransport((item.transport as 'stdio' | 'streamable_http' | 'sse') || 'stdio');
      setMcpEndpoint(item.endpointOrCommand);
      setMcpEnvJson(item.envHint);
      setCreateOpen(true);
      return;
    }
    setBusyKey(`mcp:${item.id}`);
    setError(null);
    try {
      const created = await apiRequest<McpServerView>('/api/v1/mcp/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: preferZh ? item.nameZh : item.name,
          transport: item.transport,
          endpointOrCommand: item.endpointOrCommand,
          enabled: true,
        }),
      });
      const synced = await syncServerToRustGateway(created);
      setNotice(
        t(synced ? 'marketplace.mcpSyncedGateway' : 'marketplace.mcpSavedLocalOnly', {
          name: preferZh ? item.nameZh : item.name,
        }),
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to connect MCP template');
    } finally {
      setBusyKey(null);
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

  const headerCtaLabel =
    tab === 'skills'
      ? t('marketplace.actionSkills')
      : tab === 'plugins'
        ? t('marketplace.actionPlugins')
        : t('marketplace.actionMcp');

  const primaryCtaLabel =
    tab === 'skills' && editingSkillSlug ? t('marketplace.saveSkill') : headerCtaLabel;

  const modalTitle =
    tab === 'skills'
      ? editingSkillSlug
        ? t('marketplace.editSkill')
        : t('marketplace.modalSkillTitle')
      : tab === 'plugins'
        ? t('marketplace.modalPluginTitle')
        : t('marketplace.modalMcpTitle');

  const qLower = query.trim().toLowerCase();

  const installedPluginIds = useMemo(
    () => new Set(plugins.map((p) => p.pluginId.toLowerCase())),
    [plugins],
  );
  const catalogByPluginId = useMemo(
    () => new Map(catalog.plugins.map((p) => [p.pluginId, p])),
    [catalog.plugins],
  );
  useEffect(() => {
    const rawTarget = new URLSearchParams(window.location.search).get('plugin');
    if (!rawTarget || (plugins.length === 0 && catalog.plugins.length === 0)) return;
    const target = normalizeAppPluginId(rawTarget);
    if (deepLinkOpenedRef.current === target) return;
    const inst = plugins.find((p) => normalizeAppPluginId(p.pluginId) === target);
    const catItem = catalogByPluginId.get(target);
    if (!inst && !catItem) return;
    deepLinkOpenedRef.current = target;
    setTab('plugins');
    if (inst) {
      const meta = parseManifestMeta(inst.manifestJson);
      setDetailPlugin({ pluginId: inst.pluginId, name: preferZh && catItem ? catItem.nameZh : inst.name, version: inst.version, schemaVersion: inst.schemaVersion, category: catItem?.category ?? meta.category, license: catItem?.license ?? meta.license, sourceModule: catItem?.sourceModule ?? meta.sourceModule, description: preferZh && catItem ? catItem.descriptionZh : catItem?.description ?? meta.description, tools: catItem?.tools ?? meta.tools ?? [], permissions: catItem?.permissions ?? meta.permissions ?? [], installedId: inst.id, enabled: inst.enabled });
    } else if (catItem) {
      setDetailPlugin({ pluginId: catItem.pluginId, name: preferZh ? catItem.nameZh : catItem.name, version: catItem.version, schemaVersion: catItem.schemaVersion, category: catItem.category, license: catItem.license, sourceModule: catItem.sourceModule, description: preferZh ? catItem.descriptionZh : catItem.description, tools: catItem.tools, permissions: catItem.permissions, canInstallCatalog: true });
    }
  }, [plugins, catalog.plugins, catalogByPluginId, preferZh]);
  const catalogBySkillSlug = useMemo(
    () => new Map(catalog.skills.map((s) => [s.slug.toLowerCase(), s])),
    [catalog.skills],
  );
  const installedSkillSlugs = useMemo(
    () => new Set(skills.map((s) => s.slug.toLowerCase())),
    [skills],
  );
  const connectedMcpEndpoints = useMemo(
    () => new Set(servers.map((s) => s.endpointOrCommand.trim().toLowerCase())),
    [servers],
  );

  const filteredPlugins = plugins.filter((p) => {
    const catMeta = catalogByPluginId.get(p.pluginId);
    const meta = parseManifestMeta(p.manifestJson);
    const category = catMeta?.category ?? meta.category ?? 'runtime';
    if (pluginCategory !== 'all' && category !== pluginCategory) return false;
    if (!qLower) return true;
    return (
      p.name.toLowerCase().includes(qLower) ||
      p.pluginId.toLowerCase().includes(qLower) ||
      (catMeta?.descriptionZh ?? meta.description ?? '').toLowerCase().includes(qLower)
    );
  });

  const availableCatalogPlugins = catalog.plugins.filter((item) => {
    if (installedPluginIds.has(item.pluginId.toLowerCase())) return false;
    if (pluginCategory !== 'all' && item.category !== pluginCategory) return false;
    if (!qLower) return true;
    return (
      item.name.toLowerCase().includes(qLower) ||
      item.nameZh.toLowerCase().includes(qLower) ||
      item.pluginId.toLowerCase().includes(qLower) ||
      item.descriptionZh.toLowerCase().includes(qLower)
    );
  });

  const availableCatalogSkills = catalog.skills.filter((item) => {
    if (installedSkillSlugs.has(item.slug.toLowerCase())) return false;
    if (!qLower) return true;
    return (
      item.slug.toLowerCase().includes(qLower) ||
      item.name.toLowerCase().includes(qLower) ||
      item.nameZh.toLowerCase().includes(qLower) ||
      item.summaryZh.toLowerCase().includes(qLower)
    );
  });

  const filteredServers = qLower
    ? servers.filter(
        (s) =>
          s.name.toLowerCase().includes(qLower) ||
          s.endpointOrCommand.toLowerCase().includes(qLower),
      )
    : servers;

  const availableMcpTemplates = catalog.mcpTemplates.filter((item) => {
    if (connectedMcpEndpoints.has(item.endpointOrCommand.trim().toLowerCase())) return false;
    if (!qLower) return true;
    return (
      item.name.toLowerCase().includes(qLower) ||
      item.nameZh.toLowerCase().includes(qLower) ||
      item.descriptionZh.toLowerCase().includes(qLower)
    );
  });

  const pluginCategories = [
    { id: 'all', label: t('marketplace.catAll') },
    { id: 'runtime', label: t('marketplace.catRuntime') },
    { id: 'coding', label: t('marketplace.catCoding') },
    { id: 'automation', label: t('marketplace.catAutomation') },
    { id: 'collaboration', label: t('marketplace.catCollaboration') },
    { id: 'device', label: t('marketplace.catDevice') },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Plug className="h-5 w-5 shrink-0" />}
        title={t('marketplace.pageTitle')}
        subtitle={t('marketplace.pageSubtitle')}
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
              aria-label={t('marketplace.refresh')}
              title={t('marketplace.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {tab === 'skills' && (
              <>
                <input
                  ref={skillFileInputRef}
                  type="file"
                  accept=".md,.markdown,.txt,text/markdown"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void handleImportSkillFile(f);
                  }}
                />
                <button
                  type="button"
                  data-testid="import-skill-file-btn"
                  onClick={() => skillFileInputRef.current?.click()}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--mo-composer-bg)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('marketplace.importSkillFile')}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingSkillSlug(null);
                setCreateOpen(true);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{headerCtaLabel}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            ×
          </button>
        </div>
      )}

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
            {
              id: 'plugins',
              label: t('marketplace.tabPlugins'),
              count: plugins.length + availableCatalogPlugins.length,
            },
            {
              id: 'skills',
              label: t('marketplace.tabSkills'),
              count: skills.length + availableCatalogSkills.length,
            },
            {
              id: 'mcp',
              label: t('marketplace.tabMcp'),
              count: servers.length + availableMcpTemplates.length,
            },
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
            placeholder={t('marketplace.searchPlaceholder')}
            className="w-full min-w-0 bg-transparent text-xs outline-none"
          />
        </div>
      </div>

      {/* Plugins Tab */}
      {tab === 'plugins' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-1.5">
            {pluginCategories.map((c) => {
              const active = pluginCategory === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPluginCategory(c.id)}
                  className="mo-hover cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-composer-bg)',
                    borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  {c.label}
                </button>
              );
            })}
          </div>

          {filteredPlugins.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('marketplace.installedPluginsCount', { count: filteredPlugins.length })}
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {filteredPlugins.map((p) => {
                  const catItem = catalogByPluginId.get(p.pluginId);
                  const meta = parseManifestMeta(p.manifestJson);
                  const title = preferZh && catItem ? catItem.nameZh : p.name;
                  const desc = preferZh && catItem ? catItem.descriptionZh : catItem?.description ?? meta.description;
                  const tools = catItem?.tools ?? meta.tools ?? [];
                  const sourceTag = catItem?.sourceModule ?? meta.sourceModule;

                  return (
                    <div
                      key={p.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                      style={{
                        backgroundColor: 'var(--mo-composer-bg)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                              style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                            >
                              <Plug className="h-4 w-4" style={{ color: 'var(--mo-fg-primary)' }} />
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold">{title}</div>
                              <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                {p.pluginId}@{p.version}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void uninstallPlugin(p.id)}
                            className="cursor-pointer rounded-lg p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                            aria-label={`Uninstall ${p.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {desc && (
                          <p className="line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                            {desc}
                          </p>
                        )}

                        {tools.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {tools.slice(0, 3).map((tool) => (
                              <span
                                key={tool}
                                className="rounded-md px-1.5 py-0.5 font-mono text-[10px]"
                                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                              >
                                {tool}
                              </span>
                            ))}
                            {tools.length > 3 && (
                              <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                +{tools.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                        <PluginCardLinkedApps apps={findAppsUsingPlugin(p.pluginId, customApps)} onLaunchApp={onLaunchAppInChat} />
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                        <span className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {sourceTag ? `Builtin · ${sourceTag.replace(/^builtin\//, '')}` : `Manifest v${p.schemaVersion}`}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button type="button" data-testid={`plugin-detail-${p.pluginId}`} onClick={() => setDetailPlugin({ pluginId: p.pluginId, name: title, version: p.version, schemaVersion: p.schemaVersion, category: catItem?.category ?? meta.category, license: catItem?.license ?? meta.license, sourceModule: sourceTag, description: desc, tools, permissions: catItem?.permissions ?? meta.permissions ?? [], installedId: p.id, enabled: p.enabled })} className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}><Eye className="h-3 w-3" /><span>{t('marketplace.detailBtn')}</span></button>
                          <UiStatusToggle
                            enabled={p.enabled}
                            label={p.enabled ? t('marketplace.enabled') : t('marketplace.disabled')}
                            onClick={() => void togglePlugin(p)}
                            testId={`plugin-toggle-${p.pluginId}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {availableCatalogPlugins.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
                <span>
                  {t('marketplace.catalogPluginsCount', { count: availableCatalogPlugins.length })}
                </span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {availableCatalogPlugins.map((item) => (
                  <div
                    key={item.pluginId}
                    className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">
                            {preferZh ? item.nameZh : item.name}
                          </div>
                          <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {item.pluginId}@{item.version}
                          </div>
                        </div>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {item.license}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {preferZh ? item.descriptionZh : item.description}
                      </p>
                      {item.tools.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.tools.slice(0, 3).map((tool) => (
                            <span
                              key={tool}
                              className="rounded-md px-1.5 py-0.5 font-mono text-[10px]"
                              style={{ backgroundColor: 'var(--mo-composer-bg)', color: 'var(--mo-fg-secondary)' }}
                            >
                              {tool}
                            </span>
                          ))}
                        </div>
                      )}
                      <PluginCardLinkedApps apps={findAppsUsingPlugin(item.pluginId, customApps)} onLaunchApp={onLaunchAppInChat} />
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <span className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {item.sourceModule.replace(/^builtin\//, '')}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button type="button" data-testid={`plugin-detail-${item.pluginId}`} onClick={() => setDetailPlugin({ pluginId: item.pluginId, name: preferZh ? item.nameZh : item.name, version: item.version, schemaVersion: item.schemaVersion, category: item.category, license: item.license, sourceModule: item.sourceModule, description: preferZh ? item.descriptionZh : item.description, tools: item.tools, permissions: item.permissions, canInstallCatalog: true })} className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}><Eye className="h-3 w-3" /><span>{t('marketplace.detailBtn')}</span></button>
                        <button
                          type="button"
                          disabled={busyKey === `plugin:${item.pluginId}`}
                          onClick={() => void installCatalogPlugin(item)}
                          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          <Download className="h-3 w-3" />
                          <span>{t('marketplace.install')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {filteredPlugins.length === 0 && availableCatalogPlugins.length === 0 && !loading && (
            <UiEmptyState
              icon={<Plug className="h-6 w-6" />}
              title={t('marketplace.noPluginsTitle')}
              description={t('marketplace.noPluginsDesc')}
            />
          )}
        </div>
      )}

      {/* Skills Tab */}
      {tab === 'skills' && (
        <div className="space-y-6">
          {skills.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('marketplace.activeSkillsCount', { count: skills.length })}
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {skills.map((skill) => {
                  const catSkill = catalogBySkillSlug.get(skill.slug.toLowerCase());
                  const skillTitle = preferZh && catSkill?.nameZh ? catSkill.nameZh : skill.name;
                  const skillSummary =
                    preferZh && catSkill?.summaryZh
                      ? catSkill.summaryZh
                      : skill.summary || skill.contentMarkdown;
                  return (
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
                            <div className="truncate text-[13px] font-semibold">{skillTitle}</div>
                            <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              /{skill.slug}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteSkill(skill.id)}
                          className="cursor-pointer rounded-lg p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                          aria-label={`Delete ${skillTitle}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {skillSummary}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSkill({
                              title: skillTitle,
                              subtitle: `/${skill.slug} · ${skill.author}`,
                              markdown: skill.contentMarkdown,
                              slug: skill.slug,
                            })
                          }
                          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <Eye className="h-3 w-3" />
                          <span>{t('marketplace.inspect')}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`edit-skill-${skill.slug}`}
                          onClick={() => openEditSkill(skill)}
                          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <Pencil className="h-3 w-3" />
                          <span>{t('marketplace.editSkill')}</span>
                        </button>
                      </div>
                      {onLaunchInChat && (
                        <button
                          type="button"
                          data-testid={`use-skill-${skill.slug}`}
                          onClick={() => onLaunchInChat({ skillSlug: skill.slug })}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>{t('marketplace.useInChat')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {availableCatalogSkills.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
                <span>
                  {t('marketplace.catalogSkillsCount', { count: availableCatalogSkills.length })}
                </span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {availableCatalogSkills.map((item) => (
                  <div
                    key={item.slug}
                    className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">
                            {preferZh ? item.nameZh : item.name}
                          </div>
                          <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            /{item.slug} · {item.sourceModule}
                          </div>
                        </div>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {item.category}
                        </span>
                      </div>
                      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {preferZh ? item.summaryZh : item.summary}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewSkill({
                            title: preferZh ? item.nameZh : item.name,
                            subtitle: `/${item.slug} · ${item.sourceModule} (${item.license})`,
                            markdown: item.contentMarkdown,
                          })
                        }
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <Eye className="h-3 w-3" />
                        <span>{t('marketplace.preview')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `skill:${item.slug}`}
                        onClick={() => void importCatalogSkill(item)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        <Download className="h-3 w-3" />
                        <span>{t('marketplace.importSkill')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MCP Tab */}
      {tab === 'mcp' && (
        <div className="space-y-6">
          {rustMcpOnline && (
            <div
              className="rounded-2xl border p-4 text-xs"
              style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                  >
                    <Wrench className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} />
                  </span>
                  <span>
                    {t('marketplace.rustMcpBanner', { count: rustMcpTools.length })}
                  </span>
                  <UiStatusBadge active label={t('marketplace.online')} />
                </div>
                <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {getConnectionConfig().localMcpUrl}/mcp
                </span>
              </div>
              {rustMcpTools.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {rustMcpTools.map((tl) => (
                    <button
                      key={tl.name}
                      type="button"
                      data-testid={`mcp-tool-pill-${tl.name}`}
                      onClick={() => {
                        setPlaygroundToolName(tl.name);
                        setPlaygroundOpen(true);
                      }}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                      title={tl.description || t('marketplace.testTool')}
                    >
                      <Play className="h-2.5 w-2.5 opacity-70" />
                      <span>{tl.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {filteredServers.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('marketplace.connectedMcpCount', { count: filteredServers.length })}
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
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
                          className="cursor-pointer rounded-lg p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-2.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }} title={normalizeMcpDisplayEndpoint(s, getConnectionConfig().localMcpUrl)}>
                        {normalizeMcpDisplayEndpoint(s, getConnectionConfig().localMcpUrl)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <div className="flex items-center gap-1.5">
                        {/rust mcp gateway/i.test(s.name) && rustMcpTools.length > 0 ? (
                          <button
                            type="button"
                            data-testid="mcp-test-tools-btn"
                            onClick={() => {
                              setPlaygroundToolName(
                                rustMcpTools.find((tl) => tl.name === 'mateone_echo')?.name ??
                                  rustMcpTools[0].name,
                              );
                              setPlaygroundOpen(true);
                            }}
                            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                          >
                            <Play className="h-2.5 w-2.5" />
                            <span>{t('marketplace.testTool')}</span>
                          </button>
                        ) : onLaunchInChat && s.enabled ? (
                          <button
                            type="button"
                            onClick={() => onLaunchInChat({ mcpServerId: s.id })}
                            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                          >
                            <MessageSquare className="h-2.5 w-2.5" />
                            <span>{t('marketplace.useInChat')}</span>
                          </button>
                        ) : (
                          <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {s.hasEnvSecret ? t('marketplace.encryptedEnv') : t('marketplace.standardEnv')}
                          </span>
                        )}
                      </div>
                      <UiStatusToggle
                        enabled={s.enabled}
                        label={s.enabled ? t('marketplace.enabled') : t('marketplace.disabled')}
                        onClick={() => void toggleMcp(s)}
                        testId={`mcp-toggle-${s.id}`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {availableMcpTemplates.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
                <span>
                  {t('marketplace.catalogMcpCount', { count: availableMcpTemplates.length })}
                </span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {availableMcpTemplates.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">
                            {preferZh ? item.nameZh : item.name}
                          </div>
                          <span
                            className="mt-1 inline-block rounded-full px-2 py-0.5 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {item.transport} · {item.license}
                          </span>
                        </div>
                      </div>
                      <p className="line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {preferZh ? item.descriptionZh : item.description}
                      </p>
                      <p className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {item.endpointOrCommand}
                      </p>
                    </div>

                    <div className="flex justify-end border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <button
                        type="button"
                        disabled={busyKey === `mcp:${item.id}`}
                        onClick={() => void connectCatalogMcp(item)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        <Plus className="h-3 w-3" />
                        <span>
                          {item.envHint
                            ? t('marketplace.configureAdd')
                            : t('marketplace.oneClickAdd')}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Markdown Skill Preview Modal */}
      <UiModal
        open={Boolean(previewSkill)}
        onClose={() => setPreviewSkill(null)}
        title={previewSkill?.title ?? ''}
        subtitle={previewSkill?.subtitle}
        size="lg"
        footer={
          <>
            {previewSkill?.slug && onLaunchInChat && (
              <button
                type="button"
                onClick={() => {
                  onLaunchInChat({ skillSlug: previewSkill.slug });
                  setPreviewSkill(null);
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t('marketplace.useInChat')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewSkill(null)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-4 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              {t('marketplace.close')}
            </button>
          </>
        }
      >
        {previewSkill && (
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            <RichAnswerCard content={previewSkill.markdown} />
          </div>
        )}
      </UiModal>

      <SkillHubCreateModal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingSkillSlug(null);
        }}
        tab={tab}
        title={modalTitle}
        primaryCtaLabel={primaryCtaLabel}
        onSubmit={() => {
          if (tab === 'skills') void publishSkill();
          else if (tab === 'plugins') void installPlugin();
          else void registerMcp();
        }}
        editingSkillSlug={editingSkillSlug}
        skillSlug={skillSlug}
        setSkillSlug={setSkillSlug}
        skillName={skillName}
        setSkillName={setSkillName}
        skillSummary={skillSummary}
        setSkillSummary={setSkillSummary}
        skillMarkdown={skillMarkdown}
        setSkillMarkdown={setSkillMarkdown}
        onTriggerImportSkill={() => skillFileInputRef.current?.click()}
        pluginId={pluginId}
        setPluginId={setPluginId}
        pluginName={pluginName}
        setPluginName={setPluginName}
        pluginVersion={pluginVersion}
        setPluginVersion={setPluginVersion}
        mcpName={mcpName}
        setMcpName={setMcpName}
        mcpTransport={mcpTransport}
        setMcpTransport={setMcpTransport}
        mcpEndpoint={mcpEndpoint}
        setMcpEndpoint={setMcpEndpoint}
        mcpEnvJson={mcpEnvJson}
        setMcpEnvJson={setMcpEnvJson}
      />

      <McpToolPlaygroundModal
        open={playgroundOpen}
        onClose={() => setPlaygroundOpen(false)}
        tools={rustMcpTools}
        selectedToolName={playgroundToolName}
        onSelectToolName={setPlaygroundToolName}
        mcpBaseUrl={getConnectionConfig().localMcpUrl}
        onUseInChat={onLaunchInChat ? (tl) => onLaunchInChat({ mcpTool: tl.name }) : undefined}
      />
      <PluginDetailModal
        plugin={detailPlugin}
        rustMcpTools={rustMcpTools}
        linkedApps={detailPlugin ? findAppsUsingPlugin(detailPlugin.pluginId, customApps) : []}
        busy={Boolean(detailPlugin && busyKey === `plugin:${detailPlugin.pluginId}`)}
        onClose={() => setDetailPlugin(null)}
        onInstall={detailPlugin?.canInstallCatalog ? () => { const cat = catalogByPluginId.get(detailPlugin.pluginId); if (cat) void installCatalogPlugin(cat); } : undefined}
        onToggleEnabled={detailPlugin?.installedId ? () => { const rec = plugins.find((x) => x.id === detailPlugin.installedId); if (rec) void togglePlugin(rec); } : undefined}
        onUninstall={detailPlugin?.installedId ? () => { void uninstallPlugin(detailPlugin.installedId!); } : undefined}
        onOpenPlayground={(tl) => { setDetailPlugin(null); setPlaygroundToolName(tl.name); setPlaygroundOpen(true); }}
        onLaunchToolInChat={onLaunchInChat ? (toolName) => onLaunchInChat({ mcpTool: toolName }) : undefined}
        onLaunchApp={onLaunchAppInChat}
      />
    </div>
  );
}
