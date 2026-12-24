import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FolderGit2,
  GitFork,
  Play,
  Settings2,
  Shield,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput, UiSelect } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import type { BotGroupGovernance } from '../../lib/collabHubApi';

interface AutomationOptionItem {
  id: string;
  title?: string;
  name?: string;
}

export function defaultGroupGovernance(groupId: string): BotGroupGovernance {
  return {
    groupId,
    unmentionedPolicy: 'anyone',
    maxPassesPerRound: 3,
    maxMessagesPerRound: 10,
    currentRoundPasses: 0,
    currentRoundMessages: 0,
    pausedForContinue: false,
    projectDir: '',
    autoWorktreePerStep: false,
    stepHandoffs: true,
    inviteCode: `inv_${groupId.slice(-6)}`,
    externalMemberAccess: 'group_chat_only',
    scheduledDeliveryAutomationId: '',
    updatedAtMs: Date.now(),
  };
}

export function BotGroupGovernanceBar({
  groupId,
  governance,
  onUpdate,
  onContinueRound,
}: {
  groupId: string;
  governance: BotGroupGovernance;
  isZh?: boolean;
  onUpdate: (next: BotGroupGovernance) => Promise<void>;
  onContinueRound: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [projectDraft, setProjectDraft] = useState(governance.projectDir ?? '');
  const [automations, setAutomations] = useState<AutomationOptionItem[]>([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setProjectDraft(governance.projectDir ?? '');
  }, [governance.projectDir, groupId]);

  useEffect(() => {
    let active = true;
    void apiRequest<AutomationOptionItem[]>('/api/v1/automations')
      .then((list) => {
        if (active && Array.isArray(list)) setAutomations(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const commit = async (patch: Partial<BotGroupGovernance>) => {
    setSaving(true);
    try {
      await onUpdate({ ...governance, ...patch });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = async () => {
    const code = governance.inviteCode || `inv_${groupId.slice(-6)}`;
    const link = `${window.location.origin}/bots?tab=groups&group=${encodeURIComponent(groupId)}&invite=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // ignore clipboard errors in headless tests
    }
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  };

  return (
    <div
      data-testid="bot-group-governance-bar"
      className="shrink-0 border-b px-4 py-2 text-[11px]"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-canvas)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Unmentioned Reply Policy */}
          <button
            type="button"
            disabled={saving}
            data-testid="group-policy-toggle"
            onClick={() =>
              void commit({
                unmentionedPolicy:
                  governance.unmentionedPolicy === 'mentions_only' ? 'anyone' : 'mentions_only',
              })
            }
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-primary)',
            }}
            title={t('bots.gov.unmentionedTitle')}
          >
            <Shield className="h-3 w-3" />
            <span>
              {governance.unmentionedPolicy === 'mentions_only'
                ? t('bots.gov.mentionsOnly')
                : t('bots.gov.anyoneReplies')}
            </span>
          </button>

          {/* Round Circuit Breaker Status */}
          <span
            data-testid="group-round-counter"
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 font-mono text-[10px]"
            style={{
              borderColor: governance.pausedForContinue
                ? 'rgba(245, 158, 11, 0.55)'
                : 'var(--mo-border-default)',
              color: governance.pausedForContinue ? 'rgb(217, 119, 6)' : 'var(--mo-fg-muted)',
              backgroundColor: governance.pausedForContinue
                ? 'rgba(245, 158, 11, 0.1)'
                : 'transparent',
            }}
            title={t('bots.gov.breakerTitle')}
          >
            {governance.currentRoundPasses}/{governance.maxPassesPerRound} {t('bots.gov.passesUnit')} ·{' '}
            {governance.currentRoundMessages}/{governance.maxMessagesPerRound} {t('bots.gov.msgsUnit')}
          </span>

          {governance.pausedForContinue && (
            <button
              type="button"
              data-testid="group-continue-round"
              onClick={() => void onContinueRound()}
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 font-medium"
              style={{
                backgroundColor: 'var(--mo-accent-primary)',
                color: 'var(--mo-accent-fg, #fff)',
              }}
            >
              <Play className="h-2.5 w-2.5" />
              <span>{t('bots.gov.continueDiscussion')}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          data-testid="group-governance-expand"
          onClick={() => setExpanded((v) => !v)}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: expanded ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
          }}
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>{t('bots.gov.governance')}</span>
        </button>
      </div>

      {expanded && (
        <div
          className="mt-2.5 grid grid-cols-1 gap-3 border-t pt-2.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {/* Project Dir + Worktree + Step Handoffs */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1 font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              <FolderGit2 className="h-3 w-3" />
              <span>{t('bots.gov.projectFolder')}</span>
            </label>
            <div className="flex items-center gap-1.5">
              <UiInput
                value={projectDraft}
                onChange={(e) => setProjectDraft(e.target.value)}
                onBlur={() => {
                  if ((governance.projectDir ?? '') !== projectDraft.trim()) {
                    void commit({ projectDir: projectDraft.trim() });
                  }
                }}
                placeholder="/Users/.../repo"
                className="h-7 flex-1 text-[11px]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="group-auto-worktree-toggle"
                onClick={() => void commit({ autoWorktreePerStep: !governance.autoWorktreePerStep })}
                className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: governance.autoWorktreePerStep
                    ? 'var(--mo-accent-soft, var(--mo-pill-bg))'
                    : 'transparent',
                }}
              >
                <GitFork className="h-3 w-3 shrink-0" />
                <span>
                  {t('bots.gov.autoWorktree')}:{' '}
                  {governance.autoWorktreePerStep ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                data-testid="group-step-handoffs-toggle"
                onClick={() => void commit({ stepHandoffs: !governance.stepHandoffs })}
                className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: governance.stepHandoffs
                    ? 'var(--mo-accent-soft, var(--mo-pill-bg))'
                    : 'transparent',
                }}
              >
                <Workflow className="h-3 w-3 shrink-0" />
                <span>
                  {t('bots.gov.stepHandoffs')}:{' '}
                  {governance.stepHandoffs ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>

          {/* Invite Link + External Member Access + Scheduled Delivery */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="flex items-center gap-1 whitespace-nowrap font-medium"
                style={{ color: 'var(--mo-fg-secondary)' }}
              >
                <Settings2 className="h-3 w-3 shrink-0" />
                <span>{t('bots.gov.externalAccess')}</span>
              </span>
              <button
                type="button"
                data-testid="group-copy-invite"
                onClick={() => void handleCopyInvite()}
                className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2 font-mono text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {copiedInvite ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copiedInvite ? t('bots.gov.copied') : governance.inviteCode}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <div className="min-w-0">
                <UiSelect
                  variant="field"
                  ariaLabel={t('bots.gov.accessAria')}
                  value={governance.externalMemberAccess}
                  onChange={(val) => void commit({ externalMemberAccess: val })}
                  options={[
                    { value: 'owner_only', label: t('bots.gov.accessOwnerOnly') },
                    { value: 'group_chat_only', label: t('bots.gov.accessGroupChatOnly') },
                    {
                      value: 'owner_authorized_tools',
                      label: t('bots.gov.accessAuthorizedTools'),
                    },
                  ]}
                />
              </div>

              <div className="min-w-0">
                <UiSelect
                  variant="field"
                  ariaLabel={t('bots.gov.scheduleAria')}
                  value={governance.scheduledDeliveryAutomationId ?? ''}
                  onChange={(val) => void commit({ scheduledDeliveryAutomationId: val })}
                  options={[
                    { value: '', label: t('bots.gov.scheduleNone') },
                    ...automations.map((a) => ({
                      value: a.id,
                      label: a.title || a.name || a.id,
                    })),
                  ]}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
