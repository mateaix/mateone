import { CompanionAvatar } from './CompanionAvatar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  FileUp,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiTextarea,
} from '../../components/ui';
import { BotGroupsPanel } from './BotGroupsPanel';
import { BotSettingsDrawer } from './BotSettingsDrawer';
import {
  COMPANION_TEMPLATES,
  buildBotUpsertPayload,
  normalizeBotProfile,
  parseBotMarkdownImport,
  type CompanionTemplatePreset,
  type RawBotProfile,
} from './companionTypes';

export function BotsView({
  onStartCompanionChat,
}: {
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [bots, setBots] = useState<RawBotProfile[]>([]);
  const [activeTab, setActiveTab] = useState<'roster' | 'groups'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('tab') === 'groups' ? 'groups' : 'roster';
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

  const [importOpen, setImportOpen] = useState(false);
  const [importMd, setImportMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiRequest<RawBotProfile[]>('/api/v1/bots');
      setBots(Array.isArray(list) ? list : []);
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
    const params = new URLSearchParams(window.location.search);
    let dirty = false;
    if (params.get('tab') === 'groups') {
      setActiveTab('groups');
    } else if (params.get('new') === '1') {
      setActiveTab('roster');
      setEditingBot(null);
      setDraftTemplate(null);
      setDrawerOpen(true);
      params.delete('new');
      dirty = true;
    }
    const editId = params.get('edit');
    if (editId && bots.length > 0) {
      const found = bots.find((b) => b.id === editId);
      if (found) {
        setEditingBot(found);
        setDraftTemplate(null);
        setDrawerOpen(true);
        params.delete('edit');
        dirty = true;
      }
    }
    if (dirty) {
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [bots]);

  const normalizedBots = useMemo(
    () => bots.map((b) => normalizeBotProfile(b)),
    [bots],
  );

  const filteredBots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedBots.filter((b) => {
      if (b.avatar.status === 'archived') return false;
      if (statusFilter !== 'all' && b.avatar.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        (b.rolePrompt ?? '').toLowerCase().includes(q) ||
        b.defaultHarness.toLowerCase().includes(q) ||
        (b.defaultModel ?? '').toLowerCase().includes(q)
      );
    });
  }, [normalizedBots, searchQuery, statusFilter]);

  const openCreateDrawer = (tpl?: CompanionTemplatePreset) => {
    setEditingBot(null);
    setDraftTemplate(
      tpl
        ? {
            name: isZh ? tpl.nameZh : tpl.nameEn,
            rolePrompt: isZh ? tpl.roleZh : tpl.roleEn,
            systemInstructions: tpl.instructions,
            defaultHarness: tpl.harness,
            emoji: tpl.emoji,
            color: tpl.color,
            permissionPolicy: tpl.permissionPolicy,
            starterPrompts: isZh ? tpl.starterPromptsZh : tpl.starterPromptsEn,
          }
        : null,
    );
    setDrawerOpen(true);
  };

  const openEditDrawer = (raw: RawBotProfile) => {
    setEditingBot(raw);
    setDraftTemplate(null);
    setDrawerOpen(true);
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
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(raw.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  const handleImportMarkdown = async () => {
    if (!importMd.trim()) return;
    const parsedPayload = parseBotMarkdownImport(importMd);
    await apiRequest<RawBotProfile>('/api/v1/bots', {
      method: 'POST',
      body: JSON.stringify(parsedPayload),
    });
    setImportMd('');
    setImportOpen(false);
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
        title={isZh ? '伙伴与协作群' : 'Companions & Groups'}
        subtitle={
          isZh
            ? '把常用的工作要求存进伙伴档案。在对话里用 @ 找到它，或建一个协作群，分配不同的任务。'
            : 'Save instructions for recurring tasks. Mention a companion with @ or create a group to share the work.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <UiSegmentedControl
              value={activeTab}
              onChange={(v) => switchTab(v as 'roster' | 'groups')}
              options={[
                { id: 'roster', label: isZh ? `伙伴 (${bots.length})` : `Companions (${bots.length})` },
                { id: 'groups', label: isZh ? '协作群' : 'Groups' },
              ]}
            />
            {activeTab === 'roster' && (
              <>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
                  style={{
                    backgroundColor: 'var(--mo-composer-bg)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <FileUp className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{isZh ? '导入 Markdown' : 'Import MD'}</span>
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
                  aria-label={isZh ? '刷新' : 'Refresh'}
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
                  <span className="leading-none">{isZh ? '创建伙伴' : 'New Companion'}</span>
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
        <BotGroupsPanel bots={bots} isZh={isZh} />
      ) : (
        <>
          <SetupConciergeCard
            scope="companions"
            compact
            onCompleted={() => void refresh()}
            onStartCompanion={onStartCompanionChat}
          />

          {bots.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
                <UiInput
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isZh ? '搜索伙伴名称、引擎或职责...' : 'Search companions...'}
                  className="pl-8"
                />
              </div>
              <UiSegmentedControl
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as 'all' | 'active' | 'paused')}
                options={[
                  { id: 'all', label: isZh ? '全部' : 'All' },
                  { id: 'active', label: isZh ? '运行中' : 'Active' },
                  { id: 'paused', label: isZh ? '已暂停' : 'Paused' },
                ]}
              />
            </div>
          )}

          {bots.length === 0 && !loading ? (
            <UiEmptyState
              icon={<Bot className="h-6 w-6" />}
              title={isZh ? '创建第一个伙伴' : 'Create your first AI Companion'}
              description={
                isZh
                  ? '选一个接近你需求的模板，再调整职责、引擎和权限。'
                  : 'Pick a template, then adjust the instructions, engine and permissions.'
              }
              action={
                <button
                  type="button"
                  onClick={() => openCreateDrawer()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isZh ? '创建伙伴' : 'New Companion'}</span>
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
                            {isZh ? tpl.nameZh : tpl.nameEn}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {tpl.harness}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                          {isZh ? tpl.roleZh : tpl.roleEn}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </UiEmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredBots.map((bot) => {
                const isPaused = bot.avatar.status === 'paused';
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
                              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 ${
                                isPaused ? 'bg-amber-400' : 'bg-emerald-500'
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
                            <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {bot.defaultHarness}
                              {bot.defaultModel ? ` · ${bot.defaultModel}` : ''}
                            </div>
                          </div>
                        </div>
                      </div>

                      {(bot.rolePrompt || bot.systemInstructions) && (
                        <p className="mt-3 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                          {bot.rolePrompt || bot.systemInstructions}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {bot.capabilities.permissionPolicy !== 'default' && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {bot.capabilities.permissionPolicy}
                          </span>
                        )}
                        {bot.skills.length > 0 && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {bot.skills.length} {isZh ? '技能' : 'skills'}
                          </span>
                        )}
                        {bot.avatar.starterPrompts.length > 0 && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                          >
                            {bot.avatar.starterPrompts.length} {isZh ? '开场词' : 'starters'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {onStartCompanionChat && !isPaused && (
                        <button
                          type="button"
                          onClick={() => onStartCompanionChat(bot.raw as SidebarBotSummary)}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>{isZh ? '对话' : 'Chat'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTogglePause(bot.raw)}
                        className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        title={isPaused ? (isZh ? '恢复伙伴' : 'Resume') : isZh ? '暂停伙伴' : 'Pause'}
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
                        <span>{isZh ? '设置' : 'Settings'}</span>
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
        isZh={isZh}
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
      />

      <UiModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={isZh ? '从 Markdown 导入伙伴档案' : 'Import Companion from Markdown'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!importMd.trim()}
              onClick={() => void handleImportMarkdown()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '确认导入' : 'Import Companion'}
            </button>
          </>
        }
      >
        <UiTextarea
          rows={7}
          value={importMd}
          onChange={(e) => setImportMd(e.target.value)}
          placeholder={'---\nname: Release Guardian\nharness: claude-code\nmodel: claude-sonnet-5-5\nemoji: 🛡️\ncolor: emerald\npermission: plan\n---\nEnforce changelog and test checks.'}
          className="font-mono"
        />
      </UiModal>
    </div>
  );
}
