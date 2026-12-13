import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ExternalLink, Loader2, Radar, Search, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { ProviderLogo } from './ProviderLogo';
import type { ProbeProviderResult, ProviderDescriptor } from './types';

type GalleryTab = 'all' | 'featured' | 'cn' | 'global' | 'local';

const FEATURED_IDS = new Set([
  'magpie',
  'openai',
  'anthropic',
  'google-gemini-api',
  'deepseek',
  'openrouter',
  'zhipu-glm-cn',
  'moonshot-kimi-cn',
  'aliyun-bailian-coding',
  'ollama',
]);

export function AddProviderModal({
  open,
  onClose,
  presets,
  initialPreset,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  presets: ProviderDescriptor[];
  initialPreset?: ProviderDescriptor | null;
  onSaved: (createdProviderId?: string) => Promise<void> | void;
}) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<GalleryTab>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ProviderDescriptor | null>(initialPreset ?? null);

  const [name, setName] = useState('');
  const [protocolType, setProtocolType] = useState('openai-chat');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [shareEnabled, setShareEnabled] = useState(false);
  const [modelsList, setModelsList] = useState<string[]>([]);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeProviderResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectPresetForForm = (preset: ProviderDescriptor) => {
    setSelected(preset);
    setName(locale.startsWith('en') && preset.nameEn ? preset.nameEn : preset.name);
    setProtocolType(preset.protocol || 'openai-chat');
    setBaseUrl(preset.defaultBaseUrl || '');
    setApiKey('');
    setShareEnabled(false);
    setModelsList((preset.models ?? []).slice(0, 60).map((m) => m.id));
    setProbeResult(null);
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setProbeResult(null);
    setError(null);
    if (initialPreset) {
      selectPresetForForm(initialPreset);
    } else {
      setSelected(null);
    }
  }, [open, initialPreset]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((p) => {
      if (tab === 'featured' && !FEATURED_IDS.has(p.id)) return false;
      if (tab === 'cn' && p.category !== 'cn') return false;
      if (tab === 'global' && (p.category === 'cn' || p.category === 'local')) return false;
      if (tab === 'local' && !p.isLocal) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameEn ?? '').toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [presets, search, tab]);

  if (!open) return null;

  const handleProbe = async () => {
    if (!baseUrl.trim()) return;
    setProbing(true);
    setError(null);
    try {
      const res = await apiRequest<ProbeProviderResult>('/api/v1/models/providers/probe', {
        method: 'POST',
        body: JSON.stringify({ baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), protocol: protocolType }),
      });
      setProbeResult(res);
      if (res.models && res.models.length > 0) {
        setModelsList(res.models.map((m) => m.id));
      }
      if (res.detectedProtocol) {
        setProtocolType(res.detectedProtocol);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Probe failed');
    } finally {
      setProbing(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !baseUrl.trim()) {
      setError(t('models.nameBaseRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await apiRequest<{ id: string }>('/api/v1/models/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          protocolType,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          modelsJson: JSON.stringify(modelsList),
          shareEnabled,
          enabled: true,
        }),
      });
      await onSaved(created.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save provider');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-composer-border)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex items-center gap-2">
            {selected && (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mo-hover cursor-pointer rounded-lg p-1"
                aria-label="Back to catalog"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h3 className="text-sm font-semibold">
                {selected ? name || selected.name : t('models.addProviderTitle')}
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {selected ? selected.defaultBaseUrl : t('models.addProviderSubtitle')}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="mo-hover cursor-pointer rounded-lg p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!selected ? (
          <div className="flex min-h-0 flex-1 flex-col p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div
                className="flex h-8 min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-2.5"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('models.searchPresetsPlaceholder')}
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg p-0.5" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                {([
                  ['all', t('models.filterAll')],
                  ['featured', t('models.filterFeatured')],
                  ['cn', t('models.filterCn')],
                  ['global', t('models.filterGlobal')],
                  ['local', t('models.filterLocal')],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: tab === key ? 'var(--mo-composer-bg)' : 'transparent',
                      color: tab === key ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid gap-2 sm:grid-cols-2">
                {filtered.map((p) => {
                  const display = locale.startsWith('en') && p.nameEn ? p.nameEn : p.name;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectPresetForForm(p)}
                      className="mo-hover flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-3 text-left"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                        >
                          <ProviderLogo brand={p.brandKind || p.id} label={display} size={17} />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold">{display}</div>
                          <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {p.isLocal ? p.defaultBaseUrl : p.protocol}
                          </div>
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {p.id === 'magpie'
                          ? 'Local Router'
                          : (p.models?.length ?? 0) > 0
                            ? `${p.models?.length}`
                            : p.isLocal
                              ? t('models.localTag')
                              : 'API'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-5 text-xs">
            {selected.id === 'magpie' && (
              <div
                className="rounded-xl border p-3 text-xs"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">Magpie Multi-Runtime Router</span>
                  {selected.docsUrl && (
                    <a
                      href={selected.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-blue-500 hover:underline"
                    >
                      Docs <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <p className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('models.magpieSetupDesc')}
                </p>
                {selected.runtimes && Object.keys(selected.runtimes).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(selected.runtimes).map(([rt, url]) => (
                      <span
                        key={rt}
                        className="rounded-md px-2 py-0.5 font-mono text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {rt}: {url}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('models.providerNameLabel')}
                </span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('models.protocolLabel')}
                </span>
                <select
                  value={protocolType}
                  onChange={(e) => setProtocolType(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <option value="openai-chat">openai-chat (/chat/completions)</option>
                  <option value="openai-responses">openai-responses (/responses)</option>
                  <option value="anthropic">anthropic (/messages)</option>
                  <option value="google-genai">google-genai</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Base URL</span>
              <div className="flex gap-2">
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="flex-1 rounded-lg border px-3 py-2 font-mono text-xs outline-none"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleProbe()}
                  disabled={probing || !baseUrl.trim()}
                  className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {probing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                  <span>{t('models.probeBtn')}</span>
                </button>
              </div>
            </label>

            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                API Key {selected.isLocal ? `(${t('models.optionalLocal')})` : ''}
              </span>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={selected.isLocal ? 'sk-... (optional for local)' : 'sk-...'}
                className="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              />
            </label>

            {probeResult && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
                  probeResult.reachable
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-600'
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {probeResult.reachable
                    ? `${t('models.probeReachable')} · ${probeResult.modelsCount} ${t('models.modelsUnit')}${probeResult.isMagpie ? ' (Magpie Router)' : ''}`
                    : `${t('models.probeUnreachable')} (${probeResult.detectedProtocol})`}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
                <input
                  type="checkbox"
                  checked={shareEnabled}
                  onChange={(e) => setShareEnabled(e.target.checked)}
                />
                <span>{t('models.allowRemoteCall')}</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="mo-hover cursor-pointer rounded-lg border px-3.5 py-2 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="mo-send-btn cursor-pointer rounded-lg px-4 py-2 text-xs font-medium disabled:opacity-50"
                >
                  {saving ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </div>

            {error && <div className="text-xs text-red-500">{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
