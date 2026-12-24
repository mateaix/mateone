import { CompanionAvatar } from './CompanionAvatar';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiTextarea } from '../../components/ui';
import { availableBotName, isDuplicateBotName } from './botCreationDraft';
import {
  normalizeBotProfile,
  type BotGroup,
  type RawBotProfile,
} from './companionTypes';

interface GroupPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  nameZh: string;
  nameEn: string;
  missionZh: string;
  missionEn: string;
  keywords: RegExp;
  maxMembers: number;
}

const GROUP_PRESETS: GroupPreset[] = [
  {
    id: 'eng-review',
    labelZh: '研发评审群',
    labelEn: 'Engineering Review',
    nameZh: '研发评审群',
    nameEn: 'Engineering Review',
    missionZh: '围绕架构边界、代码质量与回归风险进行多视角评审。',
    missionEn: 'Multi-perspective review across architecture boundaries, code quality, and regression risks.',
    keywords: /架构|全栈|研发|测试|qa|sre|engineer|architect|review/i,
    maxMembers: 3,
  },
  {
    id: 'product-design',
    labelZh: '产品设计群',
    labelEn: 'Product & Design',
    nameZh: '产品设计群',
    nameEn: 'Product & Design',
    missionZh: '打磨 PRD、交互流程、边界状态与可交付原型方案。',
    missionEn: 'Refine PRDs, interaction flows, edge states, and deliverable prototypes.',
    keywords: /产品|设计|原型|prd|ui|ux|product|design/i,
    maxMembers: 3,
  },
  {
    id: 'all-hands',
    labelZh: '全员协作群',
    labelEn: 'All-Hands Squad',
    nameZh: '全员协作群',
    nameEn: 'All-Hands Squad',
    missionZh: '跨角色协同推进复杂任务并汇聚最终可执行结论。',
    missionEn: 'Cross-functional collaboration to converge complex tasks into actionable plans.',
    keywords: /.*/,
    maxMembers: 6,
  },
];

export function BotGroupCreateModal({
  open,
  bots,
  existingGroupNames = [],
  onClose,
  onCreated,
}: {
  open: boolean;
  bots: RawBotProfile[];
  existingGroupNames?: string[];
  isZh?: boolean;
  onClose: () => void;
  onCreated: (group: BotGroup) => Promise<void> | void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setError(null);
    const activeIds = bots
      .filter((b) => normalizeBotProfile(b).avatar.status === 'active')
      .slice(0, 2)
      .map((b) => b.id);
    setSelectedBotIds(activeIds);
  }, [open, bots]);

  const isDuplicate = useMemo(
    () => isDuplicateBotName(name, existingGroupNames),
    [name, existingGroupNames],
  );
  const suggestedName = useMemo(
    () => (name.trim() ? availableBotName(name, existingGroupNames) : ''),
    [name, existingGroupNames],
  );

  const applyPreset = (preset: GroupPreset) => {
    const baseName = isZh ? preset.nameZh : preset.nameEn;
    setName(availableBotName(baseName, existingGroupNames));
    setDescription(isZh ? preset.missionZh : preset.missionEn);
    const activeBots = bots.filter((b) => normalizeBotProfile(b).avatar.status === 'active');
    const matched = activeBots.filter((b) => {
      const norm = normalizeBotProfile(b);
      return preset.keywords.test(`${norm.name} ${norm.rolePrompt ?? ''}`);
    });
    const chosen = (matched.length > 0 ? matched : activeBots).slice(0, preset.maxMembers);
    setSelectedBotIds(chosen.map((b) => b.id));
    setError(null);
  };

  const toggleBot = (botId: string) => {
    setSelectedBotIds((prev) =>
      prev.includes(botId) ? prev.filter((id) => id !== botId) : [...prev, botId],
    );
  };

  const handleSubmit = async () => {
    if (!name.trim() || isDuplicate || submitting) return;
    setSubmitting(true);
    setError(null);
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
      window.dispatchEvent(new Event('mateone:bots-updated'));
      await onCreated(grp);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={t('bots.groupCreate.title')}
      subtitle={t('bots.groupCreate.subtitle')}
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('bots.cancel')}
          </button>
          <button
            type="button"
            data-testid="group-create-submit-btn"
            disabled={!name.trim() || isDuplicate || submitting}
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
      <div data-testid="bot-group-create-modal" className="space-y-3.5 text-xs">
        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('bots.groupCreate.presetsLabel')}
          </span>
          <div data-testid="group-create-presets" className="flex flex-wrap gap-1.5">
            {GROUP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`group-create-preset-${preset.id}`}
                onClick={() => applyPreset(preset)}
                className="mo-hover inline-flex cursor-pointer items-center rounded-full border px-2.5 py-1 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {isZh ? preset.labelZh : preset.labelEn}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('bots.groupCreate.nameLabel')}
          </span>
          <UiInput
            data-testid="group-create-name-input"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('bots.groupCreate.namePlaceholder')}
          />
          {isDuplicate && (
            <div
              data-testid="group-create-dup-warning"
              className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-amber-600 dark:text-amber-400"
            >
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{t('bots.groupCreate.dupNameWarning')}</span>
              </span>
              {suggestedName && (
                <button
                  type="button"
                  data-testid="group-create-use-suggested"
                  onClick={() => setName(suggestedName)}
                  className="cursor-pointer rounded-full border border-amber-500/40 px-2 py-0.5 text-[10.5px] font-medium hover:bg-amber-500/10"
                >
                  {t('companionCreate.useSuggestedName', { name: suggestedName })}
                </button>
              )}
            </div>
          )}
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
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px]">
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
