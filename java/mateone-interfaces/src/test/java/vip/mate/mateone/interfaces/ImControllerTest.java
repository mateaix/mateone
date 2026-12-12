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
class ImControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"ImDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void bindingConflictDetectionChunkedOutboundAndInboundRouting() throws Exception {
        String token = issueLocalToken();

        mockMvc.perform(get("/api/v1/im/platforms")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(7))
                .andExpect(jsonPath("$.data[?(@.adapterRegistered==false)]").isEmpty());

        var bindRes = mockMvc.perform(post("/api/v1/im/bindings")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "platform": "discord",
                                  "externalChannelId": "ch_dev_61",
                                  "sessionId": "sess_im_61",
                                  "credentials": "bot_token_demo_value"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.platform").value("discord"))
                .andExpect(jsonPath("$.data.credentialsMasked").value("********"))
                .andReturn();
        String bindingId = objectMapper.readTree(bindRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // Duplicate platform+channel conflict -> 409
        mockMvc.perform(post("/api/v1/im/bindings")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"platform\":\"discord\",\"externalChannelId\":\"ch_dev_61\"}"))
                .andExpect(status().isConflict());

        // Inbound message
        mockMvc.perform(post("/api/v1/im/bindings/" + bindingId + "/inbound")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"externalMessageId\":\"msg_1\",\"senderId\":\"usr_1\",\"contentText\":\"Run CI check\",\"syncCursor\":\"cur_10\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.direction").value("inbound"));

        // Chunked outbound message (using small maxChunkChars=20 to verify splitting)
        mockMvc.perform(post("/api/v1/im/bindings/" + bindingId + "/outbound")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"contentText\":\"Line one of reply\\nLine two of reply exceeds cap\",\"maxChunkChars\":22}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3));

        mockMvc.perform(get("/api/v1/im/bindings/" + bindingId + "/messages")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(4));

        // Toggle & Delete
        mockMvc.perform(patch("/api/v1/im/bindings/" + bindingId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false));

        mockMvc.perform(delete("/api/v1/im/bindings/" + bindingId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }
}
