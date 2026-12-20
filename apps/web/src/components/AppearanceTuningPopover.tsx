import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, Type } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  APPEARANCE_PREFS_CHANGED_EVENT,
  DEFAULT_APPEARANCE_PREFS,
  applyAppearancePrefsToDocument,
  readAppearancePrefs,
  resetAppearancePrefs,
  stepFontScale,
  writeAppearancePrefs,
  type AppearancePrefs,
  type FontScaleStep,
  type UserBubbleStyle,
} from '../lib/appearancePrefs';

const QUICK_PRESETS: readonly FontScaleStep[] = [90, 100, 110, 125];

export function AppearanceTuningPopover() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<AppearancePrefs>(() => readAppearancePrefs());
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    applyAppearancePrefsToDocument(prefs);
  }, [prefs]);

  useEffect(() => {
    const sync = () => setPrefs(readAppearancePrefs());
    window.addEventListener(APPEARANCE_PREFS_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(APPEARANCE_PREFS_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setPrefs((cur) => writeAppearancePrefs({ ...cur, fontScalePct: stepFontScale(cur.fontScalePct, 1) }));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setPrefs((cur) => writeAppearancePrefs({ ...cur, fontScalePct: stepFontScale(cur.fontScalePct, -1) }));
      } else if (e.key === '0') {
        e.preventDefault();
        setPrefs((cur) => writeAppearancePrefs({ ...cur, fontScalePct: 100 }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  const isNonDefault =
    prefs.fontScalePct !== DEFAULT_APPEARANCE_PREFS.fontScalePct ||
    prefs.userBubbleStyle !== DEFAULT_APPEARANCE_PREFS.userBubbleStyle;

  const updatePrefs = (patch: Partial<AppearancePrefs>) => {
    setPrefs((cur) => writeAppearancePrefs({ ...cur, ...patch }));
  };

  const bubbleOptions: Array<{ id: UserBubbleStyle; label: string }> = [
    { id: 'tinted', label: t('appearance.bubbleTinted') },
    { id: 'outlined', label: t('appearance.bubbleOutlined') },
    { id: 'minimal', label: t('appearance.bubbleMinimal') },
  ];

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        data-testid="appearance-tuning-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mo-hover relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        style={{
          color: open || isNonDefault ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
          backgroundColor: open ? 'var(--mo-bg-elevated)' : 'transparent',
        }}
        title={t('appearance.title')}
        aria-label={t('appearance.title')}
      >
        <Type className="h-3.5 w-3.5" />
        {isNonDefault && (
          <span
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          />
        )}
      </button>

      {open && (
        <div
          data-testid="appearance-tuning-popover"
          className="mo-popover-panel absolute right-0 top-9 z-50 w-[240px] rounded-2xl p-3 text-xs shadow-xl"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('appearance.title')}
            </span>
            {isNonDefault && (
              <button
                type="button"
                onClick={() => setPrefs(resetAppearancePrefs())}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>{t('appearance.resetAll')}</span>
              </button>
            )}
          </div>

          {/* Font scale / zoom */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('appearance.fontSize')}</span>
              <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('appearance.shortcutHint')}
              </span>
            </div>
            <div
              className="flex items-center justify-between rounded-xl border p-1"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              <button
                type="button"
                data-testid="appearance-scale-dec"
                disabled={prefs.fontScalePct <= 90}
                onClick={() => updatePrefs({ fontScalePct: stepFontScale(prefs.fontScalePct, -1) })}
                className="mo-hover inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-lg disabled:cursor-not-allowed disabled:opacity-35"
                style={{ color: 'var(--mo-fg-primary)' }}
                aria-label="A-"
              >
                <Minus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => updatePrefs({ fontScalePct: 100 })}
                className="mo-hover cursor-pointer rounded-md px-2 py-0.5 font-mono text-[11px] font-medium"
                style={{ color: 'var(--mo-fg-primary)' }}
                title={t('appearance.resetScale')}
              >
                {prefs.fontScalePct}%
              </button>
              <button
                type="button"
                data-testid="appearance-scale-inc"
                disabled={prefs.fontScalePct >= 125}
                onClick={() => updatePrefs({ fontScalePct: stepFontScale(prefs.fontScalePct, 1) })}
                className="mo-hover inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-lg disabled:cursor-not-allowed disabled:opacity-35"
                style={{ color: 'var(--mo-fg-primary)' }}
                aria-label="A+"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {QUICK_PRESETS.map((pct) => {
                const active = prefs.fontScalePct === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => updatePrefs({ fontScalePct: pct })}
                    className="mo-hover cursor-pointer rounded-md border py-0.5 font-mono text-[10px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                      borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          {/* User bubble style */}
          <div
            className="mt-3 space-y-1.5 border-t pt-2.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('appearance.bubbleStyle')}
            </div>
            <div
              className="grid grid-cols-3 gap-1 rounded-xl border p-0.5"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {bubbleOptions.map((opt) => {
                const active = prefs.userBubbleStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`appearance-bubble-${opt.id}`}
                    onClick={() => updatePrefs({ userBubbleStyle: opt.id })}
                    className="cursor-pointer rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                      color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
