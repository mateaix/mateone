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
class WorkflowControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"DagMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void workflowDagCycleRejectionCheckpointPauseAndApprovalResume() throws Exception {
        String token = issueLocalToken();

        // Reject cyclic DAG
        mockMvc.perform(post("/api/v1/workflows")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Bad Cycle",
                                  "definitionJson": "{\\\"nodes\\\":[{\\\"id\\\":\\\"a\\\",\\\"nodeType\\\":\\\"AGENT\\\"},{\\\"id\\\":\\\"b\\\",\\\"nodeType\\\":\\\"TOOL\\\"}],\\\"edges\\\":[{\\\"from\\\":\\\"a\\\",\\\"to\\\":\\\"b\\\"},{\\\"from\\\":\\\"b\\\",\\\"to\\\":\\\"a\\\"}]}"
                                }
                                """))
                .andExpect(status().isBadRequest());

        var dagRes = mockMvc.perform(post("/api/v1/workflows")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Release Approval Pipeline",
                                  "description": "Fan-out review then human approval then deploy",
                                  "definitionJson": "{\\\"nodes\\\":[{\\\"id\\\":\\\"plan\\\",\\\"label\\\":\\\"Plan\\\",\\\"nodeType\\\":\\\"FAN_OUT\\\"},{\\\"id\\\":\\\"rust\\\",\\\"label\\\":\\\"Rust Test\\\",\\\"nodeType\\\":\\\"TOOL\\\"},{\\\"id\\\":\\\"java\\\",\\\"label\\\":\\\"Java Test\\\",\\\"nodeType\\\":\\\"TOOL\\\"},{\\\"id\\\":\\\"gate\\\",\\\"label\\\":\\\"Release Gate\\\",\\\"nodeType\\\":\\\"APPROVAL\\\"},{\\\"id\\\":\\\"ship\\\",\\\"label\\\":\\\"Deploy\\\",\\\"nodeType\\\":\\\"MERGE\\\"}],\\\"edges\\\":[{\\\"from\\\":\\\"plan\\\",\\\"to\\\":\\\"rust\\\"},{\\\"from\\\":\\\"plan\\\",\\\"to\\\":\\\"java\\\"},{\\\"from\\\":\\\"rust\\\",\\\"to\\\":\\\"gate\\\"},{\\\"from\\\":\\\"java\\\",\\\"to\\\":\\\"gate\\\"},{\\\"from\\\":\\\"gate\\\",\\\"to\\\":\\\"ship\\\"}]}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Release Approval Pipeline"))
                .andReturn();
        String dagId = objectMapper.readTree(dagRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // Start run -> pauses at 'gate' (WAITING_APPROVAL) while plan/rust/java are COMPLETED
        var runRes = mockMvc.perform(post("/api/v1/workflows/" + dagId + "/runs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.run.status").value("WAITING_APPROVAL"))
                .andExpect(jsonPath("$.data.nodeStates.plan").value("COMPLETED"))
                .andExpect(jsonPath("$.data.nodeStates.gate").value("WAITING_APPROVAL"))
                .andExpect(jsonPath("$.data.nodeStates.ship").value("PENDING"))
                .andReturn();
        String runId = objectMapper.readTree(runRes.getResponse().getContentAsString())
                .at("/data/run/id").asText();

        // Approve gate -> resumes downstream 'ship' to COMPLETED
        mockMvc.perform(post("/api/v1/workflows/runs/" + runId + "/nodes/gate/approve")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"approved\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.run.status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.nodeStates.gate").value("COMPLETED"))
                .andExpect(jsonPath("$.data.nodeStates.ship").value("COMPLETED"));

        mockMvc.perform(get("/api/v1/workflows/" + dagId + "/runs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
    }
}
