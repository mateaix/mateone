import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  Laptop,
  Plus,
  Search,
  Sparkles,
  Terminal,
  Upload,
} from 'lucide-react';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from './modelPrefs';
import type { UnifiedProviderEntry } from './ModelsViewHelpers';
import { ProviderLogo } from './ProviderLogo';

export function ModelsLeftRail({
  isZh,
  t,
  selectedRailKey,
  onSelectRailKey,
  cliHarnesses,
  cliPrefs,
  providerSearch,
  onProviderSearchChange,
  filteredRailProviders,
  filteredCatalogExtra,
  showAllCatalogInRail,
  onToggleShowAllCatalog,
  draggingKey,
  onSetDraggingKey,
  onReorderRail,
  onOpenAddProvider,
  onOpenFileImport,
  onOpenLocalImport,
}: {
  isZh: boolean;
  t: (key: string) => string;
  selectedRailKey: string;
  onSelectRailKey: (key: string) => void;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefs: Record<string, LocalCliPeerPref>;
  providerSearch: string;
  onProviderSearchChange: (q: string) => void;
  filteredRailProviders: UnifiedProviderEntry[];
  filteredCatalogExtra: UnifiedProviderEntry[];
  showAllCatalogInRail: boolean;
  onToggleShowAllCatalog: () => void;
  draggingKey: string | null;
  onSetDraggingKey: (key: string | null) => void;
  onReorderRail: (sourceKey: string, targetKey: string) => void;
  onOpenAddProvider: () => void;
  onOpenFileImport: () => void;
  onOpenLocalImport: () => void;
}) {
  return (
    <aside
      className="flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border md:w-[236px]"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border)',
        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
      }}
    >
      <div className="space-y-1 p-2">
        <button
          type="button"
          onClick={() => onSelectRailKey('__routing__')}
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
            selectedRailKey === '__routing__' ? '' : 'mo-hover'
          }`}
          style={{
            backgroundColor: selectedRailKey === '__routing__' ? 'var(--mo-bg-elevated)' : 'transparent',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
          </span>
          <span className="truncate">{t('models.smartRouting')}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectRailKey('__cli_peers__')}
          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
            selectedRailKey === '__cli_peers__' ? '' : 'mo-hover'
          }`}
          style={{
            backgroundColor: selectedRailKey === '__cli_peers__' ? 'var(--mo-bg-elevated)' : 'transparent',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
            </span>
            <span className="truncate">{isZh ? '本机 CLI 对端' : 'Local CLI Peers'}</span>
          </span>
          <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
            {cliHarnesses.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim())).length}/
            {cliHarnesses.length || 12}
          </span>
        </button>
      </div>
      <div className="mx-3 border-b" style={{ borderColor: 'var(--mo-border-default)' }} />

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        <div
          className="flex h-7 items-center gap-1.5 rounded-lg border px-2"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            value={providerSearch}
            onChange={(e) => onProviderSearchChange(e.target.value)}
            placeholder={t('models.searchProvidersPlaceholder')}
            className="w-full bg-transparent text-[11px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
        </div>

        <div className="px-2 pb-0.5 pt-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('models.dragToSort')}
        </div>

        {filteredRailProviders.map((item) => {
          const selected = selectedRailKey === item.key;
          return (
            <div
              key={item.key}
              draggable
              onDragStart={() => onSetDraggingKey(item.key)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggingKey) onReorderRail(draggingKey, item.key);
                onSetDraggingKey(null);
              }}
              onDragEnd={() => onSetDraggingKey(null)}
              onClick={() => onSelectRailKey(item.key)}
              className={`group flex h-9 cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2 text-xs transition-colors ${
                selected ? '' : 'mo-hover'
              }`}
              style={{
                backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <GripVertical
                  className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60"
                  style={{ color: 'var(--mo-fg-muted)' }}
                />
                <ProviderLogo brand={item.brand} label={item.title} size={16} />
                <span className="truncate font-medium">{item.title}</span>
              </span>

              <span className="flex shrink-0 items-center gap-1.5">
                <span className="text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                  {item.models.length > 0
                    ? `${item.models.length} ${t('models.modelsUnit')}`
                    : item.isLocal
                      ? t('models.localTag')
                      : ''}
                </span>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.connected ? 'bg-emerald-500' : 'bg-zinc-400/70'
                  }`}
                />
              </span>
            </div>
          );
        })}

        {filteredCatalogExtra.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onToggleShowAllCatalog}
              className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <span>
                {isZh
                  ? `更多内置供应商 (${filteredCatalogExtra.length})`
                  : `More Built-in Providers (${filteredCatalogExtra.length})`}
              </span>
              {showAllCatalogInRail || providerSearch.trim().length > 0 ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {(showAllCatalogInRail || providerSearch.trim().length > 0) && (
              <div className="mt-1 space-y-0.5">
                {filteredCatalogExtra.map((item) => {
                  const selected = selectedRailKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onSelectRailKey(item.key)}
                      className={`flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2 text-xs transition-colors ${
                        selected ? '' : 'mo-hover'
                      }`}
                      style={{
                        backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ProviderLogo brand={item.brand} label={item.title} size={15} />
                        <span className="truncate font-medium">{item.title}</span>
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                        {item.models.length > 0 ? `${item.models.length}` : item.isLocal ? t('models.localTag') : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="space-y-1.5 border-t p-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
        <button
          type="button"
          onClick={onOpenAddProvider}
          className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('models.addProviderBtn')}</span>
        </button>

        <button
          type="button"
          onClick={onOpenFileImport}
          className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{t('models.importFromFile')}</span>
        </button>

        <button
          type="button"
          onClick={onOpenLocalImport}
          className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Laptop className="h-3.5 w-3.5" />
          <span>{t('models.importFromLocalApp')}</span>
        </button>
      </div>
    </aside>
  );
}
