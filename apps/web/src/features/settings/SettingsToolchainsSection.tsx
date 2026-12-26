import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiButton } from '../../components/ui';
import {
  fetchToolchainsStatus,
  installToolchain,
  type ToolchainsReportDto,
} from '../projects/projectsApi';

export function SettingsToolchainsSection() {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [report, setReport] = useState<ToolchainsReportDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const next = await fetchToolchainsStatus();
      setReport(next);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInstall = async (id: string, name: string) => {
    if (installingId) return;
    setInstallingId(id);
    setNotice(null);
    try {
      const res = await installToolchain(id);
      if (res.ok) {
        setNotice({ kind: 'ok', text: t('toolchains.installOk', { name }) });
      } else {
        setNotice({ kind: 'err', text: res.error || t('toolchains.installFailed', { name }) });
      }
      await load();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setInstallingId(null);
    }
  };

  return (
    <section
      data-testid="settings-toolchains-section"
      className="space-y-3 rounded-2xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Wrench className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('toolchains.title')}</span>
          </div>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('toolchains.subtitle')}
          </p>
        </div>
        <UiButton variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('toolchains.refresh')}</span>
        </UiButton>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="divide-y rounded-xl border" style={{ borderColor: 'var(--mo-border-default)' }}>
        {(report?.items ?? []).map((item) => (
          <div
            key={item.id}
            data-testid={`toolchain-row-${item.id}`}
            className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {item.displayName}
                </span>
                {item.installed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    <span>{item.version || t('toolchains.ready')}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                    {t('toolchains.missing')}
                  </span>
                )}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }} title={item.path || undefined}>
                {isZh ? item.purposeZh : item.purposeEn}
              </div>
            </div>

            {!item.installed && (
              <div className="flex shrink-0 items-center gap-1.5">
                {item.canAutoInstall ? (
                  <UiButton
                    variant="primary"
                    size="sm"
                    disabled={installingId !== null}
                    onClick={() => void handleInstall(item.id, item.displayName)}
                  >
                    {installingId === item.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    <span>{t('toolchains.install')}</span>
                  </UiButton>
                ) : (
                  <a
                    href={item.manualUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mo-hover inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('toolchains.download')}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
