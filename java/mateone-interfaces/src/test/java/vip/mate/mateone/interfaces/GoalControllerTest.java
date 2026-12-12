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
}
