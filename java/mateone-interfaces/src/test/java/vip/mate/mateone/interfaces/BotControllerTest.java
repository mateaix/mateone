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
class BotControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"BotTestMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void botCrudVersioningAndMarkdownImportFlow() throws Exception {
        String token = issueLocalToken();

        // 1. Create companion bot
        var createRes = mockMvc.perform(post("/api/v1/bots")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Rust Systems Reviewer",
                                  "rolePrompt": "Strict memory safety & performance reviewer",
                                  "systemInstructions": "Always verify zero-copy invariants.",
                                  "defaultHarness": "claude-code",
                                  "defaultModel": "claude-sonnet-4-6"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Rust Systems Reviewer"))
                .andExpect(jsonPath("$.data.version").value(1))
                .andReturn();
        String botId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 2. Update increments version to 2
        mockMvc.perform(put("/api/v1/bots/" + botId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Rust Systems Reviewer v2",
                                  "systemInstructions": "Verify zero-copy and lock contention."
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.version").value(2))
                .andExpect(jsonPath("$.data.name").value("Rust Systems Reviewer v2"));

        // 3. Import bot from markdown frontmatter
        mockMvc.perform(post("/api/v1/bots/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "markdown": "---\\nname: Java DDD Architect\\nharness: agentscope\\nmodel: gpt-5.4\\n---\\nEnforce 4-layer DDD boundaries."
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Java DDD Architect"))
                .andExpect(jsonPath("$.data.defaultHarness").value("agentscope"))
                .andExpect(jsonPath("$.data.defaultModel").value("gpt-5.4"));

        // 4. List & delete
        mockMvc.perform(get("/api/v1/bots")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        mockMvc.perform(delete("/api/v1/bots/" + botId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/bots/" + botId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void clearingDefaultModelWithEmptyStringPersistsNull() throws Exception {
        String token = issueLocalToken();

        var created = mockMvc.perform(post("/api/v1/bots")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Broken Model Bot",
                                  "defaultHarness": "codex",
                                  "defaultModel": "broken-model-v0"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultModel").value("broken-model-v0"))
                .andReturn();

        String botId = objectMapper.readTree(created.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(put("/api/v1/bots/" + botId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Broken Model Bot",
                                  "defaultHarness": "codex",
                                  "defaultModel": ""
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultModel").value(org.hamcrest.Matchers.nullValue()));

        mockMvc.perform(get("/api/v1/bots/" + botId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultModel").value(org.hamcrest.Matchers.nullValue()));
    }
}
