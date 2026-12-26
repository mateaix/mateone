import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface UiSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  description?: string;
  badge?: string;
  priceTier?: string;
  icon?: ReactNode;
  group?: string;
  disabled?: boolean;
  railKey?: string;
  railLabel?: string;
  railBrand?: string;
  railKind?: 'provider' | 'cli';
  railRouteBadge?: boolean;
}

export type UiSelectVariant = 'toolbar' | 'outline-pill' | 'pill' | 'field';

export interface UiSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: UiSelectOption[];
  placeholder?: string;
  variant?: UiSelectVariant;
  leadingIcon?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  align?: 'left' | 'right';
  placement?: 'auto' | 'up' | 'down';
  minMenuWidth?: number;
  maxMenuHeight?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
}

export function filterSelectOptions(options: UiSelectOption[], query: string): UiSelectOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return options;
  return options.filter((opt) => {
    const haystack = [opt.label, opt.sublabel, opt.description, opt.group, opt.value]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function findFirstEnabledOptionIndex(options: UiSelectOption[]): number {
  const idx = options.findIndex((opt) => !opt.disabled);
  return idx >= 0 ? idx : 0;
}

export function findLastEnabledOptionIndex(options: UiSelectOption[]): number {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i]?.disabled) return i;
  }
  return 0;
}

interface MenuCoords {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

export function UiSelect({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  variant = 'field',
  leadingIcon,
  disabled = false,
  ariaLabel,
  title,
  align = 'left',
  placement = 'auto',
  minMenuWidth = 176,
  maxMenuHeight = 340,
  searchable = false,
  searchPlaceholder = 'Filter...',
  className = '',
}: UiSelectProps) {
  const [open, setOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wasOpenRef = useRef(false);

  const showSearch = searchable && options.length >= 8;
  const filteredOptions = useMemo(
    () => (showSearch ? filterSelectOptions(options, searchQuery) : options),
    [options, searchQuery, showSearch],
  );

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 8;
    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward =
      placement === 'up' || (placement === 'auto' && spaceBelow < 220 && spaceAbove > spaceBelow);

    const targetWidth = Math.min(
      400,
      viewportW - margin * 2,
      Math.max(rect.width, minMenuWidth),
    );
    const rawLeft = align === 'right' ? rect.right - targetWidth : rect.left;
    const left = Math.max(margin, Math.min(viewportW - targetWidth - margin, rawLeft));
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.min(maxMenuHeight, Math.max(120, availableHeight));

    if (openUpward) {
      setCoords({
        left,
        width: targetWidth,
        maxHeight,
        bottom: viewportH - rect.top + 6,
      });
    } else {
      setCoords({
        left,
        width: targetWidth,
        maxHeight,
        top: rect.bottom + 6,
      });
    }
  }, [align, maxMenuHeight, minMenuWidth, placement]);

  useLayoutEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setSearchQuery('');
      return;
    }
    updatePosition();
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
      setFocusedIndex(selectedIdx >= 0 ? selectedIdx : findFirstEnabledOptionIndex(options));
    }
  }, [open, options, updatePosition, value]);

  useEffect(() => {
    if (!open) return;
    setFocusedIndex((cur) => {
      if (filteredOptions.length === 0) return 0;
      return Math.min(cur, filteredOptions.length - 1);
    });
  }, [filteredOptions.length, open]);

  useEffect(() => {
    if (!open || !showSearch) return;
    const id = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[focusedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [focusedIndex, open]);

  const moveFocus = (delta: 1 | -1) => {
    if (filteredOptions.length === 0) return;
    let next = focusedIndex;
    for (let i = 0; i < filteredOptions.length; i++) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[next]?.disabled) {
        setFocusedIndex(next);
        return;
      }
    }
  };

  const commitOption = (opt: UiSelectOption | undefined) => {
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const variantClasses: Record<UiSelectVariant, string> = {
    toolbar: 'h-7 rounded-lg border px-2.5 text-xs mo-hover',
    'outline-pill': 'h-7 rounded-full border px-2.5 text-[11px] font-medium mo-hover',
    pill: 'h-7 rounded-full border-0 px-2.5 text-[11px] font-medium hover:opacity-85 transition-opacity',
    field: 'h-9 w-full rounded-lg border px-3 text-xs',
  };

  const variantStyle =
    variant === 'toolbar'
      ? {
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }
      : variant === 'outline-pill'
        ? {
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }
        : variant === 'pill'
          ? {
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-secondary)',
            }
          : {
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: open ? 'var(--mo-border-focus)' : 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            };

  let lastGroup: string | undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title ?? selectedOption?.label}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (!open) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
            return;
          }
          if (e.key === 'Escape' || e.key === 'Tab') {
            setOpen(false);
            return;
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            moveFocus(1);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            moveFocus(-1);
          } else if (e.key === 'Home') {
            e.preventDefault();
            setFocusedIndex(findFirstEnabledOptionIndex(filteredOptions));
          } else if (e.key === 'End') {
            e.preventDefault();
            setFocusedIndex(findLastEnabledOptionIndex(filteredOptions));
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            commitOption(filteredOptions[focusedIndex]);
          }
        }}
        className={`inline-flex shrink-0 cursor-pointer items-center justify-between gap-1.5 leading-none whitespace-nowrap outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variantClasses[variant]} ${className}`}
        style={variantStyle}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 leading-none">
          {leadingIcon ?? selectedOption?.icon}
          <span className="truncate leading-none">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            className="mo-popover-panel fixed z-[70] flex flex-col overflow-hidden rounded-2xl"
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              color: 'var(--mo-fg-primary)',
            }}
          >
            {showSearch && (
              <div
                className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2"
                style={{ borderColor: 'var(--mo-border-default)' }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  onChange={(e) => {
                    const nextQuery = e.target.value;
                    setSearchQuery(nextQuery);
                    setFocusedIndex(
                      findFirstEnabledOptionIndex(filterSelectOptions(options, nextQuery)),
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      moveFocus(1);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      moveFocus(-1);
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      setFocusedIndex(findFirstEnabledOptionIndex(filteredOptions));
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      setFocusedIndex(findLastEnabledOptionIndex(filteredOptions));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      commitOption(filteredOptions[focusedIndex]);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                  style={{ color: 'var(--mo-fg-primary)' }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => {
                      setSearchQuery('');
                      setFocusedIndex(findFirstEnabledOptionIndex(options));
                      searchInputRef.current?.focus();
                    }}
                    className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {searchQuery.trim() ? '—' : placeholder}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const showGroupHeader = Boolean(opt.group && opt.group !== lastGroup);
                if (opt.group) {
                  lastGroup = opt.group;
                }
                const selected = opt.value === value;
                const focused = idx === focusedIndex;
                return (
                  <div key={`${opt.value}-${idx}`}>
                    {showGroupHeader && (
                      <div
                        className={`px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider ${
                          idx > 0 ? 'mt-1.5 border-t pt-2' : 'pt-1'
                        }`}
                        style={{
                          color: 'var(--mo-fg-muted)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        {opt.group}
                      </div>
                    )}
                    <button
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setFocusedIndex(idx)}
                      onClick={() => commitOption(opt)}
                      className={`flex w-full items-start justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                        opt.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
                      }`}
                      style={{
                        backgroundColor:
                          selected || focused ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {opt.icon && (
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                          {opt.icon}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-medium leading-snug">{opt.label}</span>
                          {opt.priceTier && (
                            <span
                              className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium leading-none"
                              style={{
                                backgroundColor: 'var(--mo-pill-bg)',
                                color:
                                  opt.priceTier.toLowerCase() === 'free'
                                    ? 'var(--mo-diff-add-fg)'
                                    : 'var(--mo-fg-muted)',
                              }}
                            >
                              {opt.priceTier}
                            </span>
                          )}
                        </div>
                        {opt.sublabel && (
                          <div
                            className="mt-0.5 truncate font-mono text-[10px] leading-snug opacity-80"
                            style={{ color: 'var(--mo-fg-muted)' }}
                            title={opt.sublabel}
                          >
                            {opt.sublabel}
                          </div>
                        )}
                        {opt.description && (
                          <div
                            className="mt-0.5 truncate text-[10px] leading-snug"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {opt.description}
                          </div>
                        )}
                      </div>
                      <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
                        {opt.badge && (
                          <span
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none"
                            style={{
                              backgroundColor: 'var(--mo-pill-bg)',
                              color: 'var(--mo-fg-muted)',
                            }}
                          >
                            {opt.badge}
                          </span>
                        )}
                        {selected && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          />
                        )}
                      </div>
                    </button>
                  </div>
                );
              })
            )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
