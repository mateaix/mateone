package vip.mate.mateone.infrastructure.marketplace;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.OpenSourceCatalogPort;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@Component
public class ClasspathOpenSourceCatalogAdapter implements OpenSourceCatalogPort {

    private final ObjectMapper objectMapper;
    private volatile OpenSourceCatalogView cachedCatalog;

    public ClasspathOpenSourceCatalogAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public OpenSourceCatalogView loadCatalog() {
        if (cachedCatalog != null) {
            return cachedCatalog;
        }
        try (InputStream is = ClasspathOpenSourceCatalogAdapter.class
                .getResourceAsStream("/catalog/cindy_opensource_marketplace.json")) {
            if (is == null) {
                return new OpenSourceCatalogView(List.of(), List.of(), List.of());
            }
            JsonNode root = objectMapper.readTree(is);
            List<CatalogPluginItem> plugins = new ArrayList<>();
            for (JsonNode p : root.path("plugins")) {
                plugins.add(new CatalogPluginItem(
                        p.path("pluginId").asText(),
                        p.path("name").asText(),
                        p.path("nameZh").asText(p.path("name").asText()),
                        p.path("version").asText("1.0.0"),
                        p.path("schemaVersion").asInt(3),
                        p.path("category").asText("runtime"),
                        p.path("description").asText(""),
                        p.path("descriptionZh").asText(""),
                        p.path("cindySource").asText(""),
                        p.path("license").asText("Apache-2.0"),
                        readStringArray(p.path("tools")),
                        readStringArray(p.path("permissions")),
                        p.path("defaultSeed").asBoolean(false),
                        p.path("manifestJson").asText("{}")
                ));
            }

            List<CatalogSkillItem> skills = new ArrayList<>();
            for (JsonNode s : root.path("skills")) {
                skills.add(new CatalogSkillItem(
                        s.path("slug").asText(),
                        s.path("name").asText(),
                        s.path("nameZh").asText(s.path("name").asText()),
                        s.path("category").asText("system"),
                        s.path("summary").asText(""),
                        s.path("summaryZh").asText(""),
                        s.path("cindySource").asText(""),
                        s.path("license").asText("Apache-2.0"),
                        readStringArray(s.path("tags")),
                        s.path("author").asText("mateone-opensource"),
                        s.path("defaultSeed").asBoolean(false),
                        s.path("contentMarkdown").asText("")
                ));
            }

            List<CatalogMcpItem> mcps = new ArrayList<>();
            for (JsonNode m : root.path("mcpTemplates")) {
                mcps.add(new CatalogMcpItem(
                        m.path("id").asText(),
                        m.path("name").asText(),
                        m.path("nameZh").asText(m.path("name").asText()),
                        m.path("category").asText("runtime"),
                        m.path("description").asText(""),
                        m.path("descriptionZh").asText(""),
                        m.path("transport").asText("stdio"),
                        m.path("endpointOrCommand").asText(""),
                        m.path("license").asText("MIT"),
                        m.path("envHint").asText(""),
                        m.path("defaultSeed").asBoolean(false)
                ));
            }

            cachedCatalog = new OpenSourceCatalogView(
                    List.copyOf(plugins),
                    List.copyOf(skills),
                    List.copyOf(mcps)
            );
            return cachedCatalog;
        } catch (Exception e) {
            return new OpenSourceCatalogView(List.of(), List.of(), List.of());
        }
    }

    private static List<String> readStringArray(JsonNode arr) {
        List<String> out = new ArrayList<>();
        if (arr != null && arr.isArray()) {
            for (JsonNode item : arr) {
                if (item.isTextual()) {
                    out.add(item.asText());
                }
            }
        }
        return List.copyOf(out);
    }
}
