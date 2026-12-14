import { useMemo, useState } from 'react';
import {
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
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type BotGroup,
  type RawBotProfile,
} from '../features/bots/companionTypes';
import { apiRequest } from '../lib/api';
import type { SidebarBotSummary } from './UnifiedSidebar';

function formatShortTime(ts?: number | null): string {
  if (!ts) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export function SidebarCompanionsSection({
  isZh,
  bots,
  groups,
  searchQuery,
  activeSection,
  onStartCompanionChat,
  onOpenGroup,
  onNavigateBots,
  onOpenBotSettings,
  onCloseMobile,
  onMutated,
}: {
  isZh: boolean;
  bots: SidebarBotSummary[];
  groups: BotGroup[];
  searchQuery: string;
  activeSection: string;
  onStartCompanionChat: (bot: SidebarBotSummary) => void;
  onOpenGroup: (groupId: string) => void;
  onNavigateBots: (query?: string) => void;
  onOpenBotSettings: (botId: string) => void;
  onCloseMobile?: () => void;
  onMutated: () => void;
}) {
  const [stripCollapsed, setStripCollapsed] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);

  const normalizedBots = useMemo(
    () => bots.map((b) => ({ raw: b, norm: normalizeBotProfile(b as unknown as RawBotProfile) })),
    [bots],
  );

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
          onClick={() => setStripCollapsed((v) => !v)}
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium"
          style={{ color: 'var(--mo-fg-muted)' }}
          title={isZh ? '点击折叠为单行头像条' : 'Toggle compact avatar strip'}
        >
          {stripCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          <span>{isZh ? '伙伴与群聊' : 'Buddies & Groups'}</span>
          {visibleItems.length > 0 && (
            <span className="rounded-full px-1 text-[9px] tabular-nums opacity-75">
              {visibleItems.length}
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
              title={isZh ? `显示已隐藏 (${hiddenBots.length})` : `Show hidden (${hiddenBots.length})`}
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
            title={isZh ? '新建伙伴 / 新建群聊' : 'New buddy / New group chat'}
            aria-label="Buddies quick menu"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {plusOpen && (
          <div className="mo-popover-panel absolute right-2 top-6 z-30 w-40 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                onNavigateBots('new=1');
                onCloseMobile?.();
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '新建伙伴' : 'New Buddy'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                onNavigateBots('tab=groups&newGroup=1');
                onCloseMobile?.();
              }}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <MessagesSquare className="h-3.5 w-3.5" />
              <span>{isZh ? '新建群聊' : 'New Group Chat'}</span>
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
              <span>{isZh ? '管理全部伙伴' : 'Manage Buddies'}</span>
            </button>
          </div>
        )}
      </div>

      {stripCollapsed ? (
        <div className="flex flex-wrap items-center gap-1 px-2.5 py-1">
          {visibleItems.slice(0, 6).map((entry) => (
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
                <CompanionAvatar
                  emoji={entry.norm.avatar.emoji}
                  color={entry.norm.avatar.color}
                  name={entry.name}
                />
              ) : (
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-semibold"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-pill-bg)' }}
                >
                  <MessagesSquare className="h-3 w-3" />
                </span>
              )}
            </button>
          ))}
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
                  return (
                    <button
                      key={`grp-${entry.id}`}
                      type="button"
                      onClick={() => {
                        onOpenGroup(entry.id);
                        onCloseMobile?.();
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1 text-left transition-colors"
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
                      <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                        {formatShortTime(entry.updatedAt)}
                      </span>
                    </button>
                  );
                }

                const { bot, norm } = entry;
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
                        className="shrink-0 text-[10px] tabular-nums group-hover:hidden"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {formatShortTime(bot.updatedAt)}
                      </span>
                    </button>

                    <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        onClick={() => void patchBotMeta(bot, { pinned: !norm.avatar.pinned })}
                        className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                        title={norm.avatar.pinned ? (isZh ? '取消置顶' : 'Unpin') : isZh ? '置顶' : 'Pin'}
                      >
                        {norm.avatar.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void patchBotMeta(bot, { hidden: true })}
                        className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                        title={isZh ? '隐藏' : 'Hide'}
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
                        title={isZh ? '伙伴设置' : 'Settings'}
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
                      ? isZh
                        ? '收起部分'
                        : 'Show fewer'
                      : isZh
                        ? `展开全部 ${visibleItems.length} 个`
                        : `Show all ${visibleItems.length}`}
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
                  {isZh ? '管理伙伴 / 对话招聘' : 'Manage Companions'}
                </div>
              </div>
            </button>
          )}

          {showHidden && hiddenBots.length > 0 && (
            <div className="mt-1 space-y-0.5 border-t pt-1" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="px-2.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? `已隐藏 (${hiddenBots.length})` : `Hidden (${hiddenBots.length})`}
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
                    title={isZh ? '恢复显示' : 'Unhide'}
                  >
                    <Eye className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
