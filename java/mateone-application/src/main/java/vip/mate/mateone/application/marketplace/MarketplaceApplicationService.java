package vip.mate.mateone.application.marketplace;

import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.marketplace.CustomMcpServer;
import vip.mate.mateone.domain.marketplace.CustomMcpServerRepository;
import vip.mate.mateone.domain.marketplace.GhostManifestValidator;
import vip.mate.mateone.domain.marketplace.PluginRecord;
import vip.mate.mateone.domain.marketplace.PluginRepository;
import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.domain.marketplace.SkillRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class MarketplaceApplicationService {

    public record PublishSkillCommand(
            String slug,
            String name,
            String summary,
            String contentMarkdown,
            String tagsJson,
            String author
    ) {
    }

    public record InstallPluginCommand(
            String pluginId,
            String name,
            String version,
            Integer schemaVersion,
            String manifestJson,
            Boolean enabled
    ) {
    }

    public record CreateMcpServerCommand(
            String name,
            String transport,
            String endpointOrCommand,
            String envJson,
            Boolean enabled
    ) {
    }

    public record McpServerView(
            String id,
            String name,
            String transport,
            String endpointOrCommand,
            boolean hasEnvSecret,
            boolean enabled,
            long createdAt
    ) {
    }

    private final SkillRepository skillRepository;
    private final PluginRepository pluginRepository;
    private final CustomMcpServerRepository mcpServerRepository;
    private final SecretVaultPort secretVault;

    public MarketplaceApplicationService(
            SkillRepository skillRepository,
            PluginRepository pluginRepository,
            CustomMcpServerRepository mcpServerRepository,
            SecretVaultPort secretVault
    ) {
        this.skillRepository = skillRepository;
        this.pluginRepository = pluginRepository;
        this.mcpServerRepository = mcpServerRepository;
        this.secretVault = secretVault;
    }

    public SkillRecord publishSkill(String fallbackAuthor, PublishSkillCommand cmd) {
        if (cmd == null || cmd.slug() == null || cmd.slug().isBlank()
                || cmd.name() == null || cmd.name().isBlank()
                || cmd.contentMarkdown() == null || cmd.contentMarkdown().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "slug, name, and contentMarkdown are required");
        }
        String slug = cmd.slug().trim().toLowerCase();
        if (skillRepository.findBySlug(slug).isPresent()) {
            throw new DomainException(ErrorCode.CONFLICT, "Skill slug already exists: " + slug);
        }
        String author = (cmd.author() != null && !cmd.author().isBlank())
                ? cmd.author().trim()
                : (fallbackAuthor == null || fallbackAuthor.isBlank() ? "mateone" : fallbackAuthor);
        String summary = (cmd.summary() != null && !cmd.summary().isBlank())
                ? cmd.summary().trim()
                : cmd.name().trim();
        String tags = (cmd.tagsJson() == null || cmd.tagsJson().isBlank()) ? "[]" : cmd.tagsJson();
        SkillRecord record = new SkillRecord(
                UUID.randomUUID().toString(),
                slug,
                cmd.name().trim(),
                summary,
                cmd.contentMarkdown(),
                tags,
                author,
                0L,
                Instant.now().toEpochMilli()
        );
        return skillRepository.save(record);
    }

    public List<SkillRecord> listSkills(String query) {
        return (query == null || query.isBlank())
                ? skillRepository.listAll()
                : skillRepository.search(query);
    }

    public SkillRecord getSkillBySlug(String slug) {
        return skillRepository.findBySlug(slug)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + slug));
    }

    public SkillRecord installSkill(String idOrSlug) {
        SkillRecord existing = skillRepository.findById(idOrSlug)
                .or(() -> skillRepository.findBySlug(idOrSlug))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + idOrSlug));
        return skillRepository.save(existing.withDownloads(existing.downloads() + 1L));
    }

    public void deleteSkill(String id) {
        SkillRecord existing = skillRepository.findById(id)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + id));
        skillRepository.deleteById(existing.id());
    }

    public PluginRecord installPlugin(String accountId, InstallPluginCommand cmd) {
        if (cmd == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Plugin manifest payload is required");
        }
        int schemaVersion = cmd.schemaVersion() == null ? 0 : cmd.schemaVersion();
        GhostManifestValidator.validatePlugin(
                cmd.pluginId(),
                cmd.name(),
                cmd.version(),
                schemaVersion,
                cmd.manifestJson()
        );
        String normalizedPluginId = cmd.pluginId().trim();
        if (pluginRepository.findByPluginId(normalizedPluginId).isPresent()) {
            throw new DomainException(ErrorCode.CONFLICT, "Ghost plugin already installed: " + normalizedPluginId);
        }
        boolean enabled = cmd.enabled() == null || cmd.enabled();
        PluginRecord record = new PluginRecord(
                UUID.randomUUID().toString(),
                normalizedPluginId,
                cmd.name().trim(),
                cmd.version().trim(),
                schemaVersion,
                cmd.manifestJson(),
                accountId,
                enabled,
                Instant.now().toEpochMilli()
        );
        return pluginRepository.save(record);
    }

    public List<PluginRecord> listPlugins() {
        return pluginRepository.listAll();
    }

    public PluginRecord togglePlugin(String id, boolean enabled) {
        PluginRecord existing = pluginRepository.findById(id)
                .or(() -> pluginRepository.findByPluginId(id))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Plugin not found: " + id));
        return pluginRepository.save(existing.withEnabled(enabled));
    }

    public void uninstallPlugin(String id) {
        PluginRecord existing = pluginRepository.findById(id)
                .or(() -> pluginRepository.findByPluginId(id))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Plugin not found: " + id));
        pluginRepository.deleteById(existing.id());
    }

    public McpServerView registerMcpServer(String accountId, CreateMcpServerCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.endpointOrCommand() == null || cmd.endpointOrCommand().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "name, transport, and endpointOrCommand are required");
        }
        String transport = GhostManifestValidator.normalizeAndValidateTransport(cmd.transport());
        String envEncrypted = (cmd.envJson() != null && !cmd.envJson().isBlank())
                ? secretVault.encrypt(cmd.envJson())
                : null;
        boolean enabled = cmd.enabled() == null || cmd.enabled();
        CustomMcpServer saved = mcpServerRepository.save(new CustomMcpServer(
                UUID.randomUUID().toString(),
                accountId,
                cmd.name().trim(),
                transport,
                cmd.endpointOrCommand().trim(),
                envEncrypted,
                enabled,
                Instant.now().toEpochMilli()
        ));
        return toView(saved);
    }

    public List<McpServerView> listMcpServers(String accountId) {
        return mcpServerRepository.findByAccountId(accountId).stream()
                .map(MarketplaceApplicationService::toView)
                .toList();
    }

    public McpServerView toggleMcpServer(String accountId, String id, boolean enabled) {
        CustomMcpServer existing = mcpServerRepository.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "MCP server not found: " + id));
        return toView(mcpServerRepository.save(existing.withEnabled(enabled)));
    }

    public void deleteMcpServer(String accountId, String id) {
        CustomMcpServer existing = mcpServerRepository.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "MCP server not found: " + id));
        mcpServerRepository.deleteByIdAndAccountId(existing.id(), accountId);
    }

    private static McpServerView toView(CustomMcpServer s) {
        return new McpServerView(
                s.id(),
                s.name(),
                s.transport(),
                s.endpointOrCommand(),
                s.envEncrypted() != null && !s.envEncrypted().isBlank(),
                s.enabled(),
                s.createdAt()
        );
    }
}
