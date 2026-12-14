import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from 'lucide-react';
import { UiInput } from '../../components/ui';

const PRESET_CANDIDATES = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'gpt-6.3-astra',
  'deepseek-v4-flash',
  'kimi-code/k3',
];

export function CompanionFallbackChainEditor({
  isZh,
  primaryModel,
  fallbackModels,
  onChangePrimary,
  onChangeFallbacks,
}: {
  isZh: boolean;
  primaryModel: string;
  fallbackModels: string[];
  onChangePrimary: (next: string) => void;
  onChangeFallbacks: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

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
            {isZh
              ? `备选模型自动降级链 (${fallbackModels.length}/5)`
              : `Model Fallback Chain (${fallbackModels.length}/5)`}
          </div>
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh
              ? '主模型限流或不可用时，按顺序自动切换下一个备选模型续跑。'
              : 'Automatically rolls over to backup models when primary is unavailable.'}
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
            <span>{isZh ? '恢复全局默认' : 'Restore Default'}</span>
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
              ? isZh
                ? '已达 5 个备选上限'
                : 'Max 5 backups reached'
              : isZh
                ? '添加备选模型 (如 claude-sonnet-5-5)...'
                : 'Add backup model ID...'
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
          <span>{isZh ? '添加' : 'Add'}</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1">
        {PRESET_CANDIDATES.filter(
          (m) => m !== primaryModel.trim() && !fallbackModels.includes(m),
        ).map((m) => (
          <button
            key={m}
            type="button"
            disabled={fallbackModels.length >= 5}
            onClick={() => addFallback(m)}
            className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] disabled:opacity-40"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            + {m}
          </button>
        ))}
      </div>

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
