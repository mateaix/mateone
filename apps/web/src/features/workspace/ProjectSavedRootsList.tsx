import { AlertTriangle, Folder, Server, Star, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { compactParentHint } from './directoryBrowseAdapter';
import { normalizeExtraDirPath } from './extraDirsStore';
import { isPathStale, type PathHealthStatus } from './workspacePathHealth';

export interface ProjectSavedRootsListProps {
  title: string;
  icon: 'star' | 'history' | 'remote';
  items: ReadonlyArray<{ path: string; name: string }>;
  currentPath: string;
  healthMap: Record<string, PathHealthStatus>;
  testId?: string;
  isPinnedList?: boolean;
  onSelect: (path: string) => void;
  onTogglePin?: (path: string) => void;
  onRemove?: (path: string) => void;
  onCleanAllStale?: (stalePaths: string[]) => void;
}

export function ProjectSavedRootsList({
  title,
  icon,
  items,
  currentPath,
  healthMap,
  testId,
  isPinnedList = false,
  onSelect,
  onTogglePin,
  onRemove,
  onCleanAllStale,
}: ProjectSavedRootsListProps) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  const stalePaths = items
    .filter((item) => isPathStale(healthMap[normalizeExtraDirPath(item.path)]))
    .map((item) => item.path);

  const renderSectionIcon = () => {
    if (icon === 'star') {
      return <Star className="h-3 w-3 fill-current" style={{ color: 'var(--mo-accent-primary)' }} />;
    }
    if (icon === 'remote') {
      return <Server className="h-3 w-3" style={{ color: 'var(--mo-fg-muted)' }} />;
    }
    return <Folder className="h-3 w-3" style={{ color: 'var(--mo-fg-muted)' }} />;
  };

  return (
    <div className="space-y-1.5" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5 text-[11px] font-medium"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          {renderSectionIcon()}
          <span>{title}</span>
        </div>
        {stalePaths.length > 0 && onCleanAllStale && (
          <button
            type="button"
            data-testid="project-picker-clean-stale"
            onClick={() => onCleanAllStale(stalePaths)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              borderColor: 'var(--mo-status-error)',
              color: 'var(--mo-status-error)',
            }}
          >
            <Trash2 className="h-2.5 w-2.5" />
            <span>{t('projectPicker.cleanStaleBtn')}</span>
          </button>
        )}
      </div>

      <div className="grid gap-1">
        {items.map((item) => {
          const norm = normalizeExtraDirPath(item.path);
          const stale = isPathStale(healthMap[norm]);
          const isActive = !stale && item.path === currentPath;
          const hint = compactParentHint(item.path);
          return (
            <div
              key={item.path}
              className="mo-hover group flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left sm:min-h-0"
              style={{
                backgroundColor: isActive ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                borderColor: stale
                  ? 'var(--mo-status-error)'
                  : isActive
                    ? 'var(--mo-composer-border-focus)'
                    : 'var(--mo-border-default)',
                opacity: stale ? 0.85 : 1,
              }}
            >
              <button
                type="button"
                disabled={stale}
                onClick={() => {
                  if (!stale) onSelect(item.path);
                }}
                className={`flex min-w-0 flex-1 items-center gap-2 text-left ${
                  stale ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
                title={item.path}
              >
                {stale ? (
                  <AlertTriangle
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--mo-status-error)' }}
                  />
                ) : (
                  <Folder
                    className="h-3.5 w-3.5 shrink-0"
                    style={{
                      color: isPinnedList
                        ? 'var(--mo-accent-primary)'
                        : 'var(--mo-fg-secondary)',
                    }}
                  />
                )}
                <span
                  className={`truncate text-xs font-medium ${stale ? 'line-through opacity-75' : ''}`}
                >
                  {item.name}
                </span>
                {stale && (
                  <span
                    data-testid="project-picker-stale-badge"
                    className="shrink-0 rounded px-1.5 py-px text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-status-error)',
                    }}
                  >
                    {t('projectPicker.staleBadge')}
                  </span>
                )}
                {hint && (
                  <span
                    className="truncate font-mono text-[10.5px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {hint}
                  </span>
                )}
              </button>
              {!stale && onTogglePin && (
                <button
                  type="button"
                  data-testid="project-picker-pin-btn"
                  onClick={() => onTogglePin(item.path)}
                  className={`mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity sm:h-6 sm:w-6 ${
                    isPinnedList
                      ? 'opacity-100'
                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                  }`}
                  style={{
                    color: isPinnedList ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                  }}
                  aria-label={
                    isPinnedList ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')
                  }
                  title={
                    isPinnedList ? t('projectPicker.unpinFavorite') : t('projectPicker.pinFavorite')
                  }
                >
                  <Star className={`h-3.5 w-3.5 ${isPinnedList ? 'fill-current' : ''}`} />
                </button>
              )}
              {onRemove && (
                <button
                  type="button"
                  data-testid={stale ? 'project-picker-remove-stale' : undefined}
                  onClick={() => onRemove(item.path)}
                  className={`mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded sm:h-6 sm:w-6 ${
                    stale ? 'opacity-100' : 'opacity-100 sm:opacity-60 sm:hover:opacity-100'
                  }`}
                  style={{
                    color: stale ? 'var(--mo-status-error)' : 'var(--mo-fg-muted)',
                  }}
                  aria-label={stale ? t('projectPicker.removeStale') : t('projectPicker.removeRecent')}
                  title={stale ? t('projectPicker.removeStale') : t('projectPicker.removeRecent')}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
