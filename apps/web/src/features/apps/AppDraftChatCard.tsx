import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  LayoutGrid,
  Loader2,
  Palette,
  Play,
  Save,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { buildDeterministicAppDraft, draftToScenarioAppInput, type CustomAppDraft } from './appBuilderDraft';
import { AppIconBadge, getAppIconTheme, type JewelColorId } from './AppIconBadge';
import { AppIconLibraryPicker } from './AppIconLibraryPicker';
import {
  ALL_APP_ICONS,
  APP_COLOR_BY_ICON,
  type AppCategoryId,
  type AppIconKey,
  type ProjectKind,
  type ScenarioAppDef,
} from './appsCatalog';
import { recordRecentAppUse, saveCustomApp } from './appsStore';
import { ICON_EMOJI_MAP, resolveJewelColor } from './iconLibrary3d';

export const LAUNCH_APPS_IN_CHAT_EVENT = 'mateone:launch-apps-in-chat';

const VALID_CATEGORIES = new Set<Exclude<AppCategoryId, 'all'>>([
  'creation',
  'product',
  'engineering',
  'business',
  'office',
]);
const VALID_ICONS = new Set<AppIconKey>(ALL_APP_ICONS);
const VALID_PROJECT_KINDS = new Set<ProjectKind>([
  'code',
  'content',
  'product',
  'business',
  'data',
]);

export function parseAppDraftFromFence(rawText: string, isZh: boolean): CustomAppDraft | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:mateone-app(?:-json)?|json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let parsed: Record<string, unknown>;
  try {
    const val = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
    parsed = val as Record<string, unknown>;
  } catch {
    return null;
  }

  const rawName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  if (!rawName) return null;

  const fallback = buildDeterministicAppDraft({
    prompt: `${rawName} ${typeof parsed.tagline === 'string' ? parsed.tagline : ''}`.trim(),
    isZh,
  }).draft;

  const pickString = (key: string, fb: string, maxLen: number) =>
    typeof parsed[key] === 'string' && String(parsed[key]).trim()
      ? String(parsed[key]).trim().slice(0, maxLen)
      : fb;

  const pickList = (key: string, fb: string[], maxCount: number) =>
    Array.isArray(parsed[key])
      ? (parsed[key] as unknown[])
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim())
          .slice(0, maxCount)
      : fb;

  const catRaw = String(parsed.category ?? '');
  const category = VALID_CATEGORIES.has(catRaw as Exclude<AppCategoryId, 'all'>)
    ? (catRaw as Exclude<AppCategoryId, 'all'>)
    : fallback.category;

  const iconRaw = String(parsed.icon ?? '');
  const icon = VALID_ICONS.has(iconRaw as AppIconKey)
    ? (iconRaw as AppIconKey)
    : fallback.icon;

  const colorRaw = resolveJewelColor(typeof parsed.color === 'string' ? parsed.color : null);
  const color = colorRaw ?? APP_COLOR_BY_ICON[icon];

  const kindRaw = String(parsed.defaultProjectKind ?? '');
  const defaultProjectKind = VALID_PROJECT_KINDS.has(kindRaw as ProjectKind)
    ? (kindRaw as ProjectKind)
    : fallback.defaultProjectKind;

  return {
    name: rawName.slice(0, 32),
    category,
    icon,
    color,
    emoji: ICON_EMOJI_MAP[icon] ?? fallback.emoji,
    tagline: pickString('tagline', fallback.tagline, 100),
    description: pickString('description', fallback.description, 280),
    deliverables: pickList('deliverables', fallback.deliverables, 4),
    workflow: pickList('workflow', fallback.workflow, 5),
    starterPrompts: pickList('starterPrompts', fallback.starterPrompts, 4),
    defaultProjectKind,
    playbook: pickString('playbook', fallback.playbook, 1600),
    skillSlugs: pickList('skillSlugs', [], 6),
    pluginIds: pickList('pluginIds', [], 6),
    mcpTools: pickList('mcpTools', [], 8),
  };
}

export function AppDraftChatCard({
  code,
  isStreaming = false,
}: {
  code: string;
  isStreaming?: boolean;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const draft = useMemo(() => parseAppDraftFromFence(code, isZh), [code, isZh]);

  const [iconOverride, setIconOverride] = useState<AppIconKey | null>(null);
  const [colorOverride, setColorOverride] = useState<JewelColorId | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [savedApp, setSavedApp] = useState<ScenarioAppDef | null>(null);
  const [savedSignature, setSavedSignature] = useState<string | null>(null);

  if (!draft) {
    if (isStreaming) {
      return (
        <div
          data-testid="chat-app-draft-loading"
          className="my-2 flex items-center gap-2 rounded-2xl border px-3.5 py-3 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{t('apps.chatCard.generating')}</span>
        </div>
      );
    }
    return (
      <pre
        className="my-2 overflow-x-auto rounded-xl border p-3 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        {code}
      </pre>
    );
  }

  const activeIcon = iconOverride ?? draft.icon;
  const activeColor = resolveJewelColor(colorOverride ?? draft.color) ?? APP_COLOR_BY_ICON[activeIcon];
  const currentSignature = `${draft.name}|${activeIcon}|${activeColor}|${draft.playbook}`;
  const isSavedAndClean = Boolean(savedApp && savedSignature === currentSignature);
  const theme = getAppIconTheme(activeIcon, activeColor);

  const persistCurrent = (): ScenarioAppDef => {
    const record = saveCustomApp(
      draftToScenarioAppInput({
        ...draft,
        id: savedApp?.id,
        icon: activeIcon,
        color: activeColor,
      }),
    );
    setSavedApp(record);
    setSavedSignature(currentSignature);
    return record;
  };

  const handleSave = () => {
    persistCurrent();
  };

  const handleUseNow = () => {
    const record = isSavedAndClean && savedApp ? savedApp : persistCurrent();
    recordRecentAppUse([record.id]);
    window.dispatchEvent(
      new CustomEvent(LAUNCH_APPS_IN_CHAT_EVENT, { detail: { appIds: [record.id] } }),
    );
  };

  const handleOpenApps = () => {
    window.history.pushState({}, '', '/apps');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div
      data-testid="chat-app-draft-card"
      className="my-3 space-y-3 rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
      }}
    >
      <div className="flex flex-wrap items-start gap-3.5">
        <AppIconBadge icon={activeIcon} color={activeColor} size="lg" live />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {draft.name}
            </h4>
            <span
              className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: theme.wellBg,
                borderColor: theme.wellBorder,
                color: theme.wellFg,
              }}
            >
              {t(`apps.cat.${draft.category}`)}
            </span>
            {isSavedAndClean && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-tone-success-bg)',
                  borderColor: 'var(--mo-tone-success-border)',
                  color: 'var(--mo-tone-success-fg)',
                }}
              >
                <Check className="h-3 w-3" />
                <span>{t('apps.chatCard.savedBadge')}</span>
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {draft.tagline}
          </p>
        </div>
        <button
          type="button"
          data-testid="chat-app-icon-toggle"
          onClick={() => setPickerOpen((v) => !v)}
          className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Palette className="h-3 w-3" />
          <span>
            {pickerOpen ? t('apps.chatCard.hideIconPicker') : t('apps.chatCard.customizeIcon')}
          </span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {draft.deliverables.map((item) => (
          <span
            key={item}
            className="rounded-full px-2 py-0.5 text-[10.5px]"
            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
          >
            {item}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
        {draft.workflow.map((step, idx) => (
          <span key={`${step}-${idx}`} className="inline-flex items-center gap-1">
            {idx > 0 && <ArrowRight className="h-3 w-3 opacity-50" />}
            <span>{step}</span>
          </span>
        ))}
      </div>

      {pickerOpen && (
        <AppIconLibraryPicker
          selectedIcon={activeIcon}
          selectedColor={activeColor}
          onSelectIcon={(next) => setIconOverride(next)}
          onSelectColor={(next) => setColorOverride(next)}
        />
      )}

      <div
        className="flex flex-wrap items-center gap-2 border-t pt-3"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <button
          type="button"
          data-testid="chat-app-save-btn"
          onClick={handleSave}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
          style={{
            backgroundColor: isSavedAndClean ? 'var(--mo-tone-success-bg)' : 'var(--mo-send-bg)',
            borderColor: isSavedAndClean ? 'var(--mo-tone-success-border)' : 'transparent',
            borderWidth: isSavedAndClean ? 1 : 0,
            color: isSavedAndClean ? 'var(--mo-tone-success-fg)' : 'var(--mo-send-fg)',
          }}
        >
          {isSavedAndClean ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
          <span>
            {isSavedAndClean
              ? t('apps.chatCard.savedBadge')
              : savedApp
                ? t('apps.chatCard.updateSaved')
                : t('apps.chatCard.saveToApps')}
          </span>
        </button>

        <button
          type="button"
          data-testid="chat-app-use-btn"
          onClick={handleUseNow}
          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <Play className="h-3 w-3" />
          <span>{t('apps.action.useNow')}</span>
        </button>

        {savedApp && (
          <button
            type="button"
            onClick={handleOpenApps}
            className="mo-hover ml-auto inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>{t('apps.chatCard.openAppsChannel')}</span>
          </button>
        )}
      </div>
    </div>
  );
}
