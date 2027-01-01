package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.billing.BillingCommerceApplicationService;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class Phase2BillingCommerceAndPushTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private MateOneProperties properties;

    private record AuthSession(String accountId, String accessToken) {
    }

    private AuthSession register(String prefix, boolean promoteAdmin) throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = prefix + "_" + suffix;
        String email = username + "@mate.vip";
        var res = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "%s",
                                  "email": "%s",
                                  "password": "Password!123",
                                  "displayName": "%s"
                                }
                                """.formatted(username, email, username)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        String accountId = json.at("/data/profile/id").asText();
        if (promoteAdmin) {
            Account acc = accountRepository.findById(accountId).orElseThrow();
            accountRepository.save(new Account(
                    acc.id(), acc.username(), acc.email(), acc.passwordHash(), acc.displayName(),
                    acc.region(), acc.locale(), acc.themeMode(), acc.themeId(), acc.skipLoginLocal(),
                    acc.status(), "admin", acc.createdAt(), acc.updatedAt(), acc.tokenVersion()
            ));
            var loginRes = mockMvc.perform(post("/api/v1/auth/login")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"username": "%s", "password": "Password!123"}
                                    """.formatted(username)))
                    .andExpect(status().isOk())
                    .andReturn();
            json = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        }
        return new AuthSession(accountId, json.at("/data/accessToken").asText());
    }

    private String signWebhook(String body) {
        return "sha256=" + BillingCommerceApplicationService.computeHmacSha256Hex(
                properties.getBilling().getWebhookSecret(), body
        );
    }

    @Test
    void idempotentTopupWebhookSettlementCancelAndRetry() throws Exception {
        AuthSession user = register("bill_topup", false);

        mockMvc.perform(get("/api/v1/billing/catalog")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.topupOffers[0].offerCode").value("topup_10"))
                .andExpect(jsonPath("$.data.subscriptionPlans[0].planCode").value("plan_pro_monthly"));

        String idem = "idem-topup-" + UUID.randomUUID().toString().substring(0, 12);
        var o1 = mockMvc.perform(post("/api/v1/billing/orders/topup")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", idem)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"offerCode": "topup_10", "paymentProvider": "stripe"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andReturn();
        String orderId = objectMapper.readTree(o1.getResponse().getContentAsString()).at("/data/id").asText();

        // Idempotent retry returns exact same order
        var o2 = mockMvc.perform(post("/api/v1/billing/orders/topup")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", idem)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"offerCode": "topup_10", "paymentProvider": "stripe"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(objectMapper.readTree(o2.getResponse().getContentAsString()).at("/data/id").asText())
                .isEqualTo(orderId);

        String hookBody = """
                {"orderId": "%s", "externalOrderId": "pi_test_123", "status": "paid"}
                """.formatted(orderId);

        // Invalid signature rejected
        mockMvc.perform(post("/api/v1/billing/webhooks/payment/stripe")
                        .header("X-Payment-Signature", "sha256=bad-signature")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(hookBody))
                .andExpect(status().isUnauthorized());

        // Valid signature settles once (starter 5M + 10M = 15M)
        var s1 = mockMvc.perform(post("/api/v1/billing/webhooks/payment/stripe")
                        .header("X-Payment-Signature", signWebhook(hookBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(hookBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.alreadySettled").value(false))
                .andExpect(jsonPath("$.data.order.status").value("paid"))
                .andReturn();
        long balAfterFirst = objectMapper.readTree(s1.getResponse().getContentAsString())
                .at("/data/balanceAfterMicros").asLong();

        // Webhook replay does NOT double-credit
        mockMvc.perform(post("/api/v1/billing/webhooks/payment/stripe")
                        .header("X-Payment-Signature", signWebhook(hookBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(hookBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.alreadySettled").value(true))
                .andExpect(jsonPath("$.data.balanceAfterMicros").value(balAfterFirst));

        // Cancel & retry flow
        var oc = mockMvc.perform(post("/api/v1/billing/orders/topup")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", "idem-cancel-" + UUID.randomUUID().toString().substring(0, 8))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"offerCode": "topup_50", "paymentProvider": "alipay"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String cancelOrderId = objectMapper.readTree(oc.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/billing/orders/" + cancelOrderId + "/cancel")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("cancelled"));

        mockMvc.perform(post("/api/v1/billing/orders/" + cancelOrderId + "/retry")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", "idem-retry-" + UUID.randomUUID().toString().substring(0, 8)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"));
    }

    @Test
    void subscriptionRefundInvoiceAndGiftCardLifecycle() throws Exception {
        AuthSession admin = register("bill_admin", true);
        AuthSession user = register("bill_member", false);

        // Subscription order -> webhook activates plan
        var subOrdRes = mockMvc.perform(post("/api/v1/billing/subscriptions")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", "idem-sub-" + UUID.randomUUID().toString().substring(0, 10))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"planCode": "plan_pro_monthly", "paymentProvider": "stripe"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String subOrderId = objectMapper.readTree(subOrdRes.getResponse().getContentAsString()).at("/data/id").asText();
        String hookBody = """
                {"orderId": "%s", "externalOrderId": "sub_ext_1", "status": "paid"}
                """.formatted(subOrderId);
        mockMvc.perform(post("/api/v1/billing/webhooks/payment/stripe")
                        .header("X-Payment-Signature", signWebhook(hookBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(hookBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.activatedSubscription.status").value("active"))
                .andExpect(jsonPath("$.data.activatedSubscription.planTier").value("pro"));

        // Cancel -> resume -> plan change
        mockMvc.perform(delete("/api/v1/billing/subscription")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("cancelling"));

        mockMvc.perform(post("/api/v1/billing/subscription/resume")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"));

        mockMvc.perform(post("/api/v1/billing/subscription/plan-change")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"planCode": "plan_team_monthly"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pendingPlanCode").value("plan_team_monthly"));

        // Usage summary reflects active subscription
        mockMvc.perform(get("/api/v1/billing/usage-summary")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.planTier").value("pro"));

        // Tax invoice create -> duplicate 409 -> cancel
        var invRes = mockMvc.perform(post("/api/v1/billing/tax-invoices")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"orderId": "%s", "invoiceType": "company", "title": "Mate Corp", "taxId": "91110105MA000001"}
                                """.formatted(subOrderId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("requested"))
                .andReturn();
        String invId = objectMapper.readTree(invRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/billing/tax-invoices")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"orderId": "%s", "invoiceType": "company", "title": "Mate Corp", "taxId": "91110105MA000001"}
                                """.formatted(subOrderId)))
                .andExpect(status().isConflict());

        mockMvc.perform(delete("/api/v1/billing/tax-invoices/" + invId)
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("cancelled"));

        // Refund request -> admin approve
        var refRes = mockMvc.perform(post("/api/v1/billing/refund-requests")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"orderId": "%s", "reason": "Duplicate purchase"}
                                """.formatted(subOrderId)))
                .andExpect(status().isOk())
                .andReturn();
        String refId = objectMapper.readTree(refRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/billing/admin/refund-requests/" + refId + "/decide")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"approve": true, "note": "Approved in QA"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        // Gift card issue -> preview -> redeem -> replay 409
        var gcRes = mockMvc.perform(post("/api/v1/billing/admin/gift-cards")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"faceCode": "celebration", "amountUsdMicros": 25000000, "senderName": "MateOne", "message": "Welcome", "expiresInDays": 30}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String code = objectMapper.readTree(gcRes.getResponse().getContentAsString()).at("/data/code").asText();

        mockMvc.perform(post("/api/v1/billing/gift-cards/preview")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code": "%s"}
                                """.formatted(code)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.amountUsdMicros").value(25000000));

        mockMvc.perform(post("/api/v1/billing/gift-cards/redeem")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code": "%s"}
                                """.formatted(code)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.creditedUsdMicros").value(25000000));

        mockMvc.perform(post("/api/v1/billing/gift-cards/redeem")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code": "%s"}
                                """.formatted(code)))
                .andExpect(status().isConflict());
    }

    @Test
    void pushTokenAntiStaleEpochAndNotificationInbox() throws Exception {
        AuthSession user = register("push_user", false);

        // Register token epoch 10
        mockMvc.perform(put("/api/v1/devices/iphone-1/push-token")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"platform": "ios", "provider": "apns", "token": "apns_new_token_1000", "tokenEpoch": 10}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(false))
                .andExpect(jsonPath("$.data.token.tokenEpoch").value(10));

        // Stale delayed echo with epoch 5 is ignored
        mockMvc.perform(put("/api/v1/devices/iphone-1/push-token")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"platform": "ios", "provider": "apns", "token": "apns_old_token_0005", "tokenEpoch": 5}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(true))
                .andExpect(jsonPath("$.data.token.tokenEpoch").value(10));

        // Newer epoch 12 replaces cleanly
        mockMvc.perform(put("/api/v1/devices/iphone-1/push-token")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"platform": "ios", "provider": "apns", "token": "apns_latest_token_12", "tokenEpoch": 12}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(false))
                .andExpect(jsonPath("$.data.token.tokenEpoch").value(12));

        // Send notification -> pushedCount=1
        var nRes = mockMvc.perform(post("/api/v1/notifications/send")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"category": "approval", "title": "SQL Approval Needed", "body": "Please review UPDATE orders"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pushedCount").value(1))
                .andReturn();
        String nId = objectMapper.readTree(nRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(get("/api/v1/notifications?unreadOnly=true")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(nId));

        mockMvc.perform(post("/api/v1/notifications/" + nId + "/read")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.readFlag").value(true));

        mockMvc.perform(get("/api/v1/notifications?unreadOnly=true")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());

        mockMvc.perform(post("/api/v1/notifications/read-all")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk());
    }
}
