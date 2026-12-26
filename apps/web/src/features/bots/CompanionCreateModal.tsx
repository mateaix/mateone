import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileUp,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { probeLocalServices, type LocalCliHarnessInfo } from '../../lib/localRuntime';
import { ENTERPRISE_ROLE_PACKS, type EnterpriseRolePack } from '../../lib/enterpriseP2';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiSelect, UiTextarea } from '../../components/ui';
import {
  buildReadyHarnessOptions,
  isCliHarnessReady,
  pickDefaultReadyHarness,
} from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { AvatarPicker, CompanionAvatar } from './CompanionAvatar';
import {
  availableBotName,
  generateCompanionDraft,
  isDuplicateBotName,
  parseMarkdownCompanionPreview,
  type CompanionSkillOption,
} from './botCreationDraft';
import {
  buildBotUpsertPayload,
  type BotPermissionPolicy,
  type RawBotProfile,
} from './companionTypes';

const RANDOM_EMOJIS = ['🤖', '🏗️', '🛡️', '🔬', '🎨', '⚡', '🧠', '🔍', '📐', '🚀'];
const RANDOM_COLORS = ['indigo', 'emerald', 'violet', 'amber', 'rose', 'copper', 'slate'];

export function CompanionCreateModal({
  open,
  initialMode = 'create',
  existingBotNames,
  cliHarnesses: externalHarnesses,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialMode?: 'create' | 'import';
  existingBotNames: string[];
  cliHarnesses?: LocalCliHarnessInfo[];
  onClose: () => void;
  onCreated: (bot: RawBotProfile, openChat: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<'create' | 'import'>(initialMode);
  const [harnesses, setHarnesses] = useState<LocalCliHarnessInfo[]>(externalHarnesses ?? []);
  const [availableSkills, setAvailableSkills] = useState<CompanionSkillOption[]>([]);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiStatus, setAiStatus] = useState<'ai' | 'fallback' | null>(null);

  const [name, setName] = useState('');
  const [rolePrompt, setRolePrompt] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [emoji, setEmoji] = useState('🤖');
  const [color, setColor] = useState('indigo');
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [defaultHarness, setDefaultHarness] = useState('codex');
  const [permissionPolicy, setPermissionPolicy] = useState<BotPermissionPolicy>('default');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [starterPrompts, setStarterPrompts] = useState<string[]>([]);
  const [newStarter, setNewStarter] = useState('');
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const [importMd, setImportMd] = useState('');
  const [importNameOverride, setImportNameOverride] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cliPrefs = useMemo(() => readLocalCliPrefs(), [open]);

  const harnessOptions = useMemo(
    () =>
      buildReadyHarnessOptions(harnesses, cliPrefs, {
        ready: t('cli.status.ready'),
        authNeeded: t('cli.status.authNeeded'),
        notInstalled: t('cli.status.notInstalled'),
      }),
    [harnesses, cliPrefs, t],
  );

  const readyFallbackHarness = useMemo(
    () => pickDefaultReadyHarness(harnesses, cliPrefs, 'codex'),
    [harnesses, cliPrefs],
  );

  const selectedHarnessReady = useMemo(() => {
    if (harnesses.length === 0) return true;
    const match = harnesses.find((h) => h.kind === defaultHarness);
    return match ? isCliHarnessReady(match, cliPrefs) : false;
  }, [harnesses, defaultHarness, cliPrefs]);

  useEffect(() => {
    if (!open) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      return;
    }
    setMode(initialMode);
    setError(null);
    setAiPrompt('');
    setAiStatus(null);
    setAiGenerating(false);
    setName('');
    setRolePrompt('');
    setSystemInstructions('');
    setEmoji(RANDOM_EMOJIS[Math.floor(Math.random() * RANDOM_EMOJIS.length)] ?? '🤖');
    setColor(RANDOM_COLORS[Math.floor(Math.random() * RANDOM_COLORS.length)] ?? 'indigo');
    setAvatarPickerOpen(false);
    setPermissionPolicy('default');
    setSelectedSkills([]);
    setStarterPrompts([]);
    setNewStarter('');
    setDetailsExpanded(false);
    setImportMd('');
    setImportNameOverride(null);
    setSubmitting(false);

    const nextBase = externalHarnesses?.length ? externalHarnesses : [];
    if (nextBase.length > 0) {
      setHarnesses(nextBase);
      setDefaultHarness(pickDefaultReadyHarness(nextBase, readLocalCliPrefs(), 'codex'));
    } else {
      void probeLocalServices()
        .then((res) => {
          const list = res.harnesses ?? [];
          setHarnesses(list);
          if (list.length > 0) {
            setDefaultHarness(pickDefaultReadyHarness(list, readLocalCliPrefs(), 'codex'));
          }
        })
        .catch(() => {});
    }

    void apiRequest<CompanionSkillOption[]>('/api/v1/skills')
      .then((list) => setAvailableSkills(Array.isArray(list) ? list : []))
      .catch(() => setAvailableSkills([]));
  }, [open, initialMode, externalHarnesses]);

  const isDuplicate = useMemo(
    () => isDuplicateBotName(name, existingBotNames),
    [name, existingBotNames],
  );
  const suggestedName = useMemo(
    () => (name.trim() ? availableBotName(name, existingBotNames) : ''),
    [name, existingBotNames],
  );

  const importPreview = useMemo(() => {
    if (!importMd.trim()) return null;
    const base = parseMarkdownCompanionPreview(importMd, {
      existingNames: existingBotNames,
      fallbackHarness: readyFallbackHarness,
    });
    const effectiveName = importNameOverride !== null ? importNameOverride : base.name;
    const effectiveDup = isDuplicateBotName(effectiveName, existingBotNames);
    return {
      ...base,
      effectiveName,
      effectiveDup,
      effectiveSuggested: availableBotName(effectiveName, existingBotNames),
    };
  }, [importMd, importNameOverride, existingBotNames, readyFallbackHarness]);

  const applyRolePack = (pack: EnterpriseRolePack) => {
    const localizedName = t(`rolePacks.item.${pack.id}.name`);
    setName(availableBotName(localizedName, existingBotNames));
    setRolePrompt(isZh ? t(`rolePacks.item.${pack.id}.desc`) : pack.rolePrompt);
    setSystemInstructions(
      isZh && pack.systemInstructionsZh ? pack.systemInstructionsZh : pack.systemInstructions,
    );
    setEmoji(pack.emoji);
    setColor(pack.color);
    setPermissionPolicy(pack.permissionPolicy);
    setStarterPrompts(
      isZh && pack.starterPromptsZh?.length ? pack.starterPromptsZh : pack.starterPrompts,
    );
    setSelectedSkills(pack.recommendedSkills ?? []);
    if (harnesses.length > 0) {
      setDefaultHarness(pickDefaultReadyHarness(harnesses, cliPrefs, pack.defaultHarness));
    }
    setAiStatus(null);
    setDetailsExpanded(true);
    setError(null);
  };

  const handleGenerateAiDraft = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiGenerating) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiGenerating(true);
    setError(null);
    try {
      const draft = await generateCompanionDraft({
        prompt,
        existingNames: existingBotNames,
        availableSkills,
        isZh,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setName(draft.name);
      setRolePrompt(draft.rolePrompt);
      setSystemInstructions(draft.systemInstructions);
      setEmoji(draft.emoji);
      setColor(draft.color);
      setPermissionPolicy(draft.permissionPolicy);
      setSelectedSkills(draft.skills);
      setStarterPrompts(draft.starterPrompts);
      setAiStatus(draft.source);
      setDetailsExpanded(true);
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiGenerating(false);
      }
    }
  };

  const handleAddStarter = () => {
    const clean = newStarter.trim();
    if (!clean || starterPrompts.includes(clean)) return;
    setStarterPrompts((prev) => [...prev, clean].slice(0, 6));
    setNewStarter('');
  };

  const handleCreateSubmit = async (openChat: boolean) => {
    if (!name.trim() || isDuplicate || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = buildBotUpsertPayload({
        name,
        rolePrompt,
        systemInstructions,
        defaultHarness,
        emoji,
        color,
        permissionPolicy,
        skills: selectedSkills,
        starterPrompts,
        memoryEnabled: true,
      });
      const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      onClose();
      onCreated(created, openChat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create companion');
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportSubmit = async () => {
    if (!importPreview || !importPreview.effectiveName.trim() || importPreview.effectiveDup || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = buildBotUpsertPayload({
        name: importPreview.effectiveName,
        rolePrompt: importPreview.rolePrompt,
        systemInstructions: importPreview.systemInstructions,
        defaultHarness: importPreview.defaultHarness,
        defaultModel: importPreview.defaultModel || null,
        emoji: importPreview.emoji,
        color: importPreview.color,
        permissionPolicy: importPreview.permissionPolicy,
        linkedWorkspace: importPreview.linkedWorkspace || null,
        skills: importPreview.skills,
        memoryEnabled: true,
      });
      const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      onClose();
      onCreated(created, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import companion');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setImportMd(text);
    setImportNameOverride(null);
  };

  return (
    <UiModal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={mode === 'create' ? t('companionCreate.title') : t('companionCreate.importTitle')}
      subtitle={
        mode === 'create' ? t('companionCreate.subtitle') : t('companionCreate.importSubtitle')
      }
      size="lg"
      footer={
        mode === 'create' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="companion-create-switch-import"
              disabled={submitting}
              onClick={() => {
                setError(null);
                setMode('import');
              }}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>{t('companionCreate.importEntryBtn')}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="companion-create-only-btn"
                disabled={!name.trim() || isDuplicate || submitting}
                onClick={() => void handleCreateSubmit(false)}
                className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium disabled:opacity-45"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {t('companionCreate.createOnlyBtn')}
              </button>
              <button
                type="button"
                data-testid="companion-create-and-chat-btn"
                disabled={!name.trim() || isDuplicate || submitting}
                onClick={() => void handleCreateSubmit(true)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{t('companionCreate.createAndChatBtn')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setError(null);
                setMode('create');
              }}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('companionCreate.backToCreateBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="companion-import-submit-btn"
              disabled={!importPreview || !importPreview.effectiveName.trim() || importPreview.effectiveDup || submitting}
              onClick={() => void handleImportSubmit()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-45"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{t('companionCreate.importAndChatBtn')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4 text-xs">
        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <>
            {/* Quick Role Packs Strip (single source of truth: 8 packs) */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('companionCreate.quickTemplatesLabel')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ENTERPRISE_ROLE_PACKS.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    data-testid={`companion-create-pack-${pack.id}`}
                    onClick={() => applyRolePack(pack)}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-surface)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <span>{pack.emoji}</span>
                    <span>{t(`rolePacks.item.${pack.id}.name`)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* AI One-Sentence Draft Generator */}
            <div
              data-testid="companion-create-ai-bar"
              className="rounded-xl border p-2.5"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <input
                  type="text"
                  data-testid="companion-create-ai-input"
                  value={aiPrompt}
                  disabled={aiGenerating}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleGenerateAiDraft();
                    }
                  }}
                  placeholder={t('companionCreate.aiPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:opacity-60"
                  style={{ color: 'var(--mo-fg-primary)' }}
                />
                <button
                  type="button"
                  data-testid="companion-create-ai-btn"
                  disabled={!aiPrompt.trim() || aiGenerating}
                  onClick={() => void handleGenerateAiDraft()}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  {aiGenerating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  <span>
                    {aiGenerating
                      ? t('companionCreate.aiGenerating')
                      : t('companionCreate.aiGenerateBtn')}
                  </span>
                </button>
              </div>
              {aiStatus && (
                <div
                  data-testid="companion-create-ai-status"
                  className="mt-1.5 pl-5 text-[10.5px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {aiStatus === 'ai'
                    ? t('companionCreate.aiGeneratedLocal')
                    : t('companionCreate.aiGeneratedSmart')}
                </div>
              )}
            </div>

            {/* Identity Row: Avatar + Name */}
            <div className="space-y-2">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setAvatarPickerOpen((v) => !v)}
                  className="mo-hover relative h-12 w-12 shrink-0 cursor-pointer rounded-full border p-0.5 transition-transform hover:scale-105"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                  aria-label="Avatar"
                >
                  <CompanionAvatar emoji={emoji} color={color} name={name || 'M'} />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('companionCreate.nameLabel')}
                  </span>
                  <UiInput
                    data-testid="companion-create-name-input"
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('companionCreate.namePlaceholder')}
                  />
                  {isDuplicate && (
                    <div
                      data-testid="companion-create-dup-warning"
                      className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-amber-600 dark:text-amber-400"
                    >
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        <span>{t('companionUx.drawer.dupNameWarning')}</span>
                      </span>
                      {suggestedName && (
                        <button
                          type="button"
                          data-testid="companion-create-use-suggested-name"
                          onClick={() => setName(suggestedName)}
                          className="cursor-pointer rounded-full border border-amber-500/40 px-2 py-0.5 text-[10.5px] font-medium hover:bg-amber-500/10"
                        >
                          {t('companionCreate.useSuggestedName', { name: suggestedName })}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {avatarPickerOpen && (
                <div
                  className="rounded-xl border p-3"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                  }}
                >
                  <AvatarPicker
                    emoji={emoji}
                    color={color}
                    name={name}
                    setEmoji={setEmoji}
                    setColor={setColor}
                  />
                </div>
              )}
            </div>

            {/* Engine & Permission Row */}
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('companionCreate.engineLabel')}
                </span>
                <div data-testid="companion-create-harness-select">
                  <UiSelect
                    variant="field"
                    ariaLabel={t('companionCreate.engineLabel')}
                    value={defaultHarness}
                    onChange={setDefaultHarness}
                    options={harnessOptions.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                  />
                </div>
                {!selectedHarnessReady && (
                  <p className="text-[10.5px] text-amber-600 dark:text-amber-400">
                    {t('companionCreate.engineNotReadyHint')}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.policyLabel')}
                </span>
                <div className="flex items-center gap-1 pt-0.5">
                  {(['default', 'plan', 'acceptEdits'] as BotPermissionPolicy[]).map((policy) => (
                    <button
                      key={policy}
                      type="button"
                      onClick={() => setPermissionPolicy(policy)}
                      className="cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor:
                          permissionPolicy === policy ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                        color:
                          permissionPolicy === policy
                            ? 'var(--mo-send-fg)'
                            : 'var(--mo-fg-secondary)',
                        borderColor:
                          permissionPolicy === policy
                            ? 'var(--mo-send-bg)'
                            : 'var(--mo-border-default)',
                      }}
                    >
                      {policy === 'default'
                        ? t('bots.drawer.policyDefault')
                        : policy === 'plan'
                          ? t('bots.drawer.policyPlan')
                          : t('bots.drawer.policyAutoEdit')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* One-line Role */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('companionCreate.roleLabel')}
              </span>
              <UiInput
                data-testid="companion-create-role-input"
                value={rolePrompt}
                onChange={(e) => setRolePrompt(e.target.value)}
                placeholder={t('companionCreate.rolePlaceholder')}
              />
            </div>

            {/* Collapsible Instructions, Skills & Starters */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <button
                type="button"
                data-testid="companion-create-details-toggle"
                onClick={() => setDetailsExpanded((v) => !v)}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {detailsExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {detailsExpanded
                    ? t('companionCreate.detailsToggleHide')
                    : t('companionCreate.detailsToggleShow')}
                </span>
              </button>

              {detailsExpanded && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {t('bots.drawer.instructionsLabel')}
                    </span>
                    <UiTextarea
                      data-testid="companion-create-instructions-input"
                      rows={4}
                      value={systemInstructions}
                      onChange={(e) => setSystemInstructions(e.target.value)}
                      placeholder={t('bots.drawer.instructionsPlaceholder')}
                    />
                  </div>

                  {availableSkills.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {t('bots.drawer.skillsLabel')}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {availableSkills.slice(0, 14).map((sk) => {
                          const key = sk.slug || sk.id;
                          const active = selectedSkills.includes(key) || selectedSkills.includes(sk.id);
                          return (
                            <button
                              key={sk.id}
                              type="button"
                              onClick={() =>
                                setSelectedSkills((prev) =>
                                  active
                                    ? prev.filter((x) => x !== key && x !== sk.id)
                                    : [...prev, key],
                                )
                              }
                              className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px]"
                              style={{
                                backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                                color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                                borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                              }}
                            >
                              {sk.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {t('bots.drawer.startersLabel')}
                    </span>
                    <div className="flex gap-2">
                      <UiInput
                        value={newStarter}
                        onChange={(e) => setNewStarter(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddStarter();
                          }
                        }}
                        placeholder={t('bots.drawer.startersPlaceholder')}
                      />
                      <button
                        type="button"
                        onClick={handleAddStarter}
                        className="mo-hover inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-3 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        <Plus className="h-3 w-3" />
                        <span>{t('bots.drawer.add')}</span>
                      </button>
                    </div>
                    {starterPrompts.length > 0 && (
                      <div className="flex min-w-0 flex-wrap gap-1.5 pt-1">
                        {starterPrompts.map((item) => (
                          <span
                            key={item}
                            title={item}
                            className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]"
                            style={{
                              backgroundColor: 'var(--mo-bg-surface)',
                              borderColor: 'var(--mo-border-default)',
                            }}
                          >
                            <span className="min-w-0 truncate">{item}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setStarterPrompts((prev) => prev.filter((s) => s !== item))
                              }
                              className="shrink-0 cursor-pointer rounded-full p-0.5 opacity-70 hover:opacity-100"
                              aria-label={`Remove ${item}`}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          /* Import Markdown Mode */
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                Markdown / Frontmatter
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,.txt"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Upload className="h-3 w-3" />
                <span>{t('companionCreate.uploadMdBtn')}</span>
              </button>
            </div>

            <UiTextarea
              data-testid="companion-import-textarea"
              rows={6}
              value={importMd}
              onChange={(e) => {
                setImportMd(e.target.value);
                setImportNameOverride(null);
              }}
              placeholder={'---\nname: Release Guardian\nrole: Review changelog and regression risk\nemoji: 🛡️\ncolor: emerald\npermission: plan\nskills: code-review\n---\nEnforce changelog and test checks before release.'}
              className="font-mono"
            />

            {importPreview && (
              <div
                data-testid="companion-import-preview"
                className="space-y-2.5 rounded-xl border p-3"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                }}
              >
                <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('companionCreate.importPreviewTitle')}
                </div>
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 shrink-0">
                    <CompanionAvatar
                      emoji={importPreview.emoji}
                      color={importPreview.color}
                      name={importPreview.effectiveName}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <UiInput
                      value={importPreview.effectiveName}
                      onChange={(e) => setImportNameOverride(e.target.value)}
                    />
                    {importPreview.effectiveDup && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-600 dark:text-amber-400">
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>{t('companionUx.drawer.dupNameWarning')}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setImportNameOverride(importPreview.effectiveSuggested)}
                          className="cursor-pointer rounded-full border border-amber-500/40 px-2 py-0.5 text-[10.5px] font-medium"
                        >
                          {t('companionCreate.useSuggestedName', {
                            name: importPreview.effectiveSuggested,
                          })}
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--mo-pill-bg)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {importPreview.defaultHarness}
                      </span>
                      <span
                        className="rounded-full border px-2 py-0.5 text-[10px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {importPreview.permissionPolicy}
                      </span>
                      {importPreview.skills.map((s) => (
                        <span
                          key={s}
                          className="rounded-full border px-2 py-0.5 font-mono text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-muted)',
                          }}
                        >
                          /{s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                {importPreview.systemInstructions && (
                  <p
                    className="line-clamp-3 rounded-lg border px-2.5 py-1.5 text-[11px] leading-relaxed"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {importPreview.systemInstructions}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </UiModal>
  );
}
