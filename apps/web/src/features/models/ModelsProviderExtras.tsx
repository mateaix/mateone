import {
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Pencil,
  Plus,
  Radar,
  RotateCcw,
  Trash2,
  Wallet,
  Zap,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { apiRequest } from '../../lib/api';
import type { AccountWalletView, CreditLedgerEntryView, SubscriptionView } from './types';
import { ToggleSwitch, type UnifiedProviderEntry } from './ModelsViewHelpers';

export function ModelsProviderWalletAndCallouts({
  selectedEntry,
  wallet,
  recharging,
  onRecharge,
  ledger,
  ledgerOpen,
  setLedgerOpen,
  probingKey,
  onProbeSelected,
  fastModeMap,
  onToggleFastMode,
}: {
  isZh?: boolean;
  t?: (key: string) => string;
  selectedEntry: UnifiedProviderEntry;
  wallet: AccountWalletView | null;
  recharging: boolean;
  onRecharge: (usdDollars: number) => void;
  ledger: CreditLedgerEntryView[];
  ledgerOpen: boolean;
  setLedgerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  probingKey: string | null;
  onProbeSelected: (entry: UnifiedProviderEntry) => void;
  fastModeMap: Record<string, boolean>;
  onToggleFastMode: (key: string, next: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {selectedEntry.key === 'mateone-personal' && wallet && (
        <div
          className="space-y-3 rounded-xl border px-4 py-3.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl border"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
              >
                <Wallet className="h-4 w-4 text-emerald-500" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                    ${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium uppercase text-emerald-500">
                    {wallet.planTier}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('models.walletSpentSummary', {
                    spent: (wallet.totalSpentUsdMicros / 1_000_000).toFixed(4),
                    recharged: (wallet.totalRechargedUsdMicros / 1_000_000).toFixed(2),
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={recharging}
                onClick={() => onRecharge(10)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <CreditCard className="h-3 w-3" />
                <span>+$10.00</span>
              </button>
              <button
                type="button"
                disabled={recharging}
                onClick={() => onRecharge(50)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3 w-3" />
                <span>+$50.00</span>
              </button>
              <button
                type="button"
                onClick={() => setLedgerOpen((v) => !v)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <span>{t('models.ledgerTitleCount', { count: ledger.length })}</span>
                {ledgerOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
            </div>
          </div>

          {ledgerOpen && (
            <div className="space-y-1 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              {ledger.length === 0 ? (
                <div className="py-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('models.ledgerEmpty')}
                </div>
              ) : (
                ledger.slice(0, 8).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {item.description || item.entryType}
                      {item.modelId ? ` (${item.modelId})` : ''}
                    </span>
                    <span
                      className={`shrink-0 font-mono tabular-nums ${
                        item.amountUsdMicros >= 0 ? 'text-emerald-500' : 'text-amber-500'
                      }`}
                    >
                      {item.amountUsdMicros >= 0 ? '+' : '-'}$
                      {(Math.abs(item.amountUsdMicros) / 1_000_000).toFixed(4)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {(selectedEntry.key === 'magpie' || selectedEntry.brand === 'magpie') && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div>
            <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              Magpie Router ({selectedEntry.baseUrl})
            </div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.magpieSetupDesc')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onProbeSelected(selectedEntry)}
            disabled={probingKey === selectedEntry.key}
            className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
          >
            <Radar className="h-3 w-3" />
            <span>{t('models.syncMagpieBtn')}</span>
          </button>
        </div>
      )}

      {selectedEntry.supportsFastMode && (
        <div
          className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('models.allowFastTitle')}
            </div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.allowFastDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={Boolean(fastModeMap[selectedEntry.key])}
            ariaLabel={t('models.allowFastTitle')}
            onChange={(next) => onToggleFastMode(selectedEntry.key, next)}
          />
        </div>
      )}
    </>
  );
}

export function ModelsSubscriptionAndShareSection({
  t,
  selectedEntry,
  subsExpanded,
  setSubsExpanded,
  matchingSubs,
  testingFailover,
  failoverWinnerId,
  onTestFailover,
  onOpenAddSubscription,
  onEditSubscription,
  onReload,
  onOpenShareModal,
  onToggleShare,
}: {
  t: (key: string) => string;
  selectedEntry: UnifiedProviderEntry;
  subsExpanded: boolean;
  setSubsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  matchingSubs: SubscriptionView[];
  testingFailover: boolean;
  failoverWinnerId: string | null;
  onTestFailover: () => void;
  onOpenAddSubscription: () => void;
  onEditSubscription: (sub: SubscriptionView) => void;
  onReload: () => Promise<void>;
  onOpenShareModal: () => void;
  onToggleShare: (entry: UnifiedProviderEntry, next: boolean) => void;
}) {
  return (
    <>
      <div className="border-t px-5 py-3.5" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSubsExpanded((v) => !v)}
            className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {subsExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>
              {t('models.subscriptions')} {matchingSubs.length}
            </span>
          </button>

          <div className="flex items-center gap-2">
            {matchingSubs.length > 0 && (
              <button
                type="button"
                disabled={testingFailover}
                onClick={onTestFailover}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Zap className="h-3 w-3 text-amber-500" />
                <span>{t('models.testFailover')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAddSubscription}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <Plus className="h-3 w-3" />
              <span>{t('models.addAccountBtn')}</span>
            </button>
          </div>
        </div>

        {subsExpanded && (
          <div className="mt-2.5 space-y-1.5">
            {matchingSubs.length === 0 ? (
              <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('models.noSubscriptionsHint')}
              </div>
            ) : (
              matchingSubs.map((s) => {
                const pct = Math.max(0, Math.min(100, s.quotaRemainingPct ?? 100));
                const barColor = pct >= 50 ? '#16a34a' : pct >= 20 ? '#f59e0b' : '#ef4444';
                const isWinner = failoverWinnerId === s.id;
                const inCooldown = s.cooldownUntil > Date.now();
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: isWinner ? '#16a34a' : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                        {s.label}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {s.planTier}
                      </span>
                      <span className="text-[10px] font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                        P{s.priority}
                      </span>
                      {inCooldown && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600">
                          <span>{t('models.inCooldown')}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/v1/models/subscriptions/${s.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({
                                  providerType: s.providerType,
                                  label: s.label,
                                  planTier: s.planTier,
                                  quotaRemainingPct: s.quotaRemainingPct,
                                  cooldownUntil: 0,
                                  priority: s.priority,
                                  enabled: s.enabled,
                                }),
                              });
                              await onReload();
                            }}
                            className="inline-flex cursor-pointer items-center gap-0.5 underline hover:opacity-80"
                            title={t('models.resetCooldown')}
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            <span>{t('models.resetCooldown')}</span>
                          </button>
                        </span>
                      )}
                      {isWinner && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                          <Check className="h-3 w-3" />
                          {t('models.failoverWinnerBadge')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <div
                          className="h-1.5 w-20 overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--mo-border-default)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: barColor }}
                          />
                        </div>
                        <span className="w-16 text-right text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('models.remainingQuota').replace('{pct}', String(pct))}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditSubscription(s)}
                        className="mo-hover cursor-pointer rounded p-1"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        aria-label={`Edit ${s.label}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/models/subscriptions/${s.id}`, { method: 'DELETE' });
                          await onReload();
                        }}
                        className="cursor-pointer rounded p-1 text-red-500 hover:bg-red-500/10"
                        aria-label={`Remove ${s.label}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <div
        className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('models.allowRemoteCall')}
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.allowRemoteCallDesc')}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenShareModal}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <span>{t('models.remoteAndShare')}</span>
            <ChevronRight className="h-3 w-3" />
          </button>
          <ToggleSwitch
            checked={selectedEntry.shareEnabled}
            ariaLabel={t('models.allowRemoteCall')}
            onChange={(next) => onToggleShare(selectedEntry, next)}
          />
        </div>
      </div>
    </>
  );
}
