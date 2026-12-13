import { useEffect, useState } from 'react';
import { Brain, Check, Copy, Eye, RotateCcw, Trash2, Wrench } from 'lucide-react';
import { UiButton, UiInput, UiModal, UiSegmentedControl } from '../../components/ui';
import { useI18n } from '../../i18n';
import { ProviderLogo } from './ProviderLogo';
import type { ModelOverride } from './modelPrefs';
import { formatContextWindow, resolvePriceTier, type ModelDescriptor } from './types';

const CONTEXT_PRESETS = [
  { label: '128K', value: 128_000 },
  { label: '200K', value: 200_000 },
  { label: '272K', value: 272_000 },
  { label: '500K', value: 500_000 },
  { label: '1M', value: 1_000_000 },
] as const;

function numToStr(val?: number): string {
  return typeof val === 'number' && !Number.isNaN(val) ? String(val) : '';
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function ModelAdvancedModal({
  open,
  onClose,
  providerTitle,
  providerBrand,
  isLocal,
  model,
  override,
  currentEffort,
  isManualModel = false,
  onSave,
  onRemoveManualModel,
}: {
  open: boolean;
  onClose: () => void;
  providerKey: string;
  providerTitle: string;
  providerBrand: string;
  isLocal: boolean;
  model: ModelDescriptor | null;
  override?: ModelOverride;
  currentEffort?: string | null;
  isManualModel?: boolean;
  onSave: (override: ModelOverride | null, nextEffort: string | null) => void;
  onRemoveManualModel?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [displayName, setDisplayName] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [effort, setEffort] = useState('high');
  const [vision, setVision] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [currency, setCurrency] = useState<'USD' | 'CNY'>('USD');
  const [inputPrice, setInputPrice] = useState('');
  const [outputPrice, setOutputPrice] = useState('');
  const [cacheReadPrice, setCacheReadPrice] = useState('');
  const [cacheCreatePrice, setCacheCreatePrice] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!open || !model) return;
    setDisplayName(override?.displayName ?? '');
    setContextInput(numToStr(override?.contextWindow));
    setEffort(currentEffort ?? model.defaultEffort ?? 'high');
    setVision(typeof override?.vision === 'boolean' ? override.vision : Boolean(model.vision));
    setThinking(typeof override?.thinking === 'boolean' ? override.thinking : Boolean(model.thinking));
    setCurrency(override?.pricing?.currency ?? 'USD');
    setInputPrice(numToStr(override?.pricing?.inputPerMtok));
    setOutputPrice(numToStr(override?.pricing?.outputPerMtok));
    setCacheReadPrice(numToStr(override?.pricing?.cacheReadPerMtok));
    setCacheCreatePrice(numToStr(override?.pricing?.cacheCreatePerMtok));
    setCopiedId(false);
  }, [open, model, override, currentEffort]);

  if (!model) return null;

  const effortChoices =
    model.effortLevels && model.effortLevels.length > 0
      ? model.effortLevels
      : ['low', 'medium', 'high', 'max'];

  const effortLabel = (lvl: string) => {
    const mapZh: Record<string, string> = {
      minimal: '极低',
      low: '低',
      medium: '中',
      high: '高',
      xhigh: '超高',
      max: '极高',
    };
    const mapEn: Record<string, string> = {
      minimal: 'Min',
      low: 'Low',
      medium: 'Med',
      high: 'High',
      xhigh: 'XHigh',
      max: 'Max',
    };
    return (isZh ? mapZh : mapEn)[lvl.toLowerCase()] ?? lvl;
  };

  const previewIn = parseOptionalNumber(inputPrice);
  const previewOut = parseOptionalNumber(outputPrice);
  const divisor = currency === 'CNY' ? 7.2 : 1;
  const previewTier = resolvePriceTier(
    previewIn !== undefined ? previewIn / divisor : model.inputCostPerMtok,
    previewOut !== undefined ? previewOut / divisor : model.outputCostPerMtok,
    isLocal,
  );

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(model.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetDefaults = () => {
    onSave(null, null);
    onClose();
  };

  const handleConfirmSave = () => {
    const parsedCtx = parseOptionalNumber(contextInput);
    const inP = parseOptionalNumber(inputPrice);
    const outP = parseOptionalNumber(outputPrice);
    const cacheRP = parseOptionalNumber(cacheReadPrice);
    const cacheCP = parseOptionalNumber(cacheCreatePrice);

    const hasPricing =
      inP !== undefined || outP !== undefined || cacheRP !== undefined || cacheCP !== undefined;

    const nextOverride: ModelOverride = {};
    if (displayName.trim() && displayName.trim() !== (model.displayName || model.id)) {
      nextOverride.displayName = displayName.trim();
    }
    if (parsedCtx && parsedCtx > 0 && parsedCtx !== model.contextWindow) {
      nextOverride.contextWindow = Math.round(parsedCtx);
    }
    if (vision !== Boolean(model.vision)) {
      nextOverride.vision = vision;
    }
    if (thinking !== Boolean(model.thinking)) {
      nextOverride.thinking = thinking;
    }
    if (hasPricing) {
      nextOverride.pricing = {
        currency,
        inputPerMtok: inP,
        outputPerMtok: outP,
        cacheReadPerMtok: cacheRP,
        cacheCreatePerMtok: cacheCP,
      };
    }

    const emptyOverride = Object.keys(nextOverride).length === 0;
    const nextEffort = effort !== (model.defaultEffort ?? 'high') ? effort : null;
    onSave(emptyOverride ? null : nextOverride, nextEffort);
    onClose();
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('models.modelAdvancedTitle')}
      subtitle={`${providerTitle} · ${model.vendor || providerTitle}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UiButton variant="ghost" size="sm" onClick={handleResetDefaults}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('models.resetDefaults')}</span>
            </UiButton>
            {isManualModel && onRemoveManualModel && (
              <UiButton
                variant="danger"
                size="sm"
                onClick={() => {
                  onRemoveManualModel();
                  onClose();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('models.removeModelBtn')}</span>
              </UiButton>
            )}
          </div>
          <div className="flex items-center gap-2">
            <UiButton variant="secondary" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </UiButton>
            <UiButton variant="primary" size="sm" onClick={handleConfirmSave}>
              {t('common.save')}
            </UiButton>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Identity & Capabilities Summary */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
            >
              <ProviderLogo brand={model.vendor || providerBrand} label={model.displayName || model.id} size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {displayName.trim() || model.displayName || model.id}
                </span>
                {previewTier && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: previewTier === 'free' ? '#16a34a' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {previewTier === 'free' ? 'Free' : previewTier}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <code className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {model.id}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyId()}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                  style={{ color: copiedId ? '#16a34a' : 'var(--mo-fg-muted)' }}
                  title={t('models.copyModelId')}
                >
                  {copiedId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedId ? t('models.copied') : t('models.copyModelId')}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {vision && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                <Eye className="h-3 w-3" />
                <span>{t('models.visionLabel')}</span>
              </span>
            )}
            {model.toolUse !== false && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                <Wrench className="h-3 w-3" />
                <span>Tools</span>
              </span>
            )}
            {thinking && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                <Brain className="h-3 w-3" />
                <span>{t('models.tabReasoning')}</span>
              </span>
            )}
          </div>
        </div>

        {/* Display Alias & Context Window Limit */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('models.displayAliasLabel')}
            </span>
            <UiInput
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={model.displayName || model.id}
            />
          </label>

          <label className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('models.contextLimitOverride')}
              </span>
              <span className="text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? '预设默认' : 'Default'}: {formatContextWindow(model.contextWindow)}
              </span>
            </div>
            <UiInput
              type="number"
              min={1024}
              step={1024}
              value={contextInput}
              onChange={(e) => setContextInput(e.target.value)}
              placeholder={model.contextWindow ? String(model.contextWindow) : '128000'}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.quickPresets')}:
          </span>
          {CONTEXT_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => setContextInput(String(preset.value))}
              className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                borderColor:
                  Number(contextInput) === preset.value ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                backgroundColor:
                  Number(contextInput) === preset.value ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setContextInput('')}
            className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {isZh ? '默认' : 'Default'}
          </button>
        </div>

        {/* Reasoning Effort & Capability Toggles */}
        <div
          className="space-y-3 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('models.reasoningEffortCol')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('models.effortSettingDesc')}
              </div>
            </div>
            <UiSegmentedControl
              value={effort}
              onChange={setEffort}
              options={effortChoices.map((lvl) => ({ id: lvl, label: effortLabel(lvl) }))}
            />
          </div>

          <div
            className="grid gap-3 border-t pt-3 sm:grid-cols-2"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('models.visionInputLabel')}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('models.visionInputDesc')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={vision}
                onClick={() => setVision((v) => !v)}
                className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors"
                style={{ backgroundColor: vision ? '#2563eb' : 'var(--mo-border-default)' }}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    vision ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t('models.thinkingSupportLabel')}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('models.thinkingSupportDesc')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={thinking}
                onClick={() => setThinking((v) => !v)}
                className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors"
                style={{ backgroundColor: thinking ? '#2563eb' : 'var(--mo-border-default)' }}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    thinking ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </label>
          </div>
        </div>

        {/* Price Override Section (Cindy ModelPriceOverrideDialog parity) */}
        <div
          className="space-y-3 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('models.priceOverride')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('models.priceOverrideDesc')}
              </div>
            </div>
            <UiSegmentedControl
              value={currency}
              onChange={(next) => setCurrency(next as 'USD' | 'CNY')}
              options={[
                { id: 'USD', label: 'USD ($)' },
                { id: 'CNY', label: 'CNY (¥)' },
              ]}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('models.priceInputPerMtok')} ({currency})
              </span>
              <UiInput
                type="number"
                min={0}
                step="0.01"
                value={inputPrice}
                onChange={(e) => setInputPrice(e.target.value)}
                placeholder={
                  typeof model.inputCostPerMtok === 'number'
                    ? String(currency === 'CNY' ? Number((model.inputCostPerMtok * 7.2).toFixed(2)) : model.inputCostPerMtok)
                    : '0.00'
                }
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('models.priceOutputPerMtok')} ({currency})
              </span>
              <UiInput
                type="number"
                min={0}
                step="0.01"
                value={outputPrice}
                onChange={(e) => setOutputPrice(e.target.value)}
                placeholder={
                  typeof model.outputCostPerMtok === 'number'
                    ? String(currency === 'CNY' ? Number((model.outputCostPerMtok * 7.2).toFixed(2)) : model.outputCostPerMtok)
                    : '0.00'
                }
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('models.priceCacheReadPerMtok')} ({currency})
              </span>
              <UiInput
                type="number"
                min={0}
                step="0.01"
                value={cacheReadPrice}
                onChange={(e) => setCacheReadPrice(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('models.priceCacheWritePerMtok')} ({currency})
              </span>
              <UiInput
                type="number"
                min={0}
                step="0.01"
                value={cacheCreatePrice}
                onChange={(e) => setCacheCreatePrice(e.target.value)}
                placeholder="0.00"
              />
            </label>
          </div>
        </div>
      </div>
    </UiModal>
  );
}
