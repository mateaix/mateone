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
import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.domain.modelaccess.ModelPricingCalculator;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BillingControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private SaasBillingApplicationService billingService;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"BillingMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void walletProvisioningRechargeLedgerAndManagedModels() throws Exception {
        String token = issueLocalToken();

        // Auto-provision $5 starter wallet
        mockMvc.perform(get("/api/v1/billing/wallet")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.balanceUsdMicros").value(5000000))
                .andExpect(jsonPath("$.data.planTier").value("starter"));

        // Recharge +$20 -> upgrades to pro
        mockMvc.perform(post("/api/v1/billing/recharge")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amountUsdMicros\":20000000,\"note\":\"Demo recharge\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.balanceUsdMicros").value(25000000))
                .andExpect(jsonPath("$.data.planTier").value("pro"));

        // Ledger has grant + recharge
        mockMvc.perform(get("/api/v1/billing/ledger")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        // Seeded managed cloud models are returned without leaking apiKeyEncrypted
        var modelsRes = mockMvc.perform(get("/api/v1/billing/managed-models")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").isNumber())
                .andReturn();
        String body = modelsRes.getResponse().getContentAsString();
        assertTrue(body.contains("gpt-5.4"));
        assertTrue(!body.contains("apiKeyEncrypted"));
    }

    @Test
    void pricingCalculatorAndUsageDebitWork() {
        long cost = ModelPricingCalculator.computeCostUsdMicros(1_000_000L, 500_000L, 2_500_000L, 15_000_000L);
        assertEquals(10_000_000L, cost);

        String accountId = "acc_billing_test";
        var wallet = billingService.getOrCreateWallet(accountId);
        assertEquals(5_000_000L, wallet.balanceUsdMicros());

        var debit = billingService.recordCloudUsageAndDebit(
                accountId, "gpt-5.4", "native", 100_000L, 50_000L, 2_500_000L, 15_000_000L
        );
        assertEquals(1_000_000L, debit.costUsdMicros());
        assertEquals(4_000_000L, debit.balanceAfterMicros());
    }
}
