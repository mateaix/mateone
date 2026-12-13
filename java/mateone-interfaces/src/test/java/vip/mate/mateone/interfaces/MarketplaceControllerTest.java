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
class MarketplaceControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"MarketMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void skillHubPublishSearchInstallAndDeleteLifecycle() throws Exception {
        String token = issueLocalToken();

        var createRes = mockMvc.perform(post("/api/v1/skills")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "slug": "code-review-checklist",
                                  "name": "Code Review Checklist",
                                  "summary": "Structured PR security & architecture checklist",
                                  "contentMarkdown": "# Code Review\\n- Verify tests\\n- Verify authz",
                                  "tagsJson": "[\\\"review\\\",\\\"security\\\"]",
                                  "author": "mateone-team"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.slug").value("code-review-checklist"))
                .andExpect(jsonPath("$.data.downloads").value(0))
                .andReturn();
        String skillId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/skills?q=checklist")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        mockMvc.perform(post("/api/v1/skills/" + skillId + "/install")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.downloads").value(1));

        mockMvc.perform(delete("/api/v1/skills/" + skillId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/skills/code-review-checklist")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void ghostPluginManifestV3ValidationAndCustomMcpServerLifecycle() throws Exception {
        String token = issueLocalToken();

        // Reject schemaVersion != 3 and Windows reserved id
        mockMvc.perform(post("/api/v1/plugins")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "pluginId": "con",
                                  "name": "Bad",
                                  "version": "1.0.0",
                                  "schemaVersion": 2,
                                  "manifestJson": "{}"
                                }
                                """))
                .andExpect(status().isBadRequest());

        var pluginRes = mockMvc.perform(post("/api/v1/plugins")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "pluginId": "kanban-ghost",
                                  "name": "Kanban Ghost",
                                  "version": "3.1.0",
                                  "schemaVersion": 3,
                                  "manifestJson": "{\\\"id\\\":\\\"kanban-ghost\\\",\\\"schemaVersion\\\":3}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pluginId").value("kanban-ghost"))
                .andExpect(jsonPath("$.data.enabled").value(true))
                .andReturn();
        String pluginRowId = objectMapper.readTree(pluginRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(patch("/api/v1/plugins/" + pluginRowId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false));

        var mcpRes = mockMvc.perform(post("/api/v1/mcp/servers")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Local Postgres MCP",
                                  "transport": "stdio",
                                  "endpointOrCommand": "npx -y @modelcontextprotocol/server-postgres",
                                  "envJson": "{\\\"PGPASSWORD\\\":\\\"secret\\\"}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasEnvSecret").value(true))
                .andReturn();
        String mcpId = objectMapper.readTree(mcpRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(get("/api/v1/mcp/servers")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        mockMvc.perform(delete("/api/v1/mcp/servers/" + mcpId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/plugins/" + pluginRowId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void ghostCardsAndMcpAppViewStateLifecycle() throws Exception {
        String token = issueLocalToken();

        var cardRes = mockMvc.perform(post("/api/v1/ghost-cards")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_gc_73",
                                  "pluginId": "kanban-ghost",
                                  "cardJson": "{\\\"title\\\":\\\"Sprint Board\\\"}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("active"))
                .andReturn();
        String cardId = objectMapper.readTree(cardRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/ghost-cards/" + cardId + "/action")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"approve\",\"status\":\"approved\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        mockMvc.perform(get("/api/v1/ghost-cards?sessionId=sess_gc_73")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        mockMvc.perform(put("/api/v1/mcp/view-states")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_gc_73",
                                  "pluginId": "kanban-ghost",
                                  "viewKey": "board",
                                  "stateJson": "{\\\"filter\\\":\\\"open\\\"}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.viewKey").value("board"));

        mockMvc.perform(put("/api/v1/mcp/view-states")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sessionId": "sess_gc_73",
                                  "pluginId": "kanban-ghost",
                                  "viewKey": "board",
                                  "stateJson": "{\\\"filter\\\":\\\"done\\\"}"
                                }
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/mcp/view-states?sessionId=sess_gc_73")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
    }

    @Test
    void openSourceCindyCatalogListsAndInstallsCleanly() throws Exception {
        String token = issueLocalToken();

        var catRes = mockMvc.perform(get("/api/v1/marketplace/catalog")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plugins.length()").value(12))
                .andExpect(jsonPath("$.data.skills.length()").value(10))
                .andExpect(jsonPath("$.data.mcpTemplates.length()").value(8))
                .andReturn();

        JsonNode catalog = objectMapper.readTree(catRes.getResponse().getContentAsString()).path("data");
        JsonNode githubPlugin = null;
        for (JsonNode p : catalog.path("plugins")) {
            if ("mateone-github-pr".equals(p.path("pluginId").asText())) {
                githubPlugin = p;
                break;
            }
        }
        assert githubPlugin != null;
        final JsonNode targetPlugin = githubPlugin;

        String pluginBody = objectMapper.writeValueAsString(java.util.Map.of(
                "pluginId", targetPlugin.path("pluginId").asText(),
                "name", targetPlugin.path("name").asText(),
                "version", targetPlugin.path("version").asText(),
                "schemaVersion", targetPlugin.path("schemaVersion").asInt(),
                "manifestJson", targetPlugin.path("manifestJson").asText(),
                "enabled", true
        ));

        var installedRes = mockMvc.perform(post("/api/v1/plugins")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pluginBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pluginId").value("mateone-github-pr"))
                .andReturn();

        String installedRowId = objectMapper.readTree(installedRes.getResponse().getContentAsString())
                .at("/data/id").asText();
        mockMvc.perform(delete("/api/v1/plugins/" + installedRowId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }
}
