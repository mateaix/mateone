package vip.mate.mateone.interfaces.rest;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.billing.BillingCommerceApplicationService;
import vip.mate.mateone.domain.billing.BillingOrder;
import vip.mate.mateone.domain.billing.BillingRefundRequest;
import vip.mate.mateone.domain.billing.BillingSubscription;
import vip.mate.mateone.domain.billing.BillingTaxInvoice;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/billing")
public class BillingCommerceController {

    public record CreateRefundBody(String orderId, String reason) {
    }

    public record DecideRefundBody(Boolean approve, String note) {
    }

    public record PlanChangeBody(String planCode) {
    }

    public record GiftCardCodeBody(String code) {
    }

    private final BillingCommerceApplicationService commerceService;
    private final ObjectMapper objectMapper;

    public BillingCommerceController(
            BillingCommerceApplicationService commerceService,
            ObjectMapper objectMapper
    ) {
        this.commerceService = commerceService;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/catalog")
    public ApiResponse<BillingCommerceApplicationService.BillingCatalogView> catalog() {
        return ApiResponse.ok(commerceService.getCatalog());
    }

    @GetMapping("/usage-summary")
    public ApiResponse<BillingCommerceApplicationService.UsageSummaryView> usageSummary() {
        return ApiResponse.ok(commerceService.getUsageSummary(AuthContext.requireAccountId()));
    }

    @PostMapping("/orders/topup")
    public ApiResponse<BillingOrder> createTopupOrder(
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody BillingCommerceApplicationService.CreateTopupOrderCommand cmd
    ) {
        return ApiResponse.ok(commerceService.createTopupOrder(AuthContext.requireAccountId(), idempotencyKey, cmd));
    }

    @GetMapping("/orders")
    public ApiResponse<List<BillingOrder>> listOrders(
            @RequestParam(value = "limit", defaultValue = "50") int limit
    ) {
        return ApiResponse.ok(commerceService.listOrders(AuthContext.requireAccountId(), limit));
    }

    @GetMapping("/orders/{orderId}")
    public ApiResponse<BillingOrder> getOrder(@PathVariable("orderId") String orderId) {
        AuthContext.Principal p = AuthContext.require();
        return ApiResponse.ok(commerceService.getOrder(p.accountId(), p.isAdmin(), orderId));
    }

    @PostMapping("/orders/{orderId}/cancel")
    public ApiResponse<BillingOrder> cancelOrder(@PathVariable("orderId") String orderId) {
        return ApiResponse.ok(commerceService.cancelOrder(AuthContext.requireAccountId(), orderId));
    }

    @PostMapping("/orders/{orderId}/retry")
    public ApiResponse<BillingOrder> retryOrder(
            @PathVariable("orderId") String orderId,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey
    ) {
        return ApiResponse.ok(commerceService.retryOrder(AuthContext.requireAccountId(), orderId, idempotencyKey));
    }

    @PostMapping(value = "/webhooks/payment/{provider}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ApiResponse<BillingCommerceApplicationService.PaymentWebhookResult> paymentWebhook(
            @PathVariable("provider") String provider,
            @RequestHeader(value = "X-Payment-Signature", required = false) String signature,
            @RequestBody String rawBody
    ) {
        JsonNode json;
        try {
            json = objectMapper.readTree(rawBody);
        } catch (Exception ex) {
            throw new DomainException(ErrorCode.BAD_REQUEST, ErrorCode.BAD_REQUEST.messageKey(), "Invalid webhook JSON");
        }
        String orderId = text(json, "orderId");
        String externalOrderId = text(json, "externalOrderId");
        String status = text(json, "status");
        return ApiResponse.ok(commerceService.handlePaymentWebhook(
                provider, rawBody, signature, orderId, externalOrderId, status
        ));
    }

    @GetMapping("/subscription")
    public ApiResponse<BillingSubscription> currentSubscription() {
        return ApiResponse.ok(commerceService.getCurrentSubscription(AuthContext.requireAccountId()).orElse(null));
    }

    @PostMapping("/subscriptions")
    public ApiResponse<BillingOrder> createSubscription(
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody BillingCommerceApplicationService.CreateSubscriptionCommand cmd
    ) {
        return ApiResponse.ok(commerceService.createSubscriptionOrder(AuthContext.requireAccountId(), idempotencyKey, cmd));
    }

    @PostMapping("/subscription/plan-change")
    public ApiResponse<BillingSubscription> changePlan(@RequestBody PlanChangeBody req) {
        return ApiResponse.ok(commerceService.changePlan(
                AuthContext.requireAccountId(), req != null ? req.planCode() : null
        ));
    }

    @DeleteMapping("/subscription")
    public ApiResponse<BillingSubscription> cancelSubscription() {
        return ApiResponse.ok(commerceService.cancelSubscription(AuthContext.requireAccountId()));
    }

    @PostMapping("/subscription/resume")
    public ApiResponse<BillingSubscription> resumeSubscription() {
        return ApiResponse.ok(commerceService.resumeSubscription(AuthContext.requireAccountId()));
    }

    @PostMapping("/refund-requests")
    public ApiResponse<BillingRefundRequest> createRefund(@RequestBody CreateRefundBody req) {
        if (req == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, ErrorCode.BAD_REQUEST.messageKey(), "Refund body required");
        }
        return ApiResponse.ok(commerceService.createRefundRequest(AuthContext.requireAccountId(), req.orderId(), req.reason()));
    }

    @GetMapping("/refund-requests")
    public ApiResponse<List<BillingRefundRequest>> listRefunds() {
        AuthContext.Principal p = AuthContext.require();
        return ApiResponse.ok(commerceService.listRefundRequests(p.accountId(), p.isAdmin()));
    }

    @PostMapping("/admin/refund-requests/{id}/decide")
    public ApiResponse<BillingRefundRequest> decideRefund(
            @PathVariable("id") String id,
            @RequestBody DecideRefundBody req
    ) {
        AuthContext.Principal admin = requireAdmin();
        boolean approve = req != null && Boolean.TRUE.equals(req.approve());
        return ApiResponse.ok(commerceService.decideRefundRequest(
                admin.accountId(), id, approve, req != null ? req.note() : null
        ));
    }

    @PostMapping("/tax-invoices")
    public ApiResponse<BillingTaxInvoice> createTaxInvoice(
            @RequestBody BillingCommerceApplicationService.CreateTaxInvoiceCommand cmd
    ) {
        return ApiResponse.ok(commerceService.createTaxInvoice(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/tax-invoices")
    public ApiResponse<List<BillingTaxInvoice>> listTaxInvoices() {
        return ApiResponse.ok(commerceService.listTaxInvoices(AuthContext.requireAccountId()));
    }

    @DeleteMapping("/tax-invoices/{id}")
    public ApiResponse<BillingTaxInvoice> cancelTaxInvoice(@PathVariable("id") String id) {
        return ApiResponse.ok(commerceService.cancelTaxInvoice(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/admin/gift-cards")
    public ApiResponse<BillingCommerceApplicationService.IssuedGiftCardView> issueGiftCard(
            @RequestBody BillingCommerceApplicationService.IssueGiftCardCommand cmd
    ) {
        AuthContext.Principal admin = requireAdmin();
        return ApiResponse.ok(commerceService.issueGiftCard(admin.accountId(), cmd));
    }

    @PostMapping("/gift-cards/preview")
    public ApiResponse<BillingCommerceApplicationService.GiftCardPreviewView> previewGiftCard(
            @RequestBody GiftCardCodeBody req
    ) {
        return ApiResponse.ok(commerceService.previewGiftCard(req != null ? req.code() : null));
    }

    @PostMapping("/gift-cards/redeem")
    public ApiResponse<BillingCommerceApplicationService.GiftCardRedeemResult> redeemGiftCard(
            @RequestBody GiftCardCodeBody req
    ) {
        return ApiResponse.ok(commerceService.redeemGiftCard(
                AuthContext.requireAccountId(), req != null ? req.code() : null
        ));
    }

    private static AuthContext.Principal requireAdmin() {
        AuthContext.Principal p = AuthContext.require();
        if (!p.isAdmin()) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Admin role required");
        }
        return p;
    }

    private static String text(JsonNode node, String field) {
        JsonNode v = node.path(field);
        return v.isMissingNode() || v.isNull() ? null : v.asText();
    }
}
