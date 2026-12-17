import { useCallback, useEffect, useState } from 'react';
import { Bot, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput, UiSelect } from '../../components/ui';
import { collabHubApi, type CompanionImBinding } from '../../lib/collabHubApi';

const PLATFORM_VALUES = ['feishu', 'wecom', 'dingtalk', 'telegram', 'discord', 'wechat'] as const;

export function CompanionImBindingPanel({
  botId,
}: {
  isZh?: boolean;
  botId?: string;
}) {
  const { t } = useI18n();
  const [bindings, setBindings] = useState<CompanionImBinding[]>([]);
  const [platform, setPlatform] = useState('feishu');
  const [botName, setBotName] = useState('');
  const [ownerId, setOwnerId] = useState('owner_local');
  const [credential, setCredential] = useState('');
  const [ownerOnlyDm, setOwnerOnlyDm] = useState(true);
  const [groupPolicy, setGroupPolicy] = useState<'mentions_only' | 'always'>('mentions_only');
  const [busy, setBusy] = useState(false);

  const loadBindings = useCallback(async () => {
    if (!botId) return;
    try {
      const list = await collabHubApi.listCompanionIm(botId);
      setBindings(Array.isArray(list) ? list : []);
    } catch {
      setBindings([]);
    }
  }, [botId]);

  useEffect(() => {
    void loadBindings();
  }, [loadBindings]);

  if (!botId) {
    return (
      <div
        className="rounded-xl border px-3 py-2 text-[11px]"
        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
      >
        {t('bots.im.saveFirst')}
      </div>
    );
  }

  const handleBind = async () => {
    if (!botName.trim()) return;
    setBusy(true);
    try {
      await collabHubApi.upsertCompanionIm(botId, {
        platform,
        botName: botName.trim(),
        ownerId: ownerId.trim() || 'owner_local',
        ownerOnlyDm,
        groupReplyPolicy: groupPolicy,
        credential: credential.trim(),
      });
      setBotName('');
      setCredential('');
      await loadBindings();
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (bindingId: string) => {
    await collabHubApi.resetCompanionIm(botId, bindingId);
    await loadBindings();
  };

  const handleDelete = async (bindingId: string) => {
    await collabHubApi.deleteCompanionIm(botId, bindingId);
    await loadBindings();
  };

  return (
    <div
      className="space-y-2.5 rounded-xl border p-3"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
    >
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          <Bot className="h-3.5 w-3.5" />
          <span>{t('bots.im.title')}</span>
        </div>
        <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('bots.im.subtitle')}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <UiSelect
          variant="field"
          value={platform}
          onChange={setPlatform}
          options={PLATFORM_VALUES.map((v) => ({ value: v, label: t(`bots.im.platform.${v}`) }))}
        />
        <UiInput
          value={botName}
          onChange={(e) => setBotName(e.target.value)}
          placeholder={t('bots.im.botHandlePlaceholder')}
        />
        <UiInput
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          placeholder={t('bots.im.ownerIdPlaceholder')}
        />
        <UiInput
          type="password"
          value={credential}
          onChange={(e) => setCredential(e.target.value)}
          placeholder={t('bots.im.secretPlaceholder')}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={ownerOnlyDm}
              onChange={(e) => setOwnerOnlyDm(e.target.checked)}
              className="h-3.5 w-3.5 accent-current"
            />
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" />
              {t('bots.im.ownerOnlyDm')}
            </span>
          </label>
          <div className="w-32">
            <UiSelect
              variant="field"
              value={groupPolicy}
              onChange={(v) => setGroupPolicy(v === 'always' ? 'always' : 'mentions_only')}
              options={[
                { value: 'mentions_only', label: t('bots.im.groupMentionsOnly') },
                { value: 'always', label: t('bots.im.groupAlways') },
              ]}
            />
          </div>
        </div>
        <button
          type="button"
          disabled={!botName.trim() || busy}
          onClick={() => void handleBind()}
          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-3 text-[11px] font-medium disabled:opacity-45"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <Plus className="h-3 w-3" />
          <span>{t('bots.im.bindBot')}</span>
        </button>
      </div>

      {bindings.length > 0 && (
        <div className="space-y-1.5">
          {bindings.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium">
                  <span className="uppercase text-[10px] opacity-75">{b.platform}</span>
                  <span>{b.botName}</span>
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[9px]"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {b.ownerOnlyDm ? t('bots.im.badgeOwnerOnly') : t('bots.im.badgeOpenDm')} ·{' '}
                    {b.groupReplyPolicy === 'always' ? 'Always' : '@Only'} · v{b.contextEpoch}
                  </span>
                </div>
                <div className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  Owner: {b.ownerId} · Secret: {b.credentialMasked}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleReset(b.id)}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 text-[10px]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                  title={t('bots.im.startOverTitle')}
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>{t('bots.im.startOver')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(b.id)}
                  className="mo-hover cursor-pointer p-1 text-red-500"
                  aria-label="Remove IM binding"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
