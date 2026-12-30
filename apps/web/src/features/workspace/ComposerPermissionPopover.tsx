import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Compass,
  Hand,
  LockOpen,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  PRIMARY_PERMISSION_MODES,
  normalizeWorkspacePermissionMode,
  type WorkspacePermissionMode,
} from './permissionModes';

export interface ComposerPermissionPopoverProps {
  mode: WorkspacePermissionMode;
  onChange: (next: WorkspacePermissionMode) => void;
  disabled?: boolean;
  highlightSignal?: number;
}

const MODE_ICON = {
  default: Hand,
  auto: Sparkles,
  bypassPermissions: LockOpen,
  plan: Compass,
  acceptEdits: Sparkles,
} as const;

export function ComposerPermissionPopover({
  mode,
  onChange,
  disabled = false,
  highlightSignal = 0,
}: ComposerPermissionPopoverProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [flash, setFlash] = useState(false);
  const prevSignalRef = useRef(highlightSignal);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 120,
    left: 16,
    width: 320,
  });

  const normalized = normalizeWorkspacePermissionMode(mode);
  const TriggerIcon = MODE_ICON[normalized] ?? Hand;
  const triggerLabel = t(`permissionMode.${normalized}.label`);
  const allMenuModes: WorkspacePermissionMode[] = [...PRIMARY_PERMISSION_MODES, 'plan'];

  useEffect(() => {
    if (highlightSignal <= prevSignalRef.current) {
      prevSignalRef.current = highlightSignal;
      return;
    }
    prevSignalRef.current = highlightSignal;
    setFlash(true);
    const timer = window.setTimeout(() => setFlash(false), 750);
    return () => window.clearTimeout(timer);
  }, [highlightSignal]);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const anchor = btnRef.current;
      if (!anchor) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(348, Math.max(264, vw - 24));
      const rect = anchor.getBoundingClientRect();
      const popH = panelRef.current?.offsetHeight || 292;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const idx = allMenuModes.indexOf(normalized);
    setFocusedIdx(idx >= 0 ? idx : 0);
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev + 1) % allMenuModes.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev - 1 + allMenuModes.length) % allMenuModes.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const picked = allMenuModes[focusedIdx];
        if (picked) {
          onChange(picked);
          setOpen(false);
          btnRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  });

  const isAuto = normalized === 'auto';
  const isBypass = normalized === 'bypassPermissions';
  const isPlan = normalized === 'plan';

  const pillBg = isBypass
    ? 'var(--mo-tone-warning-bg)'
    : isAuto
      ? 'var(--mo-tone-success-bg)'
      : open
        ? 'var(--mo-bg-elevated)'
        : 'var(--mo-pill-bg)';
  const pillBorder = flash
    ? 'var(--mo-accent-primary)'
    : isBypass
      ? 'var(--mo-tone-warning-border)'
      : isAuto
        ? 'var(--mo-tone-success-border)'
        : open
          ? 'var(--mo-border-default)'
          : 'var(--mo-border-default)';
  const pillColor = isBypass
    ? 'var(--mo-tone-warning-fg)'
    : isAuto
      ? 'var(--mo-tone-success-fg)'
      : isPlan
        ? 'var(--mo-fg-primary)'
        : 'var(--mo-fg-secondary)';

  const renderOption = (optMode: WorkspacePermissionMode, index: number) => {
    const Icon = MODE_ICON[optMode];
    const selected = normalized === optMode;
    const focused = focusedIdx === index;
    const optIsBypass = optMode === 'bypassPermissions';
    const optIsAuto = optMode === 'auto';
    return (
      <button
        key={optMode}
        type="button"
        role="option"
        aria-selected={selected}
        data-testid={`permission-option-${optMode}`}
        onMouseEnter={() => setFocusedIdx(index)}
        onClick={() => {
          onChange(optMode);
          setOpen(false);
        }}
        className="mo-hover flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors"
        style={{
          backgroundColor: selected || focused ? 'var(--mo-bg-elevated)' : 'transparent',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <Icon
          className="h-[18px] w-[18px] shrink-0"
          style={{
            color: optIsBypass
              ? 'var(--mo-diff-badge-mod-fg)'
              : optIsAuto
                ? '#059669'
                : 'var(--mo-fg-primary)',
          }}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-snug">
            {t(`permissionMode.${optMode}.label`)}
          </span>
          <span
            className="mt-0.5 block text-[11.5px] leading-relaxed"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {t(`permissionMode.${optMode}.desc`)}
          </span>
        </span>
        {selected && (
          <Check
            className="h-4 w-4 shrink-0"
            style={{ color: 'var(--mo-fg-secondary)' }}
          />
        )}
      </button>
    );
  };

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        data-testid="composer-permission-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={`${triggerLabel} · ${t('permissionMode.cycleHint')}`}
        onClick={() => setOpen((v) => !v)}
        className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium leading-none whitespace-nowrap transition-all disabled:opacity-50"
        style={{
          backgroundColor: pillBg,
          borderColor: pillBorder,
          color: pillColor,
          boxShadow: flash ? '0 0 0 2px rgba(16, 185, 129, 0.28)' : 'none',
        }}
      >
        <TriggerIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden leading-none @[440px]:inline">{triggerLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-testid="composer-permission-popover"
            role="listbox"
            aria-label={t('composer.permissionLabel')}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              boxShadow: '0 18px 42px rgba(0,0,0,0.18)',
            }}
            className="z-[85] rounded-2xl border p-2 text-xs"
          >
            <div className="space-y-0.5">
              {PRIMARY_PERMISSION_MODES.map((m, i) => renderOption(m, i))}
            </div>
            <div
              className="my-1.5 border-t pt-1.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {renderOption('plan', PRIMARY_PERMISSION_MODES.length)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
