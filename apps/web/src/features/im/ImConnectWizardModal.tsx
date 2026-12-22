import { useEffect, useState } from 'react';
import { FolderGit2 } from 'lucide-react';
import {
  UiButton,
  UiInput,
  UiModal,
  UiSegmentedControl,
  UiSelect,
  type UiSelectOption,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  getCatalogEntry,
  PLATFORM_CATALOG,
  type GroupPolicy,
  type ImBindingView,
  type ImDefaultsConfig,
  type PlatformCatalogEntry,
  type WizardAuthMode,
} from './imCatalog';
import { getPlatformBrandMeta, ImPlatformLogo } from './ImPlatformLogo';
import { ImSetupGuideAccordion, parseSetupGuideSteps } from './ImSetupGuideAccordion';

export interface ImWizardSubmitPayload {
  targetId: string | null;
  platform: string;
  externalChannelId: string;
  botId: string;
  workingDir: string;
  groupPolicy: GroupPolicy;
  credentials?: string;
}

export function ImConnectWizardModal({
  open,
  onClose,
  initialPlatform,
  editingBinding,
  defaultsCfg,
  platformSelectOptions,
  botSelectOptions,
  saving,
  platformLabel,
  platformTransport,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  initialPlatform: string;
  editingBinding: ImBindingView | null;
  defaultsCfg: ImDefaultsConfig;
  platformSelectOptions: UiSelectOption[];
  botSelectOptions: UiSelectOption[];
  saving: boolean;
  platformLabel: (platform: string) => string;
  platformTransport: (entry: PlatformCatalogEntry) => string;
  onSubmit: (payload: ImWizardSubmitPayload) => Promise<void>;
}) {
  const { t } = useI18n();
  const [wizardPlatform, setWizardPlatform] = useState('feishu');
  const [wizardChannel, setWizardChannel] = useState('');
  const [wizardMode, setWizardMode] = useState<WizardAuthMode>('webhook');
  const [wizardWebhookUrl, setWizardWebhookUrl] = useState('');
  const [wizardSecret, setWizardSecret] = useState('');
  const [wizardAppId, setWizardAppId] = useState('');
  const [wizardAppSecret, setWizardAppSecret] = useState('');
  const [wizardCorpId, setWizardCorpId] = useState('');
  const [wizardAgentId, setWizardAgentId] = useState('');
  const [wizardToParty, setWizardToParty] = useState('');
  const [wizardBotToken, setWizardBotToken] = useState('');
  const [wizardAppToken, setWizardAppToken] = useState('');
  const [wizardApiBase, setWizardApiBase] = useState('');
  const [wizardGuildId, setWizardGuildId] = useState('');
  const [wizardAccountId, setWizardAccountId] = useState('');
  const [wizardBotId, setWizardBotId] = useState('');
  const [wizardWorkingDir, setWizardWorkingDir] = useState('');
  const [wizardGroupPolicy, setWizardGroupPolicy] = useState<GroupPolicy>('mention_only');

  useEffect(() => {
    if (!open) return;
    const entry = getCatalogEntry(editingBinding?.platform ?? initialPlatform);
    setWizardPlatform(entry.id);
    setWizardChannel(editingBinding?.externalChannelId ?? '');
    setWizardMode(entry.defaultMode);
    setWizardWebhookUrl('');
    setWizardSecret('');
    setWizardAppId('');
    setWizardAppSecret('');
    setWizardCorpId('');
    setWizardAgentId('');
    setWizardToParty('');
    setWizardBotToken('');
    setWizardAppToken('');
    setWizardApiBase('');
    setWizardGuildId('');
    setWizardAccountId('');
    setWizardBotId(editingBinding?.botId ?? defaultsCfg.defaultBotId ?? '');
    setWizardWorkingDir(editingBinding?.workingDir ?? defaultsCfg.defaultWorkingDir ?? '');
    const gp = (editingBinding?.groupPolicy ?? defaultsCfg.groupPolicy) as GroupPolicy;
    setWizardGroupPolicy(gp === 'always' || gp === 'dm_only' ? gp : 'mention_only');
  }, [open, initialPlatform, editingBinding, defaultsCfg]);

  const buildSerializedCredentials = (): string | undefined => {
    const hook = wizardWebhookUrl.trim();
    const secret = wizardSecret.trim();
    switch (wizardPlatform) {
      case 'feishu':
      case 'dingtalk': {
        if (wizardMode === 'webhook') {
          if (!hook) return undefined;
          return secret ? JSON.stringify({ webhookUrl: hook, secret }) : hook;
        }
        if (!wizardAppId.trim() || !wizardAppSecret.trim()) return undefined;
        return JSON.stringify({
          appId: wizardAppId.trim(),
          appSecret: wizardAppSecret.trim(),
        });
      }
      case 'wecom': {
        if (wizardMode === 'webhook') return hook || undefined;
        if (!wizardCorpId.trim() || !wizardAppSecret.trim()) return undefined;
        return JSON.stringify({
          corpId: wizardCorpId.trim(),
          corpSecret: wizardAppSecret.trim(),
          ...(wizardAgentId.trim() ? { agentId: wizardAgentId.trim() } : {}),
          ...(wizardToParty.trim() ? { toParty: wizardToParty.trim() } : {}),
        });
      }
      case 'wechat': {
        if (!hook) return undefined;
        if (!wizardBotToken.trim() && !wizardAccountId.trim()) return hook;
        return JSON.stringify({
          gatewayUrl: hook,
          ...(wizardBotToken.trim() ? { token: wizardBotToken.trim() } : {}),
          ...(wizardAccountId.trim() ? { accountId: wizardAccountId.trim() } : {}),
        });
      }
      case 'slack': {
        if (wizardMode === 'webhook') return hook || undefined;
        if (!wizardBotToken.trim()) return undefined;
        return wizardAppToken.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), appToken: wizardAppToken.trim() })
          : wizardBotToken.trim();
      }
      case 'telegram': {
        if (!wizardBotToken.trim()) return undefined;
        return wizardApiBase.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), apiBase: wizardApiBase.trim() })
          : wizardBotToken.trim();
      }
      case 'discord': {
        if (wizardMode === 'webhook') return hook || undefined;
        if (!wizardBotToken.trim()) return undefined;
        return wizardGuildId.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), guildId: wizardGuildId.trim() })
          : wizardBotToken.trim();
      }
      case 'imessage':
        return JSON.stringify({
          mode: wizardMode === 'imessage_sim' ? 'simulated' : 'live',
        });
      default:
        return hook || wizardBotToken.trim() || undefined;
    }
  };

  const selectedEntry = getCatalogEntry(wizardPlatform);
  const wizardTargetId = editingBinding?.id ?? null;
  const guideSteps = parseSetupGuideSteps(t(`im.guide.${selectedEntry.id}`));

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wizardChannel.trim() && !wizardTargetId) return;
    await onSubmit({
      targetId: wizardTargetId,
      platform: wizardPlatform,
      externalChannelId: wizardChannel.trim(),
      botId: wizardBotId.trim(),
      workingDir: wizardWorkingDir.trim(),
      groupPolicy: wizardGroupPolicy,
      credentials: buildSerializedCredentials(),
    });
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={
        wizardTargetId
          ? t('im.wizardTitleEdit', { platform: platformLabel(wizardPlatform) })
          : t('im.wizardTitleNew')
      }
      subtitle={`${platformTransport(selectedEntry)} · ${t('im.charsPerMsg', { count: selectedEntry.maxChars })}`}
      size="lg"
      footer={
        <>
          <UiButton type="button" variant="secondary" size="md" onClick={onClose}>
            {t('im.cancel')}
          </UiButton>
          <UiButton
            type="submit"
            form="im-connect-wizard-form"
            variant="primary"
            size="md"
            disabled={saving || (!wizardTargetId && !wizardChannel.trim())}
          >
            {saving
              ? t('im.saving')
              : wizardTargetId
                ? t('im.saveChanges')
                : t('im.bindAndActivate')}
          </UiButton>
        </>
      }
    >
      <form id="im-connect-wizard-form" onSubmit={(e) => void handleFormSubmit(e)} className="space-y-3.5">
        <div
          className="flex items-center gap-3 rounded-xl border px-3 py-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <ImPlatformLogo platform={selectedEntry.id} size="md" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {platformLabel(selectedEntry.id)}
            </div>
            <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {platformTransport(selectedEntry)}
            </div>
          </div>
          <span
            className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            {t('im.charsPerMsg', { count: selectedEntry.maxChars })}
          </span>
        </div>

        {!wizardTargetId && (
          <div className="space-y-1.5 text-xs">
            <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('im.platformLabel')}
            </span>
            <div
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
              role="radiogroup"
              aria-label={t('im.platformLabel')}
            >
              {PLATFORM_CATALOG.map((p) => {
                const active = p.id === selectedEntry.id;
                const brand = getPlatformBrandMeta(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`im-wizard-platform-${p.id}`}
                    onClick={() => {
                      setWizardPlatform(p.id);
                      setWizardMode(p.defaultMode);
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border px-2 py-1.5 text-left text-[11.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-surface)' : 'transparent',
                      borderColor: active ? brand.accent : 'var(--mo-border-default)',
                      color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <ImPlatformLogo platform={p.id} size="sm" />
                    <span className="truncate">{brand.shortLabel}</span>
                  </button>
                );
              })}
            </div>
            {platformSelectOptions.length < 0 && <span className="hidden" />}
          </div>
        )}

        <label className="block space-y-1 text-xs">
          <span style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('im.channelIdLabel')}
          </span>
          <UiInput
            value={wizardChannel}
            onChange={(e) => setWizardChannel(e.target.value)}
            placeholder={selectedEntry.channelPlaceholder}
            disabled={Boolean(wizardTargetId)}
            required={!wizardTargetId}
          />
        </label>

        {selectedEntry.modes.length > 1 && (
          <div className="space-y-1 text-xs">
            <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('im.authModeLabel')}
            </span>
            <UiSegmentedControl<WizardAuthMode>
              value={
                selectedEntry.modes.includes(wizardMode)
                  ? wizardMode
                  : selectedEntry.defaultMode
              }
              onChange={setWizardMode}
              options={selectedEntry.modes.map((m) => ({
                id: m,
                label: t(`im.cat.${selectedEntry.id}.mode.${m}`),
              }))}
            />
          </div>
        )}

        {(wizardPlatform === 'feishu' || wizardPlatform === 'dingtalk') &&
          wizardMode === 'webhook' && (
            <div className="space-y-2.5">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('im.webhookOptionalLabel')}
                </span>
                <UiInput
                  value={wizardWebhookUrl}
                  onChange={(e) => setWizardWebhookUrl(e.target.value)}
                  placeholder={
                    wizardPlatform === 'feishu'
                      ? 'https://open.feishu.cn/open-apis/bot/v2/hook/...'
                      : 'https://oapi.dingtalk.com/robot/send?access_token=...'
                  }
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('im.hmacSecretLabel')}
                </span>
                <UiInput
                  type="password"
                  value={wizardSecret}
                  onChange={(e) => setWizardSecret(e.target.value)}
                  placeholder="SEC... / signing secret"
                />
              </label>
            </div>
          )}

        {(wizardPlatform === 'feishu' || wizardPlatform === 'dingtalk') &&
          (wizardMode === 'openapi' || wizardMode === 'corp') && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>App ID</span>
                <UiInput
                  value={wizardAppId}
                  onChange={(e) => setWizardAppId(e.target.value)}
                  placeholder="cli_xxx / ding_xxx"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>App Secret</span>
                <UiInput
                  type="password"
                  value={wizardAppSecret}
                  onChange={(e) => setWizardAppSecret(e.target.value)}
                  placeholder="app secret"
                />
              </label>
            </div>
          )}

        {wizardPlatform === 'wecom' && wizardMode === 'webhook' && (
          <label className="block space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('im.wecomWebhookLabel')}
            </span>
            <UiInput
              value={wizardWebhookUrl}
              onChange={(e) => setWizardWebhookUrl(e.target.value)}
              placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
            />
          </label>
        )}

        {wizardPlatform === 'wecom' && wizardMode === 'corp' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Corp ID</span>
              <UiInput value={wizardCorpId} onChange={(e) => setWizardCorpId(e.target.value)} placeholder="ww..." />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Corp Secret</span>
              <UiInput type="password" value={wizardAppSecret} onChange={(e) => setWizardAppSecret(e.target.value)} placeholder="corp secret" />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Agent ID</span>
              <UiInput value={wizardAgentId} onChange={(e) => setWizardAgentId(e.target.value)} placeholder="1000002" />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.deptIdLabel')}
              </span>
              <UiInput value={wizardToParty} onChange={(e) => setWizardToParty(e.target.value)} placeholder="1" />
            </label>
          </div>
        )}

        {wizardPlatform === 'wechat' && (
          <div className="space-y-2.5">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.ilinkGatewayLabel')}
              </span>
              <UiInput value={wizardWebhookUrl} onChange={(e) => setWizardWebhookUrl(e.target.value)} placeholder="http://127.0.0.1:8099/ilink/send" />
            </label>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Bearer Token</span>
                <UiInput type="password" value={wizardBotToken} onChange={(e) => setWizardBotToken(e.target.value)} placeholder="optional gateway token" />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Account ID</span>
                <UiInput value={wizardAccountId} onChange={(e) => setWizardAccountId(e.target.value)} placeholder="wx_account_1" />
              </label>
            </div>
          </div>
        )}

        {(wizardPlatform === 'slack' || wizardPlatform === 'discord') && wizardMode === 'webhook' && (
          <label className="block space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>Webhook URL</span>
            <UiInput
              value={wizardWebhookUrl}
              onChange={(e) => setWizardWebhookUrl(e.target.value)}
              placeholder={wizardPlatform === 'slack' ? 'https://hooks.slack.com/services/...' : 'https://discord.com/api/webhooks/...'}
            />
          </label>
        )}

        {wizardPlatform === 'slack' && wizardMode === 'bot' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token (xoxb-)</span>
              <UiInput type="password" value={wizardBotToken} onChange={(e) => setWizardBotToken(e.target.value)} placeholder="xoxb-..." />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>App Token (optional)</span>
              <UiInput type="password" value={wizardAppToken} onChange={(e) => setWizardAppToken(e.target.value)} placeholder="xapp-..." />
            </label>
          </div>
        )}

        {wizardPlatform === 'telegram' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token</span>
              <UiInput type="password" value={wizardBotToken} onChange={(e) => setWizardBotToken(e.target.value)} placeholder="123456:ABC-DEF..." />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.customApiBaseLabel')}
              </span>
              <UiInput value={wizardApiBase} onChange={(e) => setWizardApiBase(e.target.value)} placeholder="https://api.telegram.org" />
            </label>
          </div>
        )}

        {wizardPlatform === 'discord' && wizardMode === 'bot' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token</span>
              <UiInput type="password" value={wizardBotToken} onChange={(e) => setWizardBotToken(e.target.value)} placeholder="discord bot token" />
            </label>
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>Guild ID (optional)</span>
              <UiInput value={wizardGuildId} onChange={(e) => setWizardGuildId(e.target.value)} placeholder="guild id" />
            </label>
          </div>
        )}

        {wizardPlatform === 'imessage' && (
          <div
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {wizardMode === 'imessage_live'
              ? t('im.imessageLiveHint')
              : t('im.imessageSimHint')}
          </div>
        )}

        <ImSetupGuideAccordion
          key={selectedEntry.id}
          title={t('im.setupGuideTitle')}
          steps={guideSteps}
        />

        <div
          className="grid gap-2.5 rounded-xl border p-3 sm:grid-cols-2"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <label className="block space-y-1 text-xs">
            <span className="flex items-center gap-1" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('im.routeToCompanion')}
            </span>
            <UiSelect
              variant="field"
              value={wizardBotId}
              onChange={setWizardBotId}
              options={botSelectOptions}
              ariaLabel={t('im.routeToCompanion')}
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="flex items-center gap-1" style={{ color: 'var(--mo-fg-secondary)' }}>
              <FolderGit2 className="h-3 w-3" />
              {t('im.workingDirLabel')}
            </span>
            <UiInput
              value={wizardWorkingDir}
              onChange={(e) => setWizardWorkingDir(e.target.value)}
              placeholder="/path/to/workspace"
            />
          </label>
          <div className="space-y-1 text-xs sm:col-span-2">
            <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('im.groupPolicyLabel')}
            </span>
            <UiSegmentedControl<GroupPolicy>
              value={wizardGroupPolicy}
              onChange={setWizardGroupPolicy}
              options={[
                { id: 'mention_only', label: t('im.policyMentionOnly') },
                { id: 'always', label: t('im.policyAllMessages') },
                { id: 'dm_only', label: t('im.policyDirectOnly') },
              ]}
            />
          </div>
        </div>
      </form>
    </UiModal>
  );
}
