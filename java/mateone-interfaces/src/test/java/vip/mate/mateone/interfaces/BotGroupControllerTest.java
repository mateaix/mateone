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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BotGroupControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"GroupTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void botGroupMembersThreadingAndPlansFlow() throws Exception {
        String token = issueLocalToken();

        // 1. Create group
        var grpRes = mockMvc.perform(post("/api/v1/bot-groups")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Architecture Review Squad\",\"description\":\"Cross-check Rust & Java\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Architecture Review Squad"))
                .andReturn();
        String groupId = objectMapper.readTree(grpRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 2. Add members
        mockMvc.perform(post("/api/v1/bot-groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botId\":\"bot_rust\",\"role\":\"lead\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/bot-groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        // 3. Post root & threaded reply messages
        var rootMsgRes = mockMvc.perform(post("/api/v1/bot-groups/" + groupId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"senderType\":\"user\",\"contentText\":\"Kick off Phase I audit\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String rootId = objectMapper.readTree(rootMsgRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/bot-groups/" + groupId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"threadRootId\":\"" + rootId + "\",\"senderType\":\"bot\",\"senderId\":\"bot_rust\",\"contentText\":\"Cargo tests green\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/bot-groups/" + groupId + "/messages")
                        .param("threadRootId", rootId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        // 4. Create plan with steps and advance step status
        var planRes = mockMvc.perform(post("/api/v1/bot-groups/" + groupId + "/plans")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Release Checklist",
                                  "steps": [
                                    {"description": "Run arch check", "assigneeBotId": "bot_rust"},
                                    {"description": "Run mvn test", "assigneeBotId": "bot_java"}
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.steps.length()").value(2))
                .andReturn();
        JsonNode planNode = objectMapper.readTree(planRes.getResponse().getContentAsString());
        String planId = planNode.at("/data/plan/id").asText();
        String stepId = planNode.at("/data/steps/0/id").asText();

        mockMvc.perform(put("/api/v1/bot-groups/" + groupId + "/plans/" + planId + "/steps/" + stepId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"completed\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("completed"));
    }
}
