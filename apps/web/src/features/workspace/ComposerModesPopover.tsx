import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronRight,
  Columns2,
  Gauge,
  Scale,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  saveComposerDeliveryPrefs,
  type ComposerDeliveryPrefs,
} from './composerDeliveryPrefs';
import type { ReasoningEffortLevel } from './ComposerEffortControl';

export interface ComposerModesPopoverProps {
  compareMode: boolean;
  debateMode: boolean;
  onTogglePkMode: () => void;
  onToggleDebateMode: () => void;
  squadActive?: boolean;
  onToggleSquadMode?: () => void;
  reasoningEffort: ReasoningEffortLevel;
  availableEfforts: ReasoningEffortLevel[];
  onReasoningEffortChange?: (effort: ReasoningEffortLevel) => void;
  hideEffortSection?: boolean;
  hasCliSelection: boolean;
  hasCustomCliPermission?: boolean;
  showCliOptions: boolean;
  onToggleCliOptions: () => void;
  cliSummaryLabel?: string;
  deliveryPrefs: ComposerDeliveryPrefs;
  onDeliveryPrefsChange: (prefs: ComposerDeliveryPrefs) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const EFFORT_LABELS: Record<ReasoningEffortLevel, string> = {
  auto: 'Auto',
  minimal: 'Min',
  low: 'Low',
  medium: 'Med',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

export function ComposerModesPopover({
  compareMode,
  debateMode,
  onTogglePkMode,
  onToggleDebateMode,
  squadActive = false,
  onToggleSquadMode,
  reasoningEffort,
  availableEfforts,
  onReasoningEffortChange,
  hideEffortSection = false,
  hasCliSelection,
  hasCustomCliPermission = false,
  showCliOptions,
  onToggleCliOptions,
  cliSummaryLabel,
  deliveryPrefs,
  onDeliveryPrefsChange,
  open: controlledOpen,
  onOpenChange,
}: ComposerModesPopoverProps) {
  const { t } = useI18n();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 120,
    left: 16,
    width: 296,
  });

  const hasCustomSetting =
    compareMode ||
    debateMode ||
    squadActive ||
    (!hideEffortSection && reasoningEffort !== 'auto') ||
    hasCustomCliPermission ||
    showCliOptions ||
    deliveryPrefs.sendKeyMode !== 'enter';

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const anchor = btnRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(300, Math.max(240, vw - 24));
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const popH = panelRef.current?.offsetHeight || 290;
      const spaceAbove = rect.top - 12;
      const spaceBelow = vh - rect.bottom - 12;
      let top =
        spaceAbove >= popH || spaceAbove >= spaceBelow
          ? rect.top - popH - 8
          : rect.bottom + 8;
      top = Math.max(12, Math.min(vh - popH - 12, top));
      let left = rect.left;
      if (left + width > vw - 12) left = vw - width - 12;
      left = Math.max(12, left);
      setCoords({ top, left, width });
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, hasCliSelection, availableEfforts.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  });

  const pkActive = compareMode && !debateMode;

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        data-testid="composer-modes-toggle"
        aria-expanded={open}
        aria-label={t('composer.modesTitle')}
        title={t('composer.modesTitle')}
        onClick={() => setOpen(!open)}
        className="mo-hover relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent transition-colors"
        style={{
          backgroundColor: open ? 'var(--mo-bg-elevated)' : 'var(--mo-pill-bg)',
          color: open || hasCustomSetting ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
        }}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
        {hasCustomSetting && (
          <span
            className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          />
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-testid="composer-modes-popover"
            role="dialog"
            aria-label={t('composer.modesTitle')}
            onWheel={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
            }}
            className="mo-popover-panel z-[80] max-h-[calc(100vh-24px)] space-y-2.5 overflow-y-auto overscroll-contain rounded-2xl p-3 text-xs shadow-xl"
          >
            {/* Modes: PK / Debate */}
            <div className="space-y-1">
              <div
                className="text-[10px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('composer.modesTitle')}
              </div>
              <button
                type="button"
                data-testid="composer-pk-toggle"
                onClick={() => {
                  onTogglePkMode();
                  setOpen(false);
                }}
                className="mo-hover flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left"
                style={{
                  backgroundColor: pkActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: pkActive ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Columns2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11.5px] font-medium">{t('composer.arenaTitle')}</span>
                  <span className="block text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('composer.pkDesc')}
                  </span>
                </span>
                {pkActive && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />}
              </button>

              <button
                type="button"
                data-testid="composer-debate-toggle"
                onClick={() => {
                  onToggleDebateMode();
                  setOpen(false);
                }}
                className="mo-hover flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left"
                style={{
                  backgroundColor: debateMode ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: debateMode ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Scale className="h-3.5 w-3.5 shrink-0 opacity-80" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11.5px] font-medium">{t('composer.debateTitle')}</span>
                  <span className="block text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('composer.debateDesc')}
                  </span>
                </span>
                {debateMode && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />}
              </button>

              {onToggleSquadMode && (
                <button
                  type="button"
                  data-testid="composer-squad-toggle"
                  onClick={() => {
                    onToggleSquadMode();
                    setOpen(false);
                  }}
                  className="mo-hover flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left"
                  style={{
                    backgroundColor: squadActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                    borderColor: squadActive ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <Users className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11.5px] font-medium">{t('squad.modeTitle')}</span>
                    <span className="block text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('squad.modeDesc')}
                    </span>
                  </span>
                  {squadActive && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />}
                </button>
              )}
            </div>

            {/* Reasoning depth */}
            {!hideEffortSection && onReasoningEffortChange && availableEfforts.length > 0 && !compareMode && (
              <div
                className="space-y-1.5 border-t pt-2.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div
                  className="flex items-center gap-1 text-[10px] font-medium"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <Gauge className="h-3 w-3" />
                  <span>{t('composer.effortTitle')}</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {availableEfforts.map((level) => {
                    const active = reasoningEffort === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => onReasoningEffortChange(level)}
                        className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                          borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                          color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                        }}
                      >
                        {EFFORT_LABELS[level] ?? level}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* CLI Permissions / Credential Bar Toggle */}
            {hasCliSelection && (
              <div
                className="border-t pt-2.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <button
                  type="button"
                  data-testid="composer-cli-options-toggle"
                  onClick={() => {
                    onToggleCliOptions();
                    setOpen(false);
                  }}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left"
                  style={{
                    backgroundColor: showCliOptions ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span className="text-[11px] font-medium">{t('composer.cliSettingsShort')}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {cliSummaryLabel && (
                      <span className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {cliSummaryLabel}
                      </span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </span>
                </button>
              </div>
            )}

            {/* Send shortcut preference */}
            <div
              className="space-y-1.5 border-t pt-2.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('composer.sendPrefTitle')}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'enter', label: 'Enter' },
                    { id: 'mod-enter', label: '⌘ / Ctrl + Enter' },
                  ] as const
                ).map((opt) => {
                  const active = deliveryPrefs.sendKeyMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onDeliveryPrefsChange(
                          saveComposerDeliveryPrefs({ sendKeyMode: opt.id }),
                        );
                      }}
                      className="mo-hover cursor-pointer rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                        borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                        color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
