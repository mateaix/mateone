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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TenantControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"TenantMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void multiTenantWorkspaceAndMemberManagementLifecycle() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/tenants")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"slug\":\"mate-eng\",\"name\":\"Mate Engineering\",\"plan\":\"enterprise\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.slug").value("mate-eng"))
                .andExpect(jsonPath("$.data.plan").value("enterprise"))
                .andReturn();
        String tenantId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/tenants")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].slug").value("mate-eng"));

        mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/members")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"acc_bob_83\",\"role\":\"MEMBER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("MEMBER"));

        mockMvc.perform(patch("/api/v1/tenants/" + tenantId + "/members/acc_bob_83")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("ADMIN"));

        mockMvc.perform(get("/api/v1/tenants/" + tenantId + "/members")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        mockMvc.perform(delete("/api/v1/tenants/" + tenantId + "/members/acc_bob_83")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        var keyRes = mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/api-keys")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"CI Runner Key\",\"scopesJson\":\"[\\\"sessions:*\\\",\\\"workflows:read\\\"]\",\"expiresInDays\":30}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plaintextToken").value(org.hamcrest.Matchers.startsWith("mo_live_")))
                .andReturn();
        String keyId = objectMapper.readTree(keyRes.getResponse().getContentAsString())
                .at("/data/key/id").asText();

        mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/rbac/check")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"permission\":\"SESSION_RUN\",\"requiredScope\":\"sessions:write\",\"keyId\":\"" + keyId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowed").value(true));

        mockMvc.perform(delete("/api/v1/tenants/" + tenantId + "/api-keys/" + keyId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/rbac/check")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"permission\":\"SESSION_RUN\",\"requiredScope\":\"sessions:write\",\"keyId\":\"" + keyId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowed").value(false));
    }
}
