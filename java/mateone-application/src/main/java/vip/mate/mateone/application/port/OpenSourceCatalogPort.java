package vip.mate.mateone.application.port;

import java.util.List;

/**
 * Loads the bundled Cindy-adapted open-source plugins, Markdown skills, and MCP server templates.
 */
public interface OpenSourceCatalogPort {

    record CatalogPluginItem(
            String pluginId,
            String name,
            String nameZh,
            String version,
            int schemaVersion,
            String category,
            String description,
            String descriptionZh,
            String cindySource,
            String license,
            List<String> tools,
            List<String> permissions,
            boolean defaultSeed,
            String manifestJson
    ) {
    }

    record CatalogSkillItem(
            String slug,
            String name,
            String nameZh,
            String category,
            String summary,
            String summaryZh,
            String cindySource,
            String license,
            List<String> tags,
            String author,
            boolean defaultSeed,
            String contentMarkdown
    ) {
    }

    record CatalogMcpItem(
            String id,
            String name,
            String nameZh,
            String category,
            String description,
            String descriptionZh,
            String transport,
            String endpointOrCommand,
            String license,
            String envHint,
            boolean defaultSeed
    ) {
    }

    record OpenSourceCatalogView(
            List<CatalogPluginItem> plugins,
            List<CatalogSkillItem> skills,
            List<CatalogMcpItem> mcpTemplates
    ) {
    }

    OpenSourceCatalogView loadCatalog();
}
