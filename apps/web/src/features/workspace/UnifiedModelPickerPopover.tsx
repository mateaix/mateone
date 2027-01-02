import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Clock3,
  Cloud,
  Columns2,
  Cpu,
  LayoutGrid,
  Plus,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { UiSelectOption } from '../../components/ui';
import { ProviderLogo } from '../models/ProviderLogo';
import {
  readEffortStorageMap,
  writeEffortForSelection,
  type ReasoningEffortLevel,
} from './ComposerEffortControl';
import {
  MODEL_PICKER_PREFS_EVENT,
  buildModelPickerRailItems,
  extractBrandTabsForOptions,
  isTrackableModelSelection,
  matchesRailFilter,
  readFavoriteModels,
  readRecentModels,
  recordRecentModel,
  toggleFavoriteModel,
  type ModelPickerRailItem,
} from './modelPickerState';

export interface UnifiedModelPickerPopoverProps {
  value: string;
  onChange: (value: string) => void;
  onSelectionApplied?: (nextValue: string, prevValue: string) => void;
  options: UiSelectOption[];
  popoverPlacement?: 'above' | 'below';
  disabled?: boolean;
  onQuickCompare?: (targetValue: string) => void;
  onOpenModelsSettings?: () => void;
  className?: string;
}

type SubTabId = 'all' | 'recent' | 'favorites';

interface FloatingCoords {
  left: number;
  width: number;
  height: number;
  top?: number;
  bottom?: number;
}

interface OptionSection {
  key: string;
  title?: string;
  items: UiSelectOption[];
}

const ROUTE_STAR_PATH =
  'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962' +
  'L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0' +
  'L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964' +
  'L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z';

function RouteSparkleBadge({ size = 16, children }: { size?: number; children: React.ReactNode }) {
  const starSize = Math.max(8, Math.round(size * 0.56)) + 1;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" aria-hidden>
      {children}
      <svg
        width={starSize}
        height={starSize}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        className="pointer-events-none absolute"
        style={{ right: -Math.round(size * 0.34), top: -Math.round(size * 0.28) }}
      >
        <path d={ROUTE_STAR_PATH} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function renderRailLogo(item: ModelPickerRailItem, size = 16) {
  if (item.kind === 'all') {
    return <LayoutGrid style={{ width: size, height: size }} className="shrink-0" />;
  }
  if (item.id === 'cli') {
    return <Terminal style={{ width: size, height: size }} className="shrink-0" />;
  }
  const logo = (
    <ProviderLogo brand={item.brand || item.label} label={item.label} size={size} />
  );
  if (item.routeBadge) {
    return <RouteSparkleBadge size={size}>{logo}</RouteSparkleBadge>;
  }
  return logo;
}

function renderEngineGlyph(kind?: UiSelectOption['engineBadge']) {
  if (kind === 'cli') return <Terminal className="h-3 w-3 shrink-0 opacity-70" />;
  if (kind === 'cloud') return <Cloud className="h-3 w-3 shrink-0 opacity-70" />;
  if (kind === 'magpie') return <Sparkles className="h-3 w-3 shrink-0 opacity-70" />;
  if (kind === 'local') return <Cpu className="h-3 w-3 shrink-0 opacity-70" />;
  return null;
}

function formatContextCompact(ctx?: number): string | null {
  if (!ctx || !Number.isFinite(ctx) || ctx <= 0) return null;
  if (ctx >= 1_000_000) {
    const m = ctx / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  return `${Math.round(ctx / 1000)}K`;
}

function formatPriceInline(cost?: number): string | null {
  if (cost === undefined || cost === null || !Number.isFinite(cost)) return null;
  if (cost === 0) return '$0';
  return cost < 0.1 ? `$${cost.toFixed(3)}` : `$${cost.toFixed(2)}`;
}

function renderOptionIcon(opt: UiSelectOption | undefined, sizeClass = 'h-3.5 w-3.5') {
  if (opt?.icon) {
    return (
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px]">
        {opt.icon}
      </span>
    );
  }
  const val = opt?.value ?? '';
  if (val.startsWith('cli::')) return <Terminal className={`${sizeClass} shrink-0 opacity-80`} />;
  if (val.startsWith('local::magpie::') || val === 'auto') {
    return <Sparkles className={`${sizeClass} shrink-0 opacity-80`} />;
  }
  if (val.startsWith('local::')) return <Cpu className={`${sizeClass} shrink-0 opacity-80`} />;
  if (val.startsWith('cloud::')) return <Cloud className={`${sizeClass} shrink-0 opacity-80`} />;
  return <Server className={`${sizeClass} shrink-0 opacity-80`} />;
}

function matchesSearch(opt: UiSelectOption, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const hay = [opt.label, opt.sublabel, opt.description, opt.badge, opt.group, opt.value]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
}

export function UnifiedModelPickerPopover({
  value,
  onChange,
  onSelectionApplied,
  options,
  popoverPlacement = 'above',
  disabled = false,
  onQuickCompare,
  onOpenModelsSettings,
  className = '',
}: UnifiedModelPickerPopoverProps) {
  const { t, locale } = useI18n();
  const isZhLocale = locale.toLowerCase().startsWith('zh');
  const [open, setOpen] = useState(false);
  const [railId, setRailId] = useState<string>('all');
  const [activeBrand, setActiveBrand] = useState<string>('all');
  const [subTab, setSubTab] = useState<SubTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [expandedConfigValue, setExpandedConfigValue] = useState<string | null>(null);
  const [hoveredRail, setHoveredRail] = useState<{ label: string; meta: string; top: number } | null>(null);
  const [favorites, setFavorites] = useState<string[]>(() => readFavoriteModels());
  const [recents, setRecents] = useState<string[]>(() => readRecentModels());
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const syncPrefs = () => {
      setFavorites(readFavoriteModels());
      setRecents(readRecentModels());
    };
    window.addEventListener(MODEL_PICKER_PREFS_EVENT, syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener(MODEL_PICKER_PREFS_EVENT, syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? options[0],
    [options, value],
  );

  const optionByValue = useMemo(() => {
    const map = new Map<string, UiSelectOption>();
    for (const opt of options) {
      map.set(opt.value, opt);
    }
    return map;
  }, [options]);

  const railItems = useMemo(
    () =>
      buildModelPickerRailItems(
        options,
        {
          all: t('modelPicker.railAll'),
          cloud: t('modelPicker.railCloud'),
          magpie: t('modelPicker.railMagpie'),
          local: t('modelPicker.railLocal'),
          custom: t('modelPicker.railCustom'),
          cli: t('ws.route.localCliGroup'),
        },
        { groupClis: true },
      ),
    [options, t],
  );

  useEffect(() => {
    if (railId !== 'all' && !railItems.some((item) => item.id === railId)) {
      setRailId('all');
    }
  }, [railId, railItems]);

  useEffect(() => {
    setActiveBrand('all');
    setExpandedConfigValue(null);
  }, [railId, open]);

  const railOptions = useMemo(
    () =>
      railId === 'all'
        ? options
        : options.filter((opt) => matchesRailFilter(opt, railId)),
    [options, railId],
  );

  const brandTabs = useMemo(
    () => (railId === 'all' ? [] : extractBrandTabsForOptions(railOptions, 2)),
    [railId, railOptions],
  );

  useEffect(() => {
    if (activeBrand !== 'all' && !brandTabs.some((bt) => bt.key === activeBrand)) {
      setActiveBrand('all');
    }
  }, [activeBrand, brandTabs]);

  const favoritesInOptions = useMemo(
    () =>
      favorites
        .map((fav) => optionByValue.get(fav))
        .filter((opt): opt is UiSelectOption => Boolean(opt)),
    [favorites, optionByValue],
  );

  const recentsInOptions = useMemo(
    () =>
      recents
        .map((val) => optionByValue.get(val))
        .filter((opt): opt is UiSelectOption => Boolean(opt)),
    [recents, optionByValue],
  );

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const selectableCount = useMemo(
    () => options.filter((o) => isTrackableModelSelection(o.value)).length,
    [options],
  );

  const sections = useMemo<OptionSection[]>(() => {
    const trimmed = searchQuery.trim();
    if (railId === 'all' && subTab === 'recent') {
      const items = recentsInOptions.filter((opt) => matchesSearch(opt, trimmed));
      return items.length > 0 ? [{ key: 'recent', items }] : [];
    }
    if (railId === 'all' && subTab === 'favorites') {
      const items = favoritesInOptions.filter((opt) => matchesSearch(opt, trimmed));
      return items.length > 0 ? [{ key: 'favorites', items }] : [];
    }

    const baseList =
      railId === 'all'
        ? options
        : activeBrand === 'all'
          ? railOptions
          : railOptions.filter(
              (opt) => (opt.brandKey?.trim().toLowerCase() ?? '') === activeBrand,
            );
    const filtered = baseList.filter((opt) => matchesSearch(opt, trimmed));
    if (filtered.length === 0) return [];

    if (railId === 'all' && subTab === 'all' && !trimmed) {
      const out: OptionSection[] = [];
      const favItems = filtered.filter((opt) => favoriteSet.has(opt.value));
      if (favItems.length > 0) {
        out.push({
          key: '__favorites__',
          title: t('modelPicker.sectionFavorites'),
          items: favItems,
        });
      }

      const utilityRows: UiSelectOption[] = [];
      const groupBuckets = new Map<string, UiSelectOption[]>();

      for (const opt of filtered) {
        if (favoriteSet.has(opt.value)) continue;
        if (opt.value === 'auto' || opt.value === 'none' || !opt.group) {
          utilityRows.push(opt);
          continue;
        }
        const bucket = groupBuckets.get(opt.group) ?? [];
        bucket.push(opt);
        groupBuckets.set(opt.group, bucket);
      }

      for (const [groupName, items] of groupBuckets.entries()) {
        out.push({ key: `grp:${groupName}`, title: groupName, items });
      }
      if (utilityRows.length > 0) {
        out.push({ key: '__utility__', items: utilityRows });
      }
      return out;
    }

    return [{ key: 'flat', items: filtered }];
  }, [
    railId,
    activeBrand,
    railOptions,
    subTab,
    searchQuery,
    recentsInOptions,
    favoritesInOptions,
    options,
    favoriteSet,
    t,
  ]);

  const flatOptions = useMemo(
    () => sections.flatMap((sec) => sec.items),
    [sections],
  );

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const width = Math.min(448, Math.max(280, vw - margin * 2));
    const spaceAbove = rect.top - margin - 8;
    const spaceBelow = vh - rect.bottom - margin - 8;
    const openAbove =
      popoverPlacement === 'above'
        ? spaceAbove >= 260 || spaceAbove >= spaceBelow
        : spaceBelow < 260 && spaceAbove > spaceBelow;
    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const height = Math.min(440, Math.max(240, availableHeight));
    const rawLeft = rect.right - width;
    const left = Math.max(margin, Math.min(vw - width - margin, rawLeft));

    if (openAbove) {
      setCoords({ left, width, height, bottom: Math.max(margin, vh - rect.top + 8) });
    } else {
      setCoords({ left, width, height, top: Math.min(vh - height - margin, rect.bottom + 8) });
    }
  }, [popoverPlacement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }
    setSubTab('all');
    const selIdx = flatOptions.findIndex((opt) => opt.value === value && !opt.disabled);
    setFocusedIndex(selIdx >= 0 ? selIdx : 0);
    if (typeof window !== 'undefined' && window.innerWidth >= 640) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
    // Reset focus only when opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setFocusedIndex((cur) => {
      if (flatOptions.length === 0) return 0;
      return Math.min(cur, flatOptions.length - 1);
    });
  }, [flatOptions.length]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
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
    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    rowRefs.current[focusedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [focusedIndex, open]);

  const handleSelectOption = (opt: UiSelectOption) => {
    if (opt.disabled) return;
    const prevValue = value;
    const nextRecents = recordRecentModel(opt.value);
    setRecents(nextRecents);
    onChange(opt.value);
    if (opt.value !== prevValue) {
      onSelectionApplied?.(opt.value, prevValue);
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (flatOptions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((cur) => (cur + 1) % flatOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((cur) => (cur - 1 + flatOptions.length) % flatOptions.length);
    } else if (e.key === 'Enter') {
      const target = flatOptions[focusedIndex];
      if (target && !target.disabled) {
        e.preventDefault();
        handleSelectOption(target);
      }
    }
  };

  const activeRailItem =
    railItems.find((item) => item.id === railId) ?? railItems[0];
  const cloudSourceSummary = useMemo(
    () =>
      railId === 'cloud'
        ? railOptions.find((o) => o.sourceSummary)?.sourceSummary ?? null
        : null,
    [railId, railOptions],
  );
  const showTopHeader =
    railId === 'all' ||
    brandTabs.length >= 2 ||
    railOptions.length >= 8 ||
    searchQuery.trim().length > 0;
  let runningRowIdx = 0;
  rowRefs.current = [];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        data-testid="unified-model-picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={selectedOption?.label}
        onClick={() => setOpen((v) => !v)}
        className={`mo-hover inline-flex h-7 min-w-0 max-w-[188px] shrink cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium leading-none transition-colors select-none disabled:opacity-50 ${className}`}
        style={{
          backgroundColor: open ? 'var(--mo-bg-elevated)' : 'var(--mo-pill-bg)',
          borderColor: open ? 'var(--mo-border-default)' : 'transparent',
          color: 'var(--mo-fg-primary)',
        }}
      >
        {renderOptionIcon(selectedOption)}
        <span className="truncate">{selectedOption?.label || value}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t('modelPicker.railAll')}
            data-testid="unified-model-picker-popover"
            onWheel={(e) => e.stopPropagation()}
            onKeyDown={handleListKeyDown}
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              height: `${coords.height}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              color: 'var(--mo-fg-primary)',
            }}
            className="mo-popover-panel fixed z-[85] flex overflow-hidden rounded-2xl text-xs shadow-2xl"
          >
            {/* Left Vertical Brand Source Rail */}
            <div
              className="flex min-h-0 w-12 shrink-0 flex-col items-center gap-0.5 overflow-x-hidden overflow-y-auto border-r px-1.5 py-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {railItems.map((item) => {
                const active = railId === item.id;
                return (
                  <div key={item.id} className="contents">
                    {item.separatorBefore && (
                      <div
                        aria-hidden
                        className="my-[3px] w-[22px] shrink-0 border-t"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      />
                    )}
                    <button
                      type="button"
                      data-testid={`model-picker-rail-${item.id}`}
                      title={`${item.label} (${item.count})`}
                      aria-label={`${item.label} (${item.count})`}
                      aria-pressed={active}
                      onMouseEnter={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setHoveredRail({
                          label: item.label,
                          meta:
                            typeof item.quotaPct === 'number'
                              ? `${item.count} · ${item.quotaPct}%`
                              : `${item.count}`,
                          top: rect.top + rect.height / 2,
                        });
                      }}
                      onMouseLeave={() => setHoveredRail(null)}
                      onClick={() => {
                        setRailId(item.id);
                        setFocusedIndex(0);
                      }}
                      className="mo-hover relative flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                        boxShadow: active ? 'inset 0 0 0 1px var(--mo-border-default)' : 'none',
                      }}
                    >
                      {active && (
                        <span
                          className="absolute left-0.5 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-full"
                          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                        />
                      )}
                      {renderRailLogo(item, 16)}
                      {typeof item.quotaPct === 'number' && (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute bottom-0.5 left-1.5 right-1.5 h-[2px] overflow-hidden rounded-full"
                          style={{ backgroundColor: 'rgba(128,128,128,0.28)' }}
                        >
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${Math.max(4, Math.min(100, item.quotaPct))}%`,
                              backgroundColor: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                            }}
                          />
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Right Content Pane */}
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Sub-tabs / Brand Filter Bar + Search (hidden on compact single-brand sources for compact clarity) */}
              {showTopHeader && (
              <div
                className="shrink-0 space-y-2 border-b px-2.5 pt-2.5 pb-2"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {railId === 'all' ? (
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'all', label: t('modelPicker.tabAll'), Icon: LayoutGrid },
                        { id: 'recent', label: t('modelPicker.tabRecent'), Icon: Clock3 },
                        {
                          id: 'favorites',
                          label: t('modelPicker.tabFavorites'),
                          Icon: Star,
                          count: favoritesInOptions.length,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = subTab === tab.id;
                      const TabIcon = tab.Icon;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          data-testid={`model-picker-tab-${tab.id}`}
                          onClick={() => {
                            setSubTab(tab.id);
                            setFocusedIndex(0);
                          }}
                          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                            color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          <TabIcon className="h-3 w-3 shrink-0" />
                          <span>{tab.label}</span>
                          {'count' in tab && tab.count > 0 && (
                            <span
                              className="rounded-full px-1 text-[9.5px] leading-tight tabular-nums"
                              style={{
                                backgroundColor: 'var(--mo-pill-bg)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : brandTabs.length >= 2 ? (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      data-testid="model-picker-brand-all"
                      onClick={() => {
                        setActiveBrand('all');
                        setFocusedIndex(0);
                      }}
                      className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: activeBrand === 'all' ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: activeBrand === 'all' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                      }}
                    >
                      <LayoutGrid className="h-3 w-3 shrink-0" />
                      <span>{t('modelPicker.tabAll')}</span>
                    </button>
                    {brandTabs.map((bt) => {
                      const active = activeBrand === bt.key;
                      return (
                        <button
                          key={bt.key}
                          type="button"
                          data-testid={`model-picker-brand-${bt.key}`}
                          title={`${bt.label} (${bt.count})`}
                          aria-label={`${bt.label} (${bt.count})`}
                          onClick={() => {
                            setActiveBrand(bt.key);
                            setFocusedIndex(0);
                          }}
                          className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                            color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                            boxShadow: active ? 'inset 0 0 0 1px var(--mo-border-default)' : 'none',
                          }}
                        >
                          <ProviderLogo brand={bt.brand} label={bt.label} size={14} />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {activeRailItem && (
                        <span className="inline-flex shrink-0 items-center justify-center" style={{ color: 'var(--mo-fg-primary)' }}>
                          {renderRailLogo(activeRailItem, 14)}
                        </span>
                      )}
                      <span className="truncate text-[11.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {activeRailItem?.label ?? ''}
                      </span>
                    </div>
                    <span className="shrink-0 text-[10.5px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                      {activeRailItem?.count ?? 0}
                    </span>
                  </div>
                )}

                <div
                  className="flex h-8 items-center gap-2 rounded-lg border px-2.5"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    data-testid="model-picker-search"
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setFocusedIndex(0);
                    }}
                    placeholder={t('modelPicker.searchPlaceholder')}
                    className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear"
                      className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              )}

              {/* Cloud Plan & Balance Strip (compact header) */}
              {railId === 'cloud' && cloudSourceSummary && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[10.5px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-canvas)',
                  }}
                >
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {activeRailItem?.label}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                      {cloudSourceSummary}
                    </span>
                    {typeof activeRailItem?.quotaPct === 'number' && (
                      <span
                        className="h-1.5 w-12 overflow-hidden rounded-full"
                        style={{ backgroundColor: 'rgba(128,128,128,0.22)' }}
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(4, Math.min(100, activeRailItem.quotaPct))}%`,
                            backgroundColor: 'var(--mo-accent-primary)',
                          }}
                        />
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Scrollable Model List */}
              <div
                role="listbox"
                className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-2 py-2"
              >
                {sections.length === 0 ? (
                  <div
                    className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center text-[11.5px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {subTab === 'recent' && railId === 'all' && !searchQuery ? (
                      <>
                        <Clock3 className="h-5 w-5 opacity-45" />
                        <span>{t('modelPicker.emptyRecent')}</span>
                      </>
                    ) : subTab === 'favorites' && railId === 'all' && !searchQuery ? (
                      <>
                        <Star className="h-5 w-5 opacity-45" />
                        <span>{t('modelPicker.emptyFavorites')}</span>
                      </>
                    ) : (
                      <span>{t('modelPicker.emptySearch')}</span>
                    )}
                  </div>
                ) : (
                  sections.map((section) => (
                    <div
                      key={section.key}
                      className={`space-y-0.5 ${section.key === '__utility__' ? 'border-t pt-2' : ''}`}
                      style={section.key === '__utility__' ? { borderColor: 'var(--mo-border-default)' } : undefined}
                    >
                      {section.title && (
                        <div
                          className="px-2 pb-1 text-[10px] font-medium tracking-wide"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {section.title}
                        </div>
                      )}
                      {section.items.map((opt) => {
                        const rowIndex = runningRowIdx;
                        runningRowIdx += 1;
                        const isSelected = opt.value === value;
                        const isFocused = rowIndex === focusedIndex;
                        const isFav = favoriteSet.has(opt.value);
                        const trackable = isTrackableModelSelection(opt.value);
                        const canQuickPk = Boolean(onQuickCompare && trackable && opt.value !== value);
                        const hasQuickConfig = Boolean(
                          trackable &&
                            (opt.contextWindow ||
                              opt.inputCostPerMtok !== undefined ||
                              opt.supportedEfforts?.length ||
                              opt.supportsThinking ||
                              opt.supportsVision),
                        );
                        const isConfigExpanded = expandedConfigValue === opt.value;
                        const ctxText = formatContextCompact(opt.contextWindow);
                        const inPrice = formatPriceInline(opt.inputCostPerMtok);
                        const outPrice = formatPriceInline(opt.outputCostPerMtok);
                        const storedEffort = readEffortStorageMap()[opt.value] ?? 'auto';
                        const effortLevels: ReasoningEffortLevel[] = (() => {
                          const raw = opt.supportedEfforts;
                          if (raw && raw.length > 0) {
                            const filtered = raw
                              .map((e) => e.toLowerCase())
                              .filter((e): e is ReasoningEffortLevel =>
                                ['low', 'medium', 'high', 'xhigh', 'max'].includes(e),
                              );
                            if (filtered.length > 0) return ['auto', ...Array.from(new Set(filtered))];
                          }
                          return opt.supportsThinking ? ['auto', 'low', 'medium', 'high'] : [];
                        })();

                        return (
                          <div key={`${section.key}:${opt.value}`} className="space-y-1">
                          <div
                            ref={(el) => {
                              rowRefs.current[rowIndex] = el;
                            }}
                            role="option"
                            aria-selected={isSelected}
                            data-testid={`model-picker-row-${opt.value}`}
                            onMouseEnter={() => setFocusedIndex(rowIndex)}
                            onClick={() => handleSelectOption(opt)}
                            className="group flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors"
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--mo-bg-elevated)'
                                : isFocused
                                  ? 'var(--mo-pill-bg)'
                                  : 'transparent',
                              opacity: opt.disabled ? 0.5 : 1,
                            }}
                          >
                            {renderOptionIcon(opt)}
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="truncate text-[12.5px] font-medium"
                                  style={{ color: 'var(--mo-fg-primary)' }}
                                >
                                  {opt.label}
                                </span>
                                {opt.priceTier && (
                                  <span
                                    className="shrink-0 text-[10px] font-medium leading-none tracking-tight"
                                    style={{ color: 'var(--mo-fg-muted)' }}
                                  >
                                    {opt.priceTier}
                                  </span>
                                )}
                                {typeof opt.discountPct === 'number' && opt.discountPct > 0 && (
                                  <span
                                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none tabular-nums"
                                    style={{
                                      backgroundColor: 'var(--mo-pill-bg)',
                                      color: 'var(--mo-fg-secondary)',
                                    }}
                                  >
                                    ↓{opt.discountPct}%
                                  </span>
                                )}
                                {opt.badge && (
                                  <span
                                    className="hidden max-w-[96px] shrink-0 truncate rounded px-1 py-0.5 text-[9.5px] leading-none sm:inline"
                                    style={{
                                      backgroundColor: 'var(--mo-bg-canvas)',
                                      color: 'var(--mo-fg-muted)',
                                    }}
                                  >
                                    {opt.badge}
                                  </span>
                                )}
                              </div>
                              {opt.description && (
                                <div
                                  className="mt-0.5 truncate text-[10.5px]"
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  {opt.description}
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {(opt.engineBadge || opt.effortLabel) && (
                                <span
                                  className={`inline-flex items-center gap-0.5 text-[10.5px] whitespace-nowrap transition-opacity ${
                                    isFocused ? 'hidden' : 'group-hover:hidden'
                                  }`}
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  {renderEngineGlyph(opt.engineBadge)}
                                  {opt.effortLabel && <span>{opt.effortLabel}</span>}
                                </span>
                              )}
                              {hasQuickConfig && (
                                <button
                                  type="button"
                                  data-testid={`model-picker-cfg-${opt.value}`}
                                  title={isZhLocale ? '模型详情与强度' : 'Details & effort'}
                                  aria-label={isZhLocale ? '模型详情与强度' : 'Details & effort'}
                                  onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedConfigValue((cur) => (cur === opt.value ? null : opt.value));
                                  }}
                                  className={`mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-opacity ${
                                    isConfigExpanded || isFocused
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover:opacity-80'
                                  }`}
                                  style={{
                                    color: isConfigExpanded ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                                  }}
                                >
                                  <SlidersHorizontal className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {trackable && (
                                <button
                                  type="button"
                                  data-testid={`model-picker-star-${opt.value}`}
                                  title={isFav ? t('modelPicker.starRemove') : t('modelPicker.starAdd')}
                                  aria-label={isFav ? t('modelPicker.starRemove') : t('modelPicker.starAdd')}
                                  onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFavorites(toggleFavoriteModel(opt.value));
                                  }}
                                  className={`mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-opacity ${
                                    isFav || isSelected || isFocused
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover:opacity-80'
                                  }`}
                                >
                                  <Star
                                    className="h-3.5 w-3.5"
                                    style={{
                                      color: isFav ? '#f59e0b' : 'var(--mo-fg-muted)',
                                      fill: isFav ? '#f59e0b' : 'none',
                                    }}
                                  />
                                </button>
                              )}
                              {canQuickPk && (
                                <button
                                  type="button"
                                  data-testid={`model-picker-pk-${opt.value}`}
                                  title={t('modelPicker.quickPk')}
                                  aria-label={t('modelPicker.quickPk')}
                                  onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onQuickCompare?.(opt.value);
                                    setOpen(false);
                                  }}
                                  className={`mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-opacity ${
                                    isFocused ? 'opacity-100' : 'opacity-0 group-hover:opacity-80'
                                  }`}
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                >
                                  <Columns2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {isSelected && (
                                <Check
                                  className="ml-0.5 h-3.5 w-3.5 shrink-0"
                                  style={{ color: 'var(--mo-accent-primary)' }}
                                />
                              )}
                            </div>
                          </div>
                          {isConfigExpanded && (
                            <div
                              className="mx-2 mb-1 space-y-2 rounded-xl border px-3 py-2 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                backgroundColor: 'var(--mo-bg-canvas)',
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex flex-wrap items-center gap-2 font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                                {ctxText && <span>{ctxText} ctx</span>}
                                {inPrice && outPrice && (
                                  <span>
                                    In {inPrice}/M · Out {outPrice}/M
                                    {opt.discountPct ? ` (↓${opt.discountPct}%)` : ''}
                                  </span>
                                )}
                                {opt.supportsThinking && (
                                  <span className="rounded px-1 py-0.5 text-[9.5px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                                    Thinking
                                  </span>
                                )}
                                {opt.supportsVision && (
                                  <span className="rounded px-1 py-0.5 text-[9.5px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                                    Vision
                                  </span>
                                )}
                              </div>
                              {effortLevels.length > 0 && (
                                <div className="flex items-center justify-between gap-2">
                                  <span style={{ color: 'var(--mo-fg-secondary)' }}>
                                    {isZhLocale ? '思考强度' : 'Effort'}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    {effortLevels.map((lvl) => {
                                      const activeLvl = storedEffort === lvl;
                                      const lbl =
                                        lvl === 'auto'
                                          ? isZhLocale ? '自动' : 'Auto'
                                          : lvl === 'low'
                                            ? isZhLocale ? '低' : 'Low'
                                            : lvl === 'medium'
                                              ? isZhLocale ? '中' : 'Med'
                                              : lvl === 'high'
                                                ? isZhLocale ? '高' : 'High'
                                                : isZhLocale ? '极高' : 'Max';
                                      return (
                                        <button
                                          key={lvl}
                                          type="button"
                                          onClick={() => writeEffortForSelection(opt.value, lvl)}
                                          className="cursor-pointer rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors"
                                          style={{
                                            backgroundColor: activeLvl ? 'var(--mo-accent-primary)' : 'var(--mo-pill-bg)',
                                            color: activeLvl ? '#fff' : 'var(--mo-fg-secondary)',
                                          }}
                                        >
                                          {lbl}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>

              {/* Footer */}
              <div
                className="flex shrink-0 items-center justify-between gap-2 border-t px-2.5 py-2"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                {onOpenModelsSettings ? (
                  <button
                    type="button"
                    data-testid="model-picker-configure-btn"
                    onClick={() => {
                      setOpen(false);
                      onOpenModelsSettings();
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    <Plus className="h-3.5 w-3.5 opacity-80" />
                    <span>{t('modelPicker.configureModels')}</span>
                  </button>
                ) : (
                  <span />
                )}
                <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('modelPicker.availableCount', { count: selectableCount })}
                </span>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {open &&
        hoveredRail &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-[90] -translate-y-1/2 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium shadow-lg"
            style={{
              left: `${coords.left + 54}px`,
              top: `${hoveredRail.top}px`,
              backgroundColor: 'var(--mo-fg-primary)',
              color: 'var(--mo-bg-canvas)',
            }}
          >
            {hoveredRail.label}
            <span className="ml-1.5 opacity-65 tabular-nums">{hoveredRail.meta}</span>
          </div>,
          document.body,
        )}
    </>
  );
}
