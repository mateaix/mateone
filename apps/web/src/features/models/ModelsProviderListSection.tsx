import {
  ChevronDown,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { UiSegmentedControl, UiSelect } from '../../components/ui';
import {
  effortDisplayLabel,
  formatContextWindow,
  resolvePriceTier,
  type ModelDescriptor,
} from './types';
import { inferModelBrandKey } from './magpieSource';
import { ProviderLogo } from './ProviderLogo';
import { ToggleSwitch, type UnifiedProviderEntry } from './ModelsViewHelpers';

export interface ModelGroupView {
  groupKey: string;
  title: string;
  items: Array<{
    raw: ModelDescriptor;
    effective: ModelDescriptor;
    currentEffort?: string | null;
    hasOverride: boolean;
  }>;
}

export function ModelsProviderListSection({
  t,
  locale,
  selectedEntry,
  visibleCount,
  probingKey,
  onProbeSelected,
  onOpenAddModel,
  groupMode,
  setGroupMode,
  manageOpen,
  setManageOpen,
  onBulkVisibility,
  kindFilter,
  setKindFilter,
  modelSearch,
  setModelSearch,
  groupedModels,
  collapsedGroups,
  setCollapsedGroups,
  hiddenMap,
  favoriteSet,
  onSelectAdvancedModel,
  onToggleFavorite,
  onCycleEffort,
  onToggleModelVisible,
}: {
  t: (key: string) => string;
  locale: string;
  selectedEntry: UnifiedProviderEntry;
  visibleCount: number;
  probingKey: string | null;
  onProbeSelected: (entry: UnifiedProviderEntry) => void;
  onOpenAddModel: () => void;
  groupMode: 'vendor' | 'modality' | 'flat';
  setGroupMode: (next: 'vendor' | 'modality' | 'flat') => void;
  manageOpen: boolean;
  setManageOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onBulkVisibility: (mode: 'show' | 'hide' | 'reset') => void;
  kindFilter: 'all' | 'chat' | 'image' | 'thinking' | 'favorites';
  setKindFilter: (next: 'all' | 'chat' | 'image' | 'thinking' | 'favorites') => void;
  modelSearch: string;
  setModelSearch: (q: string) => void;
  groupedModels: ModelGroupView[];
  collapsedGroups: Record<string, boolean>;
  setCollapsedGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  hiddenMap: Record<string, boolean>;
  favoriteSet: Set<string>;
  onSelectAdvancedModel: (m: ModelDescriptor) => void;
  onToggleFavorite: (providerKey: string, modelId: string) => void;
  onCycleEffort: (providerKey: string, effective: ModelDescriptor) => void;
  onToggleModelVisible: (providerKey: string, modelId: string, next: boolean) => void;
}) {
  return (
    <div className="border-t px-5 py-4" style={{ borderColor: 'var(--mo-border-default)' }}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('models.modelsHeader')}
            </h3>
            <span className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.showingCount').replace('{count}', String(visibleCount))}
            </span>
          </div>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.modelsHelperDesc')}
          </p>
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onProbeSelected(selectedEntry)}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probingKey === selectedEntry.key ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenAddModel}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Plus className="h-3 w-3 shrink-0" />
            <span className="leading-none">{t('models.addModelBtn')}</span>
          </button>

          <UiSelect
            variant="outline-pill"
            align="right"
            minMenuWidth={152}
            ariaLabel="Group Models"
            value={groupMode}
            onChange={(next) => setGroupMode(next as 'vendor' | 'modality' | 'flat')}
            options={[
              { value: 'vendor', label: t('models.groupByVendor') },
              { value: 'modality', label: t('models.groupByModality') },
              { value: 'flat', label: t('models.groupFlat') },
            ]}
          />

          <button
            type="button"
            onClick={() => setManageOpen((v) => !v)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <span className="leading-none">{t('models.manageBtn')}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
          </button>

          {manageOpen && (
            <div className="mo-popover-panel absolute right-0 top-8 z-20 min-w-[140px] rounded-2xl p-1">
              <button
                type="button"
                onClick={() => onBulkVisibility('show')}
                className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
              >
                {t('models.showAll')}
              </button>
              <button
                type="button"
                onClick={() => onBulkVisibility('hide')}
                className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
              >
                {t('models.hideAll')}
              </button>
              <button
                type="button"
                onClick={() => onBulkVisibility('reset')}
                className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
              >
                {t('models.resetDefault')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
        <UiSegmentedControl
          value={kindFilter}
          onChange={(next) => setKindFilter(next as 'all' | 'chat' | 'image' | 'thinking' | 'favorites')}
          options={[
            { id: 'all', label: t('models.filterAll') },
            { id: 'chat', label: t('models.tabChat') },
            { id: 'image', label: t('models.tabImage') },
            { id: 'thinking', label: t('models.tabReasoning') },
            { id: 'favorites', label: t('models.tabFavorites') },
          ]}
        />

        <div
          className="flex h-8 w-full items-center gap-1.5 rounded-full border px-3 sm:w-56"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            placeholder={t('models.searchModelsPlaceholder')}
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
      </div>

      <div
        className="mt-3 flex items-center gap-3 border-b px-2 pb-1.5 text-[11px] font-medium"
        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
      >
        <span className="flex-1" />
        <span className="hidden w-24 shrink-0 text-right sm:block">{t('models.contextLimitCol')}</span>
        <span className="w-16 shrink-0 text-right">{t('models.reasoningEffortCol')}</span>
        <span className="w-[66px] shrink-0" />
      </div>

      <div className="mt-2 space-y-3">
        {groupedModels.length === 0 ? (
          <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.noMatchingModels')}
          </div>
        ) : (
          groupedModels.map((grp) => {
            const collapsed = Boolean(collapsedGroups[grp.groupKey]);
            return (
              <div key={grp.groupKey}>
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [grp.groupKey]: !prev[grp.groupKey],
                    }))
                  }
                  className="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-medium tracking-wide"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  <span>{grp.title}</span>
                  <span className="tabular-nums">{grp.items.length}</span>
                </button>

                {!collapsed && (
                  <div className="mt-0.5 space-y-0.5">
                    {grp.items.map(({ raw, effective, currentEffort, hasOverride }) => {
                      const rowVisible = !hiddenMap[`${selectedEntry.key}::${raw.id}`];
                      const fav = favoriteSet.has(`${selectedEntry.key}:${raw.id}`);
                      const isFreeLocal =
                        selectedEntry.isLocal &&
                        selectedEntry.key !== 'magpie' &&
                        selectedEntry.brand !== 'magpie' &&
                        !(effective.inputCostPerMtok || effective.outputCostPerMtok);
                      const tier = resolvePriceTier(
                        effective.inputCostPerMtok,
                        effective.outputCostPerMtok,
                        isFreeLocal,
                      );

                      const rowBrand = inferModelBrandKey(
                        effective.id,
                        effective.displayName,
                        effective.vendor,
                        selectedEntry.brand,
                      );
                      const showWireId =
                        raw.id !== (effective.displayName || raw.id);
                      const protocolLabel =
                        effective.wireProtocol === 'openai-responses'
                          ? 'Responses'
                          : effective.wireProtocol === 'anthropic'
                            ? 'Anthropic'
                            : effective.wireProtocol === 'openai-chat'
                              ? 'OpenAI Chat'
                              : null;

                      return (
                        <div
                          key={`${selectedEntry.key}-${raw.id}`}
                          onClick={() => onSelectAdvancedModel(raw)}
                          className="mo-hover group/row flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-xs transition-opacity"
                          style={{ opacity: rowVisible ? 1 : 0.52 }}
                        >
                          <ProviderLogo
                            brand={rowBrand}
                            label={effective.displayName || effective.id}
                            size={17}
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="truncate font-medium"
                                style={{ color: 'var(--mo-fg-primary)' }}
                                title={raw.id}
                              >
                                {effective.displayName || raw.id}
                              </span>

                              {hasOverride && (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500"
                                  title={t('models.customOverrideTag')}
                                />
                              )}

                              {tier === 'free' ? (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: '#16a34a' }}
                                >
                                  Free
                                </span>
                              ) : tier ? (
                                <span
                                  className="text-[11px] font-semibold tracking-tighter"
                                  style={{ color: 'var(--mo-fg-muted)' }}
                                  title={`In $${(effective.inputCostPerMtok ?? 0).toFixed(2)}/M · Out $${(effective.outputCostPerMtok ?? 0).toFixed(2)}/M`}
                                >
                                  {tier}
                                </span>
                              ) : null}

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleFavorite(selectedEntry.key, raw.id);
                                }}
                                className="ml-1 cursor-pointer rounded p-0.5 transition-opacity hover:opacity-100"
                                style={{ color: fav ? '#f59e0b' : 'var(--mo-fg-muted)', opacity: fav ? 1 : 0.4 }}
                                aria-label={`Favorite ${raw.id}`}
                              >
                                <Star className={`h-3 w-3 ${fav ? 'fill-amber-400' : ''}`} />
                              </button>
                            </div>
                            {showWireId && (
                              <div
                                className="truncate font-mono text-[10.5px] leading-tight opacity-75"
                                style={{ color: 'var(--mo-fg-muted)' }}
                                title={raw.id}
                              >
                                {raw.id}
                              </div>
                            )}
                            {(effective.sourceLabel || protocolLabel) && (
                              <div
                                data-model-source-details
                                className="mt-0.5 flex items-center gap-1.5 truncate text-[10.5px] leading-tight"
                                style={{ color: 'var(--mo-fg-muted)' }}
                              >
                                {effective.sourceLabel && (
                                  <span className="truncate">{effective.sourceLabel}</span>
                                )}
                                {effective.sourceLabel && protocolLabel && (
                                  <span aria-hidden className="opacity-50">·</span>
                                )}
                                {protocolLabel && (
                                  <span
                                    className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium leading-none"
                                    style={{ backgroundColor: 'var(--mo-pill-bg)' }}
                                  >
                                    {protocolLabel}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <span
                            className="hidden w-24 shrink-0 text-right text-xs tabular-nums sm:block"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {formatContextWindow(effective.contextWindow)}
                          </span>

                          <div className="flex w-16 shrink-0 items-center justify-end">
                            {effective.thinking && currentEffort ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCycleEffort(selectedEntry.key, effective);
                                }}
                                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                                style={{ color: 'var(--mo-fg-muted)' }}
                                title={t('models.cycleEffortHint')}
                              >
                                <span>{effortDisplayLabel(currentEffort, locale, t)}</span>
                                <SlidersHorizontal className="h-3 w-3" />
                              </button>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                —
                              </span>
                            )}
                          </div>

                          <div className="flex w-[66px] shrink-0 items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectAdvancedModel(raw);
                              }}
                              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-60 group-hover/row:opacity-100"
                              style={{ color: 'var(--mo-fg-muted)' }}
                              aria-label={`Configure ${raw.id}`}
                              title={t('models.modelAdvancedTitle')}
                            >
                              <Settings2 className="h-3.5 w-3.5" />
                            </button>

                            <ToggleSwitch
                              checked={rowVisible}
                              ariaLabel={`Toggle ${effective.displayName || raw.id}`}
                              onChange={(next) => onToggleModelVisible(selectedEntry.key, raw.id, next)}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
