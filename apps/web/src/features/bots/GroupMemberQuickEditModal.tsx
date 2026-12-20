import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import {
  UiButton,
  UiInput,
  UiModal,
  UiSegmentedControl,
  UiSelect,
} from '../../components/ui';
import {
  buildBotUpsertPayload,
  type BotPermissionPolicy,
  type NormalizedBotProfile,
} from './companionTypes';

const BASE_HARNESSES = [
  'claude-code',
  'codex',
  'kimi-code',
  'deepseek-harness',
  'opencode',
  'gemini-cli',
  'qoder',
  'qwen-code',
  'cursor-agent',
  'codebuddy',
  'workbuddy',
  'taiyi',
  'iflow',
  'trae',
  'pi',
  'agentscope',
];

export function GroupMemberQuickEditModal({
  bot,
  cliHarnesses,
  onClose,
  onSaved,
}: {
  bot: NormalizedBotProfile | null;
  cliHarnesses: LocalCliHarnessInfo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [harness, setHarness] = useState('codex');
  const [model, setModel] = useState('');
  const [permissionPolicy, setPermissionPolicy] = useState<BotPermissionPolicy>('default');
  const [workspace, setWorkspace] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!bot) return;
    setHarness(bot.defaultHarness || 'codex');
    setModel(bot.defaultModel ?? '');
    setPermissionPolicy(bot.capabilities.permissionPolicy ?? 'default');
    setWorkspace(bot.avatar.linkedWorkspace ?? '');
    setError(null);
  }, [bot]);

  const harnessOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ value: string; label: string }> = [];
    const add = (value: string, label?: string) => {
      if (!value || seen.has(value)) return;
      seen.add(value);
      out.push({ value, label: label || value });
    };
    for (const h of cliHarnesses) {
      add(h.kind, `${h.displayName || h.kind}${h.available ? '' : ' (offline)'}`);
    }
    for (const k of BASE_HARNESSES) {
      add(k);
    }
    if (bot?.defaultHarness) add(bot.defaultHarness);
    return out;
  }, [cliHarnesses, bot]);

  const handleSave = async () => {
    if (!bot || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = buildBotUpsertPayload({
        name: bot.name,
        rolePrompt: bot.rolePrompt,
        systemInstructions: bot.systemInstructions,
        defaultHarness: harness,
        defaultModel: model.trim() || null,
        emoji: bot.avatar.emoji,
        color: bot.avatar.color,
        status: bot.avatar.status === 'paused' ? 'paused' : 'active',
        canonicalSessionId: bot.avatar.canonicalSessionId,
        linkedWorkspace: workspace.trim() || null,
        starterPrompts: bot.avatar.starterPrompts,
        pinned: bot.avatar.pinned,
        hidden: bot.avatar.hidden,
        skills: bot.skills,
        permissionPolicy,
        memoryEnabled: bot.capabilities.memoryEnabled,
        fallbackModels: bot.capabilities.fallbackModels,
        allowedTools: bot.capabilities.allowedTools,
        allowedMcpServers: bot.capabilities.allowedMcpServers,
        inputHandoffEnabled: bot.capabilities.inputHandoffEnabled,
      });
      await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <UiModal
      open={Boolean(bot)}
      onClose={onClose}
      title={bot ? t('companionUx3.groupEdit.title', { name: bot.name }) : ''}
      subtitle={t('companionUx3.groupEdit.subtitle')}
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <UiButton variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </UiButton>
          <UiButton
            data-testid="group-member-save-btn"
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? t('companionUx3.groupEdit.saving') : t('companionUx3.groupEdit.save')}</span>
          </UiButton>
        </div>
      }
    >
      <div data-testid="group-member-quick-edit-modal" className="space-y-3.5 text-xs">
        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="block text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('companionUx3.groupEdit.harness')}
          </label>
          <UiSelect
            variant="field"
            ariaLabel={t('companionUx3.groupEdit.harness')}
            value={harness}
            onChange={setHarness}
            options={harnessOptions}
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('companionUx3.groupEdit.model')}
          </label>
          <UiInput
            data-testid="group-member-model-input"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={t('companionUx3.groupEdit.modelPlaceholder')}
            className="font-mono text-xs"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('companionUx3.groupEdit.permission')}
          </label>
          <div data-testid="group-member-permission-control">
            <UiSegmentedControl
              value={permissionPolicy}
              onChange={(v) => setPermissionPolicy(v as BotPermissionPolicy)}
              options={[
                { id: 'default', label: 'default' },
                { id: 'plan', label: 'plan' },
                { id: 'acceptEdits', label: 'acceptEdits' },
              ]}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('companionUx3.groupEdit.workspace')}
          </label>
          <UiInput
            data-testid="group-member-workspace-input"
            value={workspace}
            onChange={(e) => setWorkspace(e.target.value)}
            placeholder={t('companionUx3.groupEdit.workspacePlaceholder')}
            className="font-mono text-xs"
          />
        </div>
      </div>
    </UiModal>
  );
}
