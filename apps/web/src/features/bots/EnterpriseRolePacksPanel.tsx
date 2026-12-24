import { useEffect, useState } from 'react';
import { Briefcase, Eye, MessageSquare, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import {
  ENTERPRISE_ROLE_PACKS,
  isRolePackAlreadyHired,
  type EnterpriseRolePack,
} from '../../lib/enterpriseP2';
import { pickDefaultReadyHarness } from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { AgentMarketDetailModal } from './AgentMarketDetailModal';
import { buildBotUpsertPayload } from './companionTypes';
import { useI18n } from '../../i18n';

export function EnterpriseRolePacksPanel({
  onHired,
  existingBotNames = [],
  existingRolePrompts = [],
  existingBots = [],
  cliHarnesses = [],
  onStartChat,
}: {
  onHired: () => Promise<void> | void;
  existingBotNames?: string[];
  existingRolePrompts?: string[];
  existingBots?: SidebarBotSummary[];
  cliHarnesses?: LocalCliHarnessInfo[];
  onStartChat?: (bot: SidebarBotSummary) => void;
}) {
  const { t } = useI18n();
  const [deptFilter, setDeptFilter] = useState<'all' | 'product' | 'engineering' | 'business'>('all');
  const [hiringId, setHiringId] = useState<string | null>(null);
  const [hiredIds, setHiredIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailPack, setDetailPack] = useState<EnterpriseRolePack | null>(null);
  const [installedPluginIds, setInstalledPluginIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!detailPack) return;
    let active = true;
    void apiRequest<Array<{ pluginId?: string }>>('/api/v1/plugins')
      .then((list) => {
        if (!active || !Array.isArray(list)) return;
        setInstalledPluginIds(new Set(list.map((p) => String(p.pluginId ?? '')).filter(Boolean)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [detailPack]);

  const visiblePacks = ENTERPRISE_ROLE_PACKS.filter(
    (p) => deptFilter === 'all' || p.department === deptFilter,
  );

  const findMatchedBot = (pack: EnterpriseRolePack): SidebarBotSummary | undefined => {
    const localizedName = t(`rolePacks.item.${pack.id}.name`);
    return existingBots.find(
      (b) => b.name === localizedName || (Boolean(b.rolePrompt) && b.rolePrompt === pack.rolePrompt),
    );
  };

  const isHired = (pack: EnterpriseRolePack) =>
    hiredIds.includes(pack.id) ||
    isRolePackAlreadyHired(pack, t(`rolePacks.item.${pack.id}.name`), existingBotNames, existingRolePrompts);

  const handleHire = async (pack: EnterpriseRolePack, openChatAfter = false) => {
    const existing = findMatchedBot(pack);
    if (existing && openChatAfter && onStartChat) {
      setDetailPack(null);
      onStartChat(existing);
      return;
    }
    if (isHired(pack) || hiringId === pack.id) {
      return;
    }
    setHiringId(pack.id);
    setNotice(null);
    try {
      const displayName = t(`rolePacks.item.${pack.id}.name`);
      const resolvedHarness =
        cliHarnesses.length > 0
          ? pickDefaultReadyHarness(cliHarnesses, readLocalCliPrefs(), pack.defaultHarness)
          : pack.defaultHarness;
      const created = await apiRequest<SidebarBotSummary>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(
          buildBotUpsertPayload({
            name: displayName,
            rolePrompt: pack.rolePrompt,
            systemInstructions: pack.systemInstructions,
            defaultHarness: resolvedHarness,
            emoji: pack.emoji,
            color: pack.color,
            permissionPolicy: pack.permissionPolicy,
            starterPrompts: pack.starterPrompts,
          }),
        ),
      });
      setHiredIds((prev) => Array.from(new Set([...prev, pack.id])));
      setNotice(t('rolePacks.hiredNotice', { name: displayName }));
      await onHired();
      if (openChatAfter && created?.id && onStartChat) {
        setDetailPack(null);
        onStartChat(created);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Hire failed');
    } finally {
      setHiringId(null);
    }
  };

  return (
    <section
      data-testid="enterprise-role-packs"
      className="space-y-3 rounded-2xl border p-4"
      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Briefcase className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('rolePacks.title')}</span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('rolePacks.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'product', 'engineering', 'business'] as const).map((dept) => {
            const active = deptFilter === dept;
            return (
              <button
                key={dept}
                type="button"
                onClick={() => setDeptFilter(dept)}
                className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {t(`rolePacks.dept.${dept}`)}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border px-3 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-accent-primary)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {notice}
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {visiblePacks.map((pack) => {
          const hired = isHired(pack);
          const matchedBot = findMatchedBot(pack);
          return (
            <div
              key={pack.id}
              className="flex flex-col justify-between gap-2.5 rounded-xl border p-3"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-base">{pack.emoji}</span>
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[9px] font-medium"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                  >
                    {t(`rolePacks.dept.${pack.department}`)}
                  </span>
                </div>
                <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t(`rolePacks.item.${pack.id}.name`)}
                </div>
                <div className="line-clamp-2 text-[10.5px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t(`rolePacks.item.${pack.id}.desc`)}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid={`role-pack-detail-${pack.id}`}
                  onClick={() => setDetailPack(pack)}
                  className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border px-2 text-[11px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  title={t('rolePacks.detailBtn')}
                  aria-label={t('rolePacks.detailBtn')}
                >
                  <Eye className="h-3 w-3" />
                </button>
                {hired && matchedBot && onStartChat ? (
                  <button
                    type="button"
                    data-testid={`chat-role-${pack.id}`}
                    onClick={() => onStartChat(matchedBot)}
                    className="mo-hover inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>{t('rolePacks.chatNowBtn')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid={`hire-role-${pack.id}`}
                    disabled={hired || hiringId === pack.id}
                    onClick={() => void handleHire(pack, false)}
                    className="mo-hover inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold disabled:opacity-50"
                    style={{
                      backgroundColor: hired ? 'rgba(16,185,129,0.12)' : 'var(--mo-bg-surface)',
                      borderColor: hired ? 'rgba(16,185,129,0.4)' : 'var(--mo-border-default)',
                      color: hired ? '#059669' : 'var(--mo-fg-primary)',
                    }}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{hired ? t('rolePacks.hiredBtn') : t('rolePacks.hireBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <AgentMarketDetailModal
        pack={detailPack}
        displayName={detailPack ? t(`rolePacks.item.${detailPack.id}.name`) : ''}
        displayDesc={detailPack ? t(`rolePacks.item.${detailPack.id}.desc`) : ''}
        hired={detailPack ? isHired(detailPack) : false}
        busy={Boolean(detailPack && hiringId === detailPack.id)}
        installedPluginIds={installedPluginIds}
        onClose={() => setDetailPack(null)}
        onHireAndChat={() => {
          if (detailPack) void handleHire(detailPack, true);
        }}
        onChatNow={
          detailPack && findMatchedBot(detailPack) && onStartChat
            ? () => {
                const matched = findMatchedBot(detailPack);
                if (matched) onStartChat(matched);
              }
            : undefined
        }
      />
    </section>
  );
}
