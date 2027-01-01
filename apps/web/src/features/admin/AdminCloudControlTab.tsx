import { useCallback, useEffect, useState } from 'react';
import { Activity, Flag, Gift, Package, RefreshCw, Trash2 } from 'lucide-react';
import {
  deleteClientRelease,
  deleteFeatureFlag,
  getTelemetrySummary,
  issueGiftCardAdmin,
  listClientReleases,
  listFeatureFlags,
  publishClientRelease,
  upsertFeatureFlag,
  type ClientReleaseView,
  type CloudFeatureFlagView,
  type TelemetrySummaryView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput } from '../../components/ui';

export function AdminCloudControlTab() {
  const [flags, setFlags] = useState<CloudFeatureFlagView[]>([]);
  const [releases, setReleases] = useState<ClientReleaseView[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetrySummaryView | null>(null);
  const [flagKey, setFlagKey] = useState('');
  const [flagRollout, setFlagRollout] = useState('100');
  const [relVersion, setRelVersion] = useState('0.3.5');
  const [relNotes, setRelNotes] = useState('Desktop cloud control update');
  const [giftUsd, setGiftUsd] = useState('10');
  const [issuedGiftCode, setIssuedGiftCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const [f, r, t] = await Promise.all([
        listFeatureFlags(),
        listClientReleases(),
        getTelemetrySummary(24),
      ]);
      setFlags(f);
      setReleases(r);
      setTelemetry(t);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load cloud control plane state');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveFlag = async () => {
    if (!flagKey.trim()) return;
    setBusy(true);
    try {
      await upsertFeatureFlag(flagKey.trim(), {
        enabled: true,
        rolloutPercent: Math.max(0, Math.min(100, Number(flagRollout) || 100)),
      });
      setFlagKey('');
      setNotice('已保存 Feature Flag');
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to save flag');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishRelease = async () => {
    if (!relVersion.trim()) return;
    setBusy(true);
    try {
      const res = await publishClientRelease({
        version: relVersion.trim(),
        channel: 'stable',
        targetOs: 'darwin',
        targetArch: 'aarch64',
        downloadUrl: `https://downloads.mate.vip/mateone/${relVersion.trim()}/MateOne_${relVersion.trim()}_aarch64.dmg`,
        signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk=',
        releaseNotes: relNotes.trim(),
        published: true,
      });
      setNotice(`已发布/更新客户端版本 ${res.version} (${res.id})`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to publish release');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueGiftCard = async () => {
    const micros = Math.max(1_000_000, Math.round((Number(giftUsd) || 10) * 1_000_000));
    setBusy(true);
    try {
      const res = await issueGiftCardAdmin({
        faceCode: 'celebration',
        amountUsdMicros: micros,
        senderName: 'MateOne Admin',
        message: 'Issued from Admin Cloud Control',
        expiresInDays: 30,
      });
      setIssuedGiftCode(res.code);
      setNotice(`已签发礼品卡 ${res.code} ($${(res.amountUsdMicros / 1_000_000).toFixed(2)})`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to issue gift card');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="admin-cloud-control-tab" className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
          统一管理 Feature Flags、Tauri v2 客户端发布、24h 遥测摘要与礼品卡签发
        </span>
        <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
          <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          <span>刷新</span>
        </UiButton>
      </div>

      {notice && (
        <div
          className="break-all rounded-xl border px-3 py-2 font-mono text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Telemetry summary */}
      {telemetry && (
        <section
          className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-4"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div>
            <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <Activity className="h-3.5 w-3.5" />
              <span>24h 事件总数</span>
            </div>
            <div className="mt-1 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {telemetry.totalEvents}
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>错误数</div>
            <div className="mt-1 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {telemetry.errorCount}
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>错误率</div>
            <div className="mt-1 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {(telemetry.errorRate * 100).toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>平均延迟</div>
            <div className="mt-1 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {telemetry.avgLatencyMs} ms
            </div>
          </div>
        </section>
      )}

      {/* Feature Flags */}
      <section
        className="space-y-3 rounded-2xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          <Flag className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>Feature Flags ({flags.length})</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto]">
          <UiInput value={flagKey} onChange={(e) => setFlagKey(e.target.value)} placeholder="flag_key" className="font-mono text-xs" />
          <UiInput value={flagRollout} onChange={(e) => setFlagRollout(e.target.value)} placeholder="灰度%" className="font-mono text-xs" />
          <UiButton variant="primary" size="sm" disabled={!flagKey.trim() || busy} onClick={() => void handleSaveFlag()}>
            保存 / 启用
          </UiButton>
        </div>
        <div className="space-y-1.5">
          {flags.map((f) => (
            <div
              key={f.flagKey}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
            >
              <span>
                {f.flagKey} · {f.enabled ? 'ON' : 'OFF'} · {f.rolloutPercent}%
                {f.targetTenantIds ? ` · tenants=${f.targetTenantIds}` : ''}
              </span>
              <button type="button" onClick={() => void deleteFeatureFlag(f.flagKey).then(loadAll)} className="cursor-pointer opacity-60 hover:opacity-100">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Client Releases */}
      <section
        className="space-y-3 rounded-2xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          <Package className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>Tauri v2 客户端发布 ({releases.length})</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[120px_1fr_auto]">
          <UiInput value={relVersion} onChange={(e) => setRelVersion(e.target.value)} placeholder="0.3.5" className="font-mono text-xs" />
          <UiInput value={relNotes} onChange={(e) => setRelNotes(e.target.value)} placeholder="更新说明" className="text-xs" />
          <UiButton variant="primary" size="sm" disabled={!relVersion.trim() || busy} onClick={() => void handlePublishRelease()}>
            发布 / 幂等更新
          </UiButton>
        </div>
        <div className="space-y-1.5">
          {releases.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
            >
              <span className="truncate">
                {r.version} · {r.channel} · {r.targetOs}/{r.targetArch} · {r.releaseNotes}
              </span>
              <button type="button" onClick={() => void deleteClientRelease(r.id).then(loadAll)} className="cursor-pointer opacity-60 hover:opacity-100">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Gift Card Issuer */}
      <section
        className="space-y-2 rounded-2xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          <Gift className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>管理员签发礼品卡</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[140px_auto_1fr]">
          <UiInput value={giftUsd} onChange={(e) => setGiftUsd(e.target.value)} placeholder="面额 USD" className="font-mono text-xs" />
          <UiButton variant="primary" size="sm" disabled={busy} onClick={() => void handleIssueGiftCard()}>
            签发礼品卡
          </UiButton>
          {issuedGiftCode && (
            <span className="inline-flex w-fit items-center rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold" style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}>
              {issuedGiftCode}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
