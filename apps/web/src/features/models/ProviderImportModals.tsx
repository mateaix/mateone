import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { discoverLocalModelsDualPlane } from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiButton, UiInput, UiModal, UiTextarea } from '../../components/ui';
import { ProviderLogo } from './ProviderLogo';
import type { CustomProviderView, LocalDiscoveryReport } from './types';

export function ShareLinkModal({
  open,
  onClose,
  sharedProviders,
  onSelectShared,
}: {
  open: boolean;
  onClose: () => void;
  sharedProviders: CustomProviderView[];
  onSelectShared: (id: string) => void;
}) {
  const { t } = useI18n();
  const [linkInput, setLinkInput] = useState('');

  return (
    <UiModal open={open} onClose={onClose} size="md" title={t('models.shareLinkTitle')}>
      <div className="space-y-4 text-xs">
        <UiInput
          value={linkInput}
          onChange={(e) => setLinkInput(e.target.value)}
          placeholder="mateone://share/... or http://..."
          className="font-mono"
        />

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.receivedShares')} ({sharedProviders.length})
          </div>
          {sharedProviders.length === 0 ? (
            <div
              className="rounded-xl border px-3 py-4 text-center text-xs"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              {t('models.noSharedProviders')}
            </div>
          ) : (
            sharedProviders.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  onSelectShared(sp.id);
                  onClose();
                }}
                className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-xs"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <span className="font-medium">{sp.name}</span>
                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>{sp.protocolType}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </UiModal>
  );
}

export function FileImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (createdId?: string) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [rawJson, setRawJson] = useState(
    '{\n  "name": "Magpie Local Router",\n  "protocolType": "openai-chat",\n  "baseUrl": "http://127.0.0.1:3425/v1",\n  "models": []\n}',
  );
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImport = async () => {
    setImporting(true);
    setError(null);
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown> | Array<Record<string, unknown>>;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      let lastId: string | undefined;
      for (const item of list) {
        const name = String(item.name || item.id || 'Imported Provider');
        const baseUrl = String(item.baseUrl || item.base_url || 'http://127.0.0.1:3425/v1');
        const protocolType = String(item.protocolType || item.protocol || 'openai-chat');
        const models = Array.isArray(item.models) ? item.models : [];
        const created = await apiRequest<{ id: string }>('/api/v1/models/providers', {
          method: 'POST',
          body: JSON.stringify({
            name,
            protocolType,
            baseUrl,
            apiKey: String(item.apiKey || ''),
            modelsJson: JSON.stringify(models),
            shareEnabled: Boolean(item.shareEnabled),
            enabled: true,
          }),
        });
        lastId = created.id;
      }
      await onImported(lastId);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid provider JSON');
    } finally {
      setImporting(false);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="md"
      title={t('models.importFromFile')}
      footer={
        <>
          <UiButton variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </UiButton>
          <UiButton variant="primary" size="sm" disabled={importing} onClick={() => void handleImport()}>
            {importing ? t('common.saving') : t('models.confirmImport')}
          </UiButton>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void file.text().then(setRawJson);
          }}
          className="block w-full text-xs"
        />

        <UiTextarea
          rows={8}
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          className="font-mono text-[11px]"
        />

        {error && <div className="text-xs text-red-500">{error}</div>}
      </div>
    </UiModal>
  );
}

export function LocalAppImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (createdId?: string) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<LocalDiscoveryReport | null>(null);
  const [importingRuntime, setImportingRuntime] = useState<string | null>(null);

  const scan = async () => {
    setLoading(true);
    try {
      const { report: res } = await discoverLocalModelsDualPlane();
      setReport(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void scan();
    }
  }, [open]);

  const importRuntime = async (runtime: string, baseUrl: string) => {
    setImportingRuntime(runtime);
    try {
      const models = (report?.models ?? [])
        .filter((m) => m.runtime === runtime)
        .map((m) => m.id);
      const created = await apiRequest<{ id: string }>('/api/v1/models/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: runtime === 'magpie' ? 'Magpie Local' : `${runtime.toUpperCase()} Local`,
          protocolType: 'openai-chat',
          baseUrl: baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`,
          apiKey: '',
          modelsJson: JSON.stringify(models),
          shareEnabled: false,
          enabled: true,
        }),
      });
      await onImported(created.id);
      onClose();
    } finally {
      setImportingRuntime(null);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="md"
      title={t('models.importFromLocalApp')}
      subtitle={t('models.localScanDesc')}
    >
      {loading && !report ? (
        <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {t('common.loading')}
        </div>
      ) : (
        <div className="space-y-2">
          {(report?.endpoints ?? []).map((ep) => (
            <div
              key={`${ep.runtime}-${ep.baseUrl}`}
              className="flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <div className="flex items-center gap-2.5">
                <ProviderLogo brand={ep.runtime} label={ep.runtime} size={18} />
                <div>
                  <div className="font-semibold uppercase">{ep.runtime}</div>
                  <div className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {ep.baseUrl} · {ep.reachable ? `${ep.modelCount} ${t('models.modelsUnit')}` : t('models.offline')}
                  </div>
                </div>
              </div>
              <UiButton
                variant="secondary"
                size="xs"
                disabled={importingRuntime === ep.runtime}
                onClick={() => void importRuntime(ep.runtime, ep.baseUrl)}
              >
                <Check className="h-3 w-3" />
                <span>{t('models.importBtn')}</span>
              </UiButton>
            </div>
          ))}
        </div>
      )}
    </UiModal>
  );
}
