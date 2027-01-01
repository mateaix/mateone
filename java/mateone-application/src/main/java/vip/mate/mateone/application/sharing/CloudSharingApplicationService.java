package vip.mate.mateone.application.sharing;

import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.sharing.BotDeviceBinding;
import vip.mate.mateone.domain.sharing.CloudShareGrant;
import vip.mate.mateone.domain.sharing.CloudSharingRepository;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

public class CloudSharingApplicationService {

    public static final Set<String> VALID_GRANT_TYPES = Set.of(
            "device_share",
            "provider_share",
            "shared_task"
    );

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public record SharingPolicy(
            String shareBaseUrl,
            long defaultTtlSeconds
    ) {
        public static SharingPolicy defaults() {
            return new SharingPolicy("https://app.mate.vip/share", 604800L);
        }

        public SharingPolicy {
            shareBaseUrl = isBlank(shareBaseUrl) ? "https://app.mate.vip/share" : shareBaseUrl.trim().replaceAll("/+$", "");
            defaultTtlSeconds = Math.max(60L, defaultTtlSeconds);
        }
    }

    public record CreateGrantCommand(
            String grantType,
            String resourceId,
            String resourceName,
            List<String> permissions,
            Boolean guestAllowed,
            Long quotaLimitUsdMicros,
            Integer maxUses,
            Long ttlSeconds
    ) {
    }

    public record GrantView(
            String id,
            String grantType,
            String ownerAccountId,
            String tenantId,
            String resourceId,
            String resourceName,
            String invitePreview,
            String granteeAccountId,
            boolean guestAllowed,
            List<String> permissions,
            long quotaLimitUsdMicros,
            long quotaUsedUsdMicros,
            int maxUses,
            int usedCount,
            String status,
            Long expiresAt,
            long createdAt,
            long updatedAt
    ) {
    }

    public record GrantCreationResult(
            GrantView grant,
            String inviteToken,
            String joinUrl
    ) {
    }

    public record InvitationPreview(
            String id,
            String grantType,
            String resourceId,
            String resourceName,
            List<String> permissions,
            boolean guestAllowed,
            long quotaLimitUsdMicros,
            long quotaUsedUsdMicros,
            int maxUses,
            int usedCount,
            String status,
            Long expiresAt
    ) {
    }

    public record AuthorizeAccessCommand(
            String grantType,
            String resourceId,
            String requiredPermission,
            Long consumeQuotaUsdMicros
    ) {
    }

    public record AccessAuthorizationView(
            boolean allowed,
            String grantId,
            String grantType,
            String resourceId,
            Long remainingQuotaUsdMicros
    ) {
    }

    public record BindBotDeviceCommand(
            String deviceId,
            Long migrationEpoch,
            String status
    ) {
    }

    public record BotBindingResult(
            BotDeviceBinding binding,
            boolean staleIgnored
    ) {
    }

    private final CloudSharingRepository sharingRepo;
    private final AuditApplicationService auditService;
    private final RealtimeEventPublisherPort eventPublisher;
    private final SharingPolicy policy;

    public CloudSharingApplicationService(
            CloudSharingRepository sharingRepo,
            AuditApplicationService auditService,
            RealtimeEventPublisherPort eventPublisher,
            SharingPolicy policy
    ) {
        this.sharingRepo = sharingRepo;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.policy = policy != null ? policy : SharingPolicy.defaults();
    }

    public GrantCreationResult createGrant(String ownerAccountId, String tenantId, CreateGrantCommand cmd) {
        if (cmd == null || isBlank(cmd.grantType()) || isBlank(cmd.resourceId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.sharing.invalid_request",
                    "grantType and resourceId are required"
            );
        }
        String grantType = cmd.grantType().trim().toLowerCase(Locale.ROOT);
        if (!VALID_GRANT_TYPES.contains(grantType)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.sharing.invalid_grant_type",
                    "Unsupported grantType: " + grantType
            );
        }
        long quotaLimit = cmd.quotaLimitUsdMicros() == null ? 0L : cmd.quotaLimitUsdMicros();
        if (quotaLimit < 0L) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.sharing.invalid_quota",
                    "quotaLimitUsdMicros cannot be negative"
            );
        }
        int maxUses = cmd.maxUses() == null ? 1 : cmd.maxUses();
        if (maxUses < 1 || maxUses > 1000) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.sharing.invalid_max_uses",
                    "maxUses must be between 1 and 1000"
            );
        }
        long ttlSeconds = (cmd.ttlSeconds() != null && cmd.ttlSeconds() > 0L)
                ? cmd.ttlSeconds()
                : policy.defaultTtlSeconds();

        long now = Instant.now().toEpochMilli();
        String id = "shg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String rawToken = generateInviteToken();
        String tokenHash = AuthApplicationService.sha256Hex(rawToken);
        String preview = maskToken(rawToken);
        List<String> normalizedPerms = normalizePermissions(cmd.permissions());
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();

        CloudShareGrant saved = sharingRepo.saveGrant(new CloudShareGrant(
                id,
                grantType,
                ownerAccountId,
                effectiveTenant,
                cmd.resourceId().trim(),
                trimToNull(cmd.resourceName()),
                tokenHash,
                preview,
                null,
                Boolean.TRUE.equals(cmd.guestAllowed()),
                serializePermissionsJson(normalizedPerms),
                quotaLimit,
                0L,
                maxUses,
                0,
                "active",
                now + ttlSeconds * 1000L,
                now,
                now
        ));

        recordAudit(ownerAccountId, effectiveTenant, "sharing.grant.created", saved.id(), "success",
                "{\"grantType\":\"" + escapeJson(grantType) + "\",\"resourceId\":\"" + escapeJson(saved.resourceId()) + "\"}");
        publishEvent(effectiveTenant, ownerAccountId, "sharing.grant.created",
                "{\"id\":\"" + escapeJson(saved.id()) + "\",\"grantType\":\"" + escapeJson(grantType) + "\"}");

        String joinUrl = policy.shareBaseUrl() + "/" + rawToken;
        return new GrantCreationResult(toGrantView(saved, now), rawToken, joinUrl);
    }

    public InvitationPreview resolveInvitation(String rawToken) {
        if (isBlank(rawToken)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.sharing.token_required", "Invitation token is required");
        }
        String hash = AuthApplicationService.sha256Hex(rawToken.trim());
        CloudShareGrant grant = sharingRepo.findGrantByTokenHash(hash)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.sharing.invite_not_found", "Invitation not found"));
        long now = Instant.now().toEpochMilli();
        return new InvitationPreview(
                grant.id(),
                grant.grantType(),
                grant.resourceId(),
                grant.resourceName(),
                parsePermissionsJson(grant.permissionsJson()),
                grant.guestAllowed(),
                grant.quotaLimitUsdMicros(),
                grant.quotaUsedUsdMicros(),
                grant.maxUses(),
                grant.usedCount(),
                effectiveStatus(grant, now),
                grant.expiresAt()
        );
    }

    public synchronized GrantView claimGrant(String claimerAccountIdOrNull, String rawToken) {
        if (isBlank(rawToken)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.sharing.token_required", "Invitation token is required");
        }
        String hash = AuthApplicationService.sha256Hex(rawToken.trim());
        CloudShareGrant grant = sharingRepo.findGrantByTokenHash(hash)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.sharing.invite_not_found", "Invitation not found"));

        long now = Instant.now().toEpochMilli();
        if ("revoked".equalsIgnoreCase(grant.status())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.sharing.grant_revoked", "Share grant has been revoked");
        }
        if (isExpired(grant, now)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.sharing.grant_expired", "Share grant has expired");
        }
        if (isBlank(claimerAccountIdOrNull) && !grant.guestAllowed()) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.sharing.login_required", "Sign-in is required to claim this invitation");
        }
        if (grant.maxUses() == 1 && !isBlank(grant.granteeAccountId())
                && !isBlank(claimerAccountIdOrNull)
                && !grant.granteeAccountId().equals(claimerAccountIdOrNull)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.sharing.already_claimed", "Invitation has already been claimed");
        }
        if (grant.usedCount() >= grant.maxUses()) {
            throw new DomainException(ErrorCode.CONFLICT, "error.sharing.max_uses_reached", "Invitation usage limit reached");
        }

        int nextUsed = grant.usedCount() + 1;
        String nextStatus = nextUsed >= grant.maxUses() ? "claimed" : "active";
        String nextGrantee = !isBlank(claimerAccountIdOrNull) ? claimerAccountIdOrNull.trim() : grant.granteeAccountId();

        CloudShareGrant updated = sharingRepo.saveGrant(new CloudShareGrant(
                grant.id(),
                grant.grantType(),
                grant.ownerAccountId(),
                grant.tenantId(),
                grant.resourceId(),
                grant.resourceName(),
                grant.inviteTokenHash(),
                grant.invitePreview(),
                nextGrantee,
                grant.guestAllowed(),
                grant.permissionsJson(),
                grant.quotaLimitUsdMicros(),
                grant.quotaUsedUsdMicros(),
                grant.maxUses(),
                nextUsed,
                nextStatus,
                grant.expiresAt(),
                grant.createdAt(),
                now
        ));

        String actor = isBlank(claimerAccountIdOrNull) ? "guest" : claimerAccountIdOrNull.trim();
        recordAudit(actor, updated.tenantId(), "sharing.grant.claimed", updated.id(), "success",
                "{\"usedCount\":" + updated.usedCount() + "}");
        publishEvent(updated.tenantId(), actor, "sharing.grant.claimed",
                "{\"id\":\"" + escapeJson(updated.id()) + "\",\"usedCount\":" + updated.usedCount() + "}");
        return toGrantView(updated, now);
    }

    public synchronized AccessAuthorizationView authorizeAccess(String requesterAccountId, AuthorizeAccessCommand cmd) {
        if (cmd == null || isBlank(cmd.grantType()) || isBlank(cmd.resourceId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.sharing.invalid_request",
                    "grantType and resourceId are required"
            );
        }
        String grantType = cmd.grantType().trim().toLowerCase(Locale.ROOT);
        String resourceId = cmd.resourceId().trim();
        String requiredPerm = isBlank(cmd.requiredPermission())
                ? "read"
                : cmd.requiredPermission().trim().toLowerCase(Locale.ROOT);
        long consumeMicros = cmd.consumeQuotaUsdMicros() == null ? 0L : Math.max(0L, cmd.consumeQuotaUsdMicros());

        long now = Instant.now().toEpochMilli();
        List<CloudShareGrant> candidates = sharingRepo
                .findActiveGrantsForGranteeAndResource(requesterAccountId, grantType, resourceId)
                .stream()
                .filter(g -> !"revoked".equalsIgnoreCase(g.status()))
                .filter(g -> !isExpired(g, now))
                .filter(g -> hasPermission(parsePermissionsJson(g.permissionsJson()), requiredPerm))
                .toList();

        if (candidates.isEmpty()) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    "error.sharing.denied",
                    "No active share grant permits " + requiredPerm + " on " + resourceId
            );
        }

        if ("provider_share".equals(grantType) && consumeMicros > 0L) {
            for (CloudShareGrant g : candidates) {
                boolean unlimited = g.quotaLimitUsdMicros() <= 0L;
                if (unlimited || g.quotaUsedUsdMicros() + consumeMicros <= g.quotaLimitUsdMicros()) {
                    long nextUsed = g.quotaUsedUsdMicros() + consumeMicros;
                    CloudShareGrant updated = sharingRepo.saveGrant(new CloudShareGrant(
                            g.id(), g.grantType(), g.ownerAccountId(), g.tenantId(), g.resourceId(),
                            g.resourceName(), g.inviteTokenHash(), g.invitePreview(), g.granteeAccountId(),
                            g.guestAllowed(), g.permissionsJson(), g.quotaLimitUsdMicros(), nextUsed,
                            g.maxUses(), g.usedCount(), g.status(), g.expiresAt(), g.createdAt(), now
                    ));
                    Long remaining = unlimited ? null : Math.max(0L, updated.quotaLimitUsdMicros() - updated.quotaUsedUsdMicros());
                    return new AccessAuthorizationView(true, updated.id(), grantType, resourceId, remaining);
                }
            }
            throw new DomainException(
                    ErrorCode.CONFLICT,
                    "error.sharing.quota_exceeded",
                    "Shared provider quota cap exceeded"
            );
        }

        CloudShareGrant selected = candidates.get(0);
        Long remaining = selected.quotaLimitUsdMicros() <= 0L
                ? null
                : Math.max(0L, selected.quotaLimitUsdMicros() - selected.quotaUsedUsdMicros());
        return new AccessAuthorizationView(true, selected.id(), grantType, resourceId, remaining);
    }

    public List<GrantView> listOwnedGrants(String ownerAccountId) {
        long now = Instant.now().toEpochMilli();
        return sharingRepo.findGrantsByOwner(ownerAccountId).stream()
                .map(g -> toGrantView(g, now))
                .toList();
    }

    public List<GrantView> listReceivedGrants(String granteeAccountId) {
        long now = Instant.now().toEpochMilli();
        return sharingRepo.findGrantsByGrantee(granteeAccountId).stream()
                .map(g -> toGrantView(g, now))
                .toList();
    }

    public GrantView revokeGrant(String ownerAccountId, String grantId) {
        CloudShareGrant grant = sharingRepo.findGrantById(grantId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Share grant not found"));
        if (!ownerAccountId.equals(grant.ownerAccountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Only grant owner can revoke");
        }
        long now = Instant.now().toEpochMilli();
        if ("revoked".equalsIgnoreCase(grant.status())) {
            return toGrantView(grant, now);
        }
        CloudShareGrant revoked = sharingRepo.saveGrant(new CloudShareGrant(
                grant.id(), grant.grantType(), grant.ownerAccountId(), grant.tenantId(), grant.resourceId(),
                grant.resourceName(), grant.inviteTokenHash(), grant.invitePreview(), grant.granteeAccountId(),
                grant.guestAllowed(), grant.permissionsJson(), grant.quotaLimitUsdMicros(), grant.quotaUsedUsdMicros(),
                grant.maxUses(), grant.usedCount(), "revoked", grant.expiresAt(), grant.createdAt(), now
        ));
        recordAudit(ownerAccountId, revoked.tenantId(), "sharing.grant.revoked", revoked.id(), "success", "{}");
        publishEvent(revoked.tenantId(), ownerAccountId, "sharing.grant.revoked",
                "{\"id\":\"" + escapeJson(revoked.id()) + "\"}");
        return toGrantView(revoked, now);
    }

    public synchronized BotBindingResult bindBotDevice(
            String ownerAccountId,
            String botId,
            BindBotDeviceCommand cmd
    ) {
        if (isBlank(botId) || cmd == null || isBlank(cmd.deviceId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.bot_binding.invalid",
                    "botId and deviceId are required"
            );
        }
        String normBotId = botId.trim();
        String newDeviceId = cmd.deviceId().trim();
        String nextStatus = isBlank(cmd.status()) ? "active" : cmd.status().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();

        var existingOpt = sharingRepo.findBotBinding(normBotId);
        if (existingOpt.isEmpty()) {
            long initialEpoch = (cmd.migrationEpoch() != null && cmd.migrationEpoch() > 0L)
                    ? cmd.migrationEpoch()
                    : 1L;
            BotDeviceBinding saved = sharingRepo.saveBotBinding(new BotDeviceBinding(
                    normBotId,
                    ownerAccountId,
                    newDeviceId,
                    initialEpoch,
                    null,
                    nextStatus,
                    now,
                    now
            ));
            return new BotBindingResult(saved, false);
        }

        BotDeviceBinding existing = existingOpt.get();
        if (!ownerAccountId.equals(existing.ownerAccountId())) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    ErrorCode.FORBIDDEN.messageKey(),
                    "Only bot owner can update device binding"
            );
        }

        long nextEpoch;
        if (cmd.migrationEpoch() != null) {
            if (cmd.migrationEpoch() < existing.migrationEpoch()
                    || (cmd.migrationEpoch() == existing.migrationEpoch() && !existing.deviceId().equals(newDeviceId))) {
                // Reject stale epoch replay so migrated bots never revert to an old device
                return new BotBindingResult(existing, true);
            }
            nextEpoch = cmd.migrationEpoch();
        } else {
            nextEpoch = existing.deviceId().equals(newDeviceId)
                    ? existing.migrationEpoch()
                    : existing.migrationEpoch() + 1L;
        }

        String prevDevice = existing.deviceId().equals(newDeviceId)
                ? existing.previousDeviceId()
                : existing.deviceId();
        BotDeviceBinding updated = sharingRepo.saveBotBinding(new BotDeviceBinding(
                normBotId,
                existing.ownerAccountId(),
                newDeviceId,
                nextEpoch,
                prevDevice,
                nextStatus,
                existing.createdAt(),
                now
        ));
        publishEvent("org-default", ownerAccountId, "bot.device_migrated",
                "{\"botId\":\"" + escapeJson(normBotId) + "\",\"deviceId\":\"" + escapeJson(newDeviceId)
                        + "\",\"migrationEpoch\":" + nextEpoch + "}");
        return new BotBindingResult(updated, false);
    }

    public BotDeviceBinding resolveBotDevice(String botId) {
        if (isBlank(botId)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_binding.invalid", "botId is required");
        }
        return sharingRepo.findBotBinding(botId.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Bot device binding not found"));
    }

    public List<BotDeviceBinding> listBotBindings(String ownerAccountId) {
        return sharingRepo.findBotBindingsByOwner(ownerAccountId);
    }

    private void recordAudit(String actorId, String tenantId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "sharing", resourceId, outcome, detailJson
            ));
        } catch (Exception ignored) {
            // Non-blocking audit
        }
    }

    private void publishEvent(String tenantId, String actorAccountId, String topic, String payloadJson) {
        if (eventPublisher == null) return;
        try {
            eventPublisher.publishTenantEvent(tenantId, actorAccountId, topic, payloadJson);
        } catch (Exception ignored) {
            // Non-blocking SSE emit
        }
    }

    private static GrantView toGrantView(CloudShareGrant g, long now) {
        return new GrantView(
                g.id(),
                g.grantType(),
                g.ownerAccountId(),
                g.tenantId(),
                g.resourceId(),
                g.resourceName(),
                g.invitePreview(),
                g.granteeAccountId(),
                g.guestAllowed(),
                parsePermissionsJson(g.permissionsJson()),
                g.quotaLimitUsdMicros(),
                g.quotaUsedUsdMicros(),
                g.maxUses(),
                g.usedCount(),
                effectiveStatus(g, now),
                g.expiresAt(),
                g.createdAt(),
                g.updatedAt()
        );
    }

    private static String effectiveStatus(CloudShareGrant g, long now) {
        if ("revoked".equalsIgnoreCase(g.status())) {
            return "revoked";
        }
        if (isExpired(g, now)) {
            return "expired";
        }
        return g.status();
    }

    private static boolean isExpired(CloudShareGrant g, long now) {
        return g.expiresAt() != null && g.expiresAt() <= now;
    }

    private static boolean hasPermission(List<String> granted, String required) {
        for (String p : granted) {
            if ("*".equals(p) || "admin".equalsIgnoreCase(p) || p.equalsIgnoreCase(required)) {
                return true;
            }
        }
        return false;
    }

    private static List<String> normalizePermissions(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of("read");
        }
        Set<String> out = new LinkedHashSet<>();
        for (String p : raw) {
            if (p != null && !p.isBlank()) {
                out.add(p.trim().toLowerCase(Locale.ROOT));
            }
        }
        return out.isEmpty() ? List.of("read") : List.copyOf(out);
    }

    private static String serializePermissionsJson(List<String> perms) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < perms.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(escapeJson(perms.get(i))).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    private static List<String> parsePermissionsJson(String json) {
        if (isBlank(json)) {
            return List.of("read");
        }
        List<String> out = new ArrayList<>();
        String trimmed = json.trim();
        if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
            trimmed = trimmed.substring(1, trimmed.length() - 1);
        }
        for (String part : trimmed.split(",")) {
            String cleaned = part.trim();
            if (cleaned.startsWith("\"") && cleaned.endsWith("\"") && cleaned.length() >= 2) {
                cleaned = cleaned.substring(1, cleaned.length() - 1);
            }
            if (!cleaned.isBlank()) {
                out.add(cleaned.toLowerCase(Locale.ROOT));
            }
        }
        return out.isEmpty() ? List.of("read") : out;
    }

    private static String generateInviteToken() {
        byte[] bytes = new byte[16];
        SECURE_RANDOM.nextBytes(bytes);
        return "shg_" + HexFormat.of().formatHex(bytes);
    }

    private static String maskToken(String token) {
        if (token == null || token.length() <= 12) return "shg_****";
        return token.substring(0, 8) + "..." + token.substring(token.length() - 4);
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\t", "\\t");
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
