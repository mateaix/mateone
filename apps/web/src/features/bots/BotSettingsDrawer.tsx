import { CompanionFallbackChainEditor } from './CompanionFallbackChainEditor';
import { CompanionImBindingPanel } from './CompanionImBindingPanel';
import { CompanionMemoryPanel } from './CompanionMemoryPanel';
import { AvatarPicker, CompanionAvatar, findIcon } from './CompanionAvatar';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  CopyPlus,
  Download,
  Pause,
  Play,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { discoverLocalModelsDualPlane } from '../../lib/localRuntime';
import { parseModelsJsonArray } from '../models/types';
import { UiInput, UiSelect, UiTextarea } from '../../components/ui';
import {
  buildBotUpsertPayload,
  exportBotToMarkdown,
  normalizeBotProfile,
  type BotPermissionPolicy,
  type BotStatus,
  type RawBotProfile,
} from './companionTypes';

interface SkillOption {
  id: string;
  slug: string;
  name: string;
  summary?: string;
}

const HARNESS_LIST = [
  'codex',
  'claude-code',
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

export function BotSettingsDrawer({
  open,
  bot,
  initialDraft,
  onClose,
  onSaved,
  onDeleted,
  onDuplicated,
}: {
  open: boolean;
  bot: RawBotProfile | null;
  initialDraft?: Partial<{
    name: string;
    rolePrompt: string;
    systemInstructions: string;
    defaultHarness: string;
    emoji: string;
    color: string;
    permissionPolicy: BotPermissionPolicy;
    starterPrompts: string[];
  }> | null;
  isZh?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
  onDuplicated: (created: RawBotProfile) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [rolePrompt, setRolePrompt] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [defaultHarness, setDefaultHarness] = useState('claude-code');
  const [defaultModel, setDefaultModel] = useState('');
  const [emoji, setEmoji] = useState<string>('');
  const [color, setColor] = useState('slate');
  const [status, setStatus] = useState<BotStatus>('active');
  const [permissionPolicy, setPermissionPolicy] = useState<BotPermissionPolicy>('default');
  const [linkedWorkspace, setLinkedWorkspace] = useState('');
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [fallbackModels, setFallbackModels] = useState<string[]>([]);
  const [allowedTools, setAllowedTools] = useState<string[]>(['shell', 'files', 'git', 'search']);
  const [inputHandoffEnabled, setInputHandoffEnabled] = useState(true);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [starterPrompts, setStarterPrompts] = useState<string[]>([]);
  const [newStarter, setNewStarter] = useState('');
  const [availableSkills, setAvailableSkills] = useState<SkillOption[]>([]);
  const [knownModels, setKnownModels] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    apiRequest<SkillOption[]>('/api/v1/skills')
      .then((list) => setAvailableSkills(Array.isArray(list) ? list : []))
      .catch(() => setAvailableSkills([]));
    Promise.all([
      apiRequest<{ customProviders?: Array<{ enabled: boolean; modelsJson?: string | null }> }>(
        '/api/v1/models/catalog',
      ).catch(() => ({ customProviders: [] })),
      apiRequest<Array<{ modelId: string; enabled: boolean }>>('/api/v1/billing/managed-models').catch(
        () => [],
      ),
      discoverLocalModelsDualPlane().then((r) => r.report.models ?? []).catch(() => []),
    ])
      .then(([cat, cloud, locals]) => {
        const ids = new Set<string>();
        for (const p of cat.customProviders ?? []) {
          if (!p.enabled) continue;
          for (const m of parseModelsJsonArray(p.modelsJson ?? '')) ids.add(m);
        }
        for (const c of cloud ?? []) {
          if (c.enabled && c.modelId) ids.add(c.modelId);
        }
        for (const l of locals ?? []) {
          if (l.id) ids.add(l.id);
        }
        setKnownModels(ids.size > 0 ? Array.from(ids) : null);
      })
      .catch(() => setKnownModels(null));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setError(null);
    if (bot) {
      const norm = normalizeBotProfile(bot);
      setName(norm.name);
      setRolePrompt(norm.rolePrompt ?? '');
      setSystemInstructions(norm.systemInstructions ?? '');
      setDefaultHarness(norm.defaultHarness || 'claude-code');
      setDefaultModel(norm.defaultModel ?? '');
      setEmoji(norm.avatar.emoji ?? '');
      setColor(norm.avatar.color || 'slate');
      setStatus(norm.avatar.status);
      setPermissionPolicy(norm.capabilities.permissionPolicy);
      setLinkedWorkspace(norm.avatar.linkedWorkspace ?? '');
      setMemoryEnabled(norm.capabilities.memoryEnabled);
      setFallbackModels(norm.capabilities.fallbackModels ?? []);
      setAllowedTools(norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search']);
      setInputHandoffEnabled(norm.capabilities.inputHandoffEnabled !== false);
      setSelectedSkills(norm.skills);
      setStarterPrompts(norm.avatar.starterPrompts);
    } else {
      setName(initialDraft?.name ?? '');
      setRolePrompt(initialDraft?.rolePrompt ?? '');
      setSystemInstructions(initialDraft?.systemInstructions ?? '');
      setDefaultHarness(initialDraft?.defaultHarness ?? 'claude-code');
      setDefaultModel('');
      setEmoji(initialDraft?.emoji ?? '🤖');
      setColor(initialDraft?.color ?? 'indigo');
      setStatus('active');
      setPermissionPolicy(initialDraft?.permissionPolicy ?? 'default');
      setLinkedWorkspace('');
      setMemoryEnabled(true);
      setFallbackModels([]);
      setAllowedTools(['shell', 'files', 'git', 'search']);
      setInputHandoffEnabled(true);
      setSelectedSkills([]);
      setStarterPrompts(initialDraft?.starterPrompts ?? []);
    }
    setNewStarter('');
  }, [open, bot, initialDraft]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const icon = findIcon(emoji);
  const buildPayload = (overrideStatus?: BotStatus, overrideName?: string) =>
    buildBotUpsertPayload({
      name: overrideName ?? name,
      rolePrompt,
      systemInstructions,
      defaultHarness,
      defaultModel,
      emoji: emoji || null,
      color,
      status: overrideStatus ?? status,
      canonicalSessionId: bot ? normalizeBotProfile(bot).avatar.canonicalSessionId : null,
      linkedWorkspace: linkedWorkspace || null,
      starterPrompts,
      skills: selectedSkills,
      permissionPolicy,
      memoryEnabled,
      fallbackModels,
      allowedTools,
      inputHandoffEnabled,
      pinned: bot ? normalizeBotProfile(bot).avatar.pinned : false,
      hidden: bot ? normalizeBotProfile(bot).avatar.hidden : false,
    });

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const payload = buildPayload();
      if (bot) {
        await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/v1/bots', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      window.dispatchEvent(new Event('mateone:bots-updated'));
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save companion');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!bot) return;
    setSaving(true);
    try {
      const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(buildPayload('active', `${name.trim()} Copy`)),
      });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      await onSaved();
      onDuplicated(created);
    } finally {
      setSaving(false);
    }
  };

  const handleExportMd = () => {
    const norm = normalizeBotProfile({
      id: bot?.id ?? 'draft',
      name: name.trim() || 'Companion',
      rolePrompt,
      systemInstructions,
      defaultHarness,
      defaultModel: defaultModel || null,
      avatarJson: JSON.stringify({
        emoji: emoji || null,
        color,
        status,
        linkedWorkspace: linkedWorkspace || null,
        starterPrompts,
      }),
      skillsJson: JSON.stringify(selectedSkills),
      toolsJson: JSON.stringify({ permissionPolicy, memoryEnabled }),
    });
    const md = exportBotToMarkdown(norm);
    void copyTextToClipboard(md);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name.trim() || 'companion').replace(/\s+/g, '-').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    if (!bot) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, { method: 'DELETE' });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      await onDeleted();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const addStarter = () => {
    const clean = newStarter.trim();
    if (!clean || starterPrompts.includes(clean)) return;
    setStarterPrompts((prev) => [...prev, clean].slice(0, 6));
    setNewStarter('');
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('bots.drawer.ariaLabel')}
        className="flex h-full w-full max-w-xl flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <header
          className="flex h-14 shrink-0 items-center justify-between border-b px-5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-9 w-9 shrink-0 text-sm font-semibold">
              <CompanionAvatar emoji={emoji} name={name} color={color} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">
                {bot
                  ? `${name || bot.name} · v${bot.version ?? 1}`
                  : t('bots.drawer.newTitle')}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('bots.drawer.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
              {error}
            </div>
          )}

          {/* Section 1: Identity & Avatar */}
          <section className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('bots.drawer.sec1')}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.nameLabel')}
                </span>
                <UiInput
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('bots.drawer.namePlaceholder')}
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.customEmoji')}
                </span>
                <UiInput
                  value={icon ? '' : emoji}
                  onChange={(e) => setEmoji(e.target.value)}
                  placeholder={icon ? t(`bots.icon.${icon[0]}`) : t('bots.drawer.customEmojiPlaceholder')}
                />
              </label>
            </div>

            <AvatarPicker {...{ emoji, color, name, setEmoji, setColor }} />

            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.roleLabel')}
              </span>
              <UiInput
                value={rolePrompt}
                onChange={(e) => setRolePrompt(e.target.value)}
                placeholder={t('bots.drawer.rolePlaceholder')}
              />
            </label>
          </section>

          {/* Section 2: Harness, Model & Execution Policy */}
          <section className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('bots.drawer.sec2')}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.harnessLabel')}
                </span>
                <UiSelect
                  variant="field"
                  ariaLabel={t('bots.drawer.harnessLabel')}
                  value={defaultHarness}
                  onChange={setDefaultHarness}
                  options={HARNESS_LIST.map((h) => ({ value: h, label: h }))}
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.modelLabel')}
                </span>
                <UiInput
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value)}
                  placeholder="gpt-6.3-astra / claude-opus-5-5"
                />
                {defaultModel.trim() &&
                  knownModels !== null &&
                  knownModels.length > 0 &&
                  !knownModels.some(
                    (m) => m.toLowerCase() === defaultModel.trim().toLowerCase(),
                  ) && (
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-amber-500">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>{t('bots.modelUnavailableWarning')}</span>
                    </div>
                  )}
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.policyLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['default', 'plan', 'acceptEdits'] as BotPermissionPolicy[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPermissionPolicy(mode)}
                    className="cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor:
                        permissionPolicy === mode ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      color:
                        permissionPolicy === mode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      borderColor:
                        permissionPolicy === mode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                    }}
                  >
                    {mode === 'default'
                      ? t('bots.drawer.policyDefault')
                      : mode === 'plan'
                        ? t('bots.drawer.policyPlan')
                        : t('bots.drawer.policyAutoEdit')}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.workspaceLabel')}
              </span>
              <UiInput
                value={linkedWorkspace}
                onChange={(e) => setLinkedWorkspace(e.target.value)}
                placeholder="/Users/mate/Codes/..."
                className="font-mono"
              />
            </label>

            <CompanionFallbackChainEditor
              primaryModel={defaultModel}
              fallbackModels={fallbackModels}
              onChangePrimary={setDefaultModel}
              onChangeFallbacks={setFallbackModels}
            />
          </section>

          {/* Section 3: System Instructions & Starters */}
          <section className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('bots.drawer.sec3')}
            </h3>
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.instructionsLabel')}
              </span>
              <UiTextarea
                rows={4}
                value={systemInstructions}
                onChange={(e) => setSystemInstructions(e.target.value)}
                placeholder={t('bots.drawer.instructionsPlaceholder')}
              />
            </label>

            <div className="space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.startersLabel')}
              </span>
              <div className="flex gap-2">
                <UiInput
                  value={newStarter}
                  onChange={(e) => setNewStarter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addStarter();
                    }
                  }}
                  placeholder={t('bots.drawer.startersPlaceholder')}
                />
                <button
                  type="button"
                  onClick={addStarter}
                  className="mo-hover inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-3 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('bots.drawer.add')}</span>
                </button>
              </div>
              {starterPrompts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {starterPrompts.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setStarterPrompts((prev) => prev.filter((s) => s !== item))
                        }
                        className="cursor-pointer rounded-full p-0.5 opacity-70 hover:opacity-100"
                        aria-label={`Remove ${item}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Section 4: Capabilities & Lifecycle */}
          <section className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('bots.drawer.sec4')}
            </h3>
            <label className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <span>{t('bots.drawer.memoryToggle')}</span>
              <input
                type="checkbox"
                checked={memoryEnabled}
                onChange={(e) => setMemoryEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-current"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <span>{t('bots.drawer.handoffToggle')}</span>
              <input
                type="checkbox"
                checked={inputHandoffEnabled}
                onChange={(e) => setInputHandoffEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-current"
              />
            </label>

            <div className="space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('bots.drawer.toolsLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['shell', 'files', 'git', 'search', 'browser'] as const).map((tool) => {
                  const active = allowedTools.includes(tool);
                  return (
                    <button
                      key={tool}
                      type="button"
                      onClick={() =>
                        setAllowedTools((prev) =>
                          active ? prev.filter((x) => x !== tool) : [...prev, tool],
                        )
                      }
                      className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                        color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                        borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      }}
                    >
                      {tool}
                    </button>
                  );
                })}
              </div>
            </div>

            <CompanionMemoryPanel
              botId={bot?.id}
              botName={name}
              rolePrompt={rolePrompt}
              systemInstructions={systemInstructions}
            />

            <CompanionImBindingPanel botId={bot?.id} />

            {availableSkills.length > 0 && (
              <div className="space-y-1.5">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.skillsLabel')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {availableSkills.map((sk) => {
                    const active = selectedSkills.includes(sk.id) || selectedSkills.includes(sk.slug);
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() =>
                          setSelectedSkills((prev) =>
                            active
                              ? prev.filter((x) => x !== sk.id && x !== sk.slug)
                              : [...prev, sk.id],
                          )
                        }
                        className="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors"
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

            {bot && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStatus((s) => (s === 'paused' ? 'active' : 'paused'))}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {status === 'paused' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  <span>
                    {status === 'paused'
                      ? t('bots.drawer.statusPaused')
                      : t('bots.drawer.statusActive')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDuplicate()}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <CopyPlus className="h-3 w-3" />
                  <span>{t('bots.drawer.duplicate')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportMd}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {copiedMd ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                  <span>
                    {copiedMd ? t('bots.drawer.copiedMd') : t('bots.drawer.exportMd')}
                  </span>
                </button>
                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-red-500/30 px-3 text-[11px] text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t('bots.drawer.delete')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-red-500 px-3 text-[11px] text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t('bots.drawer.confirmDelete')}</span>
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        <footer
          className="flex shrink-0 items-center justify-between gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <button
            type="button"
            onClick={() => void copyTextToClipboard(JSON.stringify(buildPayload(), null, 2))}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            <Copy className="h-3 w-3" />
            <span>{t('bots.drawer.copyJson')}</span>
          </button>
          <div className="flex items-center gap-2">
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
              disabled={!name.trim() || saving}
              onClick={() => void handleSave()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {bot
                  ? t('bots.drawer.saveVersion')
                  : t('bots.drawer.createCompanion')}
              </span>
            </button>
          </div>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
