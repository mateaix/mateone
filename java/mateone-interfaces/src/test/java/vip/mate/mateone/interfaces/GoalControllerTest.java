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
import org.hamcrest.Matchers;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class GoalControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"GoalDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void longRunningGoalCheckpointsVerdictAndCancelLifecycle() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_goal_50",
                                  "title": "Achieve 100% Test Green",
                                  "objective": "Fix all failing integration suites",
                                  "acceptanceCriteria": "cargo test and mvn test exit 0"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"))
                .andExpect(jsonPath("$.data.progressPct").value(0))
                .andReturn();
        String goalId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/goals/" + goalId + "/checkpoint")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Rust crates green\",\"progressPct\":55}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.progressPct").value(55))
                .andExpect(jsonPath("$.data.status").value("active"));

        mockMvc.perform(post("/api/v1/goals/" + goalId + "/verdict")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"outcome\":\"achieved\",\"rationale\":\"All suites verified green\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("achieved"))
                .andExpect(jsonPath("$.data.progressPct").value(100));

        mockMvc.perform(get("/api/v1/goals?sessionId=sess_goal_50")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + goalId + "')]").isNotEmpty());
    }

    @Test
    void evaluatesDueActiveGoalsAndAdvancesNextCheckAt() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_goal_51",
                                  "title": "Continuous Lint Guard",
                                  "objective": "Keep zero lint errors",
                                  "acceptanceCriteria": "npm run lint passes",
                                  "checkIntervalMs": 1000
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString()).at("/data");
        String goalId = created.at("/id").asText();
        long dueAt = created.at("/nextCheckAt").asLong() + 5000L;

        mockMvc.perform(post("/api/v1/goals/evaluate-due")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nowEpochMillis\":" + dueAt + ",\"nextIntervalMs\":60000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + goalId + "')]").isNotEmpty());
    }

    @Test
    void patchAndDeleteGoalLifecyclePersistsNullableFields() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_goal_patch_del",
                                  "objective": "Run three review rounds",
                                  "maxTurns": 5,
                                  "budgetTokens": 10000,
                                  "noProgressLimit": 3
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"))
                .andExpect(jsonPath("$.data.maxTurns").value(5))
                .andExpect(jsonPath("$.data.budgetTokens").value(10000))
                .andExpect(jsonPath("$.data.noProgressLimit").value(3))
                .andExpect(jsonPath("$.data.turnsUsed").value(0))
                .andExpect(jsonPath("$.data.tokensUsed").value(0))
                .andExpect(jsonPath("$.data.startedAt").isNumber())
                .andReturn();
        String goalId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(patch("/api/v1/goals/" + goalId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "turnsUsed": 2,
                                  "tokensUsed": 1234,
                                  "waitingSince": 1798860000000,
                                  "usageResetAt": 1798860600000,
                                  "lastReason": "rate_limit",
                                  "status": "usageLimited"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.turnsUsed").value(2))
                .andExpect(jsonPath("$.data.tokensUsed").value(1234))
                .andExpect(jsonPath("$.data.waitingSince").value(1798860000000L))
                .andExpect(jsonPath("$.data.usageResetAt").value(1798860600000L))
                .andExpect(jsonPath("$.data.lastReason").value("rate_limit"))
                .andExpect(jsonPath("$.data.status").value("usageLimited"));

        mockMvc.perform(patch("/api/v1/goals/" + goalId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "waitingSince": null,
                                  "usageResetAt": null,
                                  "lastReason": null,
                                  "noProgressStreak": 0,
                                  "status": "active"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"))
                .andExpect(jsonPath("$.data.waitingSince").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.usageResetAt").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.lastReason").value(Matchers.nullValue()));

        mockMvc.perform(get("/api/v1/goals/" + goalId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.waitingSince").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.usageResetAt").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.lastReason").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.data.turnsUsed").value(2))
                .andExpect(jsonPath("$.data.tokensUsed").value(1234));

        mockMvc.perform(delete("/api/v1/goals/" + goalId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true));

        mockMvc.perform(get("/api/v1/goals?sessionId=sess_goal_patch_del")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());
    }

    @Test
    void creatingSecondGoalForSameSessionReplacesPreviousGoal() throws Exception {
        String token = issueLocalToken();

        var firstRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_goal_single_slot",
                                  "objective": "First objective"
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String firstId = objectMapper.readTree(firstRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        var secondRes = mockMvc.perform(post("/api/v1/goals")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_goal_single_slot",
                                  "objective": "Second objective"
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String secondId = objectMapper.readTree(secondRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/goals?sessionId=sess_goal_single_slot")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value(secondId))
                .andExpect(jsonPath("$.data[0].id").value(Matchers.not(firstId)));
    }
}
