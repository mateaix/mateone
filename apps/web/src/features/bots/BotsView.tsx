import { CompanionAvatar } from './CompanionAvatar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Brain,
  ChevronDown,
  ChevronUp,
  FileUp,
  FolderOpen,
  Link2,
  MessageSquare,
  MessagesSquare,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { getAppDisplayName, resolveScenarioApps } from '../apps/appsCatalog';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { isCliHarnessReady } from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import type { CustomProviderOption, DiscoveredLocalModel } from '../workspace/workspaceTypes';
import {
  STREAMING_SESSIONS_EVENT,
  getActiveStreamingSessionIds,
} from '../workspace/useStreamBuffer';
import {
  UiEmptyState,
  UiInput,
  UiPageHeader,
  UiSegmentedControl,
} from '../../components/ui';
import { BotGroupsPanel } from './BotGroupsPanel';
import { BotSettingsDrawer } from './BotSettingsDrawer';
import { CompanionCreateModal } from './CompanionCreateModal';
import { CompanionModelRecoveryBanner } from './CompanionModelRecoveryBanner';
import { CompanionQuickTestButton } from './CompanionQuickTestButton';
import { CompanionPkPickerPopover } from './CompanionPkPickerPopover';
import {
  COMPANION_STATS_UPDATED_EVENT,
  getCompanionStats,
} from './companionStatsStore';
import { EnterpriseRolePacksPanel } from './EnterpriseRolePacksPanel';
import { detectCompanionModelIssue } from './companionModelHealth';
import {
  listCompanionDmThreads,
  listLearningReceipts,
} from './companionUxStore';
import {
  COMPANION_TEMPLATES,
  buildBotUpsertPayload,
  normalizeBotProfile,
  type CompanionTemplatePreset,
  type RawBotProfile,
} from './companionTypes';

function extractWorkspaceBasename(path: string | null | undefined): string {
  if (!path) return '';
  const trimmed = path.trim().replace(/[\\/]+$/, '');
  if (!trimmed) return '';
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

interface ImBindingSummary {
  id: string;
  platform: string;
  botId?: string | null;
}

export function BotsView({
  onStartCompanionChat,
  onOpenSession,
}: {
  onStartCompanionChat?: (bot: SidebarBotSummary, initialPrompt?: string) => void;
  onOpenSession?: (sessionId: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [bots, setBots] = useState<RawBotProfile[]>([]);
  const [activeTab, setActiveTab] = useState<'roster' | 'groups'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('tab') === 'groups' && !params.get('edit') ? 'groups' : 'roster';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<RawBotProfile | null>(null);
  const [draftTemplate, setDraftTemplate] = useState<Partial<{
    name: string;
    rolePrompt: string;
    systemInstructions: string;
    defaultHarness: string;
    emoji: string;
    color: string;
    permissionPolicy: 'default' | 'plan' | 'acceptEdits';
    starterPrompts: string[];
  }> | null>(null);

  const [createModalMode, setCreateModalMode] = useState<'create' | 'import' | null>(null);
  const [showDiscovery, setShowDiscovery] = useState(false);
  const [streamingIds, setStreamingIds] = useState<string[]>(() => getActiveStreamingSessionIds());
  const [imBindingsByBot, setImBindingsByBot] = useState<Record<string, string[]>>({});
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statsTick, setStatsTick] = useState(0);

  useEffect(() => {
    const bump = () => setStatsTick((n) => n + 1);
    window.addEventListener(COMPANION_STATS_UPDATED_EVENT, bump);
    return () => window.removeEventListener(COMPANION_STATS_UPDATED_EVENT, bump);
  }, []);

  useEffect(() => {
    void Promise.all([
      probeLocalServices().catch(() => ({ harnesses: [] as LocalCliHarnessInfo[] })),
      discoverLocalModelsDualPlane()
        .then((r) => r.report)
        .catch(() => ({ models: [] as DiscoveredLocalModel[] })),
      apiRequest<{ customProviders?: CustomProviderOption[] }>('/api/v1/models/catalog').catch(
        () => ({ customProviders: [] as CustomProviderOption[] }),
      ),
    ]).then(([probe, disc, cat]) => {
      if (probe.harnesses) setCliHarnesses(probe.harnesses);
      setLocalModels(disc.models ?? []);
      setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    });
  }, []);

  const healthEnv = useMemo(
    () => ({ cliHarnesses, localModels, providers }),
    [cliHarnesses, localModels, providers],
  );

  useEffect(() => {
    const syncStreaming = () => setStreamingIds(getActiveStreamingSessionIds());
    window.addEventListener(STREAMING_SESSIONS_EVENT, syncStreaming);
    return () => window.removeEventListener(STREAMING_SESSIONS_EVENT, syncStreaming);
  }, []);

  const streamingSet = useMemo(() => new Set(streamingIds), [streamingIds]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, bindings] = await Promise.all([
        apiRequest<RawBotProfile[]>('/api/v1/bots'),
        apiRequest<ImBindingSummary[]>('/api/v1/im/bindings').catch(() => [] as ImBindingSummary[]),
      ]);
      setBots(Array.isArray(list) ? list : []);
      const groupedIm: Record<string, string[]> = {};
      if (Array.isArray(bindings)) {
        for (const item of bindings) {
          if (!item?.botId || !item.platform) continue;
          const prev = groupedIm[item.botId] ?? [];
          if (!prev.includes(item.platform)) {
            groupedIm[item.botId] = [...prev, item.platform];
          }
        }
      }
      setImBindingsByBot(groupedIm);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load companion profiles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      let dirty = false;
      const editId = params.get('edit');
      if (editId) {
        setActiveTab('roster');
        if (bots.length > 0) {
          const found = bots.find((b) => b.id === editId);
          if (found) {
            setEditingBot(found);
            setDraftTemplate(null);
            setDrawerOpen(true);
            params.delete('edit');
            params.delete('tab');
            dirty = true;
          }
        }
      } else if (params.get('tab') === 'groups') {
        setActiveTab('groups');
      } else if (params.get('new') === '1') {
        setActiveTab('roster');
        setCreateModalMode('create');
        params.delete('new');
        dirty = true;
      }
      if (dirty) {
        const qs = params.toString();
        const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    };
    syncFromUrl();
    window.addEventListener('mateone:bots-route', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener('mateone:bots-route', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, [bots]);

  const normalizedBots = useMemo(
    () => bots.map((b) => normalizeBotProfile(b)),
    [bots],
  );

  const filteredBots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedBots
      .filter((b) => {
        if (b.avatar.status === 'archived') return false;
        if (statusFilter !== 'all' && b.avatar.status !== statusFilter) return false;
        if (!q) return true;
        return (
          b.name.toLowerCase().includes(q) ||
          (b.rolePrompt ?? '').toLowerCase().includes(q) ||
          b.defaultHarness.toLowerCase().includes(q) ||
          (b.defaultModel ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(Boolean(b.avatar.pinned)) - Number(Boolean(a.avatar.pinned)));
  }, [normalizedBots, searchQuery, statusFilter]);

  const openCreateDrawer = (tpl?: CompanionTemplatePreset) => {
    if (!tpl) {
      setCreateModalMode('create');
      return;
    }
    setEditingBot(null);
    setDraftTemplate({
      name: t(`bots.tpl.${tpl.id}.name`),
      rolePrompt: t(`bots.tpl.${tpl.id}.role`),
      systemInstructions: tpl.instructions,
      defaultHarness: tpl.harness,
      emoji: tpl.emoji,
      color: tpl.color,
      permissionPolicy: tpl.permissionPolicy,
      starterPrompts: [
        t(`bots.tpl.${tpl.id}.starter1`),
        t(`bots.tpl.${tpl.id}.starter2`),
      ],
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (raw: RawBotProfile) => {
    setEditingBot(raw);
    setDraftTemplate(null);
    setDrawerOpen(true);
  };

  const handleTogglePin = async (raw: RawBotProfile) => {
    const norm = normalizeBotProfile(raw);
    const payload = buildBotUpsertPayload({
      name: norm.name,
      rolePrompt: norm.rolePrompt,
      systemInstructions: norm.systemInstructions,
      defaultHarness: norm.defaultHarness,
      defaultModel: norm.defaultModel,
      emoji: norm.avatar.emoji,
      color: norm.avatar.color,
      status: norm.avatar.status,
      canonicalSessionId: norm.avatar.canonicalSessionId,
      linkedWorkspace: norm.avatar.linkedWorkspace,
      starterPrompts: norm.avatar.starterPrompts,
      skills: norm.skills,
      permissionPolicy: norm.capabilities.permissionPolicy,
      memoryEnabled: norm.capabilities.memoryEnabled,
      fallbackModels: norm.capabilities.fallbackModels ?? [],
      allowedTools: norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search'],
      allowedMcpServers: norm.capabilities.allowedMcpServers ?? [],
      equippedAppIds: norm.capabilities.equippedAppIds ?? [],
      inputHandoffEnabled: norm.capabilities.inputHandoffEnabled !== false,
      pinned: !norm.avatar.pinned,
      hidden: Boolean(norm.avatar.hidden),
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(raw.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  const handleTogglePause = async (raw: RawBotProfile) => {
    const norm = normalizeBotProfile(raw);
    const nextStatus = norm.avatar.status === 'paused' ? 'active' : 'paused';
    const payload = buildBotUpsertPayload({
      name: norm.name,
      rolePrompt: norm.rolePrompt,
      systemInstructions: norm.systemInstructions,
      defaultHarness: norm.defaultHarness,
      defaultModel: norm.defaultModel,
      emoji: norm.avatar.emoji,
      color: norm.avatar.color,
      status: nextStatus,
      canonicalSessionId: norm.avatar.canonicalSessionId,
      linkedWorkspace: norm.avatar.linkedWorkspace,
      starterPrompts: norm.avatar.starterPrompts,
      skills: norm.skills,
      permissionPolicy: norm.capabilities.permissionPolicy,
      memoryEnabled: norm.capabilities.memoryEnabled,
      fallbackModels: norm.capabilities.fallbackModels ?? [],
      allowedTools: norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search'],
      allowedMcpServers: norm.capabilities.allowedMcpServers ?? [],
      equippedAppIds: norm.capabilities.equippedAppIds ?? [],
      inputHandoffEnabled: norm.capabilities.inputHandoffEnabled !== false,
      pinned: Boolean(norm.avatar.pinned),
      hidden: Boolean(norm.avatar.hidden),
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(raw.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  const switchTab = (next: 'roster' | 'groups') => {
    setActiveTab(next);
    const url = next === 'groups' ? '/bots?tab=groups' : '/bots';
    if (window.location.pathname + window.location.search !== url) {
      window.history.replaceState({}, '', url);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={activeTab === 'groups' ? <Users className="h-5 w-5 shrink-0" /> : <Bot className="h-5 w-5 shrink-0" />}
        title={t('bots.pageTitle')}
        subtitle={t('bots.pageSubtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <UiSegmentedControl
              value={activeTab}
              onChange={(v) => switchTab(v as 'roster' | 'groups')}
              options={[
                { id: 'roster', label: t('bots.tabRoster', { count: bots.length }) },
                { id: 'groups', label: t('bots.tabGroups') },
              ]}
            />
            {activeTab === 'roster' && (
              <>
                <button
                  type="button"
                  onClick={() => setCreateModalMode('import')}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
                  style={{
                    backgroundColor: 'var(--mo-composer-bg)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <FileUp className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{t('bots.importMd')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
                  style={{
                    backgroundColor: 'var(--mo-composer-bg)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  aria-label={t('bots.refresh')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => openCreateDrawer()}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{t('bots.newCompanion')}</span>
                </button>
              </>
            )}
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {activeTab === 'groups' ? (
        <BotGroupsPanel bots={bots} onBotsMutated={() => void refresh()} />
      ) : (
        <>
          {bots.length === 0 ? (
            <>
              <SetupConciergeCard
                scope="companions"
                compact
                onCompleted={() => void refresh()}
                onStartCompanion={onStartCompanionChat}
              />

              <EnterpriseRolePacksPanel
                onHired={refresh}
                existingBotNames={bots.map((b) => b.name)}
                existingRolePrompts={bots.map((b) => b.rolePrompt ?? '')}
                existingBots={bots as unknown as SidebarBotSummary[]}
                cliHarnesses={cliHarnesses}
                onStartChat={onStartCompanionChat}
              />
            </>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                data-testid="bots-role-packs-toggle"
                onClick={() => setShowDiscovery((v) => !v)}
                className="mo-hover flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-left transition-colors"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t('companionUx2.bots.discoveryBarTitle')}
                    </div>
                    <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('companionUx2.bots.discoveryBarHint')}
                    </div>
                  </div>
                </div>
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <span>
                    {showDiscovery
                      ? t('companionUx2.bots.discoveryCollapse')
                      : t('companionUx2.bots.discoveryExpand')}
                  </span>
                  {showDiscovery ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </span>
              </button>

              {showDiscovery && (
                <div className="space-y-4">
                  <SetupConciergeCard
                    scope="companions"
                    compact
                    onCompleted={() => void refresh()}
                    onStartCompanion={onStartCompanionChat}
                  />

                  <EnterpriseRolePacksPanel
                    onHired={refresh}
                    existingBotNames={bots.map((b) => b.name)}
                    existingRolePrompts={bots.map((b) => b.rolePrompt ?? '')}
                    existingBots={bots as unknown as SidebarBotSummary[]}
                    cliHarnesses={cliHarnesses}
                    onStartChat={onStartCompanionChat}
                  />
                </div>
              )}
            </div>
          )}

          {bots.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
                <UiInput
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('bots.searchPlaceholder')}
                  className="pl-8"
                />
              </div>
              <UiSegmentedControl
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as 'all' | 'active' | 'paused')}
                options={[
                  { id: 'all', label: t('bots.filterAll') },
                  { id: 'active', label: t('bots.filterActive') },
                  { id: 'paused', label: t('bots.filterPaused') },
                ]}
              />
            </div>
          )}

          {bots.length === 0 && !loading ? (
            <UiEmptyState
              icon={<Bot className="h-6 w-6" />}
              title={t('bots.emptyTitle')}
              description={t('bots.emptyDesc')}
              action={
                <button
                  type="button"
                  onClick={() => openCreateDrawer()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('bots.newCompanion')}</span>
                </button>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {COMPANION_TEMPLATES.map((tpl) => {
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => openCreateDrawer(tpl)}
                      className="mo-hover flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-left transition-colors"
                      style={{
                        backgroundColor: 'var(--mo-composer-bg)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                      >
                        <CompanionAvatar emoji={tpl.emoji} color={tpl.color} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold">
                            {t(`bots.tpl.${tpl.id}.name`)}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {tpl.harness}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t(`bots.tpl.${tpl.id}.role`)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </UiEmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredBots.map((bot) => {
                const isPaused = bot.avatar.status === 'paused';
                const dmThreads = listCompanionDmThreads(bot.id);
                const learningReceipts = listLearningReceipts(bot.id);
                const workspaceBase = extractWorkspaceBasename(bot.avatar.linkedWorkspace);
                const imPlatforms = imBindingsByBot[bot.id] ?? [];
                const botSessionIds = [
                  bot.avatar.canonicalSessionId,
                  ...dmThreads.map((th) => th.sessionId),
                ].filter((id): id is string => Boolean(id));
                const isStreaming = botSessionIds.some((sid) => streamingSet.has(sid));
                const modelIssue = detectCompanionModelIssue(bot, healthEnv);
                return (
                  <div
                    key={bot.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-opacity ${
                      isPaused ? 'opacity-65' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--mo-composer-bg)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                          >
                            <CompanionAvatar emoji={bot.avatar.emoji} color={bot.avatar.color} name={bot.name} />
                            <span
                              title={t(
                                isStreaming
                                  ? 'companionUx2.status.streaming'
                                  : isPaused
                                    ? 'companionUx2.status.paused'
                                    : 'companionUx2.status.active',
                              )}
                              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 ${
                                isStreaming
                                  ? 'animate-pulse bg-blue-500'
                                  : isPaused
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ borderColor: 'var(--mo-composer-bg)' }}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-semibold">{bot.name}</span>
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px]"
                                style={{
                                  backgroundColor: 'var(--mo-pill-bg)',
                                  color: 'var(--mo-fg-secondary)',
                                }}
                              >
                                v{bot.version}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {(() => {
                                const isAuto = bot.defaultHarness.trim().toLowerCase() === 'auto';
                                const hInfo = cliHarnesses.find((h) => h.kind === bot.defaultHarness);
                                const anyReady =
                                  cliHarnesses.some((h) => isCliHarnessReady(h, readLocalCliPrefs())) ||
                                  localModels.length > 0 ||
                                  providers.length > 0;
                                const hReady = isAuto
                                  ? anyReady
                                  : hInfo
                                    ? isCliHarnessReady(hInfo, readLocalCliPrefs())
                                    : false;
                                const hLabel = isAuto
                                  ? t('bots.engineAutoLabel')
                                  : hInfo?.displayName || bot.defaultHarness;
                                return (
                                  <>
                                    {hReady && (
                                      <span
                                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="truncate">
                                      {hLabel}
                                      {bot.defaultModel ? ` · ${bot.defaultModel}` : ''}
                                    </span>
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`bot-card-pin-${bot.id}`}
                          aria-pressed={Boolean(bot.avatar.pinned)}
                          title={bot.avatar.pinned ? t('bots.unpinAction') : t('bots.pinAction')}
                          aria-label={bot.avatar.pinned ? t('bots.unpinAction') : t('bots.pinAction')}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleTogglePin(bot.raw);
                          }}
                          className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors"
                          style={{
                            backgroundColor: bot.avatar.pinned ? 'var(--mo-pill-bg)' : 'transparent',
                            color: bot.avatar.pinned ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          <Pin className={`h-3 w-3 ${bot.avatar.pinned ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      {(bot.rolePrompt || bot.systemInstructions) && (
                        <p className="mt-3 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                          {bot.rolePrompt || bot.systemInstructions}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {workspaceBase && (
                          <span
                            data-testid="bot-card-workspace-pill"
                            title={bot.avatar.linkedWorkspace ?? workspaceBase}
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            <FolderOpen className="h-2.5 w-2.5 shrink-0" />
                            <span>{workspaceBase}</span>
                          </span>
                        )}
                        {dmThreads.length > 0 && (
                          <span
                            data-testid="bot-card-threads-pill"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] tabular-nums"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            <MessagesSquare className="h-2.5 w-2.5 shrink-0" />
                            <span>{t('companionUx2.bots.threadsCount', { count: dmThreads.length })}</span>
                          </span>
                        )}
                        {learningReceipts.length > 0 && (
                          <span
                            data-testid="bot-card-memory-pill"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] tabular-nums"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            <Brain className="h-2.5 w-2.5 shrink-0" />
                            <span>{t('companionUx2.bots.memoriesCount', { count: learningReceipts.length })}</span>
                          </span>
                        )}
                        {imPlatforms.length > 0 && (
                          <span
                            data-testid="bot-card-im-pill"
                            className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-600 dark:text-blue-400"
                          >
                            <Link2 className="h-2.5 w-2.5 shrink-0" />
                            <span>{t('companionUx2.bots.imBound', { platforms: imPlatforms.join(', ') })}</span>
                          </span>
                        )}
                        {bot.capabilities.permissionPolicy !== 'default' && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {bot.capabilities.permissionPolicy === 'plan'
                              ? t('bots.drawer.policyPlan')
                              : t('bots.drawer.policyAutoEdit')}
                          </span>
                        )}
                        {(bot.capabilities.equippedAppIds?.length ?? 0) > 0 && (() => {
                          const equipped = resolveScenarioApps(bot.capabilities.equippedAppIds ?? []);
                          if (equipped.length === 0) return null;
                          const shown = equipped.slice(0, 2);
                          const extra = equipped.length - shown.length;
                          return (
                            <>
                              {shown.map((app) => (
                                <span
                                  key={app.id}
                                  data-testid="bot-card-app-pill"
                                  className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400"
                                >
                                  <span>{app.emoji}</span>
                                  <span>{getAppDisplayName(app, isZh)}</span>
                                </span>
                              ))}
                              {extra > 0 && (
                                <span
                                  className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400"
                                >
                                  +{extra}
                                </span>
                              )}
                            </>
                          );
                        })()}
                        {(bot.capabilities.allowedMcpServers?.length ?? 0) > 0 && (
                          <span
                            data-testid="bot-card-plugins-pill"
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {t('bots.pluginsCount', {
                              count: bot.capabilities.allowedMcpServers?.length ?? 0,
                            })}
                          </span>
                        )}
                        {bot.skills.length > 0 && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {t('bots.skillsCount', { count: bot.skills.length })}
                          </span>
                        )}
                        {bot.avatar.starterPrompts.length > 0 && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {t('bots.startersCount', { count: bot.avatar.starterPrompts.length })}
                          </span>
                        )}
                        {(() => {
                          void statsTick;
                          const st = getCompanionStats(bot.id);
                          if (st.turns <= 0) return null;
                          return (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] tabular-nums"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                            >
                              {t('companionProbe.turnsCount', { count: st.turns })}
                            </span>
                          );
                        })()}
                      </div>

                      {modelIssue && (
                        <div className="mt-2.5">
                          <CompanionModelRecoveryBanner
                            bot={bot.raw}
                            issue={modelIssue}
                            compact
                            onFixed={() => void refresh()}
                            onOpenSettings={() => openEditDrawer(bot.raw)}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      <CompanionQuickTestButton
                        bot={bot.raw}
                        cliHarnesses={cliHarnesses}
                        localModels={localModels}
                        providers={providers}
                      />
                      <CompanionPkPickerPopover sourceBot={bot.raw} allBots={bots} />
                      {onStartCompanionChat && !isPaused && (
                        <button
                          type="button"
                          onClick={() => onStartCompanionChat(bot.raw as SidebarBotSummary)}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>{t('bots.chat')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTogglePause(bot.raw)}
                        className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        title={isPaused ? t('bots.resume') : t('bots.pause')}
                      >
                        {isPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditDrawer(bot.raw)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <Settings2 className="h-3 w-3" />
                        <span>{t('bots.settings')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <BotSettingsDrawer
        open={drawerOpen}
        bot={editingBot}
        initialDraft={draftTemplate}
        existingBotNames={bots.map((b) => b.name)}
        onClose={() => {
          setDrawerOpen(false);
          if (window.location.search.includes('edit=')) {
            window.history.replaceState({}, '', '/bots');
          }
        }}
        onSaved={refresh}
        onDeleted={refresh}
        onDuplicated={(created) => {
          setEditingBot(created);
          setDrawerOpen(true);
        }}
        onCreatedAndChat={(created) => onStartCompanionChat?.(created as SidebarBotSummary)}
        onOpenSession={onOpenSession}
      />

      <CompanionCreateModal
        open={createModalMode !== null}
        initialMode={createModalMode ?? 'create'}
        existingBotNames={bots.map((b) => b.name)}
        cliHarnesses={cliHarnesses}
        onClose={() => setCreateModalMode(null)}
        onCreated={(created, openChat) => {
          setCreateModalMode(null);
          void refresh();
          if (openChat) onStartCompanionChat?.(created as SidebarBotSummary);
        }}
      />
    </div>
  );
}
