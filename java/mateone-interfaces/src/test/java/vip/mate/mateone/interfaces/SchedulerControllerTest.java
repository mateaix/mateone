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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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

        // Normal run -> creates real automation session & captures session reference
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/trigger")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"manual\",\"precheckPassed\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("completed"))
                .andExpect(jsonPath("$.data.phase").value("executed"));

        // Edit schedule via PUT
        mockMvc.perform(put("/api/v1/schedules/" + schId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Nightly PR Audit v2",
                                  "cronExpr": "0 3 * * *",
                                  "agentKind": "claude-code",
                                  "executionMode": "script",
                                  "workspaceKind": "project",
                                  "workingDir": ".",
                                  "promptOrCommand": "echo scheduler-script-ok"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Nightly PR Audit v2"))
                .andExpect(jsonPath("$.data.executionMode").value("script"));

        // Execute real script command
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/trigger")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fireSource\":\"manual\",\"precheckPassed\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("completed"))
                .andExpect(jsonPath("$.data.outputSummary").value(org.hamcrest.Matchers.containsString("scheduler-script-ok")));

        // List runs returns all 4
        mockMvc.perform(get("/api/v1/schedules/" + schId + "/runs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(4));

        // Script capability sandbox validation
        mockMvc.perform(post("/api/v1/schedules/" + schId + "/validate-capabilities")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"capabilities\":[\"github.read\",\"shell.root\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowed").value(false))
                .andExpect(jsonPath("$.data.denied[0]").value("shell.root"));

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

    @Test
    void inboundWebhookTriggersScheduleWithoutJwtAndRejectsUnknownToken() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/schedules")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Webhook Triggered Job",
                                  "cronExpr": "*/10 * * * *",
                                  "executionMode": "script",
                                  "promptOrCommand": "echo webhook-executed-ok"
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String webhookToken = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/webhookToken").asText();

        mockMvc.perform(post("/api/v1/webhooks/" + webhookToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"source\":\"github\",\"summary\":\"pull_request synchronize\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fireSource").value("webhook"))
                .andExpect(jsonPath("$.data.status").value("completed"))
                .andExpect(jsonPath("$.data.outputSummary").value(org.hamcrest.Matchers.containsString("webhook-executed-ok")));

        mockMvc.perform(post("/api/v1/webhooks/whk_does_not_exist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isNotFound());

        // Routine event admission gate
        mockMvc.perform(post("/api/v1/schedules/admit-event")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workspaceId\":\"ws_mate\",\"eventKey\":\"pr.opened\",\"workspaceTrusted\":true,\"consentGranted\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.admitted").value(false));

        mockMvc.perform(post("/api/v1/schedules/admit-event")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workspaceId\":\"ws_mate\",\"eventKey\":\"pr.opened\",\"workspaceTrusted\":true,\"consentGranted\":true,\"nowEpochMillis\":20000,\"lastFiredAtMillis\":10000,\"cooldownMs\":5000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.admitted").value(true));
    }
}
