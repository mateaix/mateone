import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Layers,
  LayoutGrid,
  Play,
  Plus,
  Puzzle,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiEmptyState, UiInput, UiPageHeader } from '../../components/ui';
import { AppDetailModal } from './AppDetailModal';
import { AppIconBadge, getAppIconTheme } from './AppIconBadge';
import {
  APP_CATEGORY_ORDER,
  CURATED_APP_COMBOS,
  SCENARIO_APPS,
  getAppDisplayName,
  getAppTagline,
  resolveScenarioApps,
  type AppCategoryId,
  type ScenarioAppDef,
} from './appsCatalog';
import {
  APPS_UPDATED_EVENT,
  deleteAppCombo,
  readRecentAppIds,
  readSavedAppCombos,
  recordRecentAppUse,
  saveAppCombo,
  type SavedAppCombo,
} from './appsStore';
import { EquipCompanionModal } from './EquipCompanionModal';

export interface LaunchAppsRequest {
  appIds: string[];
  starterPrompt?: string;
}

export function AppsView({
  onLaunchAppsInChat,
  onStartCompanionChat,
  onOpenAdvancedSkills,
}: {
  onLaunchAppsInChat: (req: LaunchAppsRequest) => void;
  onStartCompanionChat?: (bot: SidebarBotSummary, initialPrompt?: string) => void;
  onOpenAdvancedSkills?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [category, setCategory] = useState<AppCategoryId>('all');
  const [query, setQuery] = useState('');
  const [comboMode, setComboMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [comboName, setComboName] = useState('');
  const [savedCombos, setSavedCombos] = useState<SavedAppCombo[]>(() => readSavedAppCombos());
  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentAppIds());
  const [detailApp, setDetailApp] = useState<ScenarioAppDef | null>(null);
  const [equipState, setEquipState] = useState<{
    open: boolean;
    apps: ScenarioAppDef[];
    mode: 'create' | 'equip';
  }>({ open: false, apps: [], mode: 'create' });
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setSavedCombos(readSavedAppCombos());
      setRecentIds(readRecentAppIds());
    };
    window.addEventListener(APPS_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(APPS_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SCENARIO_APPS.filter((app) => {
      if (category !== 'all' && app.category !== category) return false;
      if (!q) return true;
      return (
        app.nameZh.toLowerCase().includes(q) ||
        app.nameEn.toLowerCase().includes(q) ||
        app.taglineZh.toLowerCase().includes(q) ||
        app.taglineEn.toLowerCase().includes(q) ||
        app.deliverablesZh.some((d) => d.toLowerCase().includes(q)) ||
        app.deliverablesEn.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  const selectedApps = useMemo(() => resolveScenarioApps(selectedIds), [selectedIds]);
  const recentApps = useMemo(() => resolveScenarioApps(recentIds).slice(0, 4), [recentIds]);

  const toggleSelect = (appId: string) => {
    setSelectedIds((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId].slice(0, 6),
    );
  };

  const launchApps = (appIds: string[], starterPrompt?: string) => {
    recordRecentAppUse(appIds);
    onLaunchAppsInChat({ appIds, starterPrompt });
  };

  const handleSaveCombo = () => {
    if (selectedApps.length === 0) return;
    const fallbackName = selectedApps.map((a) => getAppDisplayName(a, isZh)).join(' + ');
    const created = saveAppCombo({
      name: comboName.trim() || fallbackName.slice(0, 32),
      appIds: selectedApps.map((a) => a.id),
    });
    if (created) {
      setComboName('');
      setNotice(t('apps.combo.savedNotice', { name: created.name }));
    }
  };

  const categoryLabel = (cat: AppCategoryId): string => t(`apps.cat.${cat}`);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-28">
      <UiPageHeader
        icon={<LayoutGrid className="h-5 w-5 shrink-0" />}
        title={t('apps.title')}
        subtitle={t('apps.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="apps-combo-mode-toggle"
              onClick={() => setComboMode((v) => !v)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors"
              style={{
                backgroundColor: comboMode ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                borderColor: comboMode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                color: comboMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-primary)',
              }}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{t('apps.action.comboMode')}</span>
              {selectedIds.length > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 text-[10px] tabular-nums">
                  {selectedIds.length}
                </span>
              )}
            </button>
            {onOpenAdvancedSkills && (
              <button
                type="button"
                data-testid="apps-advanced-skills-btn"
                onClick={onOpenAdvancedSkills}
                className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Puzzle className="h-3.5 w-3.5" />
                <span>{t('apps.action.advancedSkills')}</span>
              </button>
            )}
          </div>
        }
      />

      {notice && (
        <div
          className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400"
          role="status"
        >
          {notice}
        </div>
      )}

      {/* Search + Category Pills */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {APP_CATEGORY_ORDER.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className="mo-hover h-7 shrink-0 cursor-pointer rounded-full border px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                  borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                  color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                }}
              >
                {categoryLabel(cat)}
              </button>
            );
          })}
        </div>

        <div className="relative w-full shrink-0 lg:w-52">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--mo-fg-muted)' }}
          />
          <UiInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('apps.searchPlaceholder')}
            className="pl-8"
          />
        </div>
      </div>

      {/* Recently Used Strip */}
      {recentApps.length > 0 && !query.trim() && category === 'all' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('apps.recentLabel')}
          </span>
          {recentApps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => launchApps([app.id])}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <span>{app.emoji}</span>
              <span>{getAppDisplayName(app, isZh)}</span>
            </button>
          ))}
        </div>
      )}

      {/* Curated & Saved Combos */}
      {!query.trim() && category === 'all' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Sparkles className="h-3.5 w-3.5 opacity-75" />
              <span>{t('apps.combo.sectionTitle')}</span>
            </div>
            <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('apps.combo.sectionHint')}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {savedCombos.map((combo) => {
              const apps = resolveScenarioApps(combo.appIds);
              if (apps.length === 0) return null;
              return (
                <div
                  key={combo.id}
                  data-testid={`saved-combo-${combo.id}`}
                  className="flex h-full flex-col justify-between gap-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {combo.name}
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteAppCombo(combo.id)}
                        className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        aria-label={t('common.delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {apps.map((app) => (
                        <span
                          key={app.id}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <span>{app.emoji}</span>
                          <span>{getAppDisplayName(app, isZh)}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => launchApps(apps.map((a) => a.id))}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Play className="h-3 w-3" />
                      <span>{t('apps.action.useNow')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEquipState({ open: true, apps, mode: 'create' })}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      <Bot className="h-3 w-3" />
                      <span>{t('apps.action.equipShort')}</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {CURATED_APP_COMBOS.map((combo) => {
              const apps = resolveScenarioApps(combo.appIds);
              return (
                <div
                  key={combo.id}
                  data-testid={`curated-combo-${combo.id}`}
                  className="flex h-full flex-col justify-between gap-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="space-y-1.5">
                    <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {isZh ? combo.nameZh : combo.nameEn}
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {isZh ? combo.summaryZh : combo.summaryEn}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {apps.map((app) => (
                        <span
                          key={app.id}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <span>{app.emoji}</span>
                          <span>{getAppDisplayName(app, isZh)}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => launchApps(apps.map((a) => a.id))}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Play className="h-3 w-3" />
                      <span>{t('apps.action.useNow')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEquipState({ open: true, apps, mode: 'create' })}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      <Bot className="h-3 w-3" />
                      <span>{t('apps.action.equipShort')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Scenario Apps Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('apps.gridTitle')}
          </div>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('apps.countLabel', { count: filteredApps.length })}
          </span>
        </div>

        {filteredApps.length === 0 ? (
          <UiEmptyState
            icon={<LayoutGrid className="h-6 w-6" />}
            title={t('apps.emptyTitle')}
            description={t('apps.emptyDesc')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 2xl:grid-cols-3">
            {filteredApps.map((app) => {
              const name = getAppDisplayName(app, isZh);
              const tagline = getAppTagline(app, isZh);
              const deliverables = isZh ? app.deliverablesZh : app.deliverablesEn;
              const selected = selectedIds.includes(app.id);
              const iconTheme = getAppIconTheme(app.icon);
              return (
                <article
                  key={app.id}
                  data-testid={`app-card-${app.id}`}
                  onClick={() => {
                    if (comboMode) toggleSelect(app.id);
                  }}
                  className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-all ${
                    comboMode ? 'cursor-pointer' : ''
                  }`}
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: selected ? iconTheme.accent : 'var(--mo-border-default)',
                    boxShadow: selected ? `0 0 0 1px ${iconTheme.accent}` : undefined,
                  }}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <AppIconBadge icon={app.icon} color={app.color} size="md" />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                            {name}
                          </h3>
                          <span className="text-[11px] font-medium" style={{ color: iconTheme.accent }}>
                            {categoryLabel(app.category)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={`app-select-${app.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(app.id);
                        }}
                        className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium transition-colors"
                        style={{
                          backgroundColor: selected ? 'var(--mo-send-bg)' : 'transparent',
                          borderColor: selected ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                          color: selected ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                        }}
                        title={t('apps.action.addToCombo')}
                      >
                        {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                        <span>{selected ? t('apps.action.selected') : t('apps.action.combo')}</span>
                      </button>
                    </div>

                    <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {tagline}
                    </p>

                    <div className="flex flex-wrap gap-1">
                      {deliverables.map((item) => (
                        <span
                          key={item}
                          className="rounded-full px-2 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2 border-t pt-3"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <button
                      type="button"
                      data-testid={`app-launch-${app.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        launchApps([app.id]);
                      }}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      <Play className="h-3 w-3" />
                      <span>{t('apps.action.useNow')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailApp(app);
                      }}
                      className="mo-hover h-8 cursor-pointer rounded-full border px-3 text-xs font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      {t('apps.action.details')}
                    </button>
                    <button
                      type="button"
                      data-testid={`app-equip-${app.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEquipState({ open: true, apps: [app], mode: 'create' });
                      }}
                      className="mo-hover ml-auto inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                      title={t('apps.action.equipShort')}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t('apps.action.equipShort')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Sticky Combo Tray */}
      {selectedApps.length > 0 && (
        <div
          data-testid="apps-combo-tray"
          className="fixed bottom-4 left-4 right-4 z-30 mx-auto max-w-3xl rounded-2xl border px-3.5 py-2.5 shadow-xl lg:left-72"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                <span className="shrink-0 text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('apps.combo.selectedCount', { count: selectedApps.length })}
                </span>
                {selectedApps.map((app) => (
                  <span
                    key={app.id}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <span>{app.emoji}</span>
                    <span>{getAppDisplayName(app, isZh)}</span>
                    <button
                      type="button"
                      onClick={() => toggleSelect(app.id)}
                      className="mo-hover ml-0.5 cursor-pointer rounded-full"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      aria-label={t('common.remove')}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('common.clear')}
                aria-label={t('common.clear')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <input
                value={comboName}
                onChange={(e) => setComboName(e.target.value)}
                placeholder={t('apps.combo.namePlaceholder')}
                className="h-7 min-w-0 flex-1 rounded-full border bg-transparent px-3 text-xs outline-none sm:max-w-[200px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
              <button
                type="button"
                onClick={handleSaveCombo}
                className="mo-hover h-7 shrink-0 cursor-pointer rounded-full border px-3 text-[11.5px] font-medium whitespace-nowrap"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {t('apps.combo.save')}
              </button>
              <button
                type="button"
                onClick={() => setEquipState({ open: true, apps: selectedApps, mode: 'create' })}
                className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11.5px] font-medium whitespace-nowrap"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Bot className="h-3 w-3" />
                <span>{t('apps.action.equipShort')}</span>
              </button>
              <button
                type="button"
                onClick={() => launchApps(selectedApps.map((a) => a.id))}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3.5 text-[11.5px] font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Play className="h-3 w-3" />
                <span>{t('apps.combo.launch')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDetailModal
        app={detailApp}
        open={Boolean(detailApp)}
        onClose={() => setDetailApp(null)}
        onLaunch={(app, prompt) => launchApps([app.id], prompt)}
        onEquip={(app, mode) => setEquipState({ open: true, apps: [app], mode })}
      />

      <EquipCompanionModal
        open={equipState.open}
        apps={equipState.apps}
        initialMode={equipState.mode}
        onClose={() => setEquipState((prev) => ({ ...prev, open: false }))}
        onStartCompanionChat={onStartCompanionChat}
      />
    </div>
  );
}
