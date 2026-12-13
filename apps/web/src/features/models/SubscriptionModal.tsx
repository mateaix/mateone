import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { UiButton, UiInput, UiModal, UiSelect } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { SubscriptionView } from './types';

const PROVIDER_TYPE_OPTIONS = [
  { value: 'openai', label: 'OpenAI / Codex' },
  { value: 'anthropic', label: 'Anthropic / Claude' },
  { value: 'google', label: 'Google Gemini' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'magpie', label: 'Magpie Router' },
  { value: 'openrouter', label: 'OpenRouter' },
];

const PLAN_TIER_OPTIONS = [
  { value: 'Pro', label: 'Pro' },
  { value: 'Plus', label: 'Plus' },
  { value: 'Max', label: 'Max' },
  { value: 'Team', label: 'Team' },
  { value: 'Enterprise', label: 'Enterprise' },
  { value: 'Lite', label: 'Lite' },
];

export function SubscriptionModal({
  open,
  onClose,
  defaultProviderType,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  defaultProviderType: string;
  editing: SubscriptionView | null;
  onSaved: () => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [providerType, setProviderType] = useState(defaultProviderType || 'openai');
  const [label, setLabel] = useState('');
  const [credentials, setCredentials] = useState('');
  const [planTier, setPlanTier] = useState('Pro');
  const [quotaPct, setQuotaPct] = useState('100');
  const [priority, setPriority] = useState('1');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setProviderType(editing.providerType);
      setLabel(editing.label);
      setCredentials('');
      setPlanTier(editing.planTier || 'Pro');
      setQuotaPct(String(editing.quotaRemainingPct ?? 100));
      setPriority(String(editing.priority ?? 1));
    } else {
      const normalized = PROVIDER_TYPE_OPTIONS.some((o) => o.value === defaultProviderType)
        ? defaultProviderType
        : 'openai';
      setProviderType(normalized);
      setLabel('');
      setCredentials('');
      setPlanTier('Pro');
      setQuotaPct('100');
      setPriority('1');
    }
  }, [open, editing, defaultProviderType]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!label.trim()) {
      setError(t('models.accountLabelRequired'));
      return;
    }
    if (!editing && !credentials.trim()) {
      setError(t('models.credentialRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const parsedQuota = Math.max(0, Math.min(100, Number(quotaPct) || 100));
      const parsedPriority = Math.max(1, Math.min(10, Number(priority) || 1));
      if (editing) {
        await apiRequest(`/api/v1/models/subscriptions/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            providerType,
            label: label.trim(),
            credentials: credentials.trim() || undefined,
            planTier,
            quotaRemainingPct: parsedQuota,
            cooldownUntil: editing.cooldownUntil,
            priority: parsedPriority,
            enabled: editing.enabled,
          }),
        });
      } else {
        await apiRequest('/api/v1/models/subscriptions', {
          method: 'POST',
          body: JSON.stringify({
            providerType,
            label: label.trim(),
            credentials: credentials.trim(),
            planTier,
            quotaRemainingPct: parsedQuota,
            cooldownUntil: 0,
            priority: parsedPriority,
            enabled: true,
          }),
        });
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save subscription');
    } finally {
      setSaving(false);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="md"
      title={editing ? t('models.editAccountTitle') : t('models.addAccountTitle')}
      subtitle={t('models.subscriptionModalSubtitle')}
      footer={
        <>
          <UiButton variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </UiButton>
          <UiButton variant="primary" size="sm" disabled={saving} onClick={() => void handleSubmit()}>
            {saving ? t('common.saving') : t('common.save')}
          </UiButton>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('models.providerTypeLabel')}
            </span>
            <UiSelect
              variant="field"
              ariaLabel={t('models.providerTypeLabel')}
              value={providerType}
              onChange={setProviderType}
              options={PROVIDER_TYPE_OPTIONS}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('models.planTierLabel')}
            </span>
            <UiSelect
              variant="field"
              ariaLabel={t('models.planTierLabel')}
              value={planTier}
              onChange={setPlanTier}
              options={PLAN_TIER_OPTIONS}
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('models.accountLabelPlaceholder')}
          </span>
          <UiInput
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="openaimate@gmail.com"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            Token / Credential {editing ? `(${t('models.keepExistingKeyHint')})` : ''}
          </span>
          <UiInput
            type="password"
            value={credentials}
            onChange={(e) => setCredentials(e.target.value)}
            placeholder={editing ? editing.credentialsMasked || '••••••••' : 'OAuth token / session key'}
            className="font-mono"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('models.quotaPctLabel')}
            </span>
            <UiInput
              type="number"
              min={0}
              max={100}
              value={quotaPct}
              onChange={(e) => setQuotaPct(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('models.priorityLabel')}
            </span>
            <UiInput
              type="number"
              min={1}
              max={10}
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            />
          </label>
        </div>

        {error && <div className="text-xs text-red-500">{error}</div>}
      </form>
    </UiModal>
  );
}
