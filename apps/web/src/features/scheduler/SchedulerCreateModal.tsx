import { useEffect, useMemo, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, FolderOpen, Plus, Terminal, Zap } from 'lucide-react';
import { UiInput, UiModal, UiSelect, UiTextarea } from '../../components/ui';
import { useI18n } from '../../i18n';
import { probeLocalServices, type LocalCliHarnessInfo } from '../../lib/localRuntime';
import {
  buildReadyHarnessOptions,
  isCliHarnessReady,
  pickDefaultReadyHarness,
} from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { ProjectFolderDialog } from '../workspace/ProjectFolderDialog';
import { getStoredWorkspaceRoot } from '../workspace/workspaceTypes';
import {
  buildCronFromVisual,
  DEFAULT_VISUAL_CADENCE,
  humanizeCron,
  parseCronToVisual,
  type VisualCadenceKind,
  type VisualCadenceState,
} from './schedulerCronHumanizer';

export interface SchedulerFormPayload {
  name: string;
  cronExpr: string;
  agentKind: string;
  executionMode: 'agent' | 'script';
  workingDir: string;
  promptOrCommand: string;
  model?: string;
  credentialMode?: 'native' | 'bridge';
  permissionMode?: 'plan' | 'acceptEdits' | 'default';
  reasoningEffort?: string;
  persistentSession?: boolean;
  preRunHook?: string;
  silentWhenIdle?: boolean;
  useWorktree?: boolean;
}

export interface SchedulerCreateModalProps {
  open: boolean;
  editingId: string | null;
  fromTemplate?: boolean;
  initialValues?: Partial<SchedulerFormPayload> | null;
  onClose: () => void;
  onSubmit: (payload: SchedulerFormPayload) => Promise<void>;
}

const DELAY_PRESETS = [2, 5, 15, 30];
const INTERVAL_PRESETS = [5, 15, 30, 60];
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const FALLBACK_ENGINES = [
  { value: 'codex', label: 'Codex CLI' },
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'taiyi', label: 'Taiyi' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'gemini-cli', label: 'Gemini CLI' },
  { value: 'kimi-code', label: 'Kimi Code' },
  { value: 'pi', label: 'Pi' },
  { value: 'agentscope', label: 'AgentScope' },
];

export function SchedulerCreateModal({
  open,
  editingId,
  fromTemplate = false,
  initialValues,
  onClose,
  onSubmit,
}: SchedulerCreateModalProps) {
  const { t, locale } = useI18n();
  const [name, setName] = useState('');
  const [executionMode, setExecutionMode] = useState<'agent' | 'script'>('agent');
  const [agentKind, setAgentKind] = useState('codex');
  const [workingDir, setWorkingDir] = useState('.');
  const [promptOrCommand, setPromptOrCommand] = useState('');
  const [visual, setVisual] = useState<VisualCadenceState>(DEFAULT_VISUAL_CADENCE);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [model, setModel] = useState('');
  const [credentialMode, setCredentialMode] = useState<'native' | 'bridge'>('native');
  const [permissionMode, setPermissionMode] = useState<'plan' | 'acceptEdits' | 'default'>('plan');
  const [persistentSession, setPersistentSession] = useState(false);
  const [silentWhenIdle, setSilentWhenIdle] = useState(false);
  const [useWorktree, setUseWorktree] = useState(false);
  const [preRunHook, setPreRunHook] = useState('');
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [harnesses, setHarnesses] = useState<LocalCliHarnessInfo[]>([]);

  const resolvePreferredEngine = (
    list: LocalCliHarnessInfo[],
    requested: string | undefined,
    allowFallback: boolean,
  ): string => {
    const prefs = readLocalCliPrefs();
    if (!requested) {
      return list.length > 0 ? pickDefaultReadyHarness(list, prefs, 'codex') : 'codex';
    }
    if (!allowFallback || list.length === 0) return requested;
    const matched = list.find((h) => h.kind === requested);
    if (matched && isCliHarnessReady(matched, prefs)) return requested;
    return pickDefaultReadyHarness(list, prefs, requested);
  };

  useEffect(() => {
    let cancelled = false;
    void probeLocalServices()
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.harnesses) ? res.harnesses : [];
        if (list.length > 0) setHarnesses(list);
      })
      .catch(() => {
        // fail open with fallback options
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const storedRoot = getStoredWorkspaceRoot();
    const defaultDir = editingId
      ? (initialValues?.workingDir ?? '.')
      : initialValues?.workingDir && initialValues.workingDir !== '.'
        ? initialValues.workingDir
        : storedRoot && storedRoot !== '.'
          ? storedRoot
          : '.';

    const shouldFallbackEngine = !editingId && (fromTemplate || !initialValues?.agentKind);

    setName(initialValues?.name ?? '');
    setExecutionMode(initialValues?.executionMode === 'script' ? 'script' : 'agent');
    setAgentKind(resolvePreferredEngine(harnesses, initialValues?.agentKind, shouldFallbackEngine));
    setWorkingDir(defaultDir);
    setPromptOrCommand(initialValues?.promptOrCommand ?? '');
    setVisual(
      initialValues?.cronExpr
        ? parseCronToVisual(initialValues.cronExpr)
        : { ...DEFAULT_VISUAL_CADENCE, kind: 'daily' },
    );

    const nextModel = initialValues?.model ?? '';
    const nextCred: 'native' | 'bridge' =
      initialValues?.credentialMode === 'bridge' ? 'bridge' : 'native';
    const nextPerm: 'plan' | 'acceptEdits' | 'default' =
      initialValues?.permissionMode === 'acceptEdits' || initialValues?.permissionMode === 'default'
        ? initialValues.permissionMode
        : 'plan';
    const nextPersistent = Boolean(initialValues?.persistentSession);
    const nextSilent = Boolean(initialValues?.silentWhenIdle);
    const nextWorktree = Boolean(initialValues?.useWorktree);
    const nextHook = initialValues?.preRunHook ?? '';

    setModel(nextModel);
    setCredentialMode(nextCred);
    setPermissionMode(nextPerm);
    setPersistentSession(nextPersistent);
    setSilentWhenIdle(nextSilent);
    setUseWorktree(nextWorktree);
    setPreRunHook(nextHook);
    setOptionsOpen(
      Boolean(
        nextModel ||
          nextCred !== 'native' ||
          nextPerm !== 'plan' ||
          nextPersistent ||
          nextSilent ||
          nextWorktree ||
          nextHook,
      ),
    );

    let cancelled = false;
    void probeLocalServices()
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.harnesses) ? res.harnesses : [];
        if (list.length > 0) {
          setHarnesses(list);
          if (shouldFallbackEngine) {
            setAgentKind(resolvePreferredEngine(list, initialValues?.agentKind, true));
          }
        }
      })
      .catch(() => {
        // fail open with fallback options
      });
    return () => {
      cancelled = true;
    };
  }, [open, editingId, fromTemplate, initialValues]);

  const engineOptions = useMemo(() => {
    if (harnesses.length === 0) return FALLBACK_ENGINES;
    return buildReadyHarnessOptions(harnesses, readLocalCliPrefs(), {
      ready: t('cli.status.ready'),
      authNeeded: t('cli.status.authNeeded'),
      notInstalled: t('cli.status.notInstalled'),
    });
  }, [harnesses, t]);

  const computedCron = useMemo(() => buildCronFromVisual(visual), [visual]);
  const previewHuman = useMemo(
    () => humanizeCron(computedCron, locale, t),
    [computedCron, locale, t],
  );

  const toggleWeekday = (day: number) => {
    setVisual((prev) => {
      const exists = prev.weekdays.includes(day);
      const next = exists
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day];
      return { ...prev, weekdays: next.length > 0 ? next : [day] };
    });
  };

  const handleSave = async () => {
    if (!name.trim() || !computedCron.trim() || !promptOrCommand.trim() || saving) return;
    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        cronExpr: computedCron.trim(),
        agentKind: executionMode === 'script' ? 'native' : agentKind,
        executionMode,
        workingDir: workingDir.trim() || '.',
        promptOrCommand: promptOrCommand.trim(),
        model: executionMode === 'agent' ? model.trim() : '',
        credentialMode: executionMode === 'agent' ? credentialMode : 'native',
        permissionMode: executionMode === 'agent' ? permissionMode : 'plan',
        persistentSession: executionMode === 'agent' ? persistentSession : false,
        silentWhenIdle: executionMode === 'agent' ? silentWhenIdle : false,
        useWorktree,
        preRunHook: preRunHook.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  const cadenceTabs: Array<{ id: VisualCadenceKind; label: string }> = [
    { id: 'delay', label: t('scheduler.cadence.delay') },
    { id: 'daily', label: t('scheduler.cadence.daily') },
    { id: 'weekly', label: t('scheduler.cadence.weekly') },
    { id: 'interval', label: t('scheduler.cadence.interval') },
    { id: 'custom', label: t('scheduler.cadence.custom') },
  ];

  return (
    <>
      <UiModal
        open={open}
        onClose={onClose}
        mobileSheet
        size="lg"
        title={editingId ? t('scheduler.editModalTitle') : t('scheduler.newModalTitle')}
        subtitle={t('scheduler.modalSubtitle')}
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              data-testid="scheduler-modal-submit"
              disabled={!name.trim() || !computedCron.trim() || !promptOrCommand.trim() || saving}
              onClick={() => void handleSave()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{editingId ? t('common.save') : t('scheduler.createAutomation')}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {/* 1. Task Name */}
          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.nameLabel')}
            </span>
            <UiInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('scheduler.namePlaceholder')}
            />
          </label>

          {/* 2. Execution Mode Visual Cards */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.execModeLabel')}
            </span>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                data-testid="scheduler-mode-agent"
                onClick={() => setExecutionMode('agent')}
                className="mo-hover flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: executionMode === 'agent' ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor:
                    executionMode === 'agent' ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                }}
              >
                <Bot
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{
                    color: executionMode === 'agent' ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('scheduler.modeAgentShort')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('scheduler.modeAgentDesc')}
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid="scheduler-mode-script"
                onClick={() => setExecutionMode('script')}
                className="mo-hover flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: executionMode === 'script' ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor:
                    executionMode === 'script' ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                }}
              >
                <Terminal
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{
                    color: executionMode === 'script' ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('scheduler.modeScriptShort')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('scheduler.modeScriptDesc')}
                  </span>
                </span>
              </button>
            </div>
          </div>

          {/* 3. Engine Picker (only for AI Agent tasks!) */}
          {executionMode === 'agent' && (
            <label className="block space-y-1.5" data-testid="scheduler-engine-row">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('scheduler.harnessLabel')}
              </span>
              <UiSelect
                variant="field"
                ariaLabel={t('scheduler.harnessLabel')}
                value={agentKind}
                onChange={setAgentKind}
                options={engineOptions}
              />
            </label>
          )}

          {/* 4. Visual Schedule Builder */}
          <div className="space-y-2" data-testid="scheduler-cadence-builder">
            <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.cadenceLabel')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {cadenceTabs.map((tab) => {
                const active = visual.kind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`scheduler-cadence-${tab.id}`}
                    onClick={() => setVisual((prev) => ({ ...prev, kind: tab.id }))}
                    className="h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {visual.kind === 'delay' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {DELAY_PRESETS.map((mins) => {
                  const active = visual.delayMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setVisual((prev) => ({ ...prev, delayMinutes: mins }))}
                      className="mo-hover h-7 cursor-pointer rounded-lg border px-2.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                        borderColor: active ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {t('scheduler.delayMinBtn', { n: mins })}
                    </button>
                  );
                })}
              </div>
            )}

            {visual.kind === 'daily' && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="time"
                  value={visual.timeHHMM}
                  onChange={(e) => setVisual((prev) => ({ ...prev, timeHHMM: e.target.value }))}
                  className="h-8 rounded-lg border px-2.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                />
              </div>
            )}

            {visual.kind === 'weekly' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="flex flex-wrap gap-1">
                  {WEEKDAY_ORDER.map((d) => {
                    const active = visual.weekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleWeekday(d)}
                        className="mo-hover h-7 min-w-[34px] cursor-pointer rounded-lg border px-2 text-[11px] font-medium"
                        style={{
                          backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                          borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                          color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                        }}
                      >
                        {t(`scheduler.weekday.${d}`)}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="time"
                  value={visual.timeHHMM}
                  onChange={(e) => setVisual((prev) => ({ ...prev, timeHHMM: e.target.value }))}
                  className="h-8 rounded-lg border px-2.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                />
              </div>
            )}

            {visual.kind === 'interval' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {INTERVAL_PRESETS.map((mins) => {
                  const active = visual.intervalMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setVisual((prev) => ({ ...prev, intervalMinutes: mins }))}
                      className="mo-hover h-7 cursor-pointer rounded-lg border px-2.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                        borderColor: active ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {mins === 60
                        ? t('scheduler.cron.hourly')
                        : t('scheduler.human.everyNMin', { n: mins })}
                    </button>
                  );
                })}
              </div>
            )}

            {visual.kind === 'custom' && (
              <UiInput
                value={visual.customCron}
                onChange={(e) => setVisual((prev) => ({ ...prev, customCron: e.target.value }))}
                placeholder="*/15 * * * *"
                className="font-mono"
              />
            )}

            <div
              data-testid="scheduler-cron-preview"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Zap className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
              <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {previewHuman}
              </span>
              <span className="opacity-60">·</span>
              <code className="font-mono text-[10.5px] opacity-80">{computedCron || '—'}</code>
            </div>
          </div>

          {/* 5. Prompt or Command */}
          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {executionMode === 'script'
                ? t('scheduler.scriptFieldLabel')
                : t('scheduler.promptFieldLabel')}
            </span>
            <UiTextarea
              rows={4}
              value={promptOrCommand}
              onChange={(e) => setPromptOrCommand(e.target.value)}
              placeholder={
                executionMode === 'script'
                  ? 'git status -s'
                  : t('scheduler.promptFieldPlaceholder')
              }
            />
          </label>

          {/* 6. Single Working Directory Row with Folder Picker */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.workingDirLabel')}
            </span>
            <div className="flex items-center gap-2">
              <UiInput
                data-testid="scheduler-working-dir-input"
                value={workingDir}
                onChange={(e) => setWorkingDir(e.target.value)}
                placeholder="."
                className="min-w-0 flex-1 font-mono"
              />
              <button
                type="button"
                data-testid="scheduler-pick-dir-btn"
                onClick={() => setFolderPickerOpen(true)}
                className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>{t('scheduler.pickDirBtn')}</span>
              </button>
            </div>
          </div>

          {/* 7. Collapsible Execution & Isolation Options */}
          <div
            className="rounded-xl border"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <button
              type="button"
              data-testid="scheduler-options-toggle"
              aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left font-medium"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <span>{t('scheduler.options.toggle')}</span>
              {optionsOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>

            {optionsOpen && (
              <div
                className="space-y-3 border-t p-3.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {executionMode === 'agent' && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                          {t('scheduler.options.permissionLabel')}
                        </span>
                        <UiSelect
                          variant="field"
                          ariaLabel={t('scheduler.options.permissionLabel')}
                          value={permissionMode}
                          onChange={(v) =>
                            setPermissionMode(
                              v === 'acceptEdits' || v === 'default' ? v : 'plan',
                            )
                          }
                          options={[
                            { value: 'plan', label: t('scheduler.options.permPlan') },
                            { value: 'acceptEdits', label: t('scheduler.options.permAcceptEdits') },
                            { value: 'default', label: t('scheduler.options.permDefault') },
                          ]}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                          {t('scheduler.options.credentialLabel')}
                        </span>
                        <UiSelect
                          variant="field"
                          ariaLabel={t('scheduler.options.credentialLabel')}
                          value={credentialMode}
                          onChange={(v) => setCredentialMode(v === 'bridge' ? 'bridge' : 'native')}
                          options={[
                            { value: 'native', label: t('scheduler.options.credNative') },
                            { value: 'bridge', label: t('scheduler.options.credBridge') },
                          ]}
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {t('scheduler.options.modelLabel')}
                      </span>
                      <UiInput
                        data-testid="scheduler-model-input"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder={t('scheduler.options.modelPlaceholder')}
                        className="font-mono"
                      />
                    </label>

                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={persistentSession}
                        onChange={(e) => setPersistentSession(e.target.checked)}
                      />
                      <span>
                        <span className="block font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {t('scheduler.options.persistentSession')}
                        </span>
                        <span className="block text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('scheduler.options.persistentSessionDesc')}
                        </span>
                      </span>
                    </label>

                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={silentWhenIdle}
                        onChange={(e) => setSilentWhenIdle(e.target.checked)}
                      />
                      <span>
                        <span className="block font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {t('scheduler.options.silentWhenIdle')}
                        </span>
                        <span className="block text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('scheduler.options.silentWhenIdleDesc')}
                        </span>
                      </span>
                    </label>
                  </>
                )}

                <label className="block space-y-1">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('scheduler.options.preRunHookLabel')}
                  </span>
                  <UiInput
                    data-testid="scheduler-prehook-input"
                    value={preRunHook}
                    onChange={(e) => setPreRunHook(e.target.value)}
                    placeholder={t('scheduler.options.preRunHookPlaceholder')}
                    className="font-mono"
                  />
                </label>

                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={useWorktree}
                    onChange={(e) => setUseWorktree(e.target.checked)}
                  />
                  <span>
                    <span className="block font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t('scheduler.options.useWorktree')}
                    </span>
                    <span className="block text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('scheduler.options.useWorktreeDesc')}
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>
      </UiModal>

      <ProjectFolderDialog
        open={folderPickerOpen}
        onClose={() => setFolderPickerOpen(false)}
        currentPath={workingDir}
        onSelect={(next) => {
          setWorkingDir(next);
          setFolderPickerOpen(false);
        }}
      />
    </>
  );
}
