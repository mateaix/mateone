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
class SessionControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"SessionTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void sessionLifecycleInboxGroupingAndAtomicConditionalHandled() throws Exception {
        String token = issueLocalToken();

        // 1. Create IM-bound session
        var createRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Feishu PR Review",
                                  "harnessKind": "claude-code",
                                  "modelId": "claude-sonnet-4-6",
                                  "imInboxBound": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.inboxSection").value("inbox"))
                .andReturn();

        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString());
        String sessionId = created.at("/data/session/id").asText();
        String staleActivityAt = created.at("/data/session/lastActivityAt").asText();

        // 2. Append user & assistant messages (advances lastActivityAt)
        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"user\",\"contentText\":\"Review PR #42\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(1));

        Thread.sleep(5);

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"assistant\",\"contentText\":\"LGTM with 1 nit\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(2));

        // 3. Stale expectedLastActivityAt MUST be rejected atomically
        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/inbox-handled")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedLastActivityAt\":\"" + staleActivityAt + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.applied").value(false))
                .andExpect(jsonPath("$.data.reason").value("stale_last_activity_at"));

        // 4. Current lastActivityAt succeeds and moves IM-bound task to archived
        var detailRes = mockMvc.perform(get("/api/v1/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.messages.length()").value(2))
                .andReturn();
        String currentActivityAt = objectMapper.readTree(detailRes.getResponse().getContentAsString())
                .at("/data/session/session/lastActivityAt").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/inbox-handled")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedLastActivityAt\":\"" + currentActivityAt + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.applied").value(true))
                .andExpect(jsonPath("$.data.session.inboxSection").value("archived"));

        // 5. Grouped inbox reflects archived section
        mockMvc.perform(get("/api/v1/sessions/inbox")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.archived[?(@.session.id=='" + sessionId + "')]").exists());

        // 6. Rename, Snooze & delete
        mockMvc.perform(patch("/api/v1/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Renamed PR Review\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.session.title").value("Renamed PR Review"))
                .andExpect(jsonPath("$.data.session.metadataJson").value("{\"customTitleLocked\":true}"));

        mockMvc.perform(patch("/api/v1/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"   \"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/snooze")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.inboxSection").value("snoozed"));

        mockMvc.perform(delete("/api/v1/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void handoffSearchTagsAndPublicShareLinkFlow() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Refactor Rope Engine\",\"harnessKind\":\"claude-code\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String sessionId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"user\",\"contentText\":\"Optimize Zed-inspired RopeBuffer chunking\"}"))
                .andExpect(status().isOk());

        // Cross-harness handoff claude-code -> codex
        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/handoff")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetHarness\":\"codex\",\"summaryText\":\"Handing off to Codex for benchmarks\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fromHarness").value("claude-code"))
                .andExpect(jsonPath("$.data.toHarness").value("codex"));

        mockMvc.perform(get("/api/v1/sessions/" + sessionId + "/handoffs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        // Full-text message search
        mockMvc.perform(get("/api/v1/sessions/search")
                        .param("q", "RopeBuffer")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        // Task tags create + attach
        var tagRes = mockMvc.perform(post("/api/v1/sessions/tags")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"perf\",\"color\":\"#10b981\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String tagId = objectMapper.readTree(tagRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/tags")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tagId\":\"" + tagId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].name").value("perf"));

        // Public share link accessible WITHOUT Authorization header
        var shareRes = mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/shares")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"visibility\":\"link\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String shareToken = objectMapper.readTree(shareRes.getResponse().getContentAsString())
                .at("/data/shareToken").asText();

        mockMvc.perform(get("/api/v1/shares/" + shareToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Refactor Rope Engine"))
                .andExpect(jsonPath("$.data.harnessKind").value("codex"))
                .andExpect(jsonPath("$.data.messages.length()").value(1));
    }

    @Test
    void executeTurnRoutesToRustHarnessAndAgentScopeSpringAiBridge() throws Exception {
        String token = issueLocalToken();

        var ccRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Claude Turn\",\"harnessKind\":\"claude-code\",\"modelId\":\"claude-sonnet-4-6\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String ccId = objectMapper.readTree(ccRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + ccId + "/turns")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"Audit Rust bridge latency\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.userMessage.seq").value(1))
                .andExpect(jsonPath("$.data.assistantMessage.seq").value(2))
                .andExpect(jsonPath("$.data.execution.harnessKind").value("claude-code"));

        var asRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"AgentScope Turn\",\"harnessKind\":\"agentscope\",\"modelId\":\"gpt-5\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String asId = objectMapper.readTree(asRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + asId + "/turns")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"Synthesize DDD review\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.execution.harnessKind").value("agentscope"))
                .andExpect(jsonPath("$.data.assistantMessage.contentText").isNotEmpty());

        mockMvc.perform(get("/api/v1/sessions/" + asId + "/stream")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void subagentRunsAndOrderedTranscriptPersistence() throws Exception {
        String token = issueLocalToken();
        var sessRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Parent Session\",\"harnessKind\":\"claude-code\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String sessionId = objectMapper.readTree(sessRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        var runRes = mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/subagents")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "role": "reviewer",
                                  "harnessKind": "codex",
                                  "modelId": "gpt-5.3-codex",
                                  "prompt": "Audit security boundaries"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("running"))
                .andReturn();
        String runId = objectMapper.readTree(runRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/subagents/" + runId + "/transcript")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"tool\",\"content\":\"Scanned JwtAuthFilter.java\",\"toolName\":\"read_file\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(1));

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/subagents/" + runId + "/transcript")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"assistant\",\"content\":\"No bypass vectors found.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(2));

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/subagents/" + runId + "/complete")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"completed\",\"summary\":\"Clean security review\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("completed"))
                .andExpect(jsonPath("$.data.summary").value("Clean security review"));

        mockMvc.perform(get("/api/v1/sessions/" + sessionId + "/subagents/" + runId + "/transcript")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].seq").value(1))
                .andExpect(jsonPath("$.data[1].seq").value(2));
    }

    @Test
    void truncateMessagesSupportsInPlaceRegenerateAndCloudUnconfiguredGuidance() throws Exception {
        String token = issueLocalToken();
        var sessRes = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Regen Test\",\"harnessKind\":\"claude-code\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String sessionId = objectMapper.readTree(sessRes.getResponse().getContentAsString())
                .at("/data/session/id").asText();

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"user\",\"contentText\":\"Question 1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(1));

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"assistant\",\"contentText\":\"Old answer 1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.seq").value(2));

        // Truncate seq >= 2 and re-execute turn with skipUserAppend=true
        mockMvc.perform(delete("/api/v1/sessions/" + sessionId + "/messages")
                        .param("fromSeq", "2")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(1));

        mockMvc.perform(post("/api/v1/sessions/" + sessionId + "/turns")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"Question 1\",\"modelId\":\"deepseek-chat\",\"providerId\":\"mateone-cloud\",\"skipUserAppend\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.execution.engine").value("cloud-unconfigured"))
                .andExpect(jsonPath("$.data.userMessage.seq").value(1))
                .andExpect(jsonPath("$.data.assistantMessage.seq").value(2));

        mockMvc.perform(get("/api/v1/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.messages.length()").value(2))
                .andExpect(jsonPath("$.data.messages[0].role").value("user"))
                .andExpect(jsonPath("$.data.messages[1].role").value("assistant"));
    }
}
