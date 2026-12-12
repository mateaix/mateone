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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PreferencesControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"PrefTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void preferencesRegionDirectoryAndContextBudgetFlow() throws Exception {
        String token = issueLocalToken();

        mockMvc.perform(get("/api/v1/preferences/regions")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3));

        mockMvc.perform(put("/api/v1/preferences")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "region": "cn",
                                  "titleModel": "qwen3-coder-plus",
                                  "compactionModel": "deepseek-chat",
                                  "contextCompactThresholdPct": 75.0
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.region").value("cn"))
                .andExpect(jsonPath("$.data.auxiliaryModels.titleModel").value("qwen3-coder-plus"))
                .andExpect(jsonPath("$.data.auxiliaryModels.contextCompactThresholdPct").value(75.0));

        mockMvc.perform(post("/api/v1/preferences/context-budget")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"usedTokens\":160000,\"limitTokens\":200000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.utilizationPct").value(80.0))
                .andExpect(jsonPath("$.data.shouldCompact").value(true));
    }
}
