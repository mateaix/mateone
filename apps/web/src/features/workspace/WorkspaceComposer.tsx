import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUp,
  AtSign,
  Folder,
  Loader2,
  MessageSquare,
  Paperclip,
  Pin,
  Scale,
  Slash,
  Sparkles,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { cancelLocalCliTurn } from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import { saveLocalCliPref, type LocalCliPeerPref } from '../models/modelPrefs';
import {
  replaceTriggerRange,
  type AtResourceItem,
  type AttachedContextChip,
  type ComposerTrigger,
  type SkillSummary,
  type SlashCommandItem,
} from './composerPalette';
import { ComposerCapabilitiesPopover } from './ComposerCapabilitiesPopover';
import { ComposerProjectDriftBar } from '../projects/ComposerProjectDriftBar';
import { ComposerSquadBar } from './InlineSquadCard';
import { INLINE_SQUAD_LAUNCH_EVENT, type InlineSquadPresetId } from './inlineSquadPresets';
import { dispatchOpenCreateProject } from './InlineProjectCreateHost';
import {
  ALWAYS_ON_SKILLS_EVENT,
  detectCliTakeoverSuggestion,
  matchProactiveSkills,
  mergeCatalogWithBuiltinSkills,
  readAlwaysOnSkillSlugs,
  toggleAlwaysOnSkill,
} from './proactiveCapabilities';
import type { LiveMcpToolSummary, McpServerSummary } from './skillMcpContext';
import { ATTACH_CONTEXT_EVENT } from './useSkillMcpPalette';
import { AtMentionPopover, SlashCommandPopover } from './ComposerPalettes';
import { extractClipboardFiles } from './composerImages';
import { isLongPasteText } from './composerLongPaste';
import { detectPastedPathOrSessionLink } from './composerPathPaste';
import { useComposerPromptHistory } from './useComposerPromptHistory';
import {
  getImeGuardState,
  isImeKeyEvent,
  recordImeCompositionEnd,
  recordImeCompositionStart,
} from './imeGuard';
import { dispatchOpenLocalFile } from '../../lib/localPathLinks';
import { ComposerAttachmentTray, ComposerDropOverlay } from './ComposerAttachmentTray';
import { ImageLightboxModal } from './ImageLightboxModal';
import { PastedTextPreviewModal } from './PastedTextPreviewModal';
import { ProjectFolderDialog } from './ProjectFolderDialog';
import { isPureChatRoot } from './directoryBrowseAdapter';
import {
  EXTRA_DIRS_CHANGED_EVENT,
  addExtraDir,
  readExtraDirs,
  removeExtraDir,
} from './extraDirsStore';
import { QuickWorkspacePopover } from './QuickWorkspacePopover';
import { buildPkPresetMatchups } from './arenaMetrics';
import { HARNESS_OPTIONS } from './workspaceTypes';
import {
  mergeDictationTranscript,
  resolveVoiceComposerKeyAction,
} from './useVoiceDictation';
import { VoiceInputButton, type VoiceInputControlHandle } from './VoiceInputButton';
import { ComposerEffortControl, type ReasoningEffortLevel } from './ComposerEffortControl';
import { ComposerModesPopover } from './ComposerModesPopover';
import { ComposerPermissionPopover } from './ComposerPermissionPopover';
import {
  cycleWorkspacePermissionMode,
  normalizeWorkspacePermissionMode,
  type WorkspacePermissionMode,
} from './permissionModes';
import { UnifiedModelPickerPopover } from './UnifiedModelPickerPopover';
import {
  assessModelSwitchWindow,
  recordRecentModel,
} from './modelPickerState';
import { TRIGGER_CONTEXT_COMPACT_EVENT } from './contextCompaction';
import {
  COMPOSER_STEER_EVENT,
  readComposerDeliveryPrefs,
  resolveComposerEnterAction,
  type ComposerDeliveryPrefs,
} from './composerDeliveryPrefs';
import { SendDeliveryControls } from './SendDeliveryControls';
import { ComposerContextRing, getLatestContextUsage } from './ComposerContextRing';
import {
  START_COMPANION_PK_EVENT,
  consumePendingCompanionPk,
  peekPendingCompanionPk,
  type PendingCompanionPkPayload,
} from '../bots/CompanionPkPickerPopover';

export function shouldShowFreeLocalPill(params: {
  hasCliSelection: boolean;
  compareMode: boolean;
  modelSelection: string;
  selectedPriceTier?: string | null;
}): boolean {
  if (params.hasCliSelection || params.compareMode) return false;
  if (!params.modelSelection.startsWith('local::')) return false;
  if (params.modelSelection.startsWith('local::magpie::')) return false;
  if (params.selectedPriceTier && params.selectedPriceTier.toLowerCase() !== 'free') return false;
  return true;
}

export interface WorkspaceComposerProps {
  popoverPlacement: 'above' | 'below';
  t?: (key: string) => string;
  isZh?: boolean;
  trigger: ComposerTrigger;
  slashItems: SlashCommandItem[];
  atItems: AtResourceItem[];
  paletteIndex: number;
  setPaletteIndex: React.Dispatch<React.SetStateAction<number>>;
  onSelectSlash: (cmd: SlashCommandItem) => void;
  onSelectAt: (item: AtResourceItem) => void;
  draggingFiles: boolean;
  onDraggingFilesChange: (dragging: boolean) => void;
  onAttachLocalFiles: (files: FileList | File[] | null) => void;
  onAttachPastedText?: (text: string) => void;
  attachmentNotice?: string | null;
  onDismissAttachmentNotice?: () => void;
  quotedText: string | null;
  onClearQuote: () => void;
  attachedChips: AttachedContextChip[];
  companionRouteLabels?: Record<string, string>;
  onRemoveChip: (key: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (val: string, caret: number) => void;
  onCaretChange: (caret: number) => void;
  onSend: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onInsertComposerChar: (prefixChar: '/' | '@') => void;
  modelSelection: string;
  onModelSelectionChange: (val: string) => void;
  onModelSelectionApplied?: (nextVal: string, prevVal: string) => void;
  modelSourceOptions: UiSelectOption[];
  onOpenModelsSettings?: () => void;
  onQuickCompareWith?: (targetValue: string) => void;
  skills?: SkillSummary[];
  mcpServers?: McpServerSummary[];
  liveMcpTools?: LiveMcpToolSummary[];
  reasoningEffort?: ReasoningEffortLevel;
  availableEfforts?: ReasoningEffortLevel[];
  onReasoningEffortChange?: (next: ReasoningEffortLevel) => void;
  compareMode: boolean;
  onCompareModeChange: React.Dispatch<React.SetStateAction<boolean>>;
  compareSelection: string;
  onCompareSelectionChange: (val: string) => void;
  debateMode: boolean;
  onTogglePkMode: () => void;
  onToggleDebateMode: () => void;
  judgeSelection: string;
  onJudgeSelectionChange: (val: string) => void;
  cliPermissionMode: WorkspacePermissionMode;
  onSetCliPermissionMode: (mode: WorkspacePermissionMode) => void;
  cliCredentialMode: 'native' | 'bridge';
  onSetCliCredentialMode: (mode: 'native' | 'bridge') => void;
  onSetCliPrefsMap: (next: Record<string, LocalCliPeerPref>) => void;
  showCliOptions: boolean;
  onSetShowCliOptions: React.Dispatch<React.SetStateAction<boolean>>;
  showCwdEditor: boolean;
  onSetShowCwdEditor: React.Dispatch<React.SetStateAction<boolean>>;
  workspaceRoot: string;
  onWorkspaceRootChange: (next: string) => void;
  streaming: boolean;
  stopping?: boolean;
  onStopStream?: () => void;
  onQueueWhileStreaming?: () => void;
  onSteerWhileStreaming?: () => void;
  goalBannerNode?: ReactNode;
  queueBannerNode?: ReactNode;
  runtimeStatusNode?: ReactNode;
  activeCliTurnIdRef: RefObject<string | null>;
  abortRef: RefObject<AbortController | null>;
}

export function WorkspaceComposer(props: WorkspaceComposerProps) {
  const { t } = useI18n();
  const {
    popoverPlacement,
    trigger,
    slashItems,
    atItems,
    paletteIndex,
    setPaletteIndex,
    onSelectSlash,
    onSelectAt,
    draggingFiles,
    onDraggingFilesChange,
    onAttachLocalFiles,
    onAttachPastedText,
    attachmentNotice,
    onDismissAttachmentNotice,
    quotedText,
    onClearQuote,
    attachedChips,
    companionRouteLabels,
    onRemoveChip,
    textareaRef,
    draft,
    onDraftChange,
    onCaretChange,
    onSend,
    fileInputRef,
    onInsertComposerChar,
    modelSelection,
    onModelSelectionChange,
    onModelSelectionApplied,
    modelSourceOptions,
    onOpenModelsSettings,
    onQuickCompareWith,
    skills = [],
    mcpServers = [],
    liveMcpTools = [],
    reasoningEffort = 'auto',
    availableEfforts = ['auto', 'low', 'medium', 'high', 'xhigh'],
    onReasoningEffortChange,
    compareMode,
    onCompareModeChange,
    compareSelection,
    onCompareSelectionChange,
    debateMode,
    onTogglePkMode,
    onToggleDebateMode,
    judgeSelection,
    onJudgeSelectionChange,
    cliPermissionMode,
    onSetCliPermissionMode,
    cliCredentialMode,
    onSetCliCredentialMode,
    onSetCliPrefsMap,
    showCliOptions,
    onSetShowCliOptions,
    showCwdEditor,
    onSetShowCwdEditor,
    workspaceRoot,
    onWorkspaceRootChange,
    streaming,
    stopping = false,
    onStopStream,
    onQueueWhileStreaming,
    onSteerWhileStreaming,
    goalBannerNode,
    queueBannerNode,
    runtimeStatusNode,
    activeCliTurnIdRef,
    abortRef,
  } = props;

  const dragDepthRef = useRef(0);
  const cwdBtnRef = useRef<HTMLButtonElement | null>(null);
  const suppressBareNewlineUntilRef = useRef(0);
  const voiceControlRef = useRef<VoiceInputControlHandle | null>(null);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const sendAfterDictationRef = useRef<() => void>(() => {});
  const [permHighlightSignal, setPermHighlightSignal] = useState(0);
  const { recordPrompt, resetNavigation, navigateHistory } = useComposerPromptHistory();
  const [squadPreset, setSquadPreset] = useState<InlineSquadPresetId | null>(null);
  const handleSendWithHistory = () => {
    if (draft.trim()) recordPrompt(draft);
    if (squadPreset && draft.trim()) {
      window.dispatchEvent(new CustomEvent(INLINE_SQUAD_LAUNCH_EVENT, { detail: { presetId: squadPreset, goal: draft.trim() } }));
      onDraftChange('', 0);
      setSquadPreset(null);
      return;
    }
    onSend();
  };
  sendAfterDictationRef.current = handleSendWithHistory;
  useEffect(() => {
    const onAttachFiles = (ev: Event) => {
      const files = (ev as CustomEvent<{ files?: File[] }>).detail?.files;
      if (files && files.length > 0) {
        onAttachLocalFiles(files);
        setTimeout(() => textareaRef.current?.focus(), 0);
      }
    };
    window.addEventListener('mateone:attach-files', onAttachFiles);
    return () => window.removeEventListener('mateone:attach-files', onAttachFiles);
  }, [onAttachLocalFiles, textareaRef]);
  const [previewGalleryIndex, setPreviewGalleryIndex] = useState<number | null>(null);
  const [previewPastedChip, setPreviewPastedChip] = useState<AttachedContextChip | null>(null);
  const [quickWsOpen, setQuickWsOpen] = useState(false);
  const [folderPickerMode, setFolderPickerMode] = useState<'root' | 'extra-dir'>('root');
  const [deliveryPrefs, setDeliveryPrefs] = useState<ComposerDeliveryPrefs>(() =>
    readComposerDeliveryPrefs(),
  );
  const [switchWindowNotice, setSwitchWindowNotice] = useState<{
    level: 'warn' | 'overflow';
    projectedPct: number;
    targetLabel: string;
  } | null>(null);
  const [alwaysOnSlugs, setAlwaysOnSlugs] = useState<string[]>(() => readAlwaysOnSkillSlugs());
  const [dismissedCliTakeover, setDismissedCliTakeover] = useState(false);
  const [showAdvancedCred, setShowAdvancedCred] = useState(false);
  useEffect(() => {
    const syncAlwaysOn = () => setAlwaysOnSlugs(readAlwaysOnSkillSlugs());
    window.addEventListener(ALWAYS_ON_SKILLS_EVENT, syncAlwaysOn);
    window.addEventListener('storage', syncAlwaysOn);
    return () => {
      window.removeEventListener(ALWAYS_ON_SKILLS_EVENT, syncAlwaysOn);
      window.removeEventListener('storage', syncAlwaysOn);
    };
  }, []);
  useEffect(() => {
    if (!draft.trim()) setDismissedCliTakeover(false);
  }, [draft]);
  useEffect(() => {
    setDismissedCliTakeover(false);
  }, [modelSelection]);
  const isZhLocale = Boolean(props.isZh);
  const attachedKeysSet = useMemo(
    () => new Set(attachedChips.map((c) => c.key)),
    [attachedChips],
  );
  const alwaysOnSet = useMemo(() => new Set(alwaysOnSlugs), [alwaysOnSlugs]);
  const alwaysOnSkills = useMemo(() => {
    if (alwaysOnSlugs.length === 0) return [];
    const merged = mergeCatalogWithBuiltinSkills(skills, isZhLocale);
    return alwaysOnSlugs
      .map((slug) => merged.find((s) => (s.slug || s.name).trim().toLowerCase() === slug))
      .filter((s): s is SkillSummary => Boolean(s));
  }, [alwaysOnSlugs, skills, isZhLocale]);
  const matchedProactiveSkills = useMemo(
    () =>
      matchProactiveSkills({
        draft,
        skills,
        attachedKeys: attachedKeysSet,
        alwaysOnSlugs: alwaysOnSet,
        isZh: isZhLocale,
      }),
    [draft, skills, attachedKeysSet, alwaysOnSet, isZhLocale],
  );
  const cliTakeover = useMemo(
    () =>
      dismissedCliTakeover
        ? null
        : detectCliTakeoverSuggestion({
            draft,
            modelSelection,
            compareMode,
            modelSourceOptions,
          }),
    [dismissedCliTakeover, draft, modelSelection, compareMode, modelSourceOptions],
  );
  const dispatchAttachContext = (detail: {
    skill?: SkillSummary;
    mcpTool?: string;
    mcpServerId?: string;
  }) => {
    window.dispatchEvent(new CustomEvent(ATTACH_CONTEXT_EVENT, { detail }));
  };
  const handleSelectModel = (nextVal: string) => {
    recordRecentModel(nextVal);
    const nextOpt = modelSourceOptions.find((o) => o.value === nextVal);
    const assessment = assessModelSwitchWindow(
      getLatestContextUsage().estimatedTokens,
      nextVal,
      nextOpt?.label,
    );
    if (assessment.level === 'warn' || assessment.level === 'overflow') {
      setSwitchWindowNotice({
        level: assessment.level,
        projectedPct: assessment.projectedPct,
        targetLabel: nextOpt?.label || nextVal,
      });
    } else {
      setSwitchWindowNotice(null);
    }
    onModelSelectionChange(nextVal);
  };
  const showInlineEffort =
    !compareMode &&
    Boolean(onReasoningEffortChange && availableEfforts.length > 0 && modelSelection !== 'none');
  const triggerSteerNow = () => {
    if (draft.trim()) recordPrompt(draft);
    if (onSteerWhileStreaming) {
      onSteerWhileStreaming();
      return;
    }
    window.dispatchEvent(
      new CustomEvent(COMPOSER_STEER_EVENT, {
        detail: { text: draft, chips: attachedChips, quotedText },
      }),
    );
    onDraftChange('', 0);
    onClearQuote();
  };
  const triggerQueueNow = () => {
    if (!onQueueWhileStreaming) return;
    if (draft.trim()) recordPrompt(draft);
    onQueueWhileStreaming();
  };
  useEffect(() => {
    const applyCompanionPk = (payload: PendingCompanionPkPayload | null) => {
      if (!payload) return;
      const findOption = (harness: string, model: string | null) => {
        if (model) {
          const byModel = modelSourceOptions.find(
            (opt) => opt.value.endsWith(`::${model}`) || opt.label.toLowerCase().includes(model.toLowerCase()),
          );
          if (byModel) return byModel.value;
        }
        const byCli = modelSourceOptions.find((opt) => opt.value === `cli::${harness}`);
        return byCli?.value ?? null;
      };
      const leftOpt = findOption(payload.leftHarness, payload.leftModel);
      const rightOpt = findOption(payload.rightHarness, payload.rightModel);
      onCompareModeChange(true);
      if (leftOpt) onModelSelectionChange(leftOpt);
      if (rightOpt && rightOpt !== (leftOpt ?? modelSelection)) {
        onCompareSelectionChange(rightOpt);
      } else {
        const alt = modelSourceOptions.find(
          (o) => o.value !== (leftOpt ?? modelSelection) && o.value !== 'auto' && o.value !== 'none',
        );
        if (alt) onCompareSelectionChange(alt.value);
      }
      setTimeout(() => textareaRef.current?.focus(), 60);
    };

    const pending = peekPendingCompanionPk();
    let timer: number | null = null;
    if (pending) {
      const hasLeftOpt =
        modelSourceOptions.some((o) => o.value === `cli::${pending.leftHarness}`) ||
        Boolean(
          pending.leftModel &&
            modelSourceOptions.some((o) => o.value.endsWith(`::${pending.leftModel}`)),
        );
      const hasRightOpt =
        modelSourceOptions.some((o) => o.value === `cli::${pending.rightHarness}`) ||
        Boolean(
          pending.rightModel &&
            modelSourceOptions.some((o) => o.value.endsWith(`::${pending.rightModel}`)),
        );
      const hasBothExact = hasLeftOpt && hasRightOpt;
      timer = window.setTimeout(
        () => {
          const stillPending = peekPendingCompanionPk();
          if (!stillPending) return;
          applyCompanionPk(stillPending);
          consumePendingCompanionPk();
        },
        hasBothExact ? 0 : 1200,
      );
    }

    const onStartPk = (ev: Event) => {
      const payload = (ev as CustomEvent<PendingCompanionPkPayload>).detail ?? consumePendingCompanionPk();
      applyCompanionPk(payload);
    };
    window.addEventListener(START_COMPANION_PK_EVENT, onStartPk);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener(START_COMPANION_PK_EVENT, onStartPk);
    };
  }, [
    modelSourceOptions,
    modelSelection,
    onCompareModeChange,
    onModelSelectionChange,
    onCompareSelectionChange,
    textareaRef,
  ]);

  const [extraDirs, setExtraDirs] = useState<string[]>(() => readExtraDirs(workspaceRoot));

  useEffect(() => {
    setExtraDirs(readExtraDirs(workspaceRoot));
    const onExtraDirsChanged = () => setExtraDirs(readExtraDirs(workspaceRoot));
    window.addEventListener(EXTRA_DIRS_CHANGED_EVENT, onExtraDirsChanged);
    window.addEventListener('storage', onExtraDirsChanged);
    return () => {
      window.removeEventListener(EXTRA_DIRS_CHANGED_EVENT, onExtraDirsChanged);
      window.removeEventListener('storage', onExtraDirsChanged);
    };
  }, [workspaceRoot]);
  const imageChips = attachedChips.filter((c) => c.type === 'image');
  const pastedTextChips = attachedChips.filter((c) => c.type === 'pasted-text');
  const contextChips = attachedChips.filter((c) => c.type !== 'image' && c.type !== 'pasted-text');
  const galleryImages = imageChips
    .filter((c): c is AttachedContextChip & { dataUrl: string } => Boolean(c.dataUrl))
    .map((c) => ({ src: c.dataUrl, alt: c.label }));

  const hasCliSelection =
    modelSelection.startsWith('cli::') ||
    (compareMode && compareSelection.startsWith('cli::'));
  const activeCliKind = modelSelection.startsWith('cli::')
    ? modelSelection.slice('cli::'.length)
    : compareMode && compareSelection.startsWith('cli::')
      ? compareSelection.slice('cli::'.length)
      : null;
  const activeCliLabel = activeCliKind
    ? (HARNESS_OPTIONS.find((h) => h.id === activeCliKind)?.label ?? activeCliKind)
    : null;
  const pkPresets = useMemo(
    () => (compareMode ? buildPkPresetMatchups(modelSourceOptions) : []),
    [compareMode, modelSourceOptions],
  );
  const presetLabelFor = (id: 'local-vs-cloud' | 'model-vs-cli' | 'cli-vs-cli') =>
    id === 'local-vs-cloud'
      ? t('composer.pkPresetLocalVsCloud')
      : id === 'model-vs-cli'
        ? t('composer.pkPresetModelVsCli')
        : t('composer.pkPresetCliVsCli');
  const normalizedPerm = normalizeWorkspacePermissionMode(cliPermissionMode);
  const permShort = t(`permissionMode.${normalizedPerm}.label`);
  const credShort =
    cliCredentialMode === 'bridge' ? 'Bridge' : t('composer.credNativeShort');

  return (
    <div className="relative w-full">
      {trigger.kind === 'slash' && (
        <SlashCommandPopover
          items={slashItems}
          focusedIndex={paletteIndex}
          onSelect={onSelectSlash}
          placement={popoverPlacement}
        />
      )}
      {trigger.kind === 'at' && (
        <AtMentionPopover
          items={atItems}
          focusedIndex={paletteIndex}
          onSelect={onSelectAt}
          placement={popoverPlacement}
        />
      )}

      <ComposerProjectDriftBar draft={draft} workspaceRoot={workspaceRoot} onSwitchWorkspaceRoot={onWorkspaceRootChange} />
      {runtimeStatusNode}
      {goalBannerNode}
      {queueBannerNode}

      <div
        onDragEnter={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            dragDepthRef.current += 1;
            onDraggingFilesChange(true);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            onDraggingFilesChange(true);
          }
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            onDraggingFilesChange(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = 0;
          onDraggingFilesChange(false);
          onAttachLocalFiles(e.dataTransfer?.files ?? null);
        }}
        className={`mo-composer-card @container relative rounded-3xl px-4 pb-3 pt-3.5 ${
          draggingFiles ? 'ring-2 ring-blue-500/40' : ''
        }`}
      >
        <ComposerDropOverlay visible={draggingFiles} />
        <ComposerAttachmentTray
          quotedText={quotedText}
          onClearQuote={onClearQuote}
          attachmentNotice={attachmentNotice}
          onDismissAttachmentNotice={onDismissAttachmentNotice}
          imageChips={imageChips}
          pastedTextChips={pastedTextChips}
          contextChips={contextChips}
          companionRouteLabels={companionRouteLabels}
          onRemoveChip={onRemoveChip}
          onPreviewImage={(idx) => {
            const target = imageChips[idx];
            if (!target?.dataUrl) return;
            const gIdx = galleryImages.findIndex((g) => g.src === target.dataUrl && g.alt === target.label);
            setPreviewGalleryIndex(gIdx >= 0 ? gIdx : 0);
          }}
          onPreviewPastedText={(chip) => setPreviewPastedChip(chip)}
        />

        {(alwaysOnSkills.length > 0 || matchedProactiveSkills.length > 0 || cliTakeover) && (
          <div
            data-testid="composer-proactive-bar"
            className="mb-1.5 flex flex-wrap items-center gap-1.5"
          >
            {alwaysOnSkills.map((s) => {
              const slug = (s.slug || s.name).trim().toLowerCase();
              return (
                <span
                  key={`pin:${slug}`}
                  data-testid={`composer-always-on-${slug}`}
                  className="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  title={t('proactive.alwaysOnActive')}
                >
                  <Pin className="h-2.5 w-2.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{s.name}</span>
                  <button
                    type="button"
                    aria-label={t('proactive.alwaysOn')}
                    onClick={() => setAlwaysOnSlugs(toggleAlwaysOnSkill(slug))}
                    className="ml-0.5 inline-flex cursor-pointer items-center opacity-60 hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              );
            })}
            {matchedProactiveSkills.map((s) => {
              const slug = (s.slug || s.name).trim().toLowerCase();
              return (
                <button
                  key={`sug:${slug}`}
                  type="button"
                  data-testid={`composer-suggest-skill-${slug}`}
                  onClick={() => dispatchAttachContext({ skill: s })}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <Sparkles className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('proactive.suggestSkill').replace('{name}', s.name)}</span>
                </button>
              );
            })}
            {cliTakeover && (
              <div
                data-testid="composer-suggest-cli-takeover"
                className="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-composer-border-focus)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Zap className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                <button
                  type="button"
                  onClick={() => handleSelectModel(cliTakeover.cliValue)}
                  className="cursor-pointer hover:underline"
                >
                  {t('proactive.suggestCli').replace('{cli}', cliTakeover.cliLabel)}
                </button>
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => setDismissedCliTakeover(true)}
                  className="ml-0.5 inline-flex cursor-pointer items-center opacity-55 hover:opacity-100"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={popoverPlacement === 'below' ? 3 : 2}
          value={draft}
          onCompositionStart={() => recordImeCompositionStart()}
          onCompositionEnd={() => recordImeCompositionEnd()}
          onChange={(e) => {
            if (e.target.value === '\n' && performance.now() < suppressBareNewlineUntilRef.current) {
              e.target.value = '';
              e.target.style.height = 'auto';
              return;
            }
            resetNavigation();
            onDraftChange(
              e.target.value,
              e.target.selectionStart ?? e.target.value.length,
            );
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
          }}
          onClick={(e) =>
            onCaretChange(e.currentTarget.selectionStart ?? draft.length)
          }
          onKeyUp={(e) =>
            onCaretChange(e.currentTarget.selectionStart ?? draft.length)
          }
          onPaste={(e) => {
            const { images, otherFiles } = extractClipboardFiles(e.clipboardData ?? null);
            if (images.length > 0 || otherFiles.length > 0) {
              e.preventDefault();
              onAttachLocalFiles([...images, ...otherFiles]);
              return;
            }
            const plain = e.clipboardData?.getData('text/plain') ?? '';
            const special = detectPastedPathOrSessionLink(plain, workspaceRoot);
            if (special?.kind === 'file') {
              e.preventDefault();
              dispatchOpenLocalFile(special.relPath, 'attach');
              return;
            }
            if (special?.kind === 'session-link') {
              e.preventDefault();
              const el = e.currentTarget;
              const start = el.selectionStart ?? draft.length;
              const end = el.selectionEnd ?? draft.length;
              const chipText = `[Session ${special.sessionId.slice(0, 8)}](${special.url})`;
              const next = `${draft.slice(0, start)}${chipText}${draft.slice(end)}`;
              onDraftChange(next, start + chipText.length);
              return;
            }
            if (onAttachPastedText && isLongPasteText(plain)) {
              e.preventDefault();
              onAttachPastedText(plain);
            }
          }}
          onKeyDown={(e) => {
            const imeActive = isImeKeyEvent(e.nativeEvent, getImeGuardState());
            if (imeActive && e.key === 'Escape') {
              return;
            }
            const voiceAction = resolveVoiceComposerKeyAction(
              {
                key: e.key,
                shiftKey: e.shiftKey,
                metaKey: e.metaKey,
                ctrlKey: e.ctrlKey,
                isComposing: imeActive,
              },
              { recording: voiceRecording, sendKeyMode: deliveryPrefs.sendKeyMode },
            );
            if (voiceAction === 'cancel-dictation') {
              e.preventDefault();
              voiceControlRef.current?.cancel();
              return;
            }
            if (voiceAction === 'finalize-send') {
              e.preventDefault();
              suppressBareNewlineUntilRef.current = performance.now() + 100;
              const trailing = voiceControlRef.current?.flushInterimAndStop() ?? '';
              if (trailing) {
                const caret = textareaRef.current?.selectionStart ?? draft.length;
                const merged = mergeDictationTranscript(draft, caret, trailing);
                onDraftChange(merged.text, merged.nextCaret);
                window.setTimeout(() => {
                  sendAfterDictationRef.current();
                }, 20);
              } else if (draft.trim() || attachedChips.length > 0 || quotedText?.trim()) {
                handleSendWithHistory();
              }
              return;
            }
            if (
              e.key === 'Tab' &&
              e.shiftKey &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.altKey &&
              !imeActive &&
              trigger.kind === 'none'
            ) {
              e.preventDefault();
              onSetCliPermissionMode(cycleWorkspacePermissionMode(cliPermissionMode));
              setPermHighlightSignal((n) => n + 1);
              return;
            }
            if (trigger.kind !== 'none' && !imeActive) {
              const activeLen =
                trigger.kind === 'slash' ? slashItems.length : atItems.length;
              if (e.key === 'ArrowDown' && activeLen > 0) {
                e.preventDefault();
                setPaletteIndex((i) => (i + 1) % activeLen);
                return;
              }
              if (e.key === 'ArrowUp' && activeLen > 0) {
                e.preventDefault();
                setPaletteIndex((i) => (i - 1 + activeLen) % activeLen);
                return;
              }
              if ((e.key === 'Enter' || e.key === 'Tab') && activeLen > 0) {
                e.preventDefault();
                if (trigger.kind === 'slash' && slashItems[paletteIndex]) {
                  onSelectSlash(slashItems[paletteIndex]);
                } else if (trigger.kind === 'at' && atItems[paletteIndex]) {
                  onSelectAt(atItems[paletteIndex]);
                }
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                const res = replaceTriggerRange(draft, trigger, '');
                onDraftChange(res.nextText, res.nextCaret);
                return;
              }
            }

            if (trigger.kind === 'none' && !imeActive) {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                const nav = navigateHistory(
                  e.key === 'ArrowUp' ? 'up' : 'down',
                  draft,
                  e.currentTarget.selectionStart ?? draft.length,
                );
                if (nav.changed) {
                  e.preventDefault();
                  onDraftChange(nav.nextDraft, nav.nextDraft.length);
                  return;
                }
              }
            }

            const enterAction = resolveComposerEnterAction({
              key: e.key,
              shiftKey: e.shiftKey,
              metaKey: e.metaKey,
              ctrlKey: e.ctrlKey,
              isComposing: imeActive,
              streaming,
              hasPayload: Boolean(draft.trim() || attachedChips.length > 0 || quotedText?.trim()),
              prefs: deliveryPrefs,
            });
            if (enterAction !== 'none') {
              suppressBareNewlineUntilRef.current = performance.now() + 100;
              e.preventDefault();
              if (enterAction === 'steer') {
                triggerSteerNow();
              } else if (enterAction === 'queue' && onQueueWhileStreaming) {
                triggerQueueNow();
              } else {
                handleSendWithHistory();
              }
            } else if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !imeActive &&
              trigger.kind === 'none' &&
              deliveryPrefs.sendKeyMode === 'enter' &&
              !draft.trim() &&
              attachedChips.length === 0 &&
              !quotedText?.trim()
            ) {
              e.preventDefault();
            }
          }}
          placeholder={t('chat.inputPlaceholder')}
          className="max-h-44 w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
        />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            onAttachLocalFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {compareMode && (
          <div
            className="mt-2 space-y-1.5 rounded-xl border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="inline-flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  A
                </span>
                <UiSelect
                  variant="pill"
                  placement="auto"
                  minMenuWidth={260}
                  className="min-w-0 flex-1 shrink justify-between"
                  ariaLabel="Compare Model A"
                  value={modelSelection}
                  onChange={onModelSelectionChange}
                  options={modelSourceOptions}
                />
              </div>
              <button
                type="button"
                data-testid="composer-pk-swap-btn"
                disabled={compareSelection === 'auto' || compareSelection === modelSelection}
                onClick={() => {
                  const prevA = modelSelection;
                  const prevB = compareSelection;
                  onModelSelectionChange(prevB);
                  onCompareSelectionChange(prevA);
                }}
                title={t('composer.swapCompareModels')}
                aria-label={t('composer.swapCompareModels')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 justify-self-center rounded-full border px-2 text-[10px] font-semibold tracking-wider disabled:cursor-default disabled:opacity-50"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span>VS</span>
              </button>
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="inline-flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  B
                </span>
                <UiSelect
                  variant="pill"
                  placement="auto"
                  minMenuWidth={260}
                  className="min-w-0 flex-1 shrink justify-between"
                  ariaLabel="Compare Model B"
                  value={compareSelection}
                  onChange={onCompareSelectionChange}
                  options={modelSourceOptions.filter((o) => o.value !== modelSelection)}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  onCompareModeChange(false);
                  if (debateMode) onToggleDebateMode();
                }}
                className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center justify-self-end rounded-md"
                style={{ color: 'var(--mo-fg-muted)' }}
                aria-label={t('composer.closeArena')}
                title={t('composer.closeArena')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {pkPresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('composer.pkPresetsLabel')}
                </span>
                {pkPresets.map((preset) => {
                  const active =
                    modelSelection === preset.left && compareSelection === preset.right;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`composer-pk-preset-${preset.id}`}
                      onClick={() => {
                        onModelSelectionChange(preset.left);
                        onCompareSelectionChange(preset.right);
                      }}
                      className="mo-hover inline-flex h-5 cursor-pointer items-center rounded-full border px-2 text-[10px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                        borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                        color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {presetLabelFor(preset.id)}
                    </button>
                  );
                })}
              </div>
            )}
            {debateMode && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-1.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-accent-primary)',
                    }}
                  >
                    <Scale className="h-3 w-3" />
                    <span>{t('composer.judgeLabel')}</span>
                  </span>
                  <UiSelect
                    variant="pill"
                    placement="auto"
                    minMenuWidth={240}
                    className="min-w-0 max-w-[240px]"
                    ariaLabel="Debate Judge"
                    value={judgeSelection}
                    onChange={onJudgeSelectionChange}
                    options={[
                      {
                        value: 'same-as-left',
                        label: t('composer.judgeAutoSameAsA'),
                      },
                      ...modelSourceOptions,
                    ]}
                  />
                </div>
                <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('composer.debateFlowHint')}
                </span>
              </div>
            )}
          </div>
        )}

        {switchWindowNotice && (
          <div
            data-testid="model-switch-window-notice"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor:
                switchWindowNotice.level === 'overflow'
                  ? 'rgba(239, 68, 68, 0.08)'
                  : 'rgba(245, 158, 11, 0.08)',
              borderColor:
                switchWindowNotice.level === 'overflow'
                  ? 'rgba(239, 68, 68, 0.35)'
                  : 'rgba(245, 158, 11, 0.35)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <AlertTriangle
                className="h-3.5 w-3.5 shrink-0"
                style={{
                  color: switchWindowNotice.level === 'overflow' ? '#ef4444' : '#f59e0b',
                }}
              />
              <span className="truncate">
                {t(
                  switchWindowNotice.level === 'overflow'
                    ? 'modelPicker.switchWindowOverflow'
                    : 'modelPicker.switchWindowWarn',
                )
                  .replace('{model}', switchWindowNotice.targetLabel)
                  .replace('{pct}', String(switchWindowNotice.projectedPct))}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="model-switch-compact-now-btn"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent(TRIGGER_CONTEXT_COMPACT_EVENT));
                  setSwitchWindowNotice(null);
                }}
                className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-lg px-2 text-[10.5px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                {t('modelPicker.compactNow')}
              </button>
              <button
                type="button"
                onClick={() => setSwitchWindowNotice(null)}
                aria-label="Dismiss"
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {squadPreset && <ComposerSquadBar preset={squadPreset} onSelectPreset={setSquadPreset} onClose={() => setSquadPreset(null)} />}
        <div className="mt-2 flex min-w-0 flex-nowrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-hidden">
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => onInsertComposerChar('@')}
                className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg @[420px]:h-7 @[420px]:w-7"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.atHint')}
                aria-label={t('chat.atHint')}
              >
                <AtSign className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onInsertComposerChar('/')}
                className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg @[420px]:h-7 @[420px]:w-7"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.slashHint')}
                aria-label={t('chat.slashHint')}
              >
                <Slash className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg @[420px]:h-7 @[420px]:w-7"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.attachFile')}
                aria-label={t('chat.attachFile')}
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>
              <ComposerCapabilitiesPopover
                skills={skills}
                mcpServers={mcpServers}
                liveMcpTools={liveMcpTools}
                attachedKeys={attachedKeysSet}
                alwaysOnSlugs={alwaysOnSlugs}
                popoverPlacement={popoverPlacement}
                onToggleAlwaysOn={(slug) => setAlwaysOnSlugs(toggleAlwaysOnSkill(slug))}
                onAttachSkill={(skill) => dispatchAttachContext({ skill })}
                onAttachMcpTool={(mcpTool) => dispatchAttachContext({ mcpTool })}
                onAttachMcpServer={(mcpServerId) => dispatchAttachContext({ mcpServerId })}
              />
            </div>

            <div className="relative shrink-0">
              <button
                ref={cwdBtnRef}
                type="button"
                data-testid="composer-cwd-toggle"
                onClick={() => {
                  const next = !quickWsOpen;
                  setQuickWsOpen(next);
                  if (next) onSetShowCliOptions(false);
                }}
                aria-expanded={quickWsOpen}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-transparent px-0 font-mono text-[11px] leading-none whitespace-nowrap transition-colors @[640px]:w-auto @[640px]:max-w-[132px] @[640px]:px-2"
                style={{
                  backgroundColor: quickWsOpen ? 'var(--mo-bg-elevated)' : 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={isPureChatRoot(workspaceRoot) ? t('wsQuick.pureChatTitle') : workspaceRoot}
              >
                {isPureChatRoot(workspaceRoot) ? (
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="hidden truncate leading-none @[640px]:inline">
                  {isPureChatRoot(workspaceRoot)
                    ? t('wsQuick.pureChatShort')
                    : workspaceRoot.split('/').pop() || workspaceRoot}
                </span>
                {extraDirs.length > 0 && (
                  <span
                    className="rounded-full px-1 py-0.5 text-[9px] font-semibold leading-none"
                    style={{
                      backgroundColor: 'var(--mo-accent-primary)',
                      color: '#ffffff',
                    }}
                  >
                    +{extraDirs.length}
                  </span>
                )}
              </button>
              <QuickWorkspacePopover
                open={quickWsOpen}
                anchorRef={cwdBtnRef}
                workspaceRoot={workspaceRoot}
                extraDirs={extraDirs}
                onClose={() => setQuickWsOpen(false)}
                onSelectWorkspace={(next) => {
                  onWorkspaceRootChange(next);
                  setQuickWsOpen(false);
                  textareaRef.current?.focus();
                }}
                onOpenFolderPicker={() => {
                  setFolderPickerMode('root');
                  setQuickWsOpen(false);
                  onSetShowCwdEditor(true);
                }}
                onOpenCreateProject={() => {
                  setQuickWsOpen(false);
                  dispatchOpenCreateProject();
                }}
                onOpenAddExtraDirPicker={() => {
                  setFolderPickerMode('extra-dir');
                  setQuickWsOpen(false);
                  onSetShowCwdEditor(true);
                }}
                onAddExtraDir={(dir) => {
                  setExtraDirs(addExtraDir(workspaceRoot, dir));
                }}
                onRemoveExtraDir={(dir) => {
                  setExtraDirs(removeExtraDir(workspaceRoot, dir));
                }}
              />
            </div>

            <ComposerPermissionPopover
              mode={cliPermissionMode}
              onChange={onSetCliPermissionMode}
              disabled={streaming}
              highlightSignal={permHighlightSignal}
            />

            <ComposerModesPopover
              compareMode={compareMode}
              debateMode={debateMode}
              onTogglePkMode={onTogglePkMode}
              onToggleDebateMode={onToggleDebateMode}
              squadActive={Boolean(squadPreset)}
              onToggleSquadMode={() => { setSquadPreset((c) => (c ? null : 'engineering')); if (compareMode) onCompareModeChange(false); }}
              reasoningEffort={reasoningEffort}
              availableEfforts={availableEfforts}
              onReasoningEffortChange={onReasoningEffortChange}
              hideEffortSection={showInlineEffort}
              hasCliSelection={hasCliSelection}
              hasCustomCliPermission={hasCliSelection && cliPermissionMode !== 'default'}
              showCliOptions={showCliOptions}
              onToggleCliOptions={() => {
                const next = !showCliOptions;
                onSetShowCliOptions(next);
                if (next) onSetShowCwdEditor(false);
              }}
              cliSummaryLabel={hasCliSelection ? `${permShort} · ${credShort}` : undefined}
              deliveryPrefs={deliveryPrefs}
              onDeliveryPrefsChange={setDeliveryPrefs}
            />

            {/* Progressive-disclosure active mode chips */}
            {squadPreset && (
              <button type="button" data-testid="composer-active-squad-chip" onClick={() => setSquadPreset(null)} className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-opacity hover:opacity-85" style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }} title={t('squad.modeTitle')}>
                <span>{t('squad.shortChip')}</span><X className="h-2.5 w-2.5 shrink-0" />
              </button>
            )}
            {compareMode && !debateMode && (
              <button
                type="button"
                data-testid="composer-active-pk-chip"
                onClick={onTogglePkMode}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
                title={t('composer.arenaTitle')}
              >
                <span>{t('composer.arenaShort')}</span>
                <X className="h-2.5 w-2.5 shrink-0" />
              </button>
            )}
            {debateMode && (
              <button
                type="button"
                data-testid="composer-active-debate-chip"
                onClick={onToggleDebateMode}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
                title={t('composer.debateTitle')}
              >
                <span>{t('composer.debateShort')}</span>
                <X className="h-2.5 w-2.5 shrink-0" />
              </button>
            )}
            {!compareMode && cliPermissionMode === 'plan' && (
              <button
                type="button"
                data-testid="composer-active-plan-chip"
                onClick={() => props.onSetCliPermissionMode('default')}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium leading-none whitespace-nowrap transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
                title="Plan"
              >
                <span>Plan</span>
                <X className="h-2.5 w-2.5 shrink-0 opacity-70" />
              </button>
            )}
            {shouldShowFreeLocalPill({
              hasCliSelection,
              compareMode,
              modelSelection,
              selectedPriceTier: modelSourceOptions.find((o) => o.value === modelSelection)?.priceTier ?? null,
            }) && (
              <span
                data-testid="composer-local-mode-pill"
                className="hidden h-7 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap @[620px]:inline-flex"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {t('composer.localFreePill')}
              </span>
            )}
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-1">
            {!compareMode && (
              <UnifiedModelPickerPopover
                value={modelSelection}
                onChange={handleSelectModel}
                onSelectionApplied={onModelSelectionApplied}
                options={modelSourceOptions}
                popoverPlacement={popoverPlacement}
                onQuickCompare={onQuickCompareWith}
                onOpenModelsSettings={onOpenModelsSettings}
                className="max-w-[104px] @[500px]:max-w-[136px] @[640px]:max-w-[184px]"
              />
            )}
            {showInlineEffort && onReasoningEffortChange && (
              <ComposerEffortControl
                effort={reasoningEffort}
                availableLevels={availableEfforts}
                onChange={onReasoningEffortChange}
                popoverPlacement={popoverPlacement}
                disabled={streaming}
              />
            )}
            <ComposerContextRing />
            <VoiceInputButton
              disabled={streaming}
              controlRef={voiceControlRef}
              onRecordingChange={setVoiceRecording}
              onFocusTarget={() => {
                window.setTimeout(() => textareaRef.current?.focus(), 0);
              }}
              onTranscript={(chunk) => {
                const caret = textareaRef.current?.selectionStart ?? draft.length;
                const merged = mergeDictationTranscript(draft, caret, chunk);
                onDraftChange(merged.text, merged.nextCaret);
                setTimeout(() => {
                  textareaRef.current?.focus();
                  textareaRef.current?.setSelectionRange(merged.nextCaret, merged.nextCaret);
                }, 0);
              }}
            />
            {streaming && (
              <SendDeliveryControls
                streaming={streaming}
                hasPayload={Boolean(draft.trim() || attachedChips.length > 0 || quotedText?.trim())}
                prefs={deliveryPrefs}
                onPrefsChange={setDeliveryPrefs}
                onQueue={triggerQueueNow}
                onSteer={triggerSteerNow}
              />
            )}
          {streaming ? (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="composer-stop-btn"
                data-stopping={stopping ? 'true' : 'false'}
                disabled={stopping}
                onClick={() => {
                  if (stopping) return;
                  if (onStopStream) {
                    onStopStream();
                    return;
                  }
                  if (activeCliTurnIdRef.current) {
                    void cancelLocalCliTurn(activeCliTurnIdRef.current);
                  }
                  abortRef.current?.abort();
                }}
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium leading-none whitespace-nowrap transition-opacity ${
                  stopping ? 'cursor-not-allowed opacity-75' : 'cursor-pointer hover:opacity-90'
                }`}
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                {stopping ? (
                  <>
                    <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin" />
                    <span>{t('common.stopping')}</span>
                  </>
                ) : (
                  <>
                    <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
                    <span>{t('common.stop')}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!draft.trim() && attachedChips.length === 0 && !quotedText?.trim()}
              onClick={handleSendWithHistory}
              className="mo-send-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
              aria-label={t('common.send')}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          </div>
        </div>

        {hasCliSelection && showCliOptions && (
          <div
            className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            {activeCliLabel && (
              <span
                className="inline-flex h-5 items-center rounded-full px-2 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {t('composer.cliActiveTarget').replace('{name}', activeCliLabel)}
              </span>
            )}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('composer.permissionLabel')}
              </span>
              <div
                className="inline-flex items-center rounded-lg border p-0.5"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                {(
                  [
                    { id: 'default', label: t('permissionMode.default.label') },
                    { id: 'auto', label: t('permissionMode.auto.label') },
                    { id: 'bypassPermissions', label: t('permissionMode.bypassPermissions.label') },
                    { id: 'plan', label: t('permissionMode.plan.label') },
                  ] as const
                ).map((opt) => {
                  const active = normalizedPerm === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSetCliPermissionMode(opt.id)}
                      className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                        color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="cli-advanced-cred-toggle"
                onClick={() => setShowAdvancedCred((v) => !v)}
                className="mo-hover cursor-pointer rounded-md px-1.5 py-0.5 text-[10.5px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('proactive.advancedCredToggle')}
              </button>
              {showAdvancedCred && (
                <div
                  className="inline-flex items-center rounded-lg border p-0.5"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-canvas)',
                  }}
                >
                  {(
                    [
                      { id: 'native', label: t('composer.credNative') },
                      { id: 'bridge', label: t('composer.credBridge') },
                    ] as const
                  ).map((opt) => {
                    const active = cliCredentialMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSetCliCredentialMode(opt.id);
                          if (activeCliKind) {
                            onSetCliPrefsMap(
                              saveLocalCliPref(activeCliKind, { credentialMode: opt.id }),
                            );
                          }
                        }}
                        className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                          color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <ProjectFolderDialog
          open={showCwdEditor}
          mode={folderPickerMode}
          onClose={() => {
            setFolderPickerMode('root');
            onSetShowCwdEditor(false);
          }}
          currentPath={workspaceRoot}
          onSelect={(next) => {
            if (folderPickerMode === 'extra-dir') {
              setExtraDirs(addExtraDir(workspaceRoot, next));
            } else {
              onWorkspaceRootChange(next);
            }
            setFolderPickerMode('root');
            onSetShowCwdEditor(false);
            textareaRef.current?.focus();
          }}
        />
      </div>
      <ImageLightboxModal
        images={previewGalleryIndex !== null ? galleryImages : undefined}
        initialIndex={previewGalleryIndex ?? 0}
        onClose={() => setPreviewGalleryIndex(null)}
      />
      <PastedTextPreviewModal
        open={Boolean(previewPastedChip)}
        title={previewPastedChip?.label ?? ''}
        content={previewPastedChip?.content ?? ''}
        lineCount={previewPastedChip?.lineCount}
        onClose={() => setPreviewPastedChip(null)}
        onExpandToInput={
          previewPastedChip
            ? () => {
                const text = previewPastedChip.content ?? '';
                const next = draft ? `${draft}${draft.endsWith('\n') ? '' : '\n'}${text}` : text;
                onDraftChange(next, next.length);
                onRemoveChip(previewPastedChip.key);
                setPreviewPastedChip(null);
                setTimeout(() => textareaRef.current?.focus(), 0);
              }
            : undefined
        }
        onRemove={
          previewPastedChip
            ? () => {
                onRemoveChip(previewPastedChip.key);
                setPreviewPastedChip(null);
              }
            : undefined
        }
      />
    </div>
  );
}
