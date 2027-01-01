package vip.mate.mateone.application.billing;

import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.application.notification.NotificationApplicationService;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.billing.BillingCommerceRepository;
import vip.mate.mateone.domain.billing.BillingGiftCard;
import vip.mate.mateone.domain.billing.BillingOrder;
import vip.mate.mateone.domain.billing.BillingRefundRequest;
import vip.mate.mateone.domain.billing.BillingSubscription;
import vip.mate.mateone.domain.billing.BillingTaxInvoice;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.CreditLedgerEntry;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

public class BillingCommerceApplicationService {

    private static final Pattern IDEMPOTENCY_RE = Pattern.compile("^[A-Za-z0-9._:-]{8,128}$");
    private static final long THIRTY_DAYS_MS = 30L * 24 * 60 * 60 * 1000L;
    private static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public record BillingCommercePolicy(
            String webhookSecret,
            String checkoutBaseUrl,
            long orderTtlSeconds
    ) {
        public static BillingCommercePolicy defaults() {
            return new BillingCommercePolicy(
                    "mateone-dev-billing-webhook-secret-change-prod",
                    "https://pay.mate.vip/checkout",
                    1800L
            );
        }

        public BillingCommercePolicy {
            webhookSecret = isBlank(webhookSecret) ? "mateone-dev-billing-webhook-secret-change-prod" : webhookSecret.trim();
            checkoutBaseUrl = isBlank(checkoutBaseUrl) ? "https://pay.mate.vip/checkout" : checkoutBaseUrl.trim().replaceAll("/+$", "");
            orderTtlSeconds = Math.max(60L, orderTtlSeconds);
        }
    }

    public record TopupOffer(String offerCode, String label, long amountUsdMicros, String currency) {
    }

    public record SubscriptionPlan(
            String planCode,
            String planTier,
            String label,
            long priceUsdMicros,
            long monthlyGrantUsdMicros,
            String billingCycle
    ) {
    }

    public record GiftCardFace(String faceCode, String label) {
    }

    public record BillingCatalogView(
            List<TopupOffer> topupOffers,
            List<SubscriptionPlan> subscriptionPlans,
            List<GiftCardFace> giftCardFaces
    ) {
    }

    public record ModelUsageItem(
            String modelId,
            long inputTokens,
            long outputTokens,
            long costUsdMicros,
            long requestCount
    ) {
    }

    public record UsageSummaryView(
            String planTier,
            long balanceUsdMicros,
            long totalSpentUsdMicros,
            long totalRechargedUsdMicros,
            BillingSubscription activeSubscription,
            List<ModelUsageItem> modelBreakdown
    ) {
    }

    public record CreateTopupOrderCommand(
            String offerCode,
            Long amountUsdMicros,
            String paymentProvider,
            String purchaseOptionId
    ) {
    }

    public record CreateSubscriptionCommand(
            String planCode,
            String paymentProvider,
            String purchaseOptionId
    ) {
    }

    public record PaymentWebhookResult(
            BillingOrder order,
            boolean alreadySettled,
            long balanceAfterMicros,
            BillingSubscription activatedSubscription
    ) {
    }

    public record CreateTaxInvoiceCommand(
            String orderId,
            String invoiceType,
            String title,
            String taxId,
            String companyAddress,
            String contactName,
            String contactPhone,
            String contactEmail
    ) {
    }

    public record IssueGiftCardCommand(
            String faceCode,
            long amountUsdMicros,
            String senderName,
            String message,
            Long expiresInDays
    ) {
    }

    public record IssuedGiftCardView(
            String id,
            String code,
            String codePreview,
            String faceCode,
            long amountUsdMicros,
            String status,
            Long expiresAt
    ) {
    }

    public record GiftCardPreviewView(
            String faceCode,
            long amountUsdMicros,
            String status,
            String senderName,
            String message,
            Long expiresAt
    ) {
    }

    public record GiftCardRedeemResult(
            String cardId,
            long creditedUsdMicros,
            long balanceAfterMicros,
            String status
    ) {
    }

    private static final List<TopupOffer> TOPUP_OFFERS = List.of(
            new TopupOffer("topup_10", "$10 Credits", 10_000_000L, "USD"),
            new TopupOffer("topup_50", "$50 Credits", 50_000_000L, "USD"),
            new TopupOffer("topup_200", "$200 Credits", 200_000_000L, "USD")
    );

    private static final List<SubscriptionPlan> SUBSCRIPTION_PLANS = List.of(
            new SubscriptionPlan("plan_pro_monthly", "pro", "Pro Monthly", 20_000_000L, 25_000_000L, "monthly"),
            new SubscriptionPlan("plan_team_monthly", "team", "Team Monthly", 60_000_000L, 75_000_000L, "monthly"),
            new SubscriptionPlan("plan_enterprise_monthly", "enterprise", "Enterprise Monthly", 200_000_000L, 250_000_000L, "monthly")
    );

    private static final List<GiftCardFace> GIFT_CARD_FACES = List.of(
            new GiftCardFace("classic", "Classic Slate"),
            new GiftCardFace("celebration", "Celebration"),
            new GiftCardFace("enterprise", "Enterprise Credit")
    );

    private final BillingCommerceRepository commerceRepo;
    private final BillingRepository billingRepo;
    private final DailyModelUsageRepository usageRepo;
    private final SaasBillingApplicationService saasBilling;
    private final NotificationApplicationService notificationService;
    private final AuditApplicationService auditService;
    private final BillingCommercePolicy policy;

    public BillingCommerceApplicationService(
            BillingCommerceRepository commerceRepo,
            BillingRepository billingRepo,
            DailyModelUsageRepository usageRepo,
            SaasBillingApplicationService saasBilling,
            NotificationApplicationService notificationService,
            AuditApplicationService auditService,
            BillingCommercePolicy policy
    ) {
        this.commerceRepo = commerceRepo;
        this.billingRepo = billingRepo;
        this.usageRepo = usageRepo;
        this.saasBilling = saasBilling;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.policy = policy != null ? policy : BillingCommercePolicy.defaults();
    }

    public BillingCatalogView getCatalog() {
        return new BillingCatalogView(TOPUP_OFFERS, SUBSCRIPTION_PLANS, GIFT_CARD_FACES);
    }

    public UsageSummaryView getUsageSummary(String accountId) {
        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);
        BillingSubscription activeSub = commerceRepo.findLatestSubscriptionByAccountId(accountId)
                .filter(s -> "active".equals(s.status()) || "cancelling".equals(s.status()))
                .orElse(null);
        Map<String, long[]> agg = new LinkedHashMap<>();
        if (usageRepo != null) {
            for (DailyModelUsage u : usageRepo.findByAccountId(accountId)) {
                long[] acc = agg.computeIfAbsent(u.modelId(), k -> new long[4]);
                acc[0] += u.inputTokens();
                acc[1] += u.outputTokens();
                acc[2] += u.costUsdMicros();
                acc[3] += u.requestCount();
            }
        }
        List<ModelUsageItem> breakdown = agg.entrySet().stream()
                .map(e -> new ModelUsageItem(e.getKey(), e.getValue()[0], e.getValue()[1], e.getValue()[2], e.getValue()[3]))
                .toList();
        return new UsageSummaryView(
                wallet.planTier(),
                wallet.balanceUsdMicros(),
                wallet.totalSpentUsdMicros(),
                wallet.totalRechargedUsdMicros(),
                activeSub,
                breakdown
        );
    }

    public BillingOrder createTopupOrder(String accountId, String idempotencyKey, CreateTopupOrderCommand cmd) {
        String idem = requireIdempotencyKey(idempotencyKey);
        Optional<BillingOrder> existing = commerceRepo.findOrderByIdempotencyKey(accountId, idem);
        if (existing.isPresent()) {
            return existing.get();
        }
        if (cmd == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.invalid_order", "order payload is required");
        }
        String offerCode = isBlank(cmd.offerCode()) ? "topup_custom" : cmd.offerCode().trim();
        long amount = resolveTopupAmount(offerCode, cmd.amountUsdMicros());
        if (amount <= 0L) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.invalid_amount", "amountUsdMicros must be positive");
        }
        String provider = isBlank(cmd.paymentProvider()) ? "stripe" : cmd.paymentProvider().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();
        String id = "ord_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String checkoutUrl = policy.checkoutBaseUrl() + "/" + provider + "/" + id;
        return commerceRepo.saveOrder(new BillingOrder(
                id, accountId, "topup", offerCode, trimToNull(cmd.purchaseOptionId()), idem,
                amount, "USD", "pending", provider, null, checkoutUrl, null,
                null, now + policy.orderTtlSeconds() * 1000L, now, now
        ));
    }

    public BillingOrder createSubscriptionOrder(String accountId, String idempotencyKey, CreateSubscriptionCommand cmd) {
        String idem = requireIdempotencyKey(idempotencyKey);
        Optional<BillingOrder> existing = commerceRepo.findOrderByIdempotencyKey(accountId, idem);
        if (existing.isPresent()) {
            return existing.get();
        }
        if (cmd == null || isBlank(cmd.planCode())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.plan_required", "planCode is required");
        }
        SubscriptionPlan plan = findPlan(cmd.planCode())
                .orElseThrow(() -> new DomainException(ErrorCode.BAD_REQUEST, "error.billing.plan_invalid", "Unknown subscription plan"));
        String provider = isBlank(cmd.paymentProvider()) ? "stripe" : cmd.paymentProvider().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();
        String id = "ord_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String checkoutUrl = policy.checkoutBaseUrl() + "/" + provider + "/" + id;
        return commerceRepo.saveOrder(new BillingOrder(
                id, accountId, "subscription", plan.planCode(), trimToNull(cmd.purchaseOptionId()), idem,
                plan.priceUsdMicros(), "USD", "pending", provider, null, checkoutUrl,
                "{\"planCode\":\"" + plan.planCode() + "\"}",
                null, now + policy.orderTtlSeconds() * 1000L, now, now
        ));
    }

    public List<BillingOrder> listOrders(String accountId, int limit) {
        return commerceRepo.findOrdersByAccountId(accountId, limit <= 0 ? 50 : limit);
    }

    public BillingOrder getOrder(String accountId, boolean isAdmin, String orderId) {
        BillingOrder order = commerceRepo.findOrderById(orderId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Order not found"));
        if (!isAdmin && !accountId.equals(order.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        return order;
    }

    public BillingOrder cancelOrder(String accountId, String orderId) {
        BillingOrder order = getOrder(accountId, false, orderId);
        if (!"pending".equals(order.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.order_state", "Only pending orders can be cancelled");
        }
        long now = Instant.now().toEpochMilli();
        return commerceRepo.saveOrder(new BillingOrder(
                order.id(), order.accountId(), order.orderType(), order.offerCode(), order.purchaseOptionId(),
                order.idempotencyKey(), order.amountUsdMicros(), order.currency(), "cancelled",
                order.paymentProvider(), order.externalOrderId(), order.checkoutUrl(), order.metadataJson(),
                order.paidAt(), order.expiresAt(), order.createdAt(), now
        ));
    }

    public BillingOrder retryOrder(String accountId, String orderId, String newIdempotencyKey) {
        BillingOrder prev = getOrder(accountId, false, orderId);
        if (!"cancelled".equals(prev.status()) && !"failed".equals(prev.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.order_state", "Only cancelled or failed orders can be retried");
        }
        if ("subscription".equals(prev.orderType())) {
            return createSubscriptionOrder(accountId, newIdempotencyKey, new CreateSubscriptionCommand(
                    prev.offerCode(), prev.paymentProvider(), prev.purchaseOptionId()
            ));
        }
        return createTopupOrder(accountId, newIdempotencyKey, new CreateTopupOrderCommand(
                prev.offerCode(), prev.amountUsdMicros(), prev.paymentProvider(), prev.purchaseOptionId()
        ));
    }

    public PaymentWebhookResult handlePaymentWebhook(
            String provider,
            String rawBody,
            String signatureHeader,
            String orderId,
            String externalOrderId,
            String eventStatus
    ) {
        verifyHmacSignature(rawBody, signatureHeader);
        if (isBlank(orderId)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.order_required", "orderId is required");
        }
        BillingOrder order = commerceRepo.findOrderById(orderId.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Order not found"));

        if ("paid".equals(order.status())) {
            AccountWallet wallet = saasBilling.getOrCreateWallet(order.accountId());
            BillingSubscription sub = commerceRepo.findLatestSubscriptionByAccountId(order.accountId()).orElse(null);
            return new PaymentWebhookResult(order, true, wallet.balanceUsdMicros(), sub);
        }
        long now = Instant.now().toEpochMilli();
        String normStatus = isBlank(eventStatus) ? "paid" : eventStatus.trim().toLowerCase(Locale.ROOT);
        if (!"paid".equals(normStatus) && !"succeeded".equals(normStatus)) {
            BillingOrder failed = commerceRepo.saveOrder(new BillingOrder(
                    order.id(), order.accountId(), order.orderType(), order.offerCode(), order.purchaseOptionId(),
                    order.idempotencyKey(), order.amountUsdMicros(), order.currency(), "failed",
                    isBlank(provider) ? order.paymentProvider() : provider.trim().toLowerCase(Locale.ROOT),
                    trimToNull(externalOrderId), order.checkoutUrl(), order.metadataJson(),
                    order.paidAt(), order.expiresAt(), order.createdAt(), now
            ));
            AccountWallet wallet = saasBilling.getOrCreateWallet(order.accountId());
            return new PaymentWebhookResult(failed, false, wallet.balanceUsdMicros(), null);
        }

        if (!"pending".equals(order.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.order_state", "Order cannot be settled from state: " + order.status());
        }
        BillingOrder paidOrder = commerceRepo.saveOrder(new BillingOrder(
                order.id(), order.accountId(), order.orderType(), order.offerCode(), order.purchaseOptionId(),
                order.idempotencyKey(), order.amountUsdMicros(), order.currency(), "paid",
                isBlank(provider) ? order.paymentProvider() : provider.trim().toLowerCase(Locale.ROOT),
                trimToNull(externalOrderId), order.checkoutUrl(), order.metadataJson(),
                now, order.expiresAt(), order.createdAt(), now
        ));

        AccountWallet currentWallet = saasBilling.getOrCreateWallet(order.accountId());
        BillingSubscription activatedSub = null;
        long creditMicros = order.amountUsdMicros();
        String nextPlanTier = currentWallet.planTier();
        if ("subscription".equals(order.orderType())) {
            SubscriptionPlan plan = findPlan(order.offerCode()).orElse(SUBSCRIPTION_PLANS.get(0));
            creditMicros = plan.monthlyGrantUsdMicros();
            nextPlanTier = plan.planTier();
            String subId = commerceRepo.findLatestSubscriptionByAccountId(order.accountId())
                    .map(BillingSubscription::id)
                    .orElse("sub_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14));
            activatedSub = commerceRepo.saveSubscription(new BillingSubscription(
                    subId, order.accountId(), plan.planCode(), plan.planTier(), "active",
                    plan.billingCycle(), plan.monthlyGrantUsdMicros(), now, now + THIRTY_DAYS_MS,
                    false, null, now, now
            ));
        }

        AccountWallet updatedWallet = billingRepo.atomicCreditWallet(order.accountId(), creditMicros, nextPlanTier, now);
        billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                order.accountId(),
                "subscription".equals(order.orderType()) ? "subscription_grant" : "topup",
                creditMicros,
                updatedWallet.balanceUsdMicros(),
                "billing",
                null,
                0L,
                0L,
                "Order " + paidOrder.id() + " (" + paidOrder.offerCode() + ")",
                now
        ));
        recordAudit(order.accountId(), "billing.order_settled", paidOrder.id(), "paid");
        notifyBilling(order.accountId(), "Payment confirmed", "Order " + paidOrder.id() + " has been settled.");
        return new PaymentWebhookResult(paidOrder, false, updatedWallet.balanceUsdMicros(), activatedSub);
    }

    public Optional<BillingSubscription> getCurrentSubscription(String accountId) {
        return commerceRepo.findLatestSubscriptionByAccountId(accountId);
    }

    public BillingSubscription cancelSubscription(String accountId) {
        BillingSubscription sub = commerceRepo.findLatestSubscriptionByAccountId(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Subscription not found"));
        long now = Instant.now().toEpochMilli();
        return commerceRepo.saveSubscription(new BillingSubscription(
                sub.id(), sub.accountId(), sub.planCode(), sub.planTier(), "cancelling",
                sub.billingCycle(), sub.monthlyGrantUsdMicros(), sub.currentPeriodStart(),
                sub.currentPeriodEnd(), true, sub.pendingPlanCode(), sub.createdAt(), now
        ));
    }

    public BillingSubscription resumeSubscription(String accountId) {
        BillingSubscription sub = commerceRepo.findLatestSubscriptionByAccountId(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Subscription not found"));
        if (!"cancelling".equals(sub.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.resume_unavailable", "Subscription is not pending cancellation");
        }
        long now = Instant.now().toEpochMilli();
        return commerceRepo.saveSubscription(new BillingSubscription(
                sub.id(), sub.accountId(), sub.planCode(), sub.planTier(), "active",
                sub.billingCycle(), sub.monthlyGrantUsdMicros(), sub.currentPeriodStart(),
                sub.currentPeriodEnd(), false, sub.pendingPlanCode(), sub.createdAt(), now
        ));
    }

    public BillingSubscription changePlan(String accountId, String targetPlanCode) {
        SubscriptionPlan target = findPlan(targetPlanCode)
                .orElseThrow(() -> new DomainException(ErrorCode.BAD_REQUEST, "error.billing.plan_invalid", "Unknown subscription plan"));
        BillingSubscription sub = commerceRepo.findLatestSubscriptionByAccountId(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Subscription not found"));
        long now = Instant.now().toEpochMilli();
        return commerceRepo.saveSubscription(new BillingSubscription(
                sub.id(), sub.accountId(), sub.planCode(), sub.planTier(), sub.status(),
                sub.billingCycle(), sub.monthlyGrantUsdMicros(), sub.currentPeriodStart(),
                sub.currentPeriodEnd(), sub.cancelAtPeriodEnd(), target.planCode(), sub.createdAt(), now
        ));
    }

    public BillingRefundRequest createRefundRequest(String accountId, String orderId, String reason) {
        BillingOrder order = getOrder(accountId, false, orderId);
        if (!"paid".equals(order.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.refund_unavailable", "Only paid orders can be refunded");
        }
        boolean hasPending = commerceRepo.findRefundRequestsByOrderId(order.id()).stream()
                .anyMatch(r -> "pending".equals(r.status()) || "approved".equals(r.status()));
        if (hasPending) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.refund_duplicate", "Refund request already exists for this order");
        }
        if (isBlank(reason)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.reason_required", "Refund reason is required");
        }
        long now = Instant.now().toEpochMilli();
        String id = "ref_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return commerceRepo.saveRefundRequest(new BillingRefundRequest(
                id, order.id(), accountId, order.amountUsdMicros(), reason.trim(),
                "pending", null, null, now, now
        ));
    }

    public List<BillingRefundRequest> listRefundRequests(String accountId, boolean isAdmin) {
        return isAdmin ? commerceRepo.findAllRefundRequests() : commerceRepo.findRefundRequestsByAccountId(accountId);
    }

    public BillingRefundRequest decideRefundRequest(String adminAccountId, String refundId, boolean approve, String note) {
        BillingRefundRequest req = commerceRepo.findRefundRequestById(refundId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Refund request not found"));
        if (!"pending".equals(req.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.refund_state", "Refund request already decided");
        }
        long now = Instant.now().toEpochMilli();
        String status = approve ? "approved" : "rejected";
        BillingRefundRequest saved = commerceRepo.saveRefundRequest(new BillingRefundRequest(
                req.id(), req.orderId(), req.accountId(), req.amountUsdMicros(), req.reason(),
                status, adminAccountId, trimToNull(note), req.createdAt(), now
        ));
        if (approve) {
            commerceRepo.findOrderById(req.orderId()).ifPresent(o -> commerceRepo.saveOrder(new BillingOrder(
                    o.id(), o.accountId(), o.orderType(), o.offerCode(), o.purchaseOptionId(),
                    o.idempotencyKey(), o.amountUsdMicros(), o.currency(), "refunded",
                    o.paymentProvider(), o.externalOrderId(), o.checkoutUrl(), o.metadataJson(),
                    o.paidAt(), o.expiresAt(), o.createdAt(), now
            )));
            notifyBilling(req.accountId(), "Refund approved", "Refund " + saved.id() + " for order " + req.orderId() + " was approved.");
        }
        recordAudit(adminAccountId, "billing.refund_" + status, saved.id(), "ok");
        return saved;
    }

    public BillingTaxInvoice createTaxInvoice(String accountId, CreateTaxInvoiceCommand cmd) {
        if (cmd == null || isBlank(cmd.orderId()) || isBlank(cmd.title())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.invoice_invalid", "orderId and title are required");
        }
        BillingOrder order = getOrder(accountId, false, cmd.orderId().trim());
        if (!"paid".equals(order.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.invoice_unavailable", "Invoices can only be requested for paid orders");
        }
        String type = isBlank(cmd.invoiceType()) ? "company" : cmd.invoiceType().trim().toLowerCase(Locale.ROOT);
        if ("company".equals(type) && isBlank(cmd.taxId())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.tax_id_required", "taxId is required for company invoices");
        }
        boolean dup = commerceRepo.findTaxInvoicesByOrderId(order.id()).stream()
                .anyMatch(i -> !"cancelled".equals(i.status()));
        if (dup) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.invoice_duplicate", "Active invoice already exists for this order");
        }
        long now = Instant.now().toEpochMilli();
        String id = "inv_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return commerceRepo.saveTaxInvoice(new BillingTaxInvoice(
                id, order.id(), accountId, type, cmd.title().trim(), trimToNull(cmd.taxId()),
                trimToNull(cmd.companyAddress()), trimToNull(cmd.contactName()),
                trimToNull(cmd.contactPhone()), trimToNull(cmd.contactEmail()),
                order.amountUsdMicros(), "requested", null, null, now, now
        ));
    }

    public List<BillingTaxInvoice> listTaxInvoices(String accountId) {
        return commerceRepo.findTaxInvoicesByAccountId(accountId);
    }

    public BillingTaxInvoice cancelTaxInvoice(String accountId, String invoiceId) {
        BillingTaxInvoice inv = commerceRepo.findTaxInvoiceById(invoiceId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Invoice not found"));
        if (!accountId.equals(inv.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        if ("issued".equals(inv.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.invoice_state", "Issued invoices cannot be cancelled");
        }
        long now = Instant.now().toEpochMilli();
        return commerceRepo.saveTaxInvoice(new BillingTaxInvoice(
                inv.id(), inv.orderId(), inv.accountId(), inv.invoiceType(), inv.title(), inv.taxId(),
                inv.companyAddress(), inv.contactName(), inv.contactPhone(), inv.contactEmail(),
                inv.amountUsdMicros(), "cancelled", inv.invoiceNo(), inv.downloadUrl(), inv.createdAt(), now
        ));
    }

    public IssuedGiftCardView issueGiftCard(String adminAccountId, IssueGiftCardCommand cmd) {
        if (cmd == null || cmd.amountUsdMicros() <= 0L) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.gift_invalid", "Positive amountUsdMicros is required");
        }
        String code = generateGiftCardCode();
        String norm = normalizeGiftCode(code);
        String face = isBlank(cmd.faceCode()) ? "classic" : cmd.faceCode().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();
        Long expiresAt = (cmd.expiresInDays() != null && cmd.expiresInDays() > 0)
                ? now + cmd.expiresInDays() * 86_400_000L
                : null;
        String id = "gc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String preview = code.substring(0, 7) + "-****-" + code.substring(code.length() - 4);
        commerceRepo.saveGiftCard(new BillingGiftCard(
                id, AuthApplicationService.sha256Hex(norm), preview, face, cmd.amountUsdMicros(),
                adminAccountId, null, trimToNull(cmd.senderName()), trimToNull(cmd.message()),
                "active", null, expiresAt, now
        ));
        recordAudit(adminAccountId, "billing.gift_issue", id, "ok");
        return new IssuedGiftCardView(id, code, preview, face, cmd.amountUsdMicros(), "active", expiresAt);
    }

    public GiftCardPreviewView previewGiftCard(String rawCode) {
        String norm = normalizeGiftCode(rawCode);
        BillingGiftCard card = commerceRepo.findGiftCardByCodeHash(AuthApplicationService.sha256Hex(norm))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.billing.gift_not_found", "Gift card not found"));
        return new GiftCardPreviewView(
                card.faceCode(), card.amountUsdMicros(), card.status(),
                card.senderName(), card.message(), card.expiresAt()
        );
    }

    public GiftCardRedeemResult redeemGiftCard(String accountId, String rawCode) {
        String norm = normalizeGiftCode(rawCode);
        BillingGiftCard card = commerceRepo.findGiftCardByCodeHash(AuthApplicationService.sha256Hex(norm))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.billing.gift_not_found", "Gift card not found"));
        long now = Instant.now().toEpochMilli();
        if (!"active".equals(card.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.gift_redeemed", "Gift card has already been used or revoked");
        }
        if (card.expiresAt() != null && card.expiresAt() <= now) {
            throw new DomainException(ErrorCode.CONFLICT, "error.billing.gift_expired", "Gift card has expired");
        }
        commerceRepo.saveGiftCard(new BillingGiftCard(
                card.id(), card.codeHash(), card.codePreview(), card.faceCode(), card.amountUsdMicros(),
                card.purchaserAccountId(), accountId, card.senderName(), card.message(),
                "redeemed", now, card.expiresAt(), card.createdAt()
        ));
        AccountWallet currentWallet = saasBilling.getOrCreateWallet(accountId);
        AccountWallet updatedWallet = billingRepo.atomicCreditWallet(accountId, card.amountUsdMicros(), currentWallet.planTier(), now);
        billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId, "gift_card", card.amountUsdMicros(), updatedWallet.balanceUsdMicros(),
                "gift_card", null, 0L, 0L, "Gift card " + card.codePreview(), now
        ));
        notifyBilling(accountId, "Gift card redeemed", "Added credits from gift card " + card.codePreview() + ".");
        recordAudit(accountId, "billing.gift_redeem", card.id(), "ok");
        return new GiftCardRedeemResult(card.id(), card.amountUsdMicros(), updatedWallet.balanceUsdMicros(), "redeemed");
    }

    public static String computeHmacSha256Hex(String secret, String rawBody) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] sig = mac.doFinal((rawBody == null ? "" : rawBody).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(sig);
        } catch (Exception ex) {
            throw new IllegalStateException("HMAC-SHA256 unavailable", ex);
        }
    }

    private void verifyHmacSignature(String rawBody, String signatureHeader) {
        if (isBlank(signatureHeader)) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.billing.webhook_sig", "Missing payment webhook signature");
        }
        String supplied = signatureHeader.trim();
        if (supplied.startsWith("sha256=")) {
            supplied = supplied.substring(7).trim();
        }
        String expected = computeHmacSha256Hex(policy.webhookSecret(), rawBody);
        boolean ok = MessageDigest.isEqual(
                expected.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8),
                supplied.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8)
        );
        if (!ok) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.billing.webhook_sig", "Invalid payment webhook signature");
        }
    }

    private void notifyBilling(String accountId, String title, String body) {
        if (notificationService == null) return;
        try {
            notificationService.sendNotification(accountId, new NotificationApplicationService.SendNotificationCommand(
                    "billing", title, body, null, null
            ));
        } catch (Exception ignored) {
            // Non-blocking notification
        }
    }

    private void recordAudit(String actorId, String action, String resourceId, String outcome) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    "org-default", action, "billing", resourceId, outcome, "{}"
            ));
        } catch (Exception ignored) {
            // Non-blocking audit
        }
    }

    private static long resolveTopupAmount(String offerCode, Long customAmount) {
        for (TopupOffer o : TOPUP_OFFERS) {
            if (o.offerCode().equalsIgnoreCase(offerCode)) {
                return o.amountUsdMicros();
            }
        }
        return customAmount == null ? 0L : customAmount;
    }

    private static Optional<SubscriptionPlan> findPlan(String planCode) {
        if (isBlank(planCode)) return Optional.empty();
        String norm = planCode.trim();
        return SUBSCRIPTION_PLANS.stream()
                .filter(p -> p.planCode().equalsIgnoreCase(norm) || p.planTier().equalsIgnoreCase(norm))
                .findFirst();
    }

    private static String requireIdempotencyKey(String raw) {
        if (raw == null || !IDEMPOTENCY_RE.matcher(raw.trim()).matches()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.billing.idempotency_key",
                    "Idempotency-Key header (8-128 chars) is required"
            );
        }
        return raw.trim();
    }

    private static String generateGiftCardCode() {
        StringBuilder sb = new StringBuilder("MO-");
        for (int g = 0; g < 3; g++) {
            if (g > 0) sb.append('-');
            for (int i = 0; i < 4; i++) {
                sb.append(CODE_ALPHABET.charAt(SECURE_RANDOM.nextInt(CODE_ALPHABET.length())));
            }
        }
        return sb.toString();
    }

    private static String normalizeGiftCode(String raw) {
        if (isBlank(raw)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.billing.gift_invalid", "Gift card code is required");
        }
        return raw.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
