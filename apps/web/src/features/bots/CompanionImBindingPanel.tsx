import { useCallback, useEffect, useState } from 'react';
import { Bot, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { UiInput, UiSelect } from '../../components/ui';
import { collabHubApi, type CompanionImBinding } from '../../lib/collabHubApi';

const PLATFORMS = [
  { value: 'feishu', label: '飞书 / Lark' },
  { value: 'wecom', label: '企业微信 WeCom' },
  { value: 'dingtalk', label: '钉钉 DingTalk' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'discord', label: 'Discord' },
  { value: 'wechat', label: '个人微信 WeChat' },
];

export function CompanionImBindingPanel({
  isZh,
  botId,
}: {
  isZh: boolean;
  botId?: string;
}) {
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
        {isZh
          ? '创建伙伴保存后，可为其绑定专属飞书 / 企微 / 钉钉 / Telegram 机器人并隔离 Owner 私聊。'
          : 'Save the companion first to bind dedicated Feishu / WeCom / DingTalk / Telegram bots.'}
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
          <span>{isZh ? '伙伴专属 IM 机器人与 Owner 鉴权' : 'Dedicated Companion IM Bot & Owner Guard'}</span>
        </div>
        <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {isZh
            ? '支持绑定专属渠道、私聊仅 Owner 可呼出、群聊仅 @ 回复或全量旁听，以及单通道 Start Over 清空上下文。'
            : 'Per-companion IM bots with Owner-only DM enforcement, group reply modes, and context Start Over.'}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <UiSelect
          variant="field"
          value={platform}
          onChange={setPlatform}
          options={PLATFORMS}
        />
        <UiInput
          value={botName}
          onChange={(e) => setBotName(e.target.value)}
          placeholder={isZh ? '机器人显示名称 (如 @arch-buddy)' : 'Bot handle / display name'}
        />
        <UiInput
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          placeholder={isZh ? '绑定 Owner ID (如 ou_xxx)' : 'Bound Owner ID'}
        />
        <UiInput
          type="password"
          value={credential}
          onChange={(e) => setCredential(e.target.value)}
          placeholder={isZh ? 'App Secret / Bot Token (脱敏保存)' : 'Bot Token / Secret (masked)'}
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
              {isZh ? '私聊仅限 Owner' : 'Owner-Only DM'}
            </span>
          </label>
          <div className="w-32">
            <UiSelect
              variant="field"
              value={groupPolicy}
              onChange={(v) => setGroupPolicy(v === 'always' ? 'always' : 'mentions_only')}
              options={[
                { value: 'mentions_only', label: isZh ? '群内仅 @ 回复' : 'Group @ only' },
                { value: 'always', label: isZh ? '群内旁听可答' : 'Always listen' },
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
          <span>{isZh ? '绑定渠道' : 'Bind Bot'}</span>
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
                    {b.ownerOnlyDm ? (isZh ? '仅Owner' : 'Owner-only') : isZh ? '开放私聊' : 'Open DM'} ·{' '}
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
                  title={isZh ? '清空通道上下文（保留历史）' : 'Start over context'}
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>{isZh ? 'Start over' : 'Start over'}</span>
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
