import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput } from '../../components/ui';

export function CompanionFallbackChainEditor({
  primaryModel,
  fallbackModels,
  availableModels = [],
  onChangePrimary,
  onChangeFallbacks,
}: {
  isZh?: boolean;
  primaryModel: string;
  fallbackModels: string[];
  availableModels?: ReadonlyArray<{ value: string; label: string }>;
  onChangePrimary: (next: string) => void;
  onChangeFallbacks: (next: string[]) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');

  const candidateChips = useMemo(
    () =>
      availableModels
        .filter(
          (opt) =>
            opt.value &&
            opt.value !== '__custom__' &&
            opt.value !== primaryModel.trim() &&
            !fallbackModels.includes(opt.value),
        )
        .slice(0, 6),
    [availableModels, primaryModel, fallbackModels],
  );

  const addFallback = (val: string) => {
    const clean = val.trim();
    if (!clean || fallbackModels.length >= 5) return;
    if (clean === primaryModel.trim() || fallbackModels.includes(clean)) return;
    onChangeFallbacks([...fallbackModels, clean]);
    setDraft('');
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= fallbackModels.length) return;
    const copy = [...fallbackModels];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onChangeFallbacks(copy);
  };

  return (
    <div
      className="space-y-2.5 rounded-xl border p-3"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('bots.fallback.title', { count: fallbackModels.length })}
          </div>
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('bots.fallback.subtitle')}
          </div>
        </div>
        {(primaryModel || fallbackModels.length > 0) && (
          <button
            type="button"
            onClick={() => {
              onChangePrimary('');
              onChangeFallbacks([]);
            }}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>{t('bots.fallback.restoreDefault')}</span>
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <UiInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addFallback(draft);
            }
          }}
          placeholder={
            fallbackModels.length >= 5
              ? t('bots.fallback.maxReached')
              : t('bots.fallback.placeholder')
          }
          disabled={fallbackModels.length >= 5}
          className="font-mono"
        />
        <button
          type="button"
          disabled={!draft.trim() || fallbackModels.length >= 5}
          onClick={() => addFallback(draft)}
          className="mo-hover inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-3 text-[11px] disabled:opacity-45"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <Plus className="h-3 w-3" />
          <span>{t('bots.fallback.add')}</span>
        </button>
      </div>

      {candidateChips.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {candidateChips.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid="fallback-candidate-chip"
              title={opt.label}
              disabled={fallbackModels.length >= 5}
              onClick={() => addFallback(opt.value)}
              className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] disabled:opacity-40"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              + {opt.value}
            </button>
          ))}
        </div>
      )}

      {fallbackModels.length > 0 && (
        <div className="space-y-1">
          {fallbackModels.map((model, idx) => (
            <div
              key={model}
              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                >
                  #{idx + 1}
                </span>
                <span className="truncate font-mono">{model}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => move(idx, -1)}
                  className="mo-hover cursor-pointer rounded p-1 disabled:opacity-30"
                  aria-label="Move up"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === fallbackModels.length - 1}
                  onClick={() => move(idx, 1)}
                  className="mo-hover cursor-pointer rounded p-1 disabled:opacity-30"
                  aria-label="Move down"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFallbacks(fallbackModels.filter((m) => m !== model))}
                  className="mo-hover cursor-pointer rounded p-1 text-red-500"
                  aria-label={`Remove ${model}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
