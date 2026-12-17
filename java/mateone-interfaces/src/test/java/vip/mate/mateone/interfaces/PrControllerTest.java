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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PrControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"PrDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    private String createSession(String token, String title) throws Exception {
        var res = mockMvc.perform(post("/api/v1/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"" + title + "\",\"harnessKind\":\"codex\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .at("/data/session/id").asText();
    }

    @Test
    void attachGitHubAndGitLabPrsTrackStatusAndResolveObservations() throws Exception {
        String token = issueLocalToken();
        String sessionId = createSession(token, "PR Followup Session");

        // 1. Attach GitHub PR URL
        var ghRes = mockMvc.perform(post("/api/v1/prs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "%s",
                                  "prUrl": "https://github.com/mate-vip/mateone/pull/101/files"
                                }
                                """.formatted(sessionId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.provider").value("github"))
                .andExpect(jsonPath("$.data.repoSlug").value("mate-vip/mateone"))
                .andExpect(jsonPath("$.data.prNumber").value(101))
                .andReturn();
        String ghPrId = objectMapper.readTree(ghRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 2. Attach GitLab nested-group MR URL
        var glRes = mockMvc.perform(post("/api/v1/prs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "%s",
                                  "prUrl": "https://gitlab.com/mate/core/mateone/-/merge_requests/55"
                                }
                                """.formatted(sessionId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.provider").value("gitlab"))
                .andExpect(jsonPath("$.data.repoSlug").value("mate/core/mateone"))
                .andExpect(jsonPath("$.data.prNumber").value(55))
                .andReturn();
        String glPrId = objectMapper.readTree(glRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 3. List PRs filtered by session
        mockMvc.perform(get("/api/v1/prs?sessionId=" + sessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + ghPrId + "')]").isNotEmpty())
                .andExpect(jsonPath("$.data[?(@.id=='" + glPrId + "')]").isNotEmpty());

        // 4. Update PR status
        mockMvc.perform(patch("/api/v1/prs/" + ghPrId + "/status")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"state\":\"open\",\"ciStatus\":\"failure\",\"mergeable\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.ciStatus").value("failure"))
                .andExpect(jsonPath("$.data.mergeable").value(false));

        // 5. Record and resolve observation
        var obsRes = mockMvc.perform(post("/api/v1/prs/" + ghPrId + "/observations")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"observationType\":\"ci_failure\",\"payloadJson\":\"{\\\"job\\\":\\\"mvn-test\\\"}\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resolved").value(false))
                .andReturn();
        String obsId = objectMapper.readTree(obsRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/prs/" + ghPrId + "/observations/" + obsId + "/resolve")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resolved").value(true));

        // 6. Get PR details includes resolved observation
        mockMvc.perform(get("/api/v1/prs/" + ghPrId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pr.id").value(ghPrId))
                .andExpect(jsonPath("$.data.observations[0].resolved").value(true));

        // 7. Evaluate detects conflict + CI failure, then flips READY_TO_MERGE after resolution
        mockMvc.perform(post("/api/v1/prs/" + ghPrId + "/evaluate")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plan.requiresAgentWakeup").value(true))
                .andExpect(jsonPath("$.data.plan.priority").value("high"))
                .andExpect(jsonPath("$.data.plan.actions[0]").value("RESOLVE_MERGE_CONFLICT"))
                .andExpect(jsonPath("$.data.plan.actions[1]").value("FIX_CI_FAILURE"));

        mockMvc.perform(patch("/api/v1/prs/" + ghPrId + "/status")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"state\":\"open\",\"ciStatus\":\"success\",\"mergeable\":true}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/prs/" + ghPrId + "/evaluate")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plan.requiresAgentWakeup").value(false))
                .andExpect(jsonPath("$.data.plan.actions[0]").value("READY_TO_MERGE"));
    }

    @Test
    void autoReviewPipelineRecordsReceiptAndTriggersFollowupActions() throws Exception {
        String token = issueLocalToken();
        String sessionId = createSession(token, "AutoReview Session");

        var prRes = mockMvc.perform(post("/api/v1/prs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "%s",
                                  "prUrl": "https://github.com/mate-vip/mateone/pull/222",
                                  "state": "open",
                                  "ciStatus": "success",
                                  "mergeable": true
                                }
                                """.formatted(sessionId)))
                .andExpect(status().isOk())
                .andReturn();
        String prId = objectMapper.readTree(prRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/prs/" + prId + "/auto-review/start")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reviewerWorkerId\":\"wrk_reviewer_1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.receipt.reviewerWorkerId").value("wrk_reviewer_1"))
                .andExpect(jsonPath("$.data.receipt.status").value("started"))
                .andExpect(jsonPath("$.data.projection.status").value("in_progress"));

        mockMvc.perform(post("/api/v1/prs/" + prId + "/auto-review/complete")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"verdict\":\"changes_requested\",\"summary\":\"Add unit test for null branch\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.projection.status").value("changes_requested"))
                .andExpect(jsonPath("$.data.recordedObservation.observationType").value("review_comment"));

        mockMvc.perform(post("/api/v1/prs/" + prId + "/evaluate")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plan.requiresAgentWakeup").value(true))
                .andExpect(jsonPath("$.data.plan.actions[0]").value("ADDRESS_REVIEW_COMMENTS"));

        // Unsupported host URL returns 400 BAD_REQUEST on live sync
        var customPrRes = mockMvc.perform(post("/api/v1/prs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "%s",
                                  "prUrl": "https://git.internal.local/team/repo/pulls/9",
                                  "provider": "gitea",
                                  "repoSlug": "team/repo",
                                  "prNumber": 9
                                }
                                """.formatted(sessionId)))
                .andExpect(status().isOk())
                .andReturn();
        String customPrId = objectMapper.readTree(customPrRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/prs/" + customPrId + "/sync")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isBadRequest());
    }
}
