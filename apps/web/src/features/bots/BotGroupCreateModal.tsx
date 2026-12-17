import { CompanionAvatar } from './CompanionAvatar';
import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiTextarea } from '../../components/ui';
import {
  normalizeBotProfile,
  type BotGroup,
  type RawBotProfile,
} from './companionTypes';

export function BotGroupCreateModal({
  open,
  bots,
  onClose,
  onCreated,
}: {
  open: boolean;
  bots: RawBotProfile[];
  isZh?: boolean;
  onClose: () => void;
  onCreated: (group: BotGroup) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    const activeIds = bots
      .filter((b) => normalizeBotProfile(b).avatar.status === 'active')
      .slice(0, 2)
      .map((b) => b.id);
    setSelectedBotIds(activeIds);
  }, [open, bots]);

  const toggleBot = (botId: string) => {
    setSelectedBotIds((prev) =>
      prev.includes(botId) ? prev.filter((id) => id !== botId) : [...prev, botId],
    );
  };

  const handleSubmit = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      const grp = await apiRequest<BotGroup>('/api/v1/bot-groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
        }),
      });
      await Promise.all(
        selectedBotIds.map((botId) =>
          apiRequest(`/api/v1/bot-groups/${encodeURIComponent(grp.id)}/members`, {
            method: 'POST',
            body: JSON.stringify({ botId, role: 'member' }),
          }).catch(() => null),
        ),
      );
      await onCreated(grp);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('bots.groupCreate.title')}
      subtitle={t('bots.groupCreate.subtitle')}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('bots.cancel')}
          </button>
          <button
            type="button"
            disabled={!name.trim() || submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('bots.groupCreate.createBtn')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('bots.groupCreate.nameLabel')}
          </span>
          <UiInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('bots.groupCreate.namePlaceholder')}
          />
        </label>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('bots.groupCreate.missionLabel')}
          </span>
          <UiTextarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('bots.groupCreate.missionPlaceholder')}
          />
        </label>

        <div className="space-y-1.5">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('bots.groupCreate.membersLabel')}
          </span>
          {bots.length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('bots.groupCreate.noCompanions')}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {bots.map((raw) => {
                const norm = normalizeBotProfile(raw);
                const picked = selectedBotIds.includes(norm.id);
                return (
                  <button
                    key={norm.id}
                    type="button"
                    onClick={() => toggleBot(norm.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                    style={{
                      backgroundColor: picked ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      color: picked ? 'var(--mo-send-fg)' : 'var(--mo-fg-primary)',
                      borderColor: picked ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                    }}
                  >
                    <span
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px]"
                    >
                      <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
                    </span>
                    <span>{norm.name}</span>
                    {picked && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </UiModal>
  );
}
