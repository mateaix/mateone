import { useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  Bell,
  BellOff,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  MessagesSquare,
  Pin,
  PinOff,
  Plus,
  Settings2,
} from 'lucide-react';
import { CompanionAvatar } from '../features/bots/CompanionAvatar';
import { BotGroupCreateModal } from '../features/bots/BotGroupCreateModal';
import { CompanionCreateModal } from '../features/bots/CompanionCreateModal';
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type BotGroup,
  type RawBotProfile,
} from '../features/bots/companionTypes';
import {
  GROUP_UNREAD_UPDATED_EVENT,
  computeSidebarGroupBadge,
  cycleGroupNotificationMode,
  getGroupNotificationMode,
  getGroupUnread,
  listCompanionDmThreads,
  type GroupNotificationMode,
} from '../features/bots/companionUxStore';
import { useI18n, type I18nParams } from '../i18n';
import { apiRequest } from '../lib/api';
import type { SidebarBotSummary } from './UnifiedSidebar';

function formatShortTime(
  ts: number | null | undefined,
  t: (key: string, params?: I18nParams) => string,
): string {
  if (!ts) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return t('time.justNow');
  if (diffMin < 60) return t('time.shortMinutes', { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('time.shortHours', { n: diffHr });
  return t('time.shortDays', { n: Math.floor(diffHr / 24) });
}

export function SidebarCompanionsSection({
  bots,
  groups,
  searchQuery,
  activeSection,
  streamingSessionIds = [],
  unreadSessionIds = [],
  onStartCompanionChat,
  onOpenGroup,
  onNavigateBots,
  onOpenBotSettings,
  onCloseMobile,
  onMutated,
}: {
  isZh?: boolean;
  bots: SidebarBotSummary[];
  groups: BotGroup[];
  searchQuery: string;
  activeSection: string;
  streamingSessionIds?: string[];
  unreadSessionIds?: string[];
  onStartCompanionChat: (bot: SidebarBotSummary) => void;
  onOpenGroup: (groupId: string) => void;
  onNavigateBots: (query?: string) => void;
  onOpenBotSettings: (botId: string) => void;
  onCloseMobile?: () => void;
  onMutated: () => void;
}) {
  const { t } = useI18n();
  const [stripCollapsed, setStripCollapsed] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [createModalMode, setCreateModalMode] = useState<'create' | 'import' | null>(null);
  const [groupCreateOpen, setGroupCreateOpen] = useState(false);
  const [groupMetaTick, setGroupMetaTick] = useState(0);

  useEffect(() => {
    const bump = () => setGroupMetaTick((n) => n + 1);
    window.addEventListener(GROUP_UNREAD_UPDATED_EVENT, bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener(GROUP_UNREAD_UPDATED_EVENT, bump);
      window.removeEventListener('storage', bump);
    };
  }, []);

  const streamingSet = useMemo(() => new Set(streamingSessionIds), [streamingSessionIds]);
  const unreadSet = useMemo(() => new Set(unreadSessionIds), [unreadSessionIds]);

  const normalizedBots = useMemo(
    () => bots.map((b) => ({ raw: b, norm: normalizeBotProfile(b as unknown as RawBotProfile) })),
    [bots],
  );

  const botLiveState = useMemo(() => {
    const map = new Map<string, { isStreaming: boolean; hasUnread: boolean; isPaused: boolean }>();
    for (const item of normalizedBots) {
      const dmSessionIds = listCompanionDmThreads(item.raw.id).map((th) => th.sessionId);
      const ids = [item.norm.avatar.canonicalSessionId, ...dmSessionIds].filter(
        (id): id is string => Boolean(id),
      );
      map.set(item.raw.id, {
        isStreaming: ids.some((sid) => streamingSet.has(sid)),
        hasUnread: ids.some((sid) => unreadSet.has(sid)),
        isPaused: item.norm.avatar.status === 'paused',
      });
    }
    return map;
  }, [normalizedBots, streamingSet, unreadSet]);

  const groupBadgeMap = useMemo(() => {
    const map = new Map<
      string,
      { mode: GroupNotificationMode; badge: ReturnType<typeof computeSidebarGroupBadge> }
    >();
    void groupMetaTick;
    for (const g of groups) {
      const mode = getGroupNotificationMode(g.id);
      const badge = computeSidebarGroupBadge(getGroupUnread(g.id), mode);
      map.set(g.id, { mode, badge });
    }
    return map;
  }, [groups, groupMetaTick]);

  const collapsedGrayTotal = useMemo(() => {
    let total = 0;
    for (const entry of groupBadgeMap.values()) {
      total += entry.badge.collapsedGrayContribution;
    }
    for (const st of botLiveState.values()) {
      if (st.hasUnread) total += 1;
    }
    return total;
  }, [groupBadgeMap, botLiveState]);

  const query = searchQuery.trim().toLowerCase();

  const { visibleItems, hiddenBots } = useMemo(() => {
    const hidden = normalizedBots.filter((item) => item.norm.avatar.hidden);
    const activeBots = normalizedBots
      .filter((item) => !item.norm.avatar.hidden)
      .map((item) => ({
        kind: 'bot' as const,
        id: item.raw.id,
        name: item.raw.name,
        pinned: Boolean(item.norm.avatar.pinned),
        updatedAt: item.raw.updatedAt ?? 0,
        bot: item.raw,
        norm: item.norm,
      }));

    const activeGroups = groups.map((g) => ({
      kind: 'group' as const,
      id: g.id,
      name: g.name,
      pinned: false,
      updatedAt: g.updatedAt ?? 0,
      group: g,
    }));

    const mixed = [...activeBots, ...activeGroups].filter((entry) => {
      if (!query) return true;
      if (entry.kind === 'bot') {
        const hay = `${entry.name} ${entry.norm.rolePrompt ?? ''} ${entry.norm.skills.join(' ')}`.toLowerCase();
        return hay.includes(query);
      }
      return `${entry.name} ${entry.group.description ?? ''}`.toLowerCase().includes(query);
    });

    mixed.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });

    return { visibleItems: mixed, hiddenBots: hidden };
  }, [normalizedBots, groups, query]);

  const displayed = expandedAll || query ? visibleItems : visibleItems.slice(0, 5);

  const patchBotMeta = async (
    bot: SidebarBotSummary,
    patch: { pinned?: boolean; hidden?: boolean },
  ) => {
    const norm = normalizeBotProfile(bot as unknown as RawBotProfile);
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
      pinned: patch.pinned ?? norm.avatar.pinned,
      hidden: patch.hidden ?? norm.avatar.hidden,
      skills: norm.skills,
      permissionPolicy: norm.capabilities.permissionPolicy,
      memoryEnabled: norm.capabilities.memoryEnabled,
      fallbackModels: norm.capabilities.fallbackModels,
      allowedTools: norm.capabilities.allowedTools,
      allowedMcpServers: norm.capabilities.allowedMcpServers,
      inputHandoffEnabled: norm.capabilities.inputHandoffEnabled,
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    window.dispatchEvent(new Event('mateone:bots-updated'));
    onMutated();
  };

  return (
    <div className="mt-3" data-testid="sidebar-companions-section">
      <div className="relative mb-0.5 flex items-center justify-between px-2.5">
        <button
          type="button"
          data-testid="sidebar-companions-toggle"
          onClick={() => setStripCollapsed((v) => !v)}
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium"
          style={{ color: 'var(--mo-fg-muted)' }}
          title={t('companions.toggleStrip')}
        >
          {stripCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          <span>{t('companions.title')}</span>
          {visibleItems.length > 0 && (
            <span className="rounded-full px-1 text-[9px] tabular-nums opacity-75">
              {visibleItems.length}
            </span>
          )}
          {stripCollapsed && collapsedGrayTotal > 0 && (
            <span
              data-testid="sidebar-companions-collapsed-unread"
              title={t('companionUx2.notify.collapsedUnreadTitle', { count: collapsedGrayTotal })}
              className="rounded-full bg-neutral-400/25 px-1.5 py-0 text-[9px] font-semibold tabular-nums"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              {collapsedGrayTotal > 99 ? '99+' : collapsedGrayTotal}
            </span>
          )}
        </button>

        <div className="flex items-center gap-0.5">
          {hiddenBots.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('companions.showHiddenCount', { count: hiddenBots.length })}
            >
              {showHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            </button>
          )}
          <button
            type="button"
            data-testid="sidebar-companions-plus"
            onClick={() => setPlusOpen((v) => !v)}
            className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-xs"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={t('companions.newPlusTooltip')}
            aria-label={t('companions.newPlusTooltip')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {plusOpen && (
          <div className="mo-popover-panel absolute right-2 top-6 z-30 w-40 rounded-xl p-1 text-xs">
            <button
              type="button"
              data-testid="sidebar-new-buddy-btn"
              onClick={() => {
                setPlusOpen(false);
                setCreateModalMode('create');
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('companions.newBuddyAction')}</span>
            </button>
            <button
              type="button"
              data-testid="sidebar-new-group-btn"
              onClick={() => {
                setPlusOpen(false);
                setGroupCreateOpen(true);
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <MessagesSquare className="h-3.5 w-3.5" />
              <span>{t('companions.newGroupChatAction')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                onNavigateBots();
                onCloseMobile?.();
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{t('companions.manageAllAction')}</span>
            </button>
          </div>
        )}
      </div>

      {stripCollapsed ? (
        <div className="flex flex-wrap items-center gap-1 px-2.5 py-1">
          {visibleItems.slice(0, 6).map((entry) => {
            const live = entry.kind === 'bot' ? botLiveState.get(entry.id) : undefined;
            const grpMeta = entry.kind === 'group' ? groupBadgeMap.get(entry.id) : undefined;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  if (entry.kind === 'bot') onStartCompanionChat(entry.bot);
                  else onOpenGroup(entry.id);
                  onCloseMobile?.();
                }}
                className="mo-hover relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
                title={entry.name}
              >
                {entry.kind === 'bot' ? (
                  <>
                    <CompanionAvatar
                      emoji={entry.norm.avatar.emoji}
                      color={entry.norm.avatar.color}
                      name={entry.name}
                    />
                    <span
                      data-testid={live?.isStreaming ? 'sidebar-companion-status-streaming' : undefined}
                      title={t(
                        live?.isStreaming
                          ? 'companionUx2.status.streaming'
                          : live?.isPaused
                            ? 'companionUx2.status.paused'
                            : 'companionUx2.status.active',
                      )}
                      className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border ${
                        live?.isStreaming
                          ? 'animate-pulse bg-blue-500'
                          : live?.isPaused
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                      }`}
                      style={{ borderColor: 'var(--mo-sidebar-bg)' }}
                    />
                  </>
                ) : (
                  <>
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-semibold"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-pill-bg)' }}
                    >
                      <MessagesSquare className="h-3 w-3" />
                    </span>
                    {grpMeta?.badge.collapsedBlueDot && (
                      <span
                        data-testid="sidebar-group-collapsed-mention-dot"
                        title={t('companionUx2.notify.mentionMeBadge')}
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border bg-blue-500"
                        style={{ borderColor: 'var(--mo-sidebar-bg)' }}
                      />
                    )}
                  </>
                )}
              </button>
            );
          })}
          {visibleItems.length > 6 && (
            <button
              type="button"
              onClick={() => setStripCollapsed(false)}
              className="mo-hover rounded-full border px-1.5 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              +{visibleItems.length - 6}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-0.5">
          {displayed.length > 0 ? (
            <>
              {displayed.map((entry) => {
                if (entry.kind === 'group') {
                  const grpMeta = groupBadgeMap.get(entry.id) ?? {
                    mode: 'all' as GroupNotificationMode,
                    badge: computeSidebarGroupBadge(getGroupUnread(entry.id), 'all'),
                  };
                  const NotifyIcon =
                    grpMeta.mode === 'all' ? Bell : grpMeta.mode === 'mentions' ? AtSign : BellOff;
                  return (
                    <div
                      key={`grp-${entry.id}`}
                      data-testid={`sidebar-group-item-${entry.id}`}
                      className="mo-hover group flex w-full items-center gap-1 rounded-full px-2 py-0.5 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onOpenGroup(entry.id);
                          onCloseMobile?.();
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-0.5 text-left"
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          <MessagesSquare className="h-3 w-3" />
                        </span>
                        <span
                          className="min-w-0 flex-1 truncate text-[13px] font-medium"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {entry.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1 group-hover:hidden">
                          {grpMeta.badge.showMutedIcon && (
                            <BellOff
                              data-testid="sidebar-group-mute-icon"
                              className="h-3 w-3 opacity-50"
                              style={{ color: 'var(--mo-fg-muted)' }}
                            />
                          )}
                          {grpMeta.badge.showBlueMention ? (
                            <span
                              data-testid="sidebar-group-mention-badge"
                              className="rounded-full bg-blue-500 px-1.5 py-0 text-[9px] font-semibold text-white tabular-nums"
                            >
                              {t('companionUx2.notify.mentionMeBadge')}
                              {grpMeta.badge.blueMentionCount > 1 ? ` ${grpMeta.badge.blueMentionCount}` : ''}
                            </span>
                          ) : grpMeta.badge.showGrayUnread ? (
                            <span
                              data-testid="sidebar-group-unread-badge"
                              className="rounded-full bg-neutral-400/25 px-1.5 py-0 text-[9px] font-semibold tabular-nums"
                              style={{ color: 'var(--mo-fg-secondary)' }}
                            >
                              {grpMeta.badge.grayUnreadCount > 99 ? '99+' : grpMeta.badge.grayUnreadCount}
                            </span>
                          ) : (
                            <span className="text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                              {formatShortTime(entry.updatedAt, t)}
                            </span>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid="sidebar-group-notify-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          cycleGroupNotificationMode(entry.id);
                        }}
                        title={t('companionUx2.notify.cycleTooltip', {
                          mode: t(`companionUx2.notify.${grpMeta.mode}`),
                        })}
                        className="hidden shrink-0 cursor-pointer rounded p-1 opacity-70 hover:opacity-100 group-hover:inline-flex"
                      >
                        <NotifyIcon className="h-3 w-3" />
                      </button>
                    </div>
                  );
                }

                const { bot, norm } = entry;
                const live = botLiveState.get(bot.id);
                return (
                  <div
                    key={bot.id}
                    className="mo-hover group flex w-full items-center gap-1 rounded-full px-2 py-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onStartCompanionChat(bot);
                        onCloseMobile?.();
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-0.5 text-left"
                    >
                      <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
                        <CompanionAvatar
                          emoji={norm.avatar.emoji}
                          color={norm.avatar.color}
                          name={bot.name}
                        />
                        <span
                          data-testid={live?.isStreaming ? 'sidebar-companion-status-streaming' : undefined}
                          title={t(
                            live?.isStreaming
                              ? 'companionUx2.status.streaming'
                              : live?.isPaused
                                ? 'companionUx2.status.paused'
                                : 'companionUx2.status.active',
                          )}
                          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border ${
                            live?.isStreaming
                              ? 'animate-pulse bg-blue-500'
                              : live?.isPaused
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                          }`}
                          style={{ borderColor: 'var(--mo-sidebar-bg)' }}
                        />
                        {norm.avatar.pinned && (
                          <span
                            className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full"
                            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                          />
                        )}
                      </div>
                      <span
                        className="min-w-0 flex-1 truncate text-[13px] font-medium"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {bot.name}
                      </span>
                      <span
                        className="flex shrink-0 items-center gap-1 text-[10px] tabular-nums group-hover:hidden"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {live?.hasUnread && (
                          <span
                            data-testid="sidebar-companion-unread-dot"
                            className="h-1.5 w-1.5 rounded-full bg-neutral-400"
                          />
                        )}
                        {formatShortTime(bot.updatedAt, t)}
                      </span>
                    </button>

                    <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        onClick={() => void patchBotMeta(bot, { pinned: !norm.avatar.pinned })}
                        className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                        title={norm.avatar.pinned ? t('companions.unpinAction') : t('companions.pinAction')}
                      >
                        {norm.avatar.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void patchBotMeta(bot, { hidden: true })}
                        className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                        title={t('companions.hideAction')}
                      >
                        <EyeOff className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenBotSettings(bot.id);
                          onCloseMobile?.();
                        }}
                        className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                        title={t('companions.buddySettingsTooltip')}
                      >
                        <Settings2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {!query && visibleItems.length > 5 && (
                <button
                  type="button"
                  onClick={() => setExpandedAll((v) => !v)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-full px-2.5 py-1 text-[11px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <span>
                    {expandedAll
                      ? t('companions.showFewer')
                      : t('companions.showAllCount', { count: visibleItems.length })}
                  </span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onNavigateBots();
                onCloseMobile?.();
              }}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                activeSection === 'bots' ? 'shadow-2xs' : 'mo-hover'
              }`}
              style={{
                backgroundColor: activeSection === 'bots' ? 'var(--mo-composer-bg)' : 'transparent',
              }}
            >
              <img src="/logo.svg" alt="" className="h-7 w-7 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  MateOne
                </div>
                <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('companions.manageEmptySubtitle')}
                </div>
              </div>
            </button>
          )}

          {showHidden && hiddenBots.length > 0 && (
            <div className="mt-1 space-y-0.5 border-t pt-1" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="px-2.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('companions.hiddenSectionLabel', { count: hiddenBots.length })}
              </div>
              {hiddenBots.map(({ raw, norm }) => (
                <div key={raw.id} className="flex items-center justify-between px-2.5 py-0.5 text-xs opacity-75">
                  <div className="flex min-w-0 items-center gap-2">
                    <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={raw.name} />
                    <span className="truncate">{raw.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void patchBotMeta(raw, { hidden: false })}
                    className="mo-hover cursor-pointer rounded p-1"
                    title={t('companions.unhideAction')}
                  >
                    <Eye className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <CompanionCreateModal
        open={createModalMode !== null}
        initialMode={createModalMode ?? 'create'}
        existingBotNames={bots.map((b) => b.name)}
        onClose={() => setCreateModalMode(null)}
        onCreated={(created, openChat) => {
          setCreateModalMode(null);
          onMutated();
          if (openChat) {
            onStartCompanionChat(created as SidebarBotSummary);
            onCloseMobile?.();
          }
        }}
      />
      <BotGroupCreateModal
        open={groupCreateOpen}
        bots={bots as unknown as RawBotProfile[]}
        existingGroupNames={groups.map((g) => g.name)}
        onClose={() => setGroupCreateOpen(false)}
        onCreated={(grp) => {
          setGroupCreateOpen(false);
          onMutated();
          onOpenGroup(grp.id);
          onCloseMobile?.();
        }}
      />
    </div>
  );
}
