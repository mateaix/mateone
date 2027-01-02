package vip.mate.mateone.interfaces;

import org.hamcrest.Matchers;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ApiContractParityTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"ParityTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .at("/data/accessToken").asText();
    }

    @Test
    void allFixedEditDeleteListAndControlRoutesWorkEndToEnd() throws Exception {
        String token = issueToken();
        String auth = "Bearer " + token;

        // 1. Goals PATCH / DELETE
        var goalRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionId\":\"sess_parity_g\",\"objective\":\"Initial obj\",\"maxTurns\":4}"))
                .andExpect(status().isOk())
                .andReturn();
        String goalId = objectMapper.readTree(goalRes.getResponse().getContentAsString()).at("/data/id").asText();
        mockMvc.perform(patch("/api/v1/goals/" + goalId)
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"objective\":\"Edited obj\",\"maxTurns\":6,\"waitingSince\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.objective").value("Edited obj"))
                .andExpect(jsonPath("$.data.maxTurns").value(6));
        mockMvc.perform(delete("/api/v1/goals/" + goalId).header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true));

        // 2. MCP servers PUT (edit + clearEnvSecret) + DELETE
        var mcpRes = mockMvc.perform(post("/api/v1/mcp/servers")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParityMCP\",\"transport\":\"streamable_http\",\"endpointOrCommand\":\"https://example.test/mcp\",\"envJson\":\"{\\\"API_KEY\\\":\\\"secret\\\"}\",\"enabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasEnvSecret").value(true))
                .andReturn();
        String mcpId = objectMapper.readTree(mcpRes.getResponse().getContentAsString()).at("/data/id").asText();
        mockMvc.perform(put("/api/v1/mcp/servers/" + mcpId)
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParityMCP-Updated\",\"transport\":\"streamable_http\",\"endpointOrCommand\":\"https://example.test/mcp-v2\",\"clearEnvSecret\":true,\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("ParityMCP-Updated"))
                .andExpect(jsonPath("$.data.endpointOrCommand").value("https://example.test/mcp-v2"))
                .andExpect(jsonPath("$.data.hasEnvSecret").value(false))
                .andExpect(jsonPath("$.data.enabled").value(false));
        mockMvc.perform(delete("/api/v1/mcp/servers/" + mcpId).header("Authorization", auth))
                .andExpect(status().isOk());

        // 3. Sessions GET list
        var sessRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Parity Session\",\"harnessKind\":\"codex\",\"workingDir\":\".\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String sessId = objectMapper.readTree(sessRes.getResponse().getContentAsString()).at("/data/session/id").asText();
        mockMvc.perform(get("/api/v1/sessions").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.session.id=='" + sessId + "')]").isNotEmpty());
        mockMvc.perform(delete("/api/v1/sessions/" + sessId).header("Authorization", auth))
                .andExpect(status().isOk());

        // 4. Bot group member DELETE
        var grpRes = mockMvc.perform(post("/api/v1/bot-groups")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParityGroup\",\"description\":\"test\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String grpId = objectMapper.readTree(grpRes.getResponse().getContentAsString()).at("/data/id").asText();
        mockMvc.perform(post("/api/v1/bot-groups/" + grpId + "/members")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botId\":\"bot_parity_1\",\"role\":\"member\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/bot-groups/" + grpId + "/members/bot_parity_1").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true));
        mockMvc.perform(get("/api/v1/bot-groups/" + grpId + "/members").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());
        mockMvc.perform(delete("/api/v1/bot-groups/" + grpId).header("Authorization", auth))
                .andExpect(status().isOk());

        // 5. Custom provider PUT alias (/api/v1/models/custom-providers/{id})
        var provRes = mockMvc.perform(post("/api/v1/models/providers")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParityProv\",\"protocolType\":\"openai\",\"baseUrl\":\"https://api.example.test/v1\",\"modelsJson\":\"[\\\"gpt-test\\\"]\",\"enabled\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String provId = objectMapper.readTree(provRes.getResponse().getContentAsString()).at("/data/id").asText();
        mockMvc.perform(put("/api/v1/models/custom-providers/" + provId)
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParityProv2\",\"protocolType\":\"openai\",\"baseUrl\":\"https://api.example.test/v1\",\"modelsJson\":\"[\\\"gpt-test-2\\\"]\",\"enabled\":true,\"shareEnabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("ParityProv2"));
        mockMvc.perform(delete("/api/v1/models/providers/" + provId).header("Authorization", auth))
                .andExpect(status().isOk());

        // 6. Schedules abort run + GET /api/v1/automations alias
        var schedRes = mockMvc.perform(post("/api/v1/schedules")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ParitySched\",\"cronExpr\":\"0 9 * * *\",\"agentKind\":\"codex\",\"executionMode\":\"prompt\",\"workspaceKind\":\"repo\",\"workingDir\":\".\",\"promptOrCommand\":\"echo hi\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String schedId = objectMapper.readTree(schedRes.getResponse().getContentAsString()).at("/data/id").asText();
        mockMvc.perform(get("/api/v1/automations").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + schedId + "')]").isNotEmpty());
        var runRes = mockMvc.perform(post("/api/v1/schedules/" + schedId + "/trigger")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"manual\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode runNode = objectMapper.readTree(runRes.getResponse().getContentAsString());
        String runId = runNode.at("/data/id").asText();
        mockMvc.perform(post("/api/v1/schedules/runs/" + runId + "/abort").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("aborted"));
        mockMvc.perform(delete("/api/v1/schedules/" + schedId).header("Authorization", auth))
                .andExpect(status().isOk());

        // 7. IM defaults GET / PUT / GET (including null clear)
        mockMvc.perform(get("/api/v1/im/defaults").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.groupPolicy").value("mention_only"))
                .andExpect(jsonPath("$.data.autoChunk").value(true));
        mockMvc.perform(put("/api/v1/im/defaults")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"defaultBotId\":\"bot_123\",\"defaultWorkingDir\":\"/tmp/ws\",\"groupPolicy\":\"all\",\"autoChunk\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultBotId").value("bot_123"))
                .andExpect(jsonPath("$.data.defaultWorkingDir").value("/tmp/ws"))
                .andExpect(jsonPath("$.data.groupPolicy").value("all"))
                .andExpect(jsonPath("$.data.autoChunk").value(false));
        mockMvc.perform(put("/api/v1/im/defaults")
                        .header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"defaultBotId\":null,\"defaultWorkingDir\":null,\"groupPolicy\":\"mention_only\",\"autoChunk\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultBotId").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.defaultWorkingDir").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.groupPolicy").value("mention_only"))
                .andExpect(jsonPath("$.data.autoChunk").value(true));
    }
}
