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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class OrcaControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"OrcaDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void orcaTeamWorkerAttentionLifecycleAndReviewReceipts() throws Exception {
        String token = issueLocalToken();
        String sessionId = "sess_orca_33";

        var teamRes = mockMvc.perform(post("/api/v1/orca/teams")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_orca_33",
                                  "title": "Refactor Pipeline",
                                  "leadHarness": "claude-code"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.title").value("Refactor Pipeline"))
                .andReturn();
        String teamId = objectMapper.readTree(teamRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        var workerRes = mockMvc.perform(post("/api/v1/orca/teams/" + teamId + "/workers")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "worker-backend",
                                  "role": "implementer",
                                  "harnessKind": "codex",
                                  "modelId": "gpt-5.3-codex",
                                  "worktreePath": "/tmp/wt-backend"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.needsAttention").value(false))
                .andReturn();
        String workerId = objectMapper.readTree(workerRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 1. Worker submits done report -> needsAttention flips true
        mockMvc.perform(post("/api/v1/orca/teams/" + teamId + "/workers/" + workerId + "/report")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"done\",\"reportText\":\"Implemented domain entities\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("done"))
                .andExpect(jsonPath("$.data.needsAttention").value(true));

        // 2. Acknowledge attention -> needsAttention becomes false even while status remains done
        mockMvc.perform(post("/api/v1/orca/teams/" + teamId + "/workers/" + workerId + "/ack")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("done"))
                .andExpect(jsonPath("$.data.needsAttention").value(false));

        // 3. New report arrives after ack -> needsAttention becomes true again
        mockMvc.perform(post("/api/v1/orca/teams/" + teamId + "/workers/" + workerId + "/report")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"done\",\"reportText\":\"Fixed edge case\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.needsAttention").value(true));

        // 4. Team detail returns team and worker with computed needsAttention
        mockMvc.perform(get("/api/v1/orca/teams/" + teamId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.team.id").value(teamId))
                .andExpect(jsonPath("$.data.workers[0].id").value(workerId))
                .andExpect(jsonPath("$.data.workers[0].needsAttention").value(true));

        // 5. Record and query review start receipts
        mockMvc.perform(post("/api/v1/orca/review-receipts")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "%s",
                                  "reviewerWorkerId": "%s",
                                  "status": "started"
                                }
                                """.formatted(sessionId, workerId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.reviewerWorkerId").value(workerId));

        mockMvc.perform(get("/api/v1/orca/review-receipts?sessionId=" + sessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.reviewerWorkerId=='" + workerId + "')]").isNotEmpty());
    }
}
