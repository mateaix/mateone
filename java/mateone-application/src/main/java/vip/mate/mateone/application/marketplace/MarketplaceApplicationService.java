package vip.mate.mateone.application.marketplace;

import vip.mate.mateone.application.port.OpenSourceCatalogPort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.marketplace.CustomMcpServer;
import vip.mate.mateone.domain.marketplace.CustomMcpServerRepository;
import vip.mate.mateone.domain.marketplace.GhostCard;
import vip.mate.mateone.domain.marketplace.GhostCardRepository;
import vip.mate.mateone.domain.marketplace.GhostManifestValidator;
import vip.mate.mateone.domain.marketplace.McpAppViewState;
import vip.mate.mateone.domain.marketplace.McpAppViewStateRepository;
import vip.mate.mateone.domain.marketplace.PluginRecord;
import vip.mate.mateone.domain.marketplace.PluginRepository;
import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.domain.marketplace.SkillRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Map;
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

    public record UpdateMcpServerCommand(
            String name,
            String transport,
            String endpointOrCommand,
            String envJson,
            Boolean clearEnvSecret,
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

    public record CreateGhostCardCommand(
            String sessionId,
            String pluginId,
            String cardJson
    ) {
    }

    public record GhostCardActionCommand(
            String action,
            String status
    ) {
    }

    public record UpsertMcpViewStateCommand(
            String sessionId,
            String pluginId,
            String viewKey,
            String stateJson
    ) {
    }

    private final SkillRepository skillRepository;
    private final PluginRepository pluginRepository;
    private final CustomMcpServerRepository mcpServerRepository;
    private final GhostCardRepository ghostCardRepository;
    private final McpAppViewStateRepository viewStateRepository;
    private final SecretVaultPort secretVault;
    private final OpenSourceCatalogPort openSourceCatalog;

    public MarketplaceApplicationService(
            SkillRepository skillRepository,
            PluginRepository pluginRepository,
            CustomMcpServerRepository mcpServerRepository,
            GhostCardRepository ghostCardRepository,
            McpAppViewStateRepository viewStateRepository,
            SecretVaultPort secretVault,
            OpenSourceCatalogPort openSourceCatalog
    ) {
        this.skillRepository = skillRepository;
        this.pluginRepository = pluginRepository;
        this.mcpServerRepository = mcpServerRepository;
        this.ghostCardRepository = ghostCardRepository;
        this.viewStateRepository = viewStateRepository;
        this.secretVault = secretVault;
        this.openSourceCatalog = openSourceCatalog;
    }

    public OpenSourceCatalogPort.OpenSourceCatalogView getOpenSourceCatalog() {
        return openSourceCatalog.loadCatalog();
    }

    public SkillRecord publishSkill(String fallbackAuthor, PublishSkillCommand cmd) {
        return publishSkill(fallbackAuthor, fallbackAuthor, cmd);
    }

    public SkillRecord publishSkill(String ownerAccountId, String fallbackAuthor, PublishSkillCommand cmd) {
        if (cmd == null || cmd.slug() == null || cmd.slug().isBlank()
                || cmd.name() == null || cmd.name().isBlank()
                || cmd.contentMarkdown() == null || cmd.contentMarkdown().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.marketplace.skill_fields_required",
                    "slug, name, and contentMarkdown are required");
        }
        String slug = cmd.slug().trim().toLowerCase();
        if (skillRepository.findBySlug(slug).isPresent()) {
            throw new DomainException(
                    ErrorCode.CONFLICT,
                    "error.marketplace.skill_slug_exists",
                    Map.of("slug", slug),
                    "Skill slug already exists: " + slug);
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
                Instant.now().toEpochMilli(),
                ownerAccountId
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
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.skill_not_found",
                        Map.of("id", String.valueOf(slug)),
                        "Skill not found: " + slug));
    }

    public SkillRecord installSkill(String idOrSlug) {
        SkillRecord existing = skillRepository.findById(idOrSlug)
                .or(() -> skillRepository.findBySlug(idOrSlug))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.skill_not_found",
                        Map.of("id", String.valueOf(idOrSlug)),
                        "Skill not found: " + idOrSlug));
        return skillRepository.save(existing.withDownloads(existing.downloads() + 1L));
    }

    public void deleteSkill(String id) {
        SkillRecord existing = skillRepository.findById(id)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.skill_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Skill not found: " + id));
        skillRepository.deleteById(existing.id());
    }

    public void deleteSkill(String actorAccountId, String actorRole, boolean isLocalSkip, String id) {
        SkillRecord existing = skillRepository.findById(id)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.skill_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Skill not found: " + id));
        requireOwnershipOrAdmin(actorAccountId, actorRole, isLocalSkip, existing.ownerAccountId());
        skillRepository.deleteById(existing.id());
    }

    public PluginRecord installPlugin(String accountId, InstallPluginCommand cmd) {
        if (cmd == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.marketplace.plugin_payload_required",
                    "Plugin manifest payload is required");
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
            throw new DomainException(
                    ErrorCode.CONFLICT,
                    "error.marketplace.ghost_plugin_exists",
                    Map.of("pluginId", normalizedPluginId),
                    "Ghost plugin already installed: " + normalizedPluginId);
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
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.plugin_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Plugin not found: " + id));
        return pluginRepository.save(existing.withEnabled(enabled));
    }

    public PluginRecord togglePlugin(String actorAccountId, String actorRole, boolean isLocalSkip, String id, boolean enabled) {
        PluginRecord existing = pluginRepository.findById(id)
                .or(() -> pluginRepository.findByPluginId(id))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.plugin_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Plugin not found: " + id));
        requireOwnershipOrAdmin(actorAccountId, actorRole, isLocalSkip, existing.installedByAccountId());
        return pluginRepository.save(existing.withEnabled(enabled));
    }

    public void uninstallPlugin(String id) {
        PluginRecord existing = pluginRepository.findById(id)
                .or(() -> pluginRepository.findByPluginId(id))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.plugin_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Plugin not found: " + id));
        pluginRepository.deleteById(existing.id());
    }

    public void uninstallPlugin(String actorAccountId, String actorRole, boolean isLocalSkip, String id) {
        PluginRecord existing = pluginRepository.findById(id)
                .or(() -> pluginRepository.findByPluginId(id))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.plugin_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Plugin not found: " + id));
        requireOwnershipOrAdmin(actorAccountId, actorRole, isLocalSkip, existing.installedByAccountId());
        pluginRepository.deleteById(existing.id());
    }

    private static void requireOwnershipOrAdmin(
            String actorAccountId,
            String actorRole,
            boolean isLocalSkip,
            String ownerAccountId
    ) {
        if ("admin".equalsIgnoreCase(actorRole)) {
            return;
        }
        if (ownerAccountId != null && !ownerAccountId.isBlank() && ownerAccountId.equals(actorAccountId)) {
            return;
        }
        if ((ownerAccountId == null || ownerAccountId.isBlank()) && isLocalSkip) {
            return;
        }
        throw new DomainException(
                ErrorCode.FORBIDDEN,
                "error.marketplace.not_owner",
                "Only the resource owner or an administrator can perform this action"
        );
    }

    public McpServerView registerMcpServer(String accountId, CreateMcpServerCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.endpointOrCommand() == null || cmd.endpointOrCommand().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.marketplace.mcp_fields_required",
                    "name, transport, and endpointOrCommand are required");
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
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.mcp_not_found",
                        Map.of("id", String.valueOf(id)),
                        "MCP server not found: " + id));
        return toView(mcpServerRepository.save(existing.withEnabled(enabled)));
    }

    public McpServerView updateMcpServer(String accountId, String id, UpdateMcpServerCommand cmd) {
        CustomMcpServer existing = mcpServerRepository.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.mcp_not_found",
                        Map.of("id", String.valueOf(id)),
                        "MCP server not found: " + id));
        if (cmd == null) {
            return toView(existing);
        }
        String name = (cmd.name() != null && !cmd.name().isBlank()) ? cmd.name().trim() : existing.name();
        String transport = (cmd.transport() != null && !cmd.transport().isBlank())
                ? GhostManifestValidator.normalizeAndValidateTransport(cmd.transport())
                : existing.transport();
        String endpoint = (cmd.endpointOrCommand() != null && !cmd.endpointOrCommand().isBlank())
                ? cmd.endpointOrCommand().trim()
                : existing.endpointOrCommand();
        String envEncrypted;
        if (Boolean.TRUE.equals(cmd.clearEnvSecret())) {
            envEncrypted = null;
        } else if (cmd.envJson() != null && !cmd.envJson().isBlank()) {
            envEncrypted = secretVault.encrypt(cmd.envJson());
        } else {
            envEncrypted = existing.envEncrypted();
        }
        boolean enabled = cmd.enabled() != null ? cmd.enabled() : existing.enabled();
        CustomMcpServer saved = mcpServerRepository.save(new CustomMcpServer(
                existing.id(),
                existing.accountId(),
                name,
                transport,
                endpoint,
                envEncrypted,
                enabled,
                existing.createdAt()
        ));
        return toView(saved);
    }

    public void deleteMcpServer(String accountId, String id) {
        CustomMcpServer existing = mcpServerRepository.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.mcp_not_found",
                        Map.of("id", String.valueOf(id)),
                        "MCP server not found: " + id));
        mcpServerRepository.deleteByIdAndAccountId(existing.id(), accountId);
    }

    public GhostCard createGhostCard(CreateGhostCardCommand cmd) {
        if (cmd == null || cmd.sessionId() == null || cmd.sessionId().isBlank()
                || cmd.pluginId() == null || cmd.pluginId().isBlank()
                || cmd.cardJson() == null || cmd.cardJson().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.marketplace.ghost_card_fields_required",
                    "sessionId, pluginId, and cardJson are required");
        }
        return ghostCardRepository.save(new GhostCard(
                UUID.randomUUID().toString(),
                cmd.sessionId().trim(),
                cmd.pluginId().trim(),
                cmd.cardJson(),
                "active",
                Instant.now().toEpochMilli()
        ));
    }

    public List<GhostCard> listGhostCards(String sessionId) {
        return ghostCardRepository.findBySessionId(sessionId);
    }

    public GhostCard dispatchGhostCardAction(String id, GhostCardActionCommand cmd) {
        GhostCard existing = ghostCardRepository.findById(id)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.marketplace.ghost_card_not_found",
                        Map.of("id", String.valueOf(id)),
                        "Ghost card not found: " + id));
        String nextStatus = (cmd != null && cmd.status() != null && !cmd.status().isBlank())
                ? cmd.status().trim()
                : ((cmd != null && cmd.action() != null && !cmd.action().isBlank())
                        ? cmd.action().trim()
                        : "resolved");
        return ghostCardRepository.save(existing.withStatus(nextStatus));
    }

    public McpAppViewState upsertMcpViewState(UpsertMcpViewStateCommand cmd) {
        if (cmd == null || cmd.sessionId() == null || cmd.sessionId().isBlank()
                || cmd.pluginId() == null || cmd.pluginId().isBlank()
                || cmd.viewKey() == null || cmd.viewKey().isBlank()
                || cmd.stateJson() == null || cmd.stateJson().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.marketplace.plugin_state_fields_required",
                    "sessionId, pluginId, viewKey, and stateJson are required");
        }
        String sessionId = cmd.sessionId().trim();
        String pluginId = cmd.pluginId().trim();
        String viewKey = cmd.viewKey().trim();
        String rowId = viewStateRepository.findBySessionPluginView(sessionId, pluginId, viewKey)
                .map(McpAppViewState::id)
                .orElseGet(() -> UUID.randomUUID().toString());
        return viewStateRepository.save(new McpAppViewState(
                rowId,
                sessionId,
                pluginId,
                viewKey,
                cmd.stateJson(),
                Instant.now().toEpochMilli()
        ));
    }

    public List<McpAppViewState> listMcpViewStates(String sessionId) {
        return viewStateRepository.findBySessionId(sessionId);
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
