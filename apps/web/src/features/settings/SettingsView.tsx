import { useCallback, useEffect, useState } from 'react';
import { Globe, RefreshCw, Save, Sliders } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface RegionEndpoint {
  id: string;
  name: string;
  apiBaseUrl: string;
  relayWsUrl: string;
  defaultRegion: boolean;
}

interface AuxiliaryModels {
  titleModel: string;
  compactionModel: string;
  memoryModel: string;
  utilityModel: string;
  region: string;
  contextCompactThresholdPct: number;
}

interface WorkspacePreferencesView {
  accountId: string;
  region: string;
  activeEndpoint: RegionEndpoint;
  auxiliaryModels: AuxiliaryModels;
}

export function SettingsView() {
  const { t } = useI18n();
  const [regions, setRegions] = useState<RegionEndpoint[]>([]);
  const [region, setRegion] = useState('global');
  const [titleModel, setTitleModel] = useState('');
  const [compactionModel, setCompactionModel] = useState('');
  const [memoryModel, setMemoryModel] = useState('');
  const [utilityModel, setUtilityModel] = useState('');
  const [thresholdPct, setThresholdPct] = useState(80);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [regList, prefs] = await Promise.all([
        apiRequest<RegionEndpoint[]>('/api/v1/preferences/regions'),
        apiRequest<WorkspacePreferencesView>('/api/v1/preferences'),
      ]);
      setRegions(regList);
      setRegion(prefs.region);
      setTitleModel(prefs.auxiliaryModels.titleModel);
      setCompactionModel(prefs.auxiliaryModels.compactionModel);
      setMemoryModel(prefs.auxiliaryModels.memoryModel);
      setUtilityModel(prefs.auxiliaryModels.utilityModel);
      setThresholdPct(prefs.auxiliaryModels.contextCompactThresholdPct);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    setSavedNotice(null);
    const updated = await apiRequest<WorkspacePreferencesView>('/api/v1/preferences', {
      method: 'PUT',
      body: JSON.stringify({
        region,
        titleModel,
        compactionModel,
        memoryModel,
        utilityModel,
        contextCompactThresholdPct: thresholdPct,
      }),
    });
    setRegion(updated.region);
    setSavedNotice(`Saved settings for region ${updated.activeEndpoint.name}`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">{t('view.settings.title')}</h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Region endpoint routing, auxiliary/utility models, and context window compaction threshold
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('common.refresh')}
        </button>
      </div>

      {savedNotice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-400">
          {savedNotice}
        </div>
      )}

      <section
        className="rounded-xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Globe className="h-4 w-4" />
          Region &amp; Relay Endpoint Directory
        </h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {regions.map((r) => {
            const selected = r.id === region;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRegion(r.id)}
                className="cursor-pointer rounded-lg border p-3 text-left text-xs"
                style={{
                  backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                }}
              >
                <div className="font-semibold">{r.name}</div>
                <div className="mt-1 truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {r.apiBaseUrl}
                </div>
                <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {r.relayWsUrl}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section
        className="rounded-xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Sliders className="h-4 w-4" />
          Auxiliary Models &amp; Compaction Threshold
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-muted)' }}>Title Generation Model</span>
            <input
              value={titleModel}
              onChange={(e) => setTitleModel(e.target.value)}
              className="w-full rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-muted)' }}>Context Compaction Model</span>
            <input
              value={compactionModel}
              onChange={(e) => setCompactionModel(e.target.value)}
              className="w-full rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-muted)' }}>Memory Consolidation Model</span>
            <input
              value={memoryModel}
              onChange={(e) => setMemoryModel(e.target.value)}
              className="w-full rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-muted)' }}>Utility / Summary Model</span>
            <input
              value={utilityModel}
              onChange={(e) => setUtilityModel(e.target.value)}
              className="w-full rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span style={{ color: 'var(--mo-fg-muted)' }}>
              Auto-Compact Context Window Threshold ({thresholdPct}%)
            </span>
            <input
              type="range"
              min={40}
              max={95}
              value={thresholdPct}
              onChange={(e) => setThresholdPct(Number(e.target.value))}
              className="w-full"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
        >
          <Save className="h-3.5 w-3.5" />
          Save Preferences
        </button>
      </section>
    </div>
  );
}
