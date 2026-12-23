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
  Sparkles,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { UiSelectOption } from '../../components/ui';
import {
  MODEL_PICKER_PREFS_EVENT,
  classifyModelOption,
  isTrackableModelSelection,
  readFavoriteModels,
  readRecentModels,
  recordRecentModel,
  toggleFavoriteModel,
  type ModelRailCategory,
} from './modelPickerState';

export interface UnifiedModelPickerPopoverProps {
  value: string;
  onChange: (value: string) => void;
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

const RAIL_ORDER: ReadonlyArray<ModelRailCategory> = ['cli', 'magpie', 'local', 'cloud', 'custom'];

function getRailMeta(cat: ModelRailCategory, t: (key: string) => string) {
  switch (cat) {
    case 'cli':
      return { label: t('modelPicker.railCli'), Icon: Terminal };
    case 'magpie':
      return { label: t('modelPicker.railMagpie'), Icon: Sparkles };
    case 'local':
      return { label: t('modelPicker.railLocal'), Icon: Cpu };
    case 'cloud':
      return { label: t('modelPicker.railCloud'), Icon: Cloud };
    case 'custom':
      return { label: t('modelPicker.railCustom'), Icon: Server };
    case 'all':
    default:
      return { label: t('modelPicker.railAll'), Icon: LayoutGrid };
  }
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
  options,
  popoverPlacement = 'above',
  disabled = false,
  onQuickCompare,
  onOpenModelsSettings,
  className = '',
}: UnifiedModelPickerPopoverProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState<ModelRailCategory>('all');
  const [subTab, setSubTab] = useState<SubTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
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

  const railCounts = useMemo(() => {
    const counts: Record<ModelRailCategory, number> = {
      all: options.length,
      cli: 0,
      magpie: 0,
      local: 0,
      cloud: 0,
      custom: 0,
    };
    for (const opt of options) {
      const cat = classifyModelOption(opt);
      if (cat !== 'all') counts[cat] += 1;
    }
    return counts;
  }, [options]);

  const visibleRails = useMemo<ModelRailCategory[]>(() => {
    const extras = RAIL_ORDER.filter((cat) => railCounts[cat] > 0);
    return ['all', ...extras];
  }, [railCounts]);

  useEffect(() => {
    if (rail !== 'all' && !visibleRails.includes(rail)) {
      setRail('all');
    }
  }, [rail, visibleRails]);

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
    if (rail === 'all' && subTab === 'recent') {
      const items = recentsInOptions.filter((opt) => matchesSearch(opt, trimmed));
      return items.length > 0 ? [{ key: 'recent', items }] : [];
    }
    if (rail === 'all' && subTab === 'favorites') {
      const items = favoritesInOptions.filter((opt) => matchesSearch(opt, trimmed));
      return items.length > 0 ? [{ key: 'favorites', items }] : [];
    }

    const baseList =
      rail === 'all'
        ? options
        : options.filter((opt) => classifyModelOption(opt) === rail);
    const filtered = baseList.filter((opt) => matchesSearch(opt, trimmed));
    if (filtered.length === 0) return [];

    if (rail === 'all' && subTab === 'all' && !trimmed) {
      const out: OptionSection[] = [];
      const favItems = filtered.filter((opt) => favoriteSet.has(opt.value));
      if (favItems.length > 0) {
        out.push({
          key: '__favorites__',
          title: t('modelPicker.sectionFavorites'),
          items: favItems,
        });
      }

      const recommended: UiSelectOption[] = [];
      const fallbackNone: UiSelectOption[] = [];
      const groupBuckets = new Map<string, UiSelectOption[]>();

      for (const opt of filtered) {
        if (favoriteSet.has(opt.value)) continue;
        if (opt.value === 'none') {
          fallbackNone.push(opt);
          continue;
        }
        if (opt.value === 'auto' || !opt.group) {
          recommended.push(opt);
          continue;
        }
        const bucket = groupBuckets.get(opt.group) ?? [];
        bucket.push(opt);
        groupBuckets.set(opt.group, bucket);
      }

      if (recommended.length > 0) {
        out.push({
          key: '__recommended__',
          title: t('modelPicker.sectionRecommended'),
          items: recommended,
        });
      }
      for (const [groupName, items] of groupBuckets.entries()) {
        out.push({ key: `grp:${groupName}`, title: groupName, items });
      }
      if (fallbackNone.length > 0) {
        out.push({ key: '__fallback__', items: fallbackNone });
      }
      return out;
    }

    return [{ key: 'flat', items: filtered }];
  }, [
    rail,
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
    const nextRecents = recordRecentModel(opt.value);
    setRecents(nextRecents);
    onChange(opt.value);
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

  const activeRailMeta = getRailMeta(rail, t);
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
            {/* Left Vertical Source Rail */}
            <div
              className="flex w-11 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r py-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {visibleRails.map((cat) => {
                const meta = getRailMeta(cat, t);
                const Icon = meta.Icon;
                const active = rail === cat;
                const count = railCounts[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`model-picker-rail-${cat}`}
                    title={`${meta.label} (${count})`}
                    aria-label={`${meta.label} (${count})`}
                    aria-pressed={active}
                    onClick={() => {
                      setRail(cat);
                      setFocusedIndex(0);
                    }}
                    className="mo-hover relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                      boxShadow: active ? 'inset 0 0 0 1px var(--mo-border-default)' : 'none',
                    }}
                  >
                    {active && (
                      <span
                        className="absolute left-0.5 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-full"
                        style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                      />
                    )}
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>

            {/* Right Content Pane */}
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Sub-tabs / Category Header + Search */}
              <div
                className="shrink-0 space-y-2 border-b px-2.5 pt-2.5 pb-2"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {rail === 'all' ? (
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
                ) : (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {activeRailMeta.label}
                    </span>
                    <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                      {railCounts[rail]}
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
                    {subTab === 'recent' && rail === 'all' && !searchQuery ? (
                      <>
                        <Clock3 className="h-5 w-5 opacity-45" />
                        <span>{t('modelPicker.emptyRecent')}</span>
                      </>
                    ) : subTab === 'favorites' && rail === 'all' && !searchQuery ? (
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
                    <div key={section.key} className="space-y-0.5">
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

                        return (
                          <div
                            key={`${section.key}:${opt.value}`}
                            ref={(el) => {
                              rowRefs.current[rowIndex] = el;
                            }}
                            role="option"
                            aria-selected={isSelected}
                            data-testid={`model-picker-row-${opt.value}`}
                            onMouseEnter={() => setFocusedIndex(rowIndex)}
                            onClick={() => handleSelectOption(opt)}
                            className="group flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 transition-colors"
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
                                  className="truncate text-[12px] font-medium"
                                  style={{ color: 'var(--mo-fg-primary)' }}
                                >
                                  {opt.label}
                                </span>
                                {opt.priceTier && (
                                  <span
                                    className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium leading-none"
                                    style={{
                                      backgroundColor: 'var(--mo-pill-bg)',
                                      color: 'var(--mo-fg-secondary)',
                                    }}
                                  >
                                    {opt.priceTier}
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

                            <div className="flex shrink-0 items-center gap-0.5">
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
    </>
  );
}
