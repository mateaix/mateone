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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MemoryControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"MemDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void scopedMemoryCrudAndValidation() throws Exception {
        String token = issueLocalToken();

        var res = mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "scope": "project",
                                  "scopeId": "repo_mateone",
                                  "title": "Jackson 3 Optional Field Rule",
                                  "content": "Always use boxed Boolean and Integer on Spring Boot 4.2 RequestBody records.",
                                  "tagsJson": "[\\\"java\\\",\\\"jackson3\\\"]",
                                  "importance": 9
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("project"))
                .andExpect(jsonPath("$.data.importance").value(9))
                .andReturn();
        String memId = objectMapper.readTree(res.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/memory?scope=project&scopeId=repo_mateone")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + memId + "')]").isNotEmpty());

        mockMvc.perform(put("/api/v1/memory/" + memId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"importance\":10,\"content\":\"Use boxed Boolean/Integer/Long on Spring Boot 4.2 DTOs.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.importance").value(10));

        mockMvc.perform(delete("/api/v1/memory/" + memId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/memory?scope=project&scopeId=repo_mateone")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + memId + "')]").isEmpty());
    }

    @Test
    void hybridSearchRanksRelevantMemoryFirst() throws Exception {
        String token = issueLocalToken();

        mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"project\",\"title\":\"UI Theme Tokens\",\"content\":\"Use Tailwind CSS dark variables\",\"importance\":5}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"project\",\"title\":\"SSH Relay Tunnel\",\"content\":\"Parse ssh config and frame NDJSON RPC packets\",\"importance\":7}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/memory/search?q=NDJSON+ssh+tunnel&scope=project")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].entry.title").value("SSH Relay Tunnel"))
                .andExpect(jsonPath("$.data[0].score").isNumber());
    }

    @Test
    void markdownImportExportAndDuplicateConsolidation() throws Exception {
        String token = issueLocalToken();

        String md = "## [session] Retry Rule\\nimportance: 6\\ntags: [\\\"retry\\\"]\\n\\nBackoff exponentially on 429 rate limits.\\n";
        mockMvc.perform(post("/api/v1/memory/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"session\",\"scopeId\":\"sess_cons_54\",\"markdown\":\"" + md + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].title").value("Retry Rule"));

        // Import identical duplicate into same scopeId and consolidate
        mockMvc.perform(post("/api/v1/memory/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"session\",\"scopeId\":\"sess_cons_54\",\"markdown\":\"" + md + "\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/memory/consolidate?scope=session&scopeId=sess_cons_54")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scanned").value(2))
                .andExpect(jsonPath("$.data.mergedRemoved").value(1))
                .andExpect(jsonPath("$.data.remaining").value(1));

        mockMvc.perform(get("/api/v1/memory/export?scope=session")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").value(org.hamcrest.Matchers.containsString("Retry Rule")));
    }

    @Test
    void learnEndpointCapturesSelfImprovementRule() throws Exception {
        String token = issueLocalToken();

        mockMvc.perform(post("/api/v1/memory/learn")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sourceSessionId": "sess_learn_59",
                                  "scope": "project",
                                  "scopeId": "repo_mateone",
                                  "ruleSummary": "Avoid mixing primitive long with boxed Long in Java ternaries",
                                  "correction": "Always wrap with Long.valueOf or use if/else when nullable."
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.importance").value(8))
                .andExpect(jsonPath("$.data.tagsJson").value("[\"learn\",\"self-improvement\"]"));
    }

    @Test
    void graphEdgesTemporalDecayAndGraphSearchWork() throws Exception {
        String token = issueLocalToken();

        var m1 = mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"project\",\"title\":\"Rust Bridge Circuit\",\"content\":\"Circuit breaker EWMA trips after 3 errors\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String id1 = objectMapper.readTree(m1.getResponse().getContentAsString()).at("/data/id").asText();

        var m2 = mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"project\",\"title\":\"Fallback Recovery\",\"content\":\"Cooldown recovers via half open state\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String id2 = objectMapper.readTree(m2.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/memory/edges")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sourceMemoryId\":\"" + id1 + "\",\"targetMemoryId\":\"" + id2 + "\",\"relation\":\"DEPENDS_ON\",\"weight\":1.5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.relation").value("DEPENDS_ON"));

        mockMvc.perform(get("/api/v1/memory/graph")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.edges.length()").value(1));

        mockMvc.perform(get("/api/v1/memory/graph-search?q=Circuit+breaker+EWMA&halfLifeDays=30")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].entry.id").value(id1));
    }

    @Test
    void distillsCrossSessionKnowledgeWithSequentialEdges() throws Exception {
        String token = issueLocalToken();

        var sessRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Distill Session\",\"harnessKind\":\"codex\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String sessionId = objectMapper.readTree(sessRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"user\",\"contentText\":\"Decision: Always run python3 scripts/check_architecture.py before git commit.\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"assistant\",\"contentText\":\"Rule: Keep Flyway SQL migrations compatible with H2 PostgreSQL mode.\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/memory/distill")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionId\":\"" + sessionId + "\",\"maxInsights\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.createdCount").value(2));
    }
}
