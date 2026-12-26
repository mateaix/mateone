import { BotExternalMcpPicker, type ExternalMcpOption } from './BotExternalMcpPicker';
import { CompanionFallbackChainEditor } from './CompanionFallbackChainEditor';
import { CompanionImBindingPanel } from './CompanionImBindingPanel';
import { CompanionHistoryList } from './CompanionHistoryPopover';
import { CompanionMemoryPanel } from './CompanionMemoryPanel';
import { CompanionQuickTestButton } from './CompanionQuickTestButton';
import { AvatarPicker, CompanionAvatar, findIcon } from './CompanionAvatar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  Download,
  MessageSquare,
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
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { parseModelsJsonArray } from '../models/types';
import {
  type CustomProviderOption,
  type DiscoveredLocalModel,
} from '../workspace/workspaceTypes';
import { buildReadyHarnessOptions, pickDefaultReadyHarness } from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { mergeCatalogWithBuiltinSkills } from '../workspace/proactiveCapabilities';
import {
  availableBotName,
  buildBotModelOptions,
  isDuplicateBotName,
  sortAndFoldCapabilities,
} from './botCreationDraft';
import { UiInput, UiModal, UiSegmentedControl, UiSelect, UiTextarea } from '../../components/ui';
import {
  getAppDisplayName,
  getScenarioAppById,
  resolveScenarioApps,
  stripEquippedAppsBlock,
  upsertEquippedAppsBlock,
} from '../apps/appsCatalog';
import {
  COMPANION_TEMPLATES,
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

interface InstalledPluginOption {
  pluginId: string;
  name: string;
  enabled?: boolean;
}

const QUICK_EMOJIS = ['🤖', '🧠', '⚡', '🛡️', '🎯', '🔍', '📐', '🧪'];
const QUICK_COLORS = ['indigo', 'emerald', 'violet', 'amber', 'copper', 'slate'];

export function BotSettingsDrawer({
  open,
  bot,
  initialDraft,
  existingBotNames = [],
  onClose,
  onSaved,
  onDeleted,
  onDuplicated,
  onCreatedAndChat,
  onOpenSession,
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
  existingBotNames?: string[];
  isZh?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
  onDuplicated: (created: RawBotProfile) => void;
  onCreatedAndChat?: (created: RawBotProfile) => void;
  onOpenSession?: (sessionId: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [activeTab, setActiveTab] = useState<'profile' | 'engine' | 'workspace' | 'memory'>('profile');
  const [showAdvancedCreate, setShowAdvancedCreate] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSavedJsonRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const [name, setName] = useState('');
  const [rolePrompt, setRolePrompt] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [defaultHarness, setDefaultHarness] = useState('codex');
  const [defaultModel, setDefaultModel] = useState('');
  const [emoji, setEmoji] = useState<string>('');
  const [color, setColor] = useState('slate');
  const [status, setStatus] = useState<BotStatus>('active');
  const [permissionPolicy, setPermissionPolicy] = useState<BotPermissionPolicy>('default');
  const [linkedWorkspace, setLinkedWorkspace] = useState('');
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [fallbackModels, setFallbackModels] = useState<string[]>([]);
  const [allowedTools, setAllowedTools] = useState<string[]>(['shell', 'files', 'git', 'search']);
  const [allowedMcpServers, setAllowedMcpServers] = useState<string[]>([]);
  const [equippedAppIds, setEquippedAppIds] = useState<string[]>([]);
  const [inputHandoffEnabled, setInputHandoffEnabled] = useState(true);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [starterPrompts, setStarterPrompts] = useState<string[]>([]);
  const [newStarter, setNewStarter] = useState('');
  const [availableSkills, setAvailableSkills] = useState<SkillOption[]>([]);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledPluginOption[]>([]);
  const [externalMcpServers, setExternalMcpServers] = useState<ExternalMcpOption[]>([]);
  const mergedSkills = useMemo(
    () =>
      mergeCatalogWithBuiltinSkills(
        availableSkills.map((sk) => ({
          id: sk.id,
          slug: sk.slug,
          name: sk.name,
          summary: sk.summary ?? '',
          contentMarkdown: '',
        })),
        isZh,
      ),
    [availableSkills, isZh],
  );
  const [skillFilterQuery, setSkillFilterQuery] = useState('');
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [pluginsExpanded, setPluginsExpanded] = useState(false);
  const [knownModels, setKnownModels] = useState<string[] | null>(null);
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [enabledProviders, setEnabledProviders] = useState<CustomProviderOption[]>([]);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    apiRequest<SkillOption[]>('/api/v1/skills')
      .then((list) => setAvailableSkills(Array.isArray(list) ? list : []))
      .catch(() => setAvailableSkills([]));
    apiRequest<InstalledPluginOption[]>('/api/v1/plugins')
      .then((list) =>
        setInstalledPlugins(
          Array.isArray(list)
            ? list.filter((p) => Boolean(p?.pluginId) && p.enabled !== false)
            : [],
        ),
      )
      .catch(() => setInstalledPlugins([]));
    apiRequest<ExternalMcpOption[]>('/api/v1/mcp/servers')
      .then((list) => setExternalMcpServers(Array.isArray(list) ? list : []))
      .catch(() => setExternalMcpServers([]));
    Promise.all([
      apiRequest<{ customProviders?: CustomProviderOption[] }>(
        '/api/v1/models/catalog',
      ).catch(() => ({ customProviders: [] as CustomProviderOption[] })),
      apiRequest<Array<{ modelId: string; enabled: boolean }>>('/api/v1/billing/managed-models').catch(
        () => [],
      ),
      discoverLocalModelsDualPlane().then((r) => r.report.models ?? []).catch(() => []),
      probeLocalServices().catch(() => ({ harnesses: [] as LocalCliHarnessInfo[] })),
    ])
      .then(([cat, cloud, locals, probe]) => {
        const harnessesList = probe.harnesses ?? [];
        setCliHarnesses(harnessesList);
        if (!bot && harnessesList.length > 0) {
          setDefaultHarness(
            pickDefaultReadyHarness(harnessesList, readLocalCliPrefs(), initialDraft?.defaultHarness),
          );
        }
        setLocalModels(locals);
        setEnabledProviders((cat.customProviders ?? []).filter((p) => p.enabled));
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
    return () => {
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setError(null);
    setSaveState('idle');
    setActiveTab('profile');
    setShowAdvancedCreate(Boolean(initialDraft));
    if (bot) {
      const norm = normalizeBotProfile(bot);
      setName(norm.name);
      setRolePrompt(norm.rolePrompt ?? '');
      setSystemInstructions(stripEquippedAppsBlock(norm.systemInstructions));
      setDefaultHarness(norm.defaultHarness || 'claude-code');
      setDefaultModel(norm.defaultModel ?? '');
      setCustomModelMode(false);
      setEmoji(norm.avatar.emoji ?? '');
      setColor(norm.avatar.color || 'slate');
      setStatus(norm.avatar.status);
      setPermissionPolicy(norm.capabilities.permissionPolicy);
      setLinkedWorkspace(norm.avatar.linkedWorkspace ?? '');
      setMemoryEnabled(norm.capabilities.memoryEnabled);
      setFallbackModels(norm.capabilities.fallbackModels ?? []);
      setAllowedTools(norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search']);
      setAllowedMcpServers(norm.capabilities.allowedMcpServers ?? []);
      setEquippedAppIds(norm.capabilities.equippedAppIds ?? []);
      setInputHandoffEnabled(norm.capabilities.inputHandoffEnabled !== false);
      setSelectedSkills(norm.skills);
      setStarterPrompts(norm.avatar.starterPrompts);
      lastSavedJsonRef.current = JSON.stringify(
        buildBotUpsertPayload({
          name: norm.name,
          rolePrompt: norm.rolePrompt ?? '',
          systemInstructions: norm.systemInstructions ?? '',
          defaultHarness: norm.defaultHarness || 'codex',
          defaultModel: norm.defaultModel ?? '',
          emoji: norm.avatar.emoji ?? null,
          color: norm.avatar.color || 'slate',
          status: norm.avatar.status,
          canonicalSessionId: norm.avatar.canonicalSessionId,
          linkedWorkspace: norm.avatar.linkedWorkspace ?? null,
          starterPrompts: norm.avatar.starterPrompts,
          skills: norm.skills,
          permissionPolicy: norm.capabilities.permissionPolicy,
          memoryEnabled: norm.capabilities.memoryEnabled,
          fallbackModels: norm.capabilities.fallbackModels ?? [],
          allowedTools: norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search'],
          allowedMcpServers: norm.capabilities.allowedMcpServers ?? [],
          equippedAppIds: norm.capabilities.equippedAppIds ?? [],
          inputHandoffEnabled: norm.capabilities.inputHandoffEnabled !== false,
          pinned: norm.avatar.pinned,
          hidden: norm.avatar.hidden,
        }),
      );
    } else {
      const randEmoji = QUICK_EMOJIS[Math.floor(Math.random() * QUICK_EMOJIS.length)];
      const randColor = QUICK_COLORS[Math.floor(Math.random() * QUICK_COLORS.length)];
      setName(initialDraft?.name ?? '');
      setRolePrompt(initialDraft?.rolePrompt ?? '');
      setSystemInstructions(stripEquippedAppsBlock(initialDraft?.systemInstructions));
      setDefaultHarness(
        initialDraft?.defaultHarness ??
          pickDefaultReadyHarness(cliHarnesses, readLocalCliPrefs(), 'codex'),
      );
      setDefaultModel('');
      setCustomModelMode(false);
      setEmoji(initialDraft?.emoji ?? randEmoji);
      setColor(initialDraft?.color ?? randColor);
      setStatus('active');
      setPermissionPolicy(initialDraft?.permissionPolicy ?? 'default');
      setLinkedWorkspace('');
      setMemoryEnabled(true);
      setFallbackModels([]);
      setAllowedTools(['shell', 'files', 'git', 'search']);
      setAllowedMcpServers([]);
      setEquippedAppIds([]);
      setInputHandoffEnabled(true);
      setSelectedSkills([]);
      setStarterPrompts(initialDraft?.starterPrompts ?? []);
      lastSavedJsonRef.current = null;
    }
    setSkillFilterQuery('');
    setSkillsExpanded(false);
    setPluginsExpanded(false);
    setNewStarter('');
  }, [open, bot, initialDraft]);

  const modelOptions = useMemo(
    () =>
      buildBotModelOptions({
        localModels,
        knownModels,
        labels: {
          followDefault: t('bots.drawer.modelFollowDefault'),
          localTag: t('bots.drawer.modelLocalTag'),
          customOption: t('bots.drawer.modelCustomOption'),
        },
      }),
    [localModels, knownModels, t],
  );

  const selectedModelOption = useMemo(() => {
    if (customModelMode) return '__custom__';
    if (!defaultModel.trim()) return '';
    const match = modelOptions.find(
      (opt) => opt.value !== '__custom__' && opt.value.toLowerCase() === defaultModel.trim().toLowerCase(),
    );
    return match ? match.value : '__custom__';
  }, [customModelMode, defaultModel, modelOptions]);

  const duplicateName = useMemo(
    () => isDuplicateBotName(name, existingBotNames, bot?.name ?? null),
    [name, existingBotNames, bot],
  );

  const currentPayloadJson = useMemo(() => {
    if (!bot) return null;
    const norm = normalizeBotProfile(bot);
    return JSON.stringify(
      buildBotUpsertPayload({
        name,
        rolePrompt,
        systemInstructions:
          equippedAppIds.length > 0
            ? upsertEquippedAppsBlock(systemInstructions, resolveScenarioApps(equippedAppIds), isZh)
            : systemInstructions,
        defaultHarness,
        defaultModel,
        emoji: emoji || null,
        color,
        status,
        canonicalSessionId: norm.avatar.canonicalSessionId,
        linkedWorkspace: linkedWorkspace || null,
        starterPrompts,
        skills: selectedSkills,
        permissionPolicy,
        memoryEnabled,
        fallbackModels,
        allowedTools,
        allowedMcpServers,
        equippedAppIds,
        inputHandoffEnabled,
        pinned: norm.avatar.pinned,
        hidden: norm.avatar.hidden,
      }),
    );
  }, [
    bot,
    name,
    rolePrompt,
    systemInstructions,
    defaultHarness,
    defaultModel,
    emoji,
    color,
    status,
    linkedWorkspace,
    starterPrompts,
    selectedSkills,
    permissionPolicy,
    memoryEnabled,
    fallbackModels,
    allowedTools,
    allowedMcpServers,
    equippedAppIds,
    inputHandoffEnabled,
  ]);

  useEffect(() => {
    if (!open || !bot || !currentPayloadJson || duplicateName || !name.trim()) return;
    if (lastSavedJsonRef.current === null || currentPayloadJson === lastSavedJsonRef.current) return;
    if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
    setSaveState('saving');
    autosaveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        try {
          await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, {
            method: 'PUT',
            body: currentPayloadJson,
          });
          lastSavedJsonRef.current = currentPayloadJson;
          setSaveState('saved');
          setError(null);
          window.dispatchEvent(new Event('mateone:bots-updated'));
          await onSaved();
        } catch (e) {
          setSaveState('error');
          setError(e instanceof Error ? e.message : 'Autosave failed');
        }
      })();
    }, 800);
    return () => {
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [open, bot, currentPayloadJson, duplicateName, name, onSaved]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDelete) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmDelete, onClose]);

  if (!open) return null;

  const icon = findIcon(emoji);
  const buildPayload = (overrideStatus?: BotStatus, overrideName?: string) =>
    buildBotUpsertPayload({
      name: overrideName ?? name,
      rolePrompt,
      systemInstructions:
        equippedAppIds.length > 0
          ? upsertEquippedAppsBlock(systemInstructions, resolveScenarioApps(equippedAppIds), isZh)
          : systemInstructions,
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
      allowedMcpServers,
      equippedAppIds,
      inputHandoffEnabled,
      pinned: bot ? normalizeBotProfile(bot).avatar.pinned : false,
      hidden: bot ? normalizeBotProfile(bot).avatar.hidden : false,
    });

  const handleSave = async (startChatAfterCreate = false) => {
    if (!name.trim() || duplicateName) return;
    if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
    setSaving(true);
    setSaveState('saving');
    setError(null);
    try {
      const payload = buildPayload();
      if (bot) {
        const body = JSON.stringify(payload);
        await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, {
          method: 'PUT',
          body,
        });
        lastSavedJsonRef.current = body;
        setSaveState('saved');
        window.dispatchEvent(new Event('mateone:bots-updated'));
        await onSaved();
        onClose();
      } else {
        const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        window.dispatchEvent(new Event('mateone:bots-updated'));
        await onSaved();
        onClose();
        if (startChatAfterCreate && onCreatedAndChat) {
          onCreatedAndChat(created);
        }
      }
    } catch (e) {
      setSaveState('error');
      setError(e instanceof Error ? e.message : 'Failed to save companion');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!bot) return;
    setSaving(true);
    try {
      const nextName = availableBotName(name.trim(), existingBotNames);
      const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(buildPayload('active', nextName)),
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
      toolsJson: JSON.stringify({ permissionPolicy, memoryEnabled, equippedAppIds }),
    });
    const md = exportBotToMarkdown(norm);
    void copyTextToClipboard(md);
    setCopiedMd(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => setCopiedMd(false), 1800);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name.trim() || 'companion').replace(/\s+/g, '-').toLowerCase()}.md`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDelete = async () => {
    if (!bot || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/bots/${encodeURIComponent(bot.id)}`, { method: 'DELETE' });
      window.dispatchEvent(new Event('mateone:bots-updated'));
      setConfirmDelete(false);
      await onDeleted();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('bots.drawer.deleteFailed'));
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
                {bot ? t('bots.drawer.subtitle') : t('companionUx.drawer.quickSubtitle')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {bot && saveState !== 'idle' && (
              <span
                data-testid="bot-drawer-save-status"
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor:
                    saveState === 'error'
                      ? 'rgba(239,68,68,0.14)'
                      : saveState === 'saved'
                        ? 'rgba(16,185,129,0.14)'
                        : 'var(--mo-pill-bg)',
                  color:
                    saveState === 'error'
                      ? '#ef4444'
                      : saveState === 'saved'
                        ? '#059669'
                        : 'var(--mo-fg-muted)',
                }}
              >
                {saveState === 'saving'
                  ? t('companionUx.drawer.saving')
                  : saveState === 'saved'
                    ? t('companionUx.drawer.autoSaved')
                    : t('companionUx.drawer.saveFailed')}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {bot && (
          <div className="shrink-0 overflow-x-auto border-b px-5 py-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
            <UiSegmentedControl
              value={activeTab}
              onChange={(v) => setActiveTab(v as 'profile' | 'engine' | 'workspace' | 'memory')}
              options={[
                { id: 'profile', label: t('companionUx.drawer.tabProfile'), testId: 'bot-drawer-tab-profile' },
                { id: 'engine', label: t('companionUx.drawer.tabEngine'), testId: 'bot-drawer-tab-engine' },
                { id: 'workspace', label: t('companionUx.drawer.tabWorkspace'), testId: 'bot-drawer-tab-workspace' },
                { id: 'memory', label: t('companionUx.drawer.tabMemory'), testId: 'bot-drawer-tab-memory' },
              ]}
            />
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
              {error}
            </div>
          )}

          {!bot && !showAdvancedCreate && (
            <div className="flex flex-wrap gap-1.5">
              {COMPANION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setName(t(`bots.tpl.${tpl.id}.name`));
                    setRolePrompt(t(`bots.tpl.${tpl.id}.role`));
                    setSystemInstructions(tpl.instructions);
                    setDefaultHarness(tpl.harness);
                    setEmoji(tpl.emoji);
                    setColor(tpl.color);
                    setPermissionPolicy(tpl.permissionPolicy);
                    setStarterPrompts([
                      t(`bots.tpl.${tpl.id}.starter1`),
                      t(`bots.tpl.${tpl.id}.starter2`),
                    ]);
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <span>{tpl.emoji}</span>
                  <span>{t(`bots.tpl.${tpl.id}.name`)}</span>
                </button>
              ))}
            </div>
          )}

          {/* Section 1: Identity & Avatar */}
          {(!bot || activeTab === 'profile') && (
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
                  data-testid="bot-drawer-name-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('bots.drawer.namePlaceholder')}
                />
                {duplicateName && (
                  <div
                    data-testid="bot-drawer-dup-warning"
                    className="flex items-center gap-1 pt-0.5 text-[11px] text-amber-600 dark:text-amber-400"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span>{t('companionUx.drawer.dupNameWarning')}</span>
                  </div>
                )}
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
                data-testid="bot-drawer-role-input"
                value={rolePrompt}
                onChange={(e) => setRolePrompt(e.target.value)}
                placeholder={t('bots.drawer.rolePlaceholder')}
              />
            </label>

            {!bot && (
              <button
                type="button"
                data-testid="bot-toggle-advanced-btn"
                onClick={() => setShowAdvancedCreate((v) => !v)}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {showAdvancedCreate ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                <span>
                  {showAdvancedCreate
                    ? t('companionUx.drawer.hideAdvanced')
                    : t('companionUx.drawer.showAdvanced')}
                </span>
              </button>
            )}
          </section>
          )}

          {/* Section 2: Harness, Model & Execution Policy */}
          {((!bot && showAdvancedCreate) || (bot && activeTab === 'engine')) && (
          <section className={`space-y-3 ${!bot ? 'border-t pt-4' : ''}`} style={{ borderColor: 'var(--mo-border-default)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('bots.drawer.sec2')}
              </h3>
              {bot && (
                <CompanionQuickTestButton
                  bot={bot}
                  cliHarnesses={cliHarnesses}
                  localModels={localModels}
                  providers={enabledProviders}
                />
              )}
            </div>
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
                  options={buildReadyHarnessOptions(cliHarnesses, readLocalCliPrefs(), {
                    ready: t('cli.status.ready'),
                    authNeeded: t('cli.status.authNeeded'),
                    notInstalled: t('cli.status.notInstalled'),
                  }).map((opt) => ({
                    value: opt.value,
                    label: opt.label,
                  }))}
                />
              </label>
              <div className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.drawer.modelLabel')}
                </span>
                <div data-testid="bot-drawer-model-select">
                  <UiSelect
                    variant="field"
                    ariaLabel={t('bots.drawer.modelLabel')}
                    value={selectedModelOption}
                    onChange={(val) => {
                      if (val === '__custom__') {
                        setCustomModelMode(true);
                      } else {
                        setCustomModelMode(false);
                        setDefaultModel(val);
                      }
                    }}
                    options={modelOptions.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                  />
                </div>
                {selectedModelOption === '__custom__' && (
                  <UiInput
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                    placeholder={t('bots.drawer.modelCustomPlaceholder')}
                  />
                )}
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
              </div>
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
                placeholder="/path/to/your-repo"
                className="font-mono"
              />
            </label>

            <CompanionFallbackChainEditor
              primaryModel={defaultModel}
              fallbackModels={fallbackModels}
              availableModels={modelOptions}
              onChangePrimary={setDefaultModel}
              onChangeFallbacks={setFallbackModels}
            />
          </section>
          )}

          {/* Section 3: System Instructions & Starters */}
          {((!bot && showAdvancedCreate) || (bot && activeTab === 'profile')) && (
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
          </section>
          )}

          {/* Section 4: Capabilities, Workspace & Lifecycle */}
          {((!bot && showAdvancedCreate) || (bot && activeTab === 'workspace')) && (
          <section className={`space-y-3 ${!bot ? 'border-t pt-4' : ''}`} style={{ borderColor: 'var(--mo-border-default)' }}>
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

            {equippedAppIds.length > 0 && (
              <div data-testid="bot-drawer-equipped-apps" className="space-y-1.5">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('bots.equippedApps')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {equippedAppIds.map((appId) => {
                    const app = getScenarioAppById(appId);
                    const label = app ? getAppDisplayName(app, isZh) : appId;
                    return (
                      <span
                        key={appId}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {app && <span>{app.emoji}</span>}
                        <span>{label}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEquippedAppIds((prev) => prev.filter((id) => id !== appId))
                          }
                          className="mo-hover ml-0.5 inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={t('apps.unequip')}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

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

            {installedPlugins.length > 0 && (() => {
              const pluginItems = installedPlugins.map((pl) => ({
                id: pl.pluginId,
                label: pl.name || pl.pluginId,
                checked: allowedMcpServers.includes(pl.pluginId),
              }));
              const folded = sortAndFoldCapabilities(pluginItems, {
                expanded: pluginsExpanded,
                foldLimit: 6,
              });
              return (
                <div data-testid="bot-drawer-plugins-section" className="space-y-1.5">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('bots.drawer.pluginsLabel')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {folded.shown.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        title={item.id}
                        onClick={() =>
                          setAllowedMcpServers((prev) =>
                            item.checked
                              ? prev.filter((x) => x !== item.id)
                              : [...prev, item.id],
                          )
                        }
                        className="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                        style={{
                          backgroundColor: item.checked ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                          color: item.checked ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                          borderColor: item.checked ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                        }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  {(folded.hiddenCount > 0 || pluginsExpanded) && (
                    <button
                      type="button"
                      onClick={() => setPluginsExpanded((v) => !v)}
                      className="cursor-pointer text-[11px] font-medium hover:underline"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {pluginsExpanded
                        ? t('bots.drawer.collapseLess')
                        : t('bots.drawer.expandMore', { count: folded.hiddenCount })}
                    </button>
                  )}
                </div>
              );
            })()}

            <BotExternalMcpPicker
              servers={externalMcpServers}
              selectedIds={allowedMcpServers}
              onToggle={(id) =>
                setAllowedMcpServers((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                )
              }
            />

            {mergedSkills.length > 0 && (() => {
              const skillItems = mergedSkills.map((sk) => ({
                id: sk.id,
                slug: sk.slug,
                label: sk.name,
                checked: selectedSkills.includes(sk.id) || selectedSkills.includes(sk.slug),
              }));
              const folded = sortAndFoldCapabilities(skillItems, {
                query: skillFilterQuery,
                expanded: skillsExpanded,
                foldLimit: 6,
              });
              return (
                <div data-testid="bot-drawer-skills-section" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {t('bots.drawer.skillsLabel')}
                    </span>
                    {mergedSkills.length > 6 && (
                      <div className="w-40">
                        <UiInput
                          value={skillFilterQuery}
                          onChange={(e) => setSkillFilterQuery(e.target.value)}
                          placeholder={t('bots.drawer.skillsFilterPlaceholder')}
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {folded.shown.map((sk) => (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() =>
                          setSelectedSkills((prev) =>
                            sk.checked
                              ? prev.filter((x) => x !== sk.id && x !== sk.slug)
                              : [...prev, sk.id],
                          )
                        }
                        className="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                        style={{
                          backgroundColor: sk.checked ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                          color: sk.checked ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                          borderColor: sk.checked ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                        }}
                      >
                        {sk.label}
                      </button>
                    ))}
                  </div>
                  {!skillFilterQuery.trim() && (folded.hiddenCount > 0 || skillsExpanded) && (
                    <button
                      type="button"
                      onClick={() => setSkillsExpanded((v) => !v)}
                      className="cursor-pointer text-[11px] font-medium hover:underline"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {skillsExpanded
                        ? t('bots.drawer.collapseLess')
                        : t('bots.drawer.expandMore', { count: folded.hiddenCount })}
                    </button>
                  )}
                </div>
              );
            })()}

            {bot && (
              <div
                data-testid="bot-drawer-lifecycle-card"
                className="space-y-2.5 rounded-xl border p-3"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                }}
              >
                <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('bots.drawer.lifecycleTitle')}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStatus((s) => (s === 'paused' ? 'active' : 'paused'))}
                      className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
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
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                    >
                      <CopyPlus className="h-3 w-3" />
                      <span>{t('bots.drawer.duplicate')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMd}
                      className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                    >
                      {copiedMd ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                      <span>
                        {copiedMd ? t('bots.drawer.copiedMd') : t('bots.drawer.exportMd')}
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="bot-drawer-delete-trigger"
                    onClick={() => {
                      setError(null);
                      setConfirmDelete(true);
                    }}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-red-500/30 px-3 text-[11px] text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t('bots.drawer.delete')}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
          )}

          {/* Section 5: Isolated Memory & IM Channels */}
          {bot && activeTab === 'memory' && (
          <section className="space-y-3">
            <CompanionMemoryPanel
              botId={bot.id}
              botName={name}
              rolePrompt={rolePrompt}
              systemInstructions={systemInstructions}
            />
            <div
              data-testid="bot-drawer-history-card"
              className="space-y-2 rounded-xl border p-3"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('companionHistory.title', { name: name || bot.name })}
              </div>
              <CompanionHistoryList
                bot={bot}
                onSelectSession={(sid) => {
                  onClose();
                  onOpenSession?.(sid);
                }}
              />
            </div>
            <CompanionImBindingPanel botId={bot.id} />
          </section>
          )}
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
            {!bot && onCreatedAndChat && (
              <button
                type="button"
                data-testid="bot-quick-create-chat-btn"
                disabled={!name.trim() || duplicateName || saving}
                onClick={() => void handleSave(true)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t('companionUx.drawer.createAndChatBtn')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={!name.trim() || duplicateName || saving}
              onClick={() => void handleSave(false)}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45 ${
                !bot && onCreatedAndChat ? 'mo-hover border' : ''
              }`}
              style={
                !bot && onCreatedAndChat
                  ? { borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }
                  : { backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }
              }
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
      {bot && (
        <UiModal
          open={confirmDelete}
          onClose={() => {
            if (!saving) setConfirmDelete(false);
          }}
          title={t('bots.drawer.deleteDialogTitle', { name: name || bot.name })}
          size="md"
          footer={
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(false)}
                className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium disabled:opacity-45"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {t('bots.cancel')}
              </button>
              <button
                type="button"
                data-testid="bot-drawer-delete-confirm"
                disabled={saving}
                onClick={() => void handleDelete()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-red-500 px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('bots.drawer.confirmDelete')}</span>
              </button>
            </>
          }
        >
          <div data-testid="bot-delete-confirm-modal" className="space-y-3 text-xs leading-relaxed">
            <p style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('bots.drawer.deleteDialogDesc', { name: name || bot.name })}
            </p>
            {error && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-500">
                {error}
              </div>
            )}
          </div>
        </UiModal>
      )}
    </div>,
    document.body,
  );
}
