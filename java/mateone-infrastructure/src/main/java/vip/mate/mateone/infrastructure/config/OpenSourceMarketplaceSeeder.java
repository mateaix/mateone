package vip.mate.mateone.infrastructure.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.marketplace.MarketplaceApplicationService;
import vip.mate.mateone.application.port.OpenSourceCatalogPort;
import vip.mate.mateone.domain.marketplace.PluginRepository;
import vip.mate.mateone.domain.marketplace.SkillRepository;

/**
 * Seeds open-source Cindy system skills and default runtime Ghost v3 plugins idempotently on non-test boot.
 */
@Component
@Profile("!test")
public class OpenSourceMarketplaceSeeder implements ApplicationRunner {

    private final OpenSourceCatalogPort openSourceCatalog;
    private final MarketplaceApplicationService marketplaceService;
    private final SkillRepository skillRepository;
    private final PluginRepository pluginRepository;
    private final ObjectMapper objectMapper;

    public OpenSourceMarketplaceSeeder(
            OpenSourceCatalogPort openSourceCatalog,
            MarketplaceApplicationService marketplaceService,
            SkillRepository skillRepository,
            PluginRepository pluginRepository,
            ObjectMapper objectMapper
    ) {
        this.openSourceCatalog = openSourceCatalog;
        this.marketplaceService = marketplaceService;
        this.skillRepository = skillRepository;
        this.pluginRepository = pluginRepository;
        this.objectMapper = objectMapper;
    }

    @Override
    public void run(ApplicationArguments args) {
        OpenSourceCatalogPort.OpenSourceCatalogView catalog = openSourceCatalog.loadCatalog();

        for (var skill : catalog.skills()) {
            if (!skill.defaultSeed()) {
                continue;
            }
            if (skillRepository.findBySlug(skill.slug()).isEmpty()) {
                try {
                    String tagsJson = objectMapper.writeValueAsString(skill.tags());
                    marketplaceService.publishSkill(
                            skill.author(),
                            new MarketplaceApplicationService.PublishSkillCommand(
                                    skill.slug(),
                                    skill.name(),
                                    skill.summary(),
                                    skill.contentMarkdown(),
                                    tagsJson,
                                    skill.author()
                            )
                    );
                } catch (Exception ignored) {
                    // Ignore duplicate slug or concurrent startup race safely
                }
            }
        }

        for (var plugin : catalog.plugins()) {
            if (!plugin.defaultSeed()) {
                continue;
            }
            if (pluginRepository.findByPluginId(plugin.pluginId()).isEmpty()) {
                try {
                    marketplaceService.installPlugin(
                            "system-seed",
                            new MarketplaceApplicationService.InstallPluginCommand(
                                    plugin.pluginId(),
                                    plugin.name(),
                                    plugin.version(),
                                    plugin.schemaVersion(),
                                    plugin.manifestJson(),
                                    true
                            )
                    );
                } catch (Exception ignored) {
                    // Ignore duplicate pluginId safely
                }
            }
        }
    }
}
