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
class SchedulerControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"SchedMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void scheduleLifecyclePrecheckSkipHibernationDeferAndExecution() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/schedules")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Nightly PR Audit",
                                  "cronExpr": "0 2 * * *",
                                  "agentKind": "codex",
                                  "executionMode": "agent",
                                  "workspaceKind": "worktree",
                                  "promptOrCommand": "Inspect failing CI runs"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"))
                .andExpect(jsonPath("$.data.webhookToken").isNotEmpty())
                .andExpect(jsonPath("$.data.nextRunAt").isNumber())
                .andReturn();
        String schId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // Precheck skip
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/trigger")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"cron\",\"precheckPassed\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("skipped"))
                .andExpect(jsonPath("$.data.phase").value("precheck"));

        // Worktree hibernation defer fence
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/trigger")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"cron\",\"worktreeHibernated\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("deferred"))
                .andExpect(jsonPath("$.data.phase").value("worktree_hibernation_fence"));

        // Normal run
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/trigger")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"manual\",\"precheckPassed\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("completed"))
                .andExpect(jsonPath("$.data.phase").value("executed"));

        // List runs returns all 3
        mockMvc.perform(get("/api/v1/schedules/" + schId + "/runs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3));

        // Pause & Delete
        mockMvc.perform(patch("/api/v1/schedules/" + schId + "/status")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"paused\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("paused"));

        mockMvc.perform(delete("/api/v1/schedules/" + schId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }
}
