import { ArrowUpRight, Layers } from 'lucide-react';
import { useI18n } from '../../i18n';
import { AppIconBadge, getAppIconTheme } from '../apps/AppIconBadge';
import {
  getAppDisplayName,
  getAppTagline,
  type ScenarioAppDef,
} from '../apps/appsCatalog';

export function PluginCardLinkedApps({
  apps,
  onLaunchApp,
}: {
  apps: readonly ScenarioAppDef[];
  onLaunchApp?: (app: ScenarioAppDef) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  if (apps.length === 0) return null;

  const visible = apps.slice(0, 3);
  const rest = apps.length - visible.length;

  return (
    <div className="space-y-1.5 pt-0.5">
      <div
        className="flex items-center gap-1 text-[10px] font-medium"
        style={{ color: 'var(--mo-fg-muted)' }}
      >
        <Layers className="h-2.5 w-2.5 shrink-0 opacity-75" />
        <span>{t('marketplace.linkedAppsLabel')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {visible.map((app) => {
          const name = getAppDisplayName(app, isZh);
          const interactive = Boolean(onLaunchApp);
          return (
            <button
              key={app.id}
              type="button"
              disabled={!interactive}
              onClick={(e) => {
                e.stopPropagation();
                onLaunchApp?.(app);
              }}
              title={name}
              className={`inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pl-1 pr-2 text-[10.5px] font-medium transition-colors ${
                interactive ? 'mo-hover cursor-pointer' : 'cursor-default'
              }`}
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <AppIconBadge icon={app.icon} color={app.color} size="xs" />
              <span className="truncate">{name}</span>
            </button>
          );
        })}
        {rest > 0 && (
          <span
            className="inline-flex h-[22px] items-center rounded-full px-1.5 text-[10px] font-medium tabular-nums"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            +{rest}
          </span>
        )}
      </div>
    </div>
  );
}

export function PluginDetailLinkedAppsSection({
  apps,
  onLaunchApp,
}: {
  apps: readonly ScenarioAppDef[];
  onLaunchApp?: (app: ScenarioAppDef) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  if (apps.length === 0) return null;

  return (
    <div className="space-y-2">
      <div
        className="flex items-center gap-1.5 text-[11px] font-semibold"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <Layers className="h-3.5 w-3.5 opacity-75" />
        <span>{t('marketplace.linkedAppsTitle', { count: apps.length })}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {apps.map((app) => {
          const name = getAppDisplayName(app, isZh);
          const tagline = getAppTagline(app, isZh);
          const theme = getAppIconTheme(app.icon, app.color);
          return (
            <button
              key={app.id}
              type="button"
              data-testid={`plugin-linked-app-${app.id}`}
              onClick={() => onLaunchApp?.(app)}
              className="mo-hover group flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all"
              style={{
                borderColor: 'var(--mo-border-default)',
                background: `linear-gradient(120deg, ${theme.glow.replace('0.28', '0.09')}, var(--mo-bg-surface) 62%)`,
              }}
            >
              <AppIconBadge icon={app.icon} color={app.color} size="sm" />
              <div className="min-w-0 flex-1">
                <div
                  className="truncate text-xs font-semibold"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  {name}
                </div>
                <div
                  className="truncate text-[10.5px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {tagline}
                </div>
              </div>
              {onLaunchApp && (
                <span
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-medium opacity-70 transition-opacity group-hover:opacity-100"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span>{t('marketplace.linkedAppsLaunch')}</span>
                  <ArrowUpRight className="h-2.5 w-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
