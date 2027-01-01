import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Gift, RefreshCw, Sparkles, Zap } from 'lucide-react';
import {
  cancelBillingOrder,
  createRefundRequest,
  createSubscriptionOrder,
  createTaxInvoice,
  createTopupOrder,
  getBillingCatalog,
  getCloudToolUsage,
  isCloudBackendConnected,
  listBillingOrders,
  meterCloudTool,
  previewGiftCard,
  redeemGiftCard,
  type BillingCatalogView,
  type BillingOrderView,
  type CloudToolUsageSummaryView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput } from '../../components/ui';

interface CloudCommercePanelProps {
  isZh: boolean;
  onWalletChanged?: () => void;
}

export function CloudCommercePanel({ isZh, onWalletChanged }: CloudCommercePanelProps) {
  const [catalog, setCatalog] = useState<BillingCatalogView | null>(null);
  const [orders, setOrders] = useState<BillingOrderView[]>([]);
  const [toolUsage, setToolUsage] = useState<CloudToolUsageSummaryView | null>(null);
  const [giftCode, setGiftCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connected = isCloudBackendConnected();

  const loadAll = useCallback(async () => {
    if (!connected) return;
    setBusy(true);
    try {
      const [c, o, u] = await Promise.all([
        getBillingCatalog(),
        listBillingOrders(10),
        getCloudToolUsage(),
      ]);
      setCatalog(c);
      setOrders(o);
      setToolUsage(u);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load cloud commerce');
    } finally {
      setBusy(false);
    }
  }, [connected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!connected) {
    return null;
  }

  const formatUsd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

  const handleTopup = async (offerCode: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const ord = await createTopupOrder(offerCode);
      setNotice(isZh ? `已创建幂等充值订单 ${ord.id} (${ord.status})` : `Created order ${ord.id} (${ord.status})`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Order failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSub = async (planCode: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const ord = await createSubscriptionOrder(planCode);
      setNotice(isZh ? `已创建订阅订单 ${ord.id} (${ord.offerCode})` : `Created subscription order ${ord.id}`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Subscription order failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewGift = async () => {
    if (!giftCode.trim()) return;
    try {
      const prev = await previewGiftCard(giftCode.trim());
      setNotice(
        isZh
          ? `礼品卡面额 ${formatUsd(prev.amountUsdMicros)} · 状态：${prev.status}`
          : `Gift card ${prev.codeMasked}: ${formatUsd(prev.amountUsdMicros)} (${prev.status})`,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Invalid gift card');
    }
  };

  const handleRedeemGift = async () => {
    if (!giftCode.trim()) return;
    setBusy(true);
    try {
      const res = await redeemGiftCard(giftCode.trim());
      setGiftCode('');
      setNotice(isZh ? `兑换成功 +${formatUsd(res.creditedUsdMicros)}` : `Redeemed +${formatUsd(res.creditedUsdMicros)}`);
      window.dispatchEvent(new Event('mateone:wallet-updated'));
      onWalletChanged?.();
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Redeem failed');
    } finally {
      setBusy(false);
    }
  };

  const handleMeter = async (toolName: string) => {
    setBusy(true);
    try {
      const res = await meterCloudTool(toolName, 1);
      setNotice(
        isZh
          ? `${toolName} 计费 1 次：${res.usageLog.freeTierUsed ? '免费额度' : formatUsd(res.usageLog.billableCostUsdMicros)} · 今日免费剩余 ${res.remainingFreeUnitsToday}`
          : `${toolName} metered x1: ${res.usageLog.freeTierUsed ? 'free tier' : formatUsd(res.usageLog.billableCostUsdMicros)} (free left: ${res.remainingFreeUnitsToday})`,
      );
      window.dispatchEvent(new Event('mateone:wallet-updated'));
      onWalletChanged?.();
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Metering failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="cloud-commerce-panel"
      className="mt-4 space-y-4 rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {isZh ? '云端商业化订单、礼品卡与工具计量' : 'Cloud Orders, Gift Cards & Tool Metering'}
          </span>
        </div>
        <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
          <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          <span>{isZh ? '刷新' : 'Refresh'}</span>
        </UiButton>
      </div>

      {notice && (
        <div
          className="rounded-lg border px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Top-up offers & Subscription plans */}
      {catalog && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '充值套餐（幂等下单）' : 'Top-Up Offers (Idempotent)'}
            </div>
            <div className="flex flex-wrap gap-2">
              {catalog.topupOffers.map((o) => (
                <UiButton
                  key={o.offerCode}
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleTopup(o.offerCode)}
                >
                  <span>{o.label}</span>
                  <span className="opacity-70">{formatUsd(o.amountUsdMicros)}</span>
                </UiButton>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '订阅计划' : 'Subscription Plans'}
            </div>
            <div className="flex flex-wrap gap-2">
              {catalog.subscriptionPlans.map((p) => (
                <UiButton
                  key={p.planCode}
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleSub(p.planCode)}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{p.label}</span>
                  <span className="opacity-70">{formatUsd(p.priceUsdMicros)}</span>
                </UiButton>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Gift card redemption */}
      <div className="grid gap-2 pt-1 sm:grid-cols-[auto_1fr_auto_auto] sm:items-center">
        <Gift className="hidden h-3.5 w-3.5 sm:block" style={{ color: 'var(--mo-fg-muted)' }} />
        <UiInput
          value={giftCode}
          onChange={(e) => setGiftCode(e.target.value)}
          placeholder={isZh ? '输入礼品卡兑换码 (MO-XXXX-XXXX-XXXX)' : 'Gift card code (MO-XXXX-XXXX-XXXX)'}
          className="font-mono text-xs"
        />
        <UiButton variant="secondary" size="sm" disabled={!giftCode.trim() || busy} onClick={() => void handlePreviewGift()}>
          {isZh ? '预览' : 'Preview'}
        </UiButton>
        <UiButton variant="primary" size="sm" disabled={!giftCode.trim() || busy} onClick={() => void handleRedeemGift()}>
          {isZh ? '兑换' : 'Redeem'}
        </UiButton>
      </div>

      {/* Recent orders */}
      {orders.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh ? `最近订单 (${orders.length})` : `Recent Orders (${orders.length})`}
          </div>
          <div className="space-y-1.5">
            {orders.slice(0, 5).map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px]"
                style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center gap-2 font-mono">
                  <span style={{ color: 'var(--mo-fg-primary)' }}>{ord.offerCode}</span>
                  <span style={{ color: 'var(--mo-fg-muted)' }}>{formatUsd(ord.amountUsdMicros)}</span>
                  <span className="rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                    {ord.status}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {ord.status === 'pending' && (
                    <UiButton
                      variant="secondary"
                      size="sm"
                      onClick={() => void cancelBillingOrder(ord.id).then(loadAll)}
                    >
                      {isZh ? '取消' : 'Cancel'}
                    </UiButton>
                  )}
                  {ord.status === 'paid' && (
                    <>
                      <UiButton
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void createTaxInvoice({ orderId: ord.id, invoiceType: 'company', title: 'MateOne User' })
                            .then((r) => setNotice(isZh ? `发票申请 ${r.id} (${r.status})` : `Invoice ${r.id} (${r.status})`))
                            .catch((e) => setNotice(e instanceof Error ? e.message : 'Invoice error'))
                        }
                      >
                        {isZh ? '开票' : 'Invoice'}
                      </UiButton>
                      <UiButton
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void createRefundRequest(ord.id, 'User requested via Models view')
                            .then((r) => setNotice(isZh ? `退款申请 ${r.id} (${r.status})` : `Refund ${r.id} (${r.status})`))
                            .catch((e) => setNotice(e instanceof Error ? e.message : 'Refund error'))
                        }
                      >
                        {isZh ? '退款' : 'Refund'}
                      </UiButton>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cloud Tool Daily Quota & Metering */}
      {toolUsage && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            <Zap className="h-3.5 w-3.5" />
            <span>{isZh ? '云端工具每日免费额度与计费' : 'Cloud Tool Daily Free Quotas & Metering'}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {toolUsage.tools.map((item) => (
              <div
                key={item.toolName}
                className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px]"
                style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {item.toolName}
                  </div>
                  <div style={{ color: 'var(--mo-fg-muted)' }}>
                    {item.usedUnitsToday}/{item.freeDailyUnits} {isZh ? '今日免费' : 'free/day'} · {formatUsd(item.unitCostUsdMicros)}
                  </div>
                </div>
                <UiButton
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleMeter(item.toolName)}
                >
                  {isZh ? '计量+1' : '+1'}
                </UiButton>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
