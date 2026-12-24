import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useI18n } from '../../i18n';
import { AppIconBadge } from './AppIconBadge';
import {
  ICON_LIBRARY_3D,
  ICON_LIBRARY_GROUPS,
  JEWEL_COLOR_ORDER,
  JEWEL_COLOR_THEMES,
  getPresetIconDef,
  resolveJewelColor,
  type AppIconKey,
  type IconLibraryGroup,
  type JewelColorId,
} from './iconLibrary3d';

export function AppIconLibraryPicker({
  selectedIcon,
  selectedColor,
  onSelectIcon,
  onSelectColor,
}: {
  selectedIcon: AppIconKey;
  selectedColor?: string;
  onSelectIcon: (icon: AppIconKey) => void;
  onSelectColor: (color: JewelColorId) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [group, setGroup] = useState<IconLibraryGroup>('all');
  const [query, setQuery] = useState('');

  const activeColor: JewelColorId =
    resolveJewelColor(selectedColor) ?? getPresetIconDef(selectedIcon).defaultColor;

  const filteredIcons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ICON_LIBRARY_3D.filter((def) => {
      if (group !== 'all' && def.group !== group) return false;
      if (!q) return true;
      return (
        def.key.toLowerCase().includes(q) ||
        def.labelZh.toLowerCase().includes(q) ||
        def.labelEn.toLowerCase().includes(q) ||
        def.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [group, query]);

  return (
    <div
      data-testid="app-icon-library-picker"
      className="space-y-2.5 rounded-2xl border p-3"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
    >
      {/* Header + count + search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('apps.builder.iconPickerLabel')}
          </span>
          <span
            data-testid="icon-library-count"
            className="rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
          >
            {filteredIcons.length}
          </span>
        </div>
        <div className="relative w-36 shrink-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2"
            style={{ color: 'var(--mo-fg-muted)' }}
          />
          <input
            type="text"
            data-testid="icon-library-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('apps.iconLib.searchPlaceholder')}
            className="h-6 w-full rounded-full border bg-transparent pl-7 pr-2.5 text-[10.5px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap items-center gap-1">
        {ICON_LIBRARY_GROUPS.map((gid) => {
          const active = group === gid;
          return (
            <button
              key={gid}
              type="button"
              data-testid={`icon-library-group-${gid}`}
              onClick={() => setGroup(gid)}
              className="mo-hover h-6 cursor-pointer rounded-full border px-2 text-[10.5px] font-medium whitespace-nowrap transition-colors"
              style={{
                backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              }}
            >
              {t(`apps.iconLib.group.${gid}`)}
            </button>
          );
        })}
      </div>

      {/* 10-swatch jewel color row */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-0.5 text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('apps.iconLib.colorLabel')}
        </span>
        {JEWEL_COLOR_ORDER.map((cid) => {
          const swatchTheme = JEWEL_COLOR_THEMES[cid];
          const active = cid === activeColor;
          return (
            <button
              key={cid}
              type="button"
              data-testid={`builder-color-${cid}`}
              onClick={() => onSelectColor(cid)}
              aria-label={cid}
              aria-pressed={active}
              className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
              style={{
                background: `linear-gradient(135deg, ${swatchTheme.light}, ${swatchTheme.mid})`,
                boxShadow: active
                  ? `0 0 0 2px var(--mo-bg-canvas), 0 0 0 3.5px ${swatchTheme.accent}, 0 2px 6px ${swatchTheme.glow}`
                  : `0 2px 4px ${swatchTheme.glow}`,
              }}
            >
              {active && <Check className="h-3 w-3 text-white" />}
            </button>
          );
        })}
      </div>

      {/* 6-column 3D icon grid */}
      {filteredIcons.length === 0 ? (
        <div
          className="rounded-xl border border-dashed py-6 text-center text-[11px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {t('apps.iconLib.empty')}
        </div>
      ) : (
        <div className="grid max-h-[164px] grid-cols-6 gap-1.5 overflow-y-auto p-0.5">
          {filteredIcons.map((def) => {
            const active = selectedIcon === def.key;
            const activeTheme = JEWEL_COLOR_THEMES[activeColor];
            const label = isZh ? def.labelZh : def.labelEn;
            return (
              <button
                key={def.key}
                type="button"
                data-testid={`builder-icon-${def.key}`}
                onClick={() => onSelectIcon(def.key)}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className="mo-hover flex h-11 cursor-pointer items-center justify-center rounded-xl border transition-all"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor: active ? activeTheme.accent : 'var(--mo-border-default)',
                  boxShadow: active ? `0 0 0 1px ${activeTheme.accent}` : undefined,
                }}
              >
                <AppIconBadge icon={def.key} color={activeColor} size="sm" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
