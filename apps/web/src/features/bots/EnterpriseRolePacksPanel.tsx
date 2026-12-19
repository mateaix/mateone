import { useState } from 'react';
import { Briefcase, Check, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import {
  ENTERPRISE_ROLE_PACKS,
  isRolePackAlreadyHired,
  type EnterpriseRolePack,
} from '../../lib/enterpriseP2';
import { buildBotUpsertPayload } from './companionTypes';
import { useI18n } from '../../i18n';

export function EnterpriseRolePacksPanel({
  onHired,
  existingBotNames = [],
  existingRolePrompts = [],
}: {
  onHired: () => Promise<void> | void;
  existingBotNames?: string[];
  existingRolePrompts?: string[];
}) {
  const { t } = useI18n();
  const [deptFilter, setDeptFilter] = useState<'all' | 'product' | 'engineering' | 'business'>('all');
  const [hiringId, setHiringId] = useState<string | null>(null);
  const [hiredIds, setHiredIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const visiblePacks = ENTERPRISE_ROLE_PACKS.filter(
    (p) => deptFilter === 'all' || p.department === deptFilter,
  );

  const isHired = (pack: EnterpriseRolePack) =>
    hiredIds.includes(pack.id) ||
    isRolePackAlreadyHired(pack, t(`rolePacks.item.${pack.id}.name`), existingBotNames, existingRolePrompts);

  const handleHire = async (pack: EnterpriseRolePack) => {
    if (isHired(pack) || hiringId === pack.id) {
      return;
    }
    setHiringId(pack.id);
    setNotice(null);
    try {
      const displayName = t(`rolePacks.item.${pack.id}.name`);
      await apiRequest('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(
          buildBotUpsertPayload({
            name: displayName,
            rolePrompt: pack.rolePrompt,
            systemInstructions: pack.systemInstructions,
            defaultHarness: pack.defaultHarness,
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

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {visiblePacks.map((pack) => {
          const hired = isHired(pack);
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
                <div className="line-clamp-2 text-[10px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t(`rolePacks.item.${pack.id}.desc`)}
                </div>
              </div>

              <button
                type="button"
                data-testid={`hire-role-${pack.id}`}
                disabled={hired || hiringId === pack.id}
                onClick={() => void handleHire(pack)}
                className="mo-hover inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
                style={{
                  backgroundColor: hired ? 'rgba(16,185,129,0.12)' : 'var(--mo-bg-surface)',
                  borderColor: hired ? 'rgba(16,185,129,0.4)' : 'var(--mo-border-default)',
                  color: hired ? '#059669' : 'var(--mo-fg-primary)',
                }}
              >
                {hired ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                <span>{hired ? t('rolePacks.hiredBtn') : t('rolePacks.hireBtn')}</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
