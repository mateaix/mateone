import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Gauge } from 'lucide-react';
import { useI18n, type I18nParams } from '../../i18n';

export type ReasoningEffortLevel = 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

const EFFORT_STORAGE_KEY = 'mateone.composer.effort.v1';
const VALID_EFFORTS: ReadonlyArray<ReasoningEffortLevel> = [
  'auto',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];
const DEFAULT_NON_AUTO_EFFORTS: ReadonlyArray<ReasoningEffortLevel> = ['low', 'medium', 'high', 'xhigh'];
const POPOVER_WIDTH = 288;

function isValidEffort(value: string): value is ReasoningEffortLevel {
  return (VALID_EFFORTS as ReadonlyArray<string>).includes(value);
}

function readEffortStorageMap(): Record<string, ReasoningEffortLevel> {
  try {
    const raw = localStorage.getItem(EFFORT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    const out: Record<string, ReasoningEffortLevel> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && isValidEffort(v.toLowerCase())) {
        out[k] = v.toLowerCase() as ReasoningEffortLevel;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeEffortForSelection(selection: string, effort: ReasoningEffortLevel): void {
  try {
    const map = readEffortStorageMap();
    if (effort === 'auto') {
      delete map[selection];
    } else {
      map[selection] = effort;
    }
    localStorage.setItem(EFFORT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function normalizeSupportedEfforts(supportedEfforts?: string[] | null): ReasoningEffortLevel[] {
  const seen = new Set<ReasoningEffortLevel>(['auto']);
  const extras: ReasoningEffortLevel[] = [];
  if (Array.isArray(supportedEfforts)) {
    for (const raw of supportedEfforts) {
      const normalized = String(raw).trim().toLowerCase();
      if (normalized && normalized !== 'auto' && isValidEffort(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        extras.push(normalized);
      }
    }
  }
  return ['auto', ...(extras.length > 0 ? extras : DEFAULT_NON_AUTO_EFFORTS)];
}

export function useReasoningEffort(modelSelection: string, supportedEfforts?: string[] | null) {
  const availableLevels = useMemo(
    () => normalizeSupportedEfforts(supportedEfforts),
    [supportedEfforts],
  );
  const [effort, setEffortState] = useState<ReasoningEffortLevel>(() => {
    const stored = readEffortStorageMap()[modelSelection];
    return stored && availableLevels.includes(stored) ? stored : 'auto';
  });

  useEffect(() => {
    const stored = readEffortStorageMap()[modelSelection];
    const next = stored && availableLevels.includes(stored) ? stored : 'auto';
    setEffortState(next);
  }, [modelSelection, availableLevels]);

  const setEffort = useCallback(
    (next: ReasoningEffortLevel) => {
      const resolved = availableLevels.includes(next) ? next : 'auto';
      setEffortState(resolved);
      writeEffortForSelection(modelSelection, resolved);
    },
    [modelSelection, availableLevels],
  );

  return { effort, setEffort, availableLevels };
}

function getEffortMeta(
  level: ReasoningEffortLevel,
  t: (key: string, params?: I18nParams) => string,
) {
  return {
    short: t(`effort.${level}.short`),
    full: t(`effort.${level}.full`),
    desc: t(`effort.${level}.desc`),
  };
}

interface FloatingCoords {
  left: number;
  top?: number;
  bottom?: number;
}

export function ComposerEffortControl({
  effort,
  availableLevels,
  onChange,
  popoverPlacement = 'above',
  disabled = false,
}: {
  effort: ReasoningEffortLevel;
  availableLevels: ReasoningEffortLevel[];
  onChange: (next: ReasoningEffortLevel) => void;
  isZh?: boolean;
  popoverPlacement?: 'above' | 'below';
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [hoveredLevel, setHoveredLevel] = useState<ReasoningEffortLevel | null>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef(false);

  const activeIdx = Math.max(0, availableLevels.indexOf(effort));
  const displayLevel =
    scrubIdx !== null ? availableLevels[scrubIdx] ?? effort : effort;
  const displayMeta = getEffortMeta(displayLevel, t);
  const highlightedLevel = hoveredLevel ?? displayLevel;
  const highlightedMeta = getEffortMeta(highlightedLevel, t);
  const isCustomEffort = displayLevel !== 'auto';

  const updateFloatingPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - POPOVER_WIDTH - 8));
    const spaceAbove = rect.top - 8;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openAbove =
      popoverPlacement === 'above'
        ? spaceAbove >= 165 || spaceAbove >= spaceBelow
        : spaceBelow < 165 && spaceAbove > spaceBelow;
    if (openAbove) {
      setCoords({ left, bottom: Math.max(8, window.innerHeight - rect.top + 8) });
    } else {
      setCoords({ left, top: Math.min(window.innerHeight - 165, rect.bottom + 8) });
    }
  }, [popoverPlacement]);

  useLayoutEffect(() => {
    if (!open && scrubIdx === null) return;
    updateFloatingPosition();
  }, [open, scrubIdx, updateFloatingPosition]);

  useEffect(() => {
    if (!open && scrubIdx === null) return;
    const onResizeOrScroll = () => updateFloatingPosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, scrubIdx, updateFloatingPosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
    };
  }, [open]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0 || availableLevels.length <= 1) return;
    const startX = e.clientX;
    const startIdx = Math.max(0, availableLevels.indexOf(effort));
    let scrubbing = false;
    let movedHorizontally = false;
    let cancelled = false;
    let latestIdx = startIdx;

    const cleanup = () => {
      window.clearTimeout(holdTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onEsc, true);
    };

    const enterScrub = (nextIdx: number) => {
      if (!scrubbing) {
        scrubbing = true;
        setOpen(false);
      }
      latestIdx = nextIdx;
      setScrubIdx(nextIdx);
    };

    const holdTimer = window.setTimeout(() => {
      if (!cancelled) enterScrub(startIdx);
    }, 220);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) >= 10) {
        movedHorizontally = true;
      }
      if (!scrubbing && !movedHorizontally) return;
      const stepDelta = Math.round(dx / 28);
      const nextIdx = Math.max(0, Math.min(availableLevels.length - 1, startIdx + stepDelta));
      enterScrub(nextIdx);
    };

    const onUp = () => {
      cleanup();
      if (scrubbing && !cancelled && (movedHorizontally || latestIdx !== startIdx)) {
        suppressNextClickRef.current = true;
        const nextLevel = availableLevels[latestIdx] ?? effort;
        onChange(nextLevel);
      }
      setScrubIdx(null);
    };

    const onCancel = () => {
      cancelled = true;
      cleanup();
      setScrubIdx(null);
    };

    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        cancelled = true;
        suppressNextClickRef.current = true;
        cleanup();
        setScrubIdx(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onEsc, true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        data-testid="composer-effort-trigger"
        onPointerDown={handlePointerDown}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          setOpen((v) => !v);
        }}
        className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none whitespace-nowrap transition-colors select-none disabled:opacity-50"
        style={{
          backgroundColor: isCustomEffort || open ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
          borderColor: isCustomEffort || open ? 'var(--mo-send-bg)' : 'transparent',
          color: isCustomEffort || open ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
        }}
        title={t('effort.tooltip', { level: displayMeta.full })}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Gauge className="h-3 w-3 shrink-0" />
        <span>{displayMeta.short}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 opacity-70 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {scrubIdx !== null &&
        coords &&
        createPortal(
          <div
            data-testid="composer-effort-scrub-hud"
            className="mo-popover-panel pointer-events-none fixed z-[75] flex items-center gap-1 rounded-full px-2 py-1 text-[10.5px] whitespace-nowrap shadow-lg"
            style={{
              left: `${coords.left}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
            }}
          >
            {availableLevels.map((lvl, idx) => {
              const active = idx === scrubIdx;
              return (
                <span
                  key={lvl}
                  className="rounded-full px-1.5 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                    color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {getEffortMeta(lvl, t).short}
                </span>
              );
            })}
          </div>,
          document.body,
        )}

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={t('effort.ariaLabel')}
            data-testid="composer-effort-popover"
            className="mo-popover-panel fixed z-[75] w-72 rounded-2xl p-2.5 text-xs"
            style={{
              left: `${coords.left}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              color: 'var(--mo-fg-primary)',
            }}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('effort.title')}
              </span>
              <span className="font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {highlightedMeta.full}
              </span>
            </div>

            <div
              className="grid gap-1 rounded-xl border p-1"
              style={{
                gridTemplateColumns: `repeat(${availableLevels.length}, minmax(0, 1fr))`,
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {availableLevels.map((lvl, idx) => {
                const selected = idx === activeIdx;
                const meta = getEffortMeta(lvl, t);
                return (
                  <button
                    key={lvl}
                    type="button"
                    data-testid={`composer-effort-option-${lvl}`}
                    onMouseEnter={() => setHoveredLevel(lvl)}
                    onMouseLeave={() => setHoveredLevel(null)}
                    onClick={() => {
                      onChange(lvl);
                      setOpen(false);
                    }}
                    className="cursor-pointer rounded-lg px-1.5 py-1.5 text-center text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--mo-send-bg)' : 'transparent',
                      color: selected ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {meta.short}
                  </button>
                );
              })}
            </div>

            <p className="mt-2 text-[10.5px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
              {highlightedMeta.desc}
            </p>
            <p className="mt-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('effort.scrubTip')}
            </p>
          </div>,
          document.body,
        )}
    </>
  );
}
