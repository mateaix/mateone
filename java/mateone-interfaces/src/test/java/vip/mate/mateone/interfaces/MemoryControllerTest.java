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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MemoryControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"MemDevMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void scopedMemoryCrudAndValidation() throws Exception {
        String token = issueLocalToken();

        var res = mockMvc.perform(post("/api/v1/memory")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "scope": "project",
                                  "scopeId": "repo_mateone",
                                  "title": "Jackson 3 Optional Field Rule",
                                  "content": "Always use boxed Boolean and Integer on Spring Boot 4.2 RequestBody records.",
                                  "tagsJson": "[\\\"java\\\",\\\"jackson3\\\"]",
                                  "importance": 9
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("project"))
                .andExpect(jsonPath("$.data.importance").value(9))
                .andReturn();
        String memId = objectMapper.readTree(res.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/memory?scope=project&scopeId=repo_mateone")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + memId + "')]").isNotEmpty());

        mockMvc.perform(put("/api/v1/memory/" + memId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"importance\":10,\"content\":\"Use boxed Boolean/Integer/Long on Spring Boot 4.2 DTOs.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.importance").value(10));

        mockMvc.perform(delete("/api/v1/memory/" + memId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/memory?scope=project&scopeId=repo_mateone")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + memId + "')]").isEmpty());
    }
}
