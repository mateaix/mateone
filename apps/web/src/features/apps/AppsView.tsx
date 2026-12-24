import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Layers,
  LayoutGrid,
  Palette,
  Pencil,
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
import { AppBuilderModal } from './AppBuilderModal';
import { AppDetailModal } from './AppDetailModal';
import {
  AppIconBadge,
  COMBO_COLOR_ORDER,
  COMBO_COLOR_THEMES,
  ComboGroupBadge,
  getAppIconTheme,
  normalizeComboColor,
  type ComboColorId,
} from './AppIconBadge';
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
  deleteCustomApp,
  readComboColorOverrides,
  readCustomApps,
  readRecentAppIds,
  readSavedAppCombos,
  recordRecentAppUse,
  saveAppCombo,
  setComboColor,
  type SavedAppCombo,
} from './appsStore';
import { EquipCompanionModal } from './EquipCompanionModal';

const CURATED_COMBO_DEFAULT_COLORS: Record<string, ComboColorId> = {
  'combo-product-ship': 'cobalt',
  'combo-pitch-deck': 'magenta',
  'combo-biz-review': 'teal',
};

function ComboBadgeWithPicker({
  comboId,
  color,
  open,
  onToggleOpen,
  onSelectColor,
  label,
}: {
  comboId: string;
  color: ComboColorId;
  open: boolean;
  onToggleOpen: () => void;
  onSelectColor: (next: ComboColorId) => void;
  label: string;
}) {
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        data-testid={`combo-color-toggle-${comboId}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleOpen();
        }}
        className="group relative cursor-pointer rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
        title={label}
        aria-label={label}
        aria-expanded={open}
      >
        <ComboGroupBadge color={color} size="md" live={open} />
        <span
          className="absolute -bottom-0.5 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full border shadow-sm transition-transform group-hover:scale-110"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: COMBO_COLOR_THEMES[color].accent,
          }}
        >
          <Palette className="h-2.5 w-2.5" />
        </span>
      </button>
      {open && (
        <div
          data-testid={`combo-color-picker-${comboId}`}
          className="absolute left-0 top-full z-20 mt-2 flex items-center gap-1.5 rounded-full border px-2 py-1.5 shadow-lg"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {COMBO_COLOR_ORDER.map((cid) => {
            const swatchTheme = COMBO_COLOR_THEMES[cid];
            const active = cid === color;
            return (
              <button
                key={cid}
                type="button"
                data-testid={`combo-swatch-${comboId}-${cid}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectColor(cid);
                }}
                aria-label={cid}
                aria-pressed={active}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                style={{
                  background: `linear-gradient(135deg, ${swatchTheme.light}, ${swatchTheme.mid})`,
                  boxShadow: active
                    ? `0 0 0 2px var(--mo-bg-surface), 0 0 0 3.5px ${swatchTheme.accent}, 0 2px 6px ${swatchTheme.glow}`
                    : `0 2px 5px ${swatchTheme.glow}`,
                }}
              >
                {active && <Check className="h-3 w-3 text-white" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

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
  const [comboColors, setComboColors] = useState<Record<string, string>>(() =>
    readComboColorOverrides(),
  );
  const [openColorComboId, setOpenColorComboId] = useState<string | null>(null);
  const [customApps, setCustomApps] = useState<ScenarioAppDef[]>(() => readCustomApps());
  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentAppIds());
  const [detailApp, setDetailApp] = useState<ScenarioAppDef | null>(null);
  const [builderPrompt, setBuilderPrompt] = useState('');
  const [builderState, setBuilderState] = useState<{
    open: boolean;
    initialPrompt: string;
    editingApp: ScenarioAppDef | null;
    forkFromApp: ScenarioAppDef | null;
  }>({ open: false, initialPrompt: '', editingApp: null, forkFromApp: null });
  const [equipState, setEquipState] = useState<{
    open: boolean;
    apps: ScenarioAppDef[];
    mode: 'create' | 'equip';
  }>({ open: false, apps: [], mode: 'create' });
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setSavedCombos(readSavedAppCombos());
      setComboColors(readComboColorOverrides());
      setCustomApps(readCustomApps());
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
    return [...customApps, ...SCENARIO_APPS].filter((app) => {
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
  }, [category, query, customApps]);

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

  const resolveComboColor = (comboId: string, savedColor?: string): ComboColorId => {
    const override = comboColors[comboId];
    if (override) return normalizeComboColor(override);
    if (savedColor) return normalizeComboColor(savedColor);
    if (CURATED_COMBO_DEFAULT_COLORS[comboId]) return CURATED_COMBO_DEFAULT_COLORS[comboId];
    return 'violet';
  };

  const handleSelectComboColor = (comboId: string, next: ComboColorId) => {
    setComboColors(setComboColor(comboId, next));
    setOpenColorComboId(null);
  };

  const handleSaveCombo = () => {
    if (selectedApps.length === 0) return;
    const fallbackName = selectedApps.map((a) => getAppDisplayName(a, isZh)).join(' + ');
    const nextColor = COMBO_COLOR_ORDER[savedCombos.length % COMBO_COLOR_ORDER.length];
    const created = saveAppCombo({
      name: comboName.trim() || fallbackName.slice(0, 32),
      appIds: selectedApps.map((a) => a.id),
      color: nextColor,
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
              data-testid="apps-new-custom-btn"
              onClick={() =>
                setBuilderState({ open: true, initialPrompt: '', editingApp: null, forkFromApp: null })
              }
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('apps.custom.newBtn')}</span>
            </button>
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

      {/* Conversational App Creator Strip */}
      <div
        className="rounded-2xl border p-3.5"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-500" />
            <input
              data-testid="apps-quick-builder-input"
              value={builderPrompt}
              onChange={(e) => setBuilderPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && builderPrompt.trim()) {
                  e.preventDefault();
                  const p = builderPrompt.trim();
                  setBuilderPrompt('');
                  setBuilderState({ open: true, initialPrompt: p, editingApp: null, forkFromApp: null });
                }
              }}
              placeholder={t('apps.custom.barPlaceholder')}
              className="w-full min-w-0 bg-transparent text-xs outline-none"
              style={{ color: 'var(--mo-fg-primary)' }}
            />
          </div>
          <button
            type="button"
            data-testid="apps-quick-builder-submit"
            onClick={() => {
              const p = builderPrompt.trim();
              setBuilderPrompt('');
              setBuilderState({ open: true, initialPrompt: p, editingApp: null, forkFromApp: null });
            }}
            className="mo-hover inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>{t('apps.custom.barSubmit')}</span>
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {(isZh
            ? ['法务合同风险审查', '小红书爆款图文', '每周工作周报整理']
            : ['Contract risk review', 'Social carousel planner', 'Weekly digest writer']
          ).map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() =>
                setBuilderState({ open: true, initialPrompt: sample, editingApp: null, forkFromApp: null })
              }
              className="mo-hover h-6 cursor-pointer rounded-full border px-2.5 text-[10.5px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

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
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <AppIconBadge icon={app.icon} color={app.color} size="xs" />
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
              const comboColor = resolveComboColor(combo.id, combo.color);
              const pickerOpen = openColorComboId === combo.id;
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
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <ComboBadgeWithPicker
                          comboId={combo.id}
                          color={comboColor}
                          open={pickerOpen}
                          onToggleOpen={() =>
                            setOpenColorComboId((prev) => (prev === combo.id ? null : combo.id))
                          }
                          onSelectColor={(next) => handleSelectComboColor(combo.id, next)}
                          label={t('apps.combo.changeColor')}
                        />
                        <div className="min-w-0 truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {combo.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteAppCombo(combo.id)}
                        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        aria-label={t('common.delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {apps.map((app) => (
                        <span
                          key={app.id}
                          className="inline-flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2 text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <AppIconBadge icon={app.icon} color={app.color} size="xs" />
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
              const comboColor = resolveComboColor(combo.id);
              const pickerOpen = openColorComboId === combo.id;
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
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3">
                      <ComboBadgeWithPicker
                        comboId={combo.id}
                        color={comboColor}
                        open={pickerOpen}
                        onToggleOpen={() =>
                          setOpenColorComboId((prev) => (prev === combo.id ? null : combo.id))
                        }
                        onSelectColor={(next) => handleSelectComboColor(combo.id, next)}
                        label={t('apps.combo.changeColor')}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {isZh ? combo.nameZh : combo.nameEn}
                        </div>
                        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                          {isZh ? combo.summaryZh : combo.summaryEn}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {apps.map((app) => (
                        <span
                          key={app.id}
                          className="inline-flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2 text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <AppIconBadge icon={app.icon} color={app.color} size="xs" />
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
              const iconTheme = getAppIconTheme(app.icon, app.color);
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
                          <div className="flex items-center gap-1.5">
                            <h3 className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                              {name}
                            </h3>
                            {app.isCustom && (
                              <span
                                data-testid={`app-custom-badge-${app.id}`}
                                className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
                                style={{
                                  backgroundColor: iconTheme.glow.replace('0.28', '0.16'),
                                  color: iconTheme.accent,
                                }}
                              >
                                {t('apps.custom.badge')}
                              </span>
                            )}
                          </div>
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
                    {app.isCustom && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBuilderState({
                              open: true,
                              initialPrompt: '',
                              editingApp: app,
                              forkFromApp: null,
                            });
                          }}
                          className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                          title={t('apps.custom.edit')}
                          aria-label={t('apps.custom.edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`app-delete-${app.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteCustomApp(app.id);
                            setSelectedIds((prev) => prev.filter((id) => id !== app.id));
                          }}
                          className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-muted)',
                          }}
                          title={t('common.delete')}
                          aria-label={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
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
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border py-0.5 pl-1 pr-2 text-[11px] whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <AppIconBadge icon={app.icon} color={app.color} size="xs" />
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
        onForkCustomize={(app) =>
          setBuilderState({ open: true, initialPrompt: '', editingApp: null, forkFromApp: app })
        }
      />

      <AppBuilderModal
        open={builderState.open}
        initialPrompt={builderState.initialPrompt}
        editingApp={builderState.editingApp}
        forkFromApp={builderState.forkFromApp}
        onClose={() => setBuilderState((prev) => ({ ...prev, open: false }))}
        onSaved={(saved, action) => {
          if (action === 'use') {
            launchApps([saved.id]);
          } else if (action === 'equip') {
            setEquipState({ open: true, apps: [saved], mode: 'create' });
          } else {
            setNotice(t('apps.custom.savedNotice', { name: getAppDisplayName(saved, isZh) }));
          }
        }}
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
