import { useState, type ReactNode, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  AtSign,
  Columns2,
  Folder,
  Image as ImageIcon,
  ListPlus,
  Paperclip,
  Quote,
  Scale,
  Slash,
  SlidersHorizontal,
  Square,
  X,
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
  type SlashCommandItem,
} from './composerPalette';
import { AtMentionPopover, SlashCommandPopover } from './ComposerPalettes';
import { extractClipboardFiles, formatImageBytes } from './composerImages';
import { ImageLightboxModal } from './ImageLightboxModal';
import { ProjectFolderDialog } from './ProjectFolderDialog';
import {
  ComposerEffortControl,
  type ReasoningEffortLevel,
} from './ComposerEffortControl';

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
  modelSourceOptions: UiSelectOption[];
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
  cliPermissionMode: 'default' | 'plan' | 'acceptEdits';
  onSetCliPermissionMode: (mode: 'default' | 'plan' | 'acceptEdits') => void;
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
  onStopStream?: () => void;
  onQueueWhileStreaming?: () => void;
  queueBannerNode?: ReactNode;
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
    modelSourceOptions,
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
    onStopStream,
    onQueueWhileStreaming,
    queueBannerNode,
    activeCliTurnIdRef,
    abortRef,
  } = props;

  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);
  const imageChips = attachedChips.filter((c) => c.type === 'image');
  const contextChips = attachedChips.filter((c) => c.type !== 'image');

  const hasCliSelection =
    modelSelection.startsWith('cli::') ||
    (compareMode && compareSelection.startsWith('cli::'));
  const activeCliKind = modelSelection.startsWith('cli::')
    ? modelSelection.slice('cli::'.length)
    : compareMode && compareSelection.startsWith('cli::')
      ? compareSelection.slice('cli::'.length)
      : null;
  const permShort =
    cliPermissionMode === 'acceptEdits'
      ? t('composer.permAutoEditShort')
      : cliPermissionMode === 'plan'
        ? 'Plan'
        : t('composer.permDefaultShort');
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

      {queueBannerNode}

      <div
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            onDraggingFilesChange(true);
          }
        }}
        onDragLeave={() => onDraggingFilesChange(false)}
        onDrop={(e) => {
          e.preventDefault();
          onDraggingFilesChange(false);
          onAttachLocalFiles(e.dataTransfer?.files ?? null);
        }}
        className={`mo-composer-card rounded-3xl px-4 pb-3 pt-3.5 ${
          draggingFiles ? 'ring-2 ring-blue-500/40' : ''
        }`}
      >
        {quotedText && (
          <div
            className="mb-2 flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <div className="flex min-w-0 items-start gap-1.5">
              <Quote
                className="mt-0.5 h-3 w-3 shrink-0"
                style={{ color: 'var(--mo-fg-secondary)' }}
              />
              <span className="line-clamp-2 text-[11px]">
                <strong className="mr-1 font-medium">{t('chat.quoting')}:</strong>
                {quotedText}
              </span>
            </div>
            <button
              type="button"
              onClick={onClearQuote}
              className="mo-hover shrink-0 cursor-pointer rounded p-0.5"
              aria-label="Clear quote"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {attachmentNotice && (
          <div
            role="status"
            data-testid="composer-attachment-notice"
            className="mb-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              borderColor: 'rgba(239, 68, 68, 0.28)',
              color: 'var(--mo-status-error)',
            }}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{attachmentNotice}</span>
            </span>
            {onDismissAttachmentNotice && (
              <button
                type="button"
                onClick={onDismissAttachmentNotice}
                className="mo-hover shrink-0 cursor-pointer rounded p-0.5"
                aria-label="Dismiss notice"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {imageChips.length > 0 && (
          <div
            data-testid="composer-image-strip"
            className="mb-2 flex flex-wrap items-center gap-2"
          >
            {imageChips.map((chip) => (
              <div
                key={chip.key}
                className="group relative h-14 w-14 overflow-hidden rounded-xl border"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
                title={`${chip.label}${chip.sizeBytes ? ` (${formatImageBytes(chip.sizeBytes)})` : ''}`}
              >
                {chip.dataUrl ? (
                  <button
                    type="button"
                    onClick={() => setPreviewImage({ src: chip.dataUrl!, alt: chip.label })}
                    className="h-full w-full cursor-pointer overflow-hidden"
                    aria-label={t('composer.imagePreviewTitle')}
                  >
                    <img
                      src={chip.dataUrl}
                      alt={chip.label}
                      className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                    />
                  </button>
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <ImageIcon className="h-5 w-5" style={{ color: 'var(--mo-fg-muted)' }} />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveChip(chip.key)}
                  className="absolute right-1 top-1 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white opacity-90 transition-opacity hover:bg-black/85"
                  aria-label={`Remove ${chip.label}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {contextChips.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {contextChips.map((chip) => {
              const routeLabel = chip.type === 'bot' ? companionRouteLabels?.[chip.key] : undefined;
              return (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-elevated)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                  title={
                    routeLabel
                      ? t('composer.companionRouteTip', { route: routeLabel })
                      : undefined
                  }
                >
                  <span className="font-mono">@{chip.label}</span>
                  {routeLabel && (
                    <span
                      className="rounded px-1 py-px text-[10px] font-medium"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      → {routeLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveChip(chip.key)}
                    className="mo-hover cursor-pointer rounded-full p-0.5"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    aria-label={`Remove ${chip.label}`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={popoverPlacement === 'below' ? 3 : 2}
          value={draft}
          onChange={(e) => {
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
            }
          }}
          onKeyDown={(e) => {
            if (trigger.kind !== 'none' && !e.nativeEvent.isComposing) {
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

            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (streaming && onQueueWhileStreaming && (draft.trim() || attachedChips.length > 0)) {
                onQueueWhileStreaming();
              } else {
                onSend();
              }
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
              <span
                className="px-1 text-center text-[10px] font-semibold tracking-wider"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                VS
              </span>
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

        <div className="mt-2 flex min-w-0 flex-nowrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-hidden">
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => onInsertComposerChar('@')}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.atHint')}
                aria-label={t('chat.atHint')}
              >
                <AtSign className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onInsertComposerChar('/')}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.slashHint')}
                aria-label={t('chat.slashHint')}
              >
                <Slash className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.attachFile')}
                aria-label={t('chat.attachFile')}
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>
            </div>

            {!compareMode && (
              <>
                <UiSelect
                  variant="pill"
                  placement="auto"
                  minMenuWidth={270}
                  className="ml-0.5 min-w-0 max-w-[88px] shrink @[420px]:max-w-[132px] @[540px]:max-w-[152px] @[640px]:max-w-[172px]"
                  ariaLabel="Model Source"
                  value={modelSelection}
                  onChange={onModelSelectionChange}
                  options={modelSourceOptions}
                />
                {onReasoningEffortChange && (
                  <ComposerEffortControl
                    effort={reasoningEffort}
                    availableLevels={availableEfforts}
                    onChange={onReasoningEffortChange}
                    popoverPlacement={popoverPlacement}
                  />
                )}
              </>
            )}

            <button
              type="button"
              data-testid="composer-pk-toggle"
              onClick={onTogglePkMode}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-colors"
              style={{
                backgroundColor: compareMode && !debateMode ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                borderColor: compareMode && !debateMode ? 'var(--mo-send-bg)' : 'transparent',
                color: compareMode && !debateMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              }}
              title={t('composer.arenaTitle')}
            >
              <Columns2 className="h-3 w-3 shrink-0" />
              <span className="hidden @[460px]:inline">{t('composer.arenaShort')}</span>
            </button>

            <button
              type="button"
              data-testid="composer-debate-toggle"
              onClick={onToggleDebateMode}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-colors"
              style={{
                backgroundColor: debateMode ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                borderColor: debateMode ? 'var(--mo-send-bg)' : 'transparent',
                color: debateMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              }}
              title={t('composer.debateTitle')}
            >
              <Scale className="h-3 w-3 shrink-0" />
              <span className="hidden @[460px]:inline">{t('composer.debateShort')}</span>
            </button>

            {hasCliSelection ? (
              <button
                type="button"
                data-testid="composer-cli-options-toggle"
                onClick={() => {
                  onSetShowCliOptions((v) => {
                    const next = !v;
                    if (next) onSetShowCwdEditor(false);
                    return next;
                  });
                }}
                className="mo-hover inline-flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: showCliOptions ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                  borderColor: showCliOptions ? 'var(--mo-send-bg)' : 'transparent',
                  color: showCliOptions ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                }}
                title={`${t('composer.cliSettingsTitle')} · ${permShort} · ${credShort}`}
                aria-expanded={showCliOptions}
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" />
                <span className="hidden truncate @[560px]:inline">
                  {permShort} · {credShort}
                </span>
              </button>
            ) : modelSelection.startsWith('local::') ? (
              <span
                data-testid="composer-local-mode-pill"
                className="inline-flex h-7 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {t('composer.localFreePill')}
              </span>
            ) : null}

            <button
              type="button"
              data-testid="composer-cwd-toggle"
              onClick={() => {
                onSetShowCwdEditor((v) => {
                  const next = !v;
                  if (next) onSetShowCliOptions(false);
                  return next;
                });
              }}
              className="mo-hover inline-flex h-7 max-w-[104px] min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-transparent px-2 font-mono text-[11px] leading-none whitespace-nowrap transition-colors"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={workspaceRoot}
            >
              <Folder className="h-3 w-3 shrink-0" />
              <span className="hidden truncate leading-none @[520px]:inline">
                {workspaceRoot.split('/').pop() || workspaceRoot}
              </span>
            </button>
          </div>

          {streaming ? (
            <div className="flex shrink-0 items-center gap-1">
              {onQueueWhileStreaming && (draft.trim() || attachedChips.length > 0) && (
                <button
                  type="button"
                  onClick={onQueueWhileStreaming}
                  className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                  title={t('composer.queueTitle')}
                >
                  <ListPlus className="h-3 w-3 shrink-0" />
                  <span className="hidden @[440px]:inline">{t('composer.queueShort')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onStopStream) {
                    onStopStream();
                    return;
                  }
                  if (activeCliTurnIdRef.current) {
                    void cancelLocalCliTurn(activeCliTurnIdRef.current);
                  }
                  abortRef.current?.abort();
                }}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium leading-none whitespace-nowrap transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
                <span>{t('common.stop')}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!draft.trim() && attachedChips.length === 0 && !quotedText?.trim()}
              onClick={onSend}
              className="mo-send-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
              aria-label={t('common.send')}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {hasCliSelection && showCliOptions && (
          <div
            className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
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
                    { id: 'default', label: t('composer.permDefault') },
                    { id: 'plan', label: t('composer.permPlanOnly') },
                    { id: 'acceptEdits', label: t('composer.permAutoEdit') },
                  ] as const
                ).map((opt) => {
                  const active = cliPermissionMode === opt.id;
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
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('composer.credentialLabel')}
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
            </div>
          </div>
        )}

        <ProjectFolderDialog
          open={showCwdEditor}
          onClose={() => onSetShowCwdEditor(false)}
          currentPath={workspaceRoot}
          onSelect={(next) => {
            onWorkspaceRootChange(next);
            onSetShowCwdEditor(false);
            textareaRef.current?.focus();
          }}
        />
      </div>
      <ImageLightboxModal
        src={previewImage?.src ?? null}
        alt={previewImage?.alt ?? ''}
        onClose={() => setPreviewImage(null)}
      />
    </div>
  );
}
