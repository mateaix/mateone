import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ExternalLink, Loader2, Radar, Search, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { probeProviderDualPlane } from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiButton, UiInput, UiSegmentedControl, UiSelect } from '../../components/ui';
import { ProviderLogo } from './ProviderLogo';
import {
  parseModelsJsonArray,
  type CustomProviderView,
  type ProbeProviderResult,
  type ProviderDescriptor,
} from './types';

type GalleryTab = 'all' | 'featured' | 'cn' | 'global' | 'local';

const FEATURED_IDS = new Set([
  'magpie',
  'openai',
  'anthropic',
  'google-gemini-api',
  'deepseek',
  'xai',
  'openrouter',
  'zhipu-glm-cn',
  'moonshot-kimi-cn',
  'aliyun-bailian-coding',
  'minimax-cn',
  'volcengine-agent-plan',
  'siliconflow-cn',
  'tencentcloud-coding-plan',
  'stepfun',
  'xiaomi-mimo-api-cn',
  'groq',
  'mistral',
  'ollama',
  'lmstudio',
]);

export function AddProviderModal({
  open,
  onClose,
  presets,
  initialPreset,
  editingProvider,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  presets: ProviderDescriptor[];
  initialPreset?: ProviderDescriptor | null;
  editingProvider?: CustomProviderView | null;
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
  const [probeResult, setProbeResult] = useState<(ProbeProviderResult & { latencyMs?: number }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(editingProvider);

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
    if (editingProvider) {
      const isLocal =
        editingProvider.baseUrl.includes('127.0.0.1') ||
        editingProvider.baseUrl.includes('localhost');
      setSelected({
        id: editingProvider.id,
        name: editingProvider.name,
        protocol: editingProvider.protocolType,
        defaultBaseUrl: editingProvider.baseUrl,
        isLocal,
      });
      setName(editingProvider.name);
      setProtocolType(editingProvider.protocolType || 'openai-chat');
      setBaseUrl(editingProvider.baseUrl);
      setApiKey('');
      setShareEnabled(editingProvider.shareEnabled);
      setModelsList(parseModelsJsonArray(editingProvider.modelsJson));
    } else if (initialPreset) {
      selectPresetForForm(initialPreset);
    } else {
      setSelected(null);
    }
  }, [open, initialPreset, editingProvider]);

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
    const t0 = performance.now();
    try {
      const { result: res } = await probeProviderDualPlane({
        providerId: editingProvider?.id,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        protocol: protocolType,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      setProbeResult({ ...res, latencyMs });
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
      if (editingProvider) {
        const updated = await apiRequest<{ id: string }>(`/api/v1/models/providers/${editingProvider.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: name.trim(),
            protocolType,
            baseUrl: baseUrl.trim(),
            apiKey: apiKey.trim(),
            modelsJson: JSON.stringify(modelsList),
            shareEnabled,
            enabled: editingProvider.enabled,
          }),
        });
        await onSaved(updated.id);
      } else {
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
      }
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
        className="mo-popover-panel flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex items-center gap-2">
            {selected && !isEditing && (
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
                {isEditing
                  ? t('models.editProviderTitle').replace('{name}', editingProvider?.name ?? '')
                  : selected
                    ? name || selected.name
                    : t('models.addProviderTitle')}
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
              <UiSegmentedControl
                value={tab}
                onChange={(next) => setTab(next as GalleryTab)}
                options={[
                  { id: 'all', label: `${t('models.filterAll')} (${presets.length})` },
                  { id: 'featured', label: t('models.filterFeatured') },
                  { id: 'cn', label: t('models.filterCn') },
                  { id: 'global', label: t('models.filterGlobal') },
                  { id: 'local', label: t('models.filterLocal') },
                ]}
              />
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
            {(selected.id === 'magpie' || baseUrl.includes(':3425')) && (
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
                <UiInput
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('models.protocolLabel')}
                </span>
                <UiSelect
                  variant="field"
                  ariaLabel={t('models.protocolLabel')}
                  value={protocolType}
                  onChange={setProtocolType}
                  options={[
                    { value: 'openai-chat', label: 'openai-chat (/chat/completions)' },
                    { value: 'openai-responses', label: 'openai-responses (/responses)' },
                    { value: 'anthropic', label: 'anthropic (/messages)' },
                    { value: 'google-genai', label: 'google-genai' },
                  ]}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Base URL</span>
              <div className="flex gap-2">
                <UiInput
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="flex-1 font-mono"
                />
                <UiButton
                  variant="secondary"
                  size="md"
                  onClick={() => void handleProbe()}
                  disabled={probing || !baseUrl.trim()}
                >
                  {probing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                  <span>{t('models.probeBtn')}</span>
                </UiButton>
              </div>
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  API Key{' '}
                  {editingProvider
                    ? `(${t('models.keepExistingKeyHint')})`
                    : selected.isLocal
                      ? `(${t('models.optionalLocal')})`
                      : ''}
                </span>
                {selected.docsUrl && (
                  <a
                    href={selected.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-blue-500 hover:underline"
                  >
                    <span>{locale.startsWith('zh') ? '获取 API Key / 控制台' : 'Get API Key / Console'}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <UiInput
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  editingProvider?.apiKeyMasked
                    ? `${editingProvider.apiKeyMasked} (${t('models.keepExistingKeyHint')})`
                    : selected.isLocal
                      ? 'sk-... (optional for local)'
                      : 'sk-...'
                }
                className="font-mono"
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
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {probeResult.reachable
                      ? `${t('models.probeReachable')} · ${probeResult.modelsCount} ${t('models.modelsUnit')}${probeResult.isMagpie ? ' (Magpie Router)' : ''}`
                      : `${t('models.probeUnreachable')} (${probeResult.detectedProtocol})`}
                  </span>
                  {typeof probeResult.latencyMs === 'number' && (
                    <span className="font-mono text-[11px] opacity-85">{probeResult.latencyMs} ms</span>
                  )}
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
                <UiButton variant="secondary" size="sm" onClick={onClose}>
                  {t('common.cancel')}
                </UiButton>
                <UiButton variant="primary" size="sm" disabled={saving} onClick={() => void handleSave()}>
                  {saving ? t('common.saving') : t('common.save')}
                </UiButton>
              </div>
            </div>

            {error && <div className="text-xs text-red-500">{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
