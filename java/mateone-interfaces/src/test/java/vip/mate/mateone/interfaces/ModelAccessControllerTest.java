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

import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ModelAccessControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"ModelTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void customProviderFavoritesSubscriptionsAndUsageFlow() throws Exception {
        String token = issueLocalToken();

        // 1. Catalog returns full built-in presets + Magpie and harnesses
        mockMvc.perform(get("/api/v1/models/catalog")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.builtinProviders.length()", greaterThanOrEqualTo(55)))
                .andExpect(jsonPath("$.data.builtinProviders[*].id", hasItem("magpie")))
                .andExpect(jsonPath("$.data.builtinProviders[*].id", hasItem("openai")))
                .andExpect(jsonPath("$.data.harnesses.length()").value(5));

        mockMvc.perform(post("/api/v1/models/providers/probe")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseUrl\":\"http://127.0.0.1:3425/v1\",\"protocol\":\"openai-chat\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.detectedProtocol").value("openai-chat"));

        // 2. Create custom provider with encrypted & masked secret
        var provRes = mockMvc.perform(post("/api/v1/models/providers")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Local Ollama Gateway",
                                  "protocolType": "openai-chat",
                                  "baseUrl": "http://127.0.0.1:11434/v1",
                                  "apiKey": "demo-local-token-987654321",
                                  "modelsJson": "[\\"qwen2.5-coder:32b\\"]",
                                  "shareEnabled": true,
                                  "enabled": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Local Ollama Gateway"))
                .andExpect(jsonPath("$.data.ownedByCaller").value(true))
                .andReturn();
        String providerId = objectMapper.readTree(provRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(put("/api/v1/models/providers/" + providerId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Local Ollama Gateway v2",
                                  "protocolType": "openai-responses",
                                  "baseUrl": "http://127.0.0.1:11434/v1",
                                  "modelsJson": "[\\"qwen2.5-coder:32b\\"]",
                                  "shareEnabled": false,
                                  "enabled": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Local Ollama Gateway v2"))
                .andExpect(jsonPath("$.data.protocolType").value("openai-responses"));

        // 3. Favorites add & list & remove
        mockMvc.perform(post("/api/v1/models/favorites")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"providerId\":\"anthropic\",\"modelId\":\"claude-sonnet-4-6\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.modelId").value("claude-sonnet-4-6"));

        mockMvc.perform(get("/api/v1/models/favorites")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.modelId=='claude-sonnet-4-6')]").exists());

        mockMvc.perform(delete("/api/v1/models/favorites")
                        .param("providerId", "anthropic")
                        .param("modelId", "claude-sonnet-4-6")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        // 4. Subscription pool selection respects cooldown & quota
        long futureCooldown = System.currentTimeMillis() + 3_600_000L;
        mockMvc.perform(post("/api/v1/models/subscriptions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "providerType": "anthropic",
                                  "label": "Cooling Down Max",
                                  "credentials": "oauth-cred-cooling",
                                  "planTier": "max",
                                  "quotaRemainingPct": 95,
                                  "cooldownUntil": %d,
                                  "priority": 100,
                                  "enabled": true
                                }
                                """.formatted(futureCooldown)))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/models/subscriptions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "providerType": "anthropic",
                                  "label": "Healthy Pro",
                                  "credentials": "oauth-cred-healthy",
                                  "planTier": "pro",
                                  "quotaRemainingPct": 80,
                                  "cooldownUntil": 0,
                                  "priority": 50,
                                  "enabled": true
                                }
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/models/subscriptions/select")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"providerType\":\"anthropic\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.label").value("Healthy Pro"));

        // 4b. Refreshing quota upward reconciles and clears stale cooldown lock (#20680)
        String subsJson = mockMvc.perform(get("/api/v1/models/subscriptions")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String coolingSubId = com.jayway.jsonpath.JsonPath.read(subsJson, "$.data[?(@.label=='Cooling Down Max')].id").toString()
                .replaceAll("[\\[\\]\"]", "");
        mockMvc.perform(put("/api/v1/models/subscriptions/" + coolingSubId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "providerType": "anthropic",
                                  "label": "Cooling Down Max",
                                  "planTier": "max",
                                  "quotaRemainingPct": 100,
                                  "cooldownUntil": %d,
                                  "priority": 10,
                                  "enabled": true
                                }
                                """.formatted(futureCooldown)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cooldownUntil").value(0));

        mockMvc.perform(post("/api/v1/models/subscriptions/select")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"providerType\":\"anthropic\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.label").value("Cooling Down Max"));

        // 5. Daily usage recording & aggregation
        String usagePayload = """
                {
                  "usageDate": "2026-12-12",
                  "providerId": "anthropic",
                  "modelId": "claude-sonnet-4-6",
                  "harnessKind": "claude-code",
                  "inputTokens": 1200,
                  "outputTokens": 450,
                  "cacheReadTokens": 800,
                  "cacheWriteTokens": 200,
                  "costUsdMicros": 15000
                }
                """;
        mockMvc.perform(post("/api/v1/models/usage/record")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(usagePayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.requestCount").value(1));

        mockMvc.perform(post("/api/v1/models/usage/record")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(usagePayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.requestCount").value(2))
                .andExpect(jsonPath("$.data.inputTokens").value(2400));

        mockMvc.perform(get("/api/v1/models/usage/summary")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalRequests").value(2))
                .andExpect(jsonPath("$.data.totalCostUsdMicros").value(30000));

        // 6. Delete provider
        mockMvc.perform(delete("/api/v1/models/providers/" + providerId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void crossAccountProviderSharingEnforcementFlow() throws Exception {
        // Account A creates a private provider (shareEnabled=false)
        var regA = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"owner_share\",\"email\":\"owner@mate.vip\",\"password\":\"password123\",\"displayName\":\"Owner\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String tokenA = objectMapper.readTree(regA.getResponse().getContentAsString()).at("/data/accessToken").asText();

        var regB = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"guest_share\",\"email\":\"guest@mate.vip\",\"password\":\"password123\",\"displayName\":\"Guest\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String tokenB = objectMapper.readTree(regB.getResponse().getContentAsString()).at("/data/accessToken").asText();

        var provRes = mockMvc.perform(post("/api/v1/models/providers")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Shared Studio\",\"protocolType\":\"openai-responses\",\"baseUrl\":\"http://127.0.0.1:11434/v1\",\"apiKey\":\"demo-key\",\"shareEnabled\":false,\"enabled\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String provId = objectMapper.readTree(provRes.getResponse().getContentAsString()).at("/data/id").asText();

        // Guest B is FORBIDDEN before sharing is enabled
        mockMvc.perform(post("/api/v1/models/providers/" + provId + "/invoke")
                        .header("Authorization", "Bearer " + tokenB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"modelId\":\"gpt-5\",\"prompt\":\"hello\"}"))
                .andExpect(status().isForbidden());

        // Owner A enables sharing
        mockMvc.perform(put("/api/v1/models/providers/" + provId + "/share")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shareEnabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.shareEnabled").value(true));

        // Guest B can now invoke the shared provider
        mockMvc.perform(post("/api/v1/models/providers/" + provId + "/invoke")
                        .header("Authorization", "Bearer " + tokenB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"modelId\":\"gpt-5\",\"prompt\":\"hello shared\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sharedInvocation").value(true))
                .andExpect(jsonPath("$.data.replyText").isNotEmpty());
    }
}
