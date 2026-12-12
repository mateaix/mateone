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

        // 6. Snooze & delete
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
}
