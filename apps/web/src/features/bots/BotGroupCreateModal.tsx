import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { UiInput, UiModal, UiTextarea } from '../../components/ui';
import {
  normalizeBotProfile,
  resolveCompanionColorPreset,
  type BotGroup,
  type RawBotProfile,
} from './companionTypes';

export function BotGroupCreateModal({
  open,
  bots,
  isZh,
  onClose,
  onCreated,
}: {
  open: boolean;
  bots: RawBotProfile[];
  isZh: boolean;
  onClose: () => void;
  onCreated: (group: BotGroup) => Promise<void> | void;
}) {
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
      title={isZh ? '新建智能体协作群' : 'Create Companion Group'}
      subtitle={
        isZh
          ? '将多位不同专长的伙伴拉入同一协作频道，使用 @ 协同发言与推进多步骤计划'
          : 'Bring specialized companions into one shared channel with @mentions and shared plans'
      }
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!name.trim() || submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? '创建协作群' : 'Create Group'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh ? '群名称' : 'Group Name'}
          </span>
          <UiInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isZh ? '例如：架构与发布评审群' : 'Architecture & Release Guild'}
          />
        </label>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh ? '群协作目标（可选）' : 'Group Mission (optional)'}
          </span>
          <UiTextarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isZh ? '说明该协作群负责的模块或阶段任务...' : 'Describe what this team collaborates on...'}
          />
        </label>

        <div className="space-y-1.5">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh ? '选择初始伙伴成员' : 'Initial Companion Members'}
          </span>
          {bots.length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '请先在伙伴花名册创建至少 1 位伙伴。' : 'Create a companion first to add members.'}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {bots.map((raw) => {
                const norm = normalizeBotProfile(raw);
                const preset = resolveCompanionColorPreset(norm.avatar.color);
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
                      style={{ backgroundColor: preset.bg, color: preset.fg }}
                    >
                      {norm.avatar.emoji || norm.name.slice(0, 1).toUpperCase()}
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
