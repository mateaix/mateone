package vip.mate.mateone.application.publishing;

import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.publishing.CloudArtifactRevision;
import vip.mate.mateone.domain.publishing.CloudPublishedArtifact;
import vip.mate.mateone.domain.publishing.CloudPublishingRepository;
import vip.mate.mateone.domain.publishing.CollabRelaySession;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.tenant.TenantRepository;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

public class CloudPublishingApplicationService {

    private static final Set<String> VALID_VISIBILITY = Set.of("public", "unlisted", "tenant", "private");
    private static final Pattern SLUG_RE = Pattern.compile("^[a-z0-9][a-z0-9-]{2,63}$");

    public record PublishingPolicy(
            String publicBaseUrl,
            String defaultRelayEndpoint,
            String relaySigningSecret,
            long relayTokenTtlSeconds,
            int maxArtifactBytes
    ) {
        public static PublishingPolicy defaults() {
            return new PublishingPolicy(
                    "https://artifacts.mate.vip/p",
                    "http://127.0.0.1:8083",
                    "mateone-dev-relay-signing-secret-change-prod",
                    3600L,
                    2_097_152
            );
        }

        public PublishingPolicy {
            publicBaseUrl = isBlank(publicBaseUrl) ? "https://artifacts.mate.vip/p" : publicBaseUrl.trim().replaceAll("/+$", "");
            defaultRelayEndpoint = isBlank(defaultRelayEndpoint) ? "http://127.0.0.1:8083" : defaultRelayEndpoint.trim().replaceAll("/+$", "");
            relaySigningSecret = isBlank(relaySigningSecret) ? "mateone-dev-relay-signing-secret-change-prod" : relaySigningSecret.trim();
            relayTokenTtlSeconds = Math.max(60L, relayTokenTtlSeconds);
            maxArtifactBytes = Math.max(1024, maxArtifactBytes);
        }
    }

    public record PublishArtifactCommand(
            String slug,
            String title,
            String summary,
            String contentType,
            String visibility,
            String passcode,
            String contentBody,
            String changelog
    ) {
    }

    public record ArtifactView(
            String id,
            String ownerAccountId,
            String tenantId,
            String slug,
            String title,
            String summary,
            String contentType,
            String visibility,
            boolean passcodeProtected,
            int currentRevision,
            String contentSha256,
            long viewCount,
            String status,
            long createdAt,
            long updatedAt
    ) {
    }

    public record ArtifactPublishResult(
            ArtifactView artifact,
            String publicUrl
    ) {
    }

    public record ResolvedArtifactView(
            String id,
            String slug,
            String title,
            String summary,
            String contentType,
            int currentRevision,
            String contentSha256,
            String contentBody,
            long viewCount,
            long updatedAt
    ) {
    }

    public record OpenRelaySessionCommand(
            String deviceId,
            String e2eeKeyFingerprint,
            Boolean allowGuests,
            Integer maxPeers,
            Long ttlSeconds
    ) {
    }

    public record JoinRelayCommand(
            String clientDeviceName
    ) {
    }

    public record RelaySessionTokenView(
            CollabRelaySession session,
            String ephemeralToken,
            String role
    ) {
    }

    private final CloudPublishingRepository publishingRepo;
    private final DeviceRepository deviceRepo;
    private final TenantRepository tenantRepo;
    private final AuditApplicationService auditService;
    private final RealtimeEventPublisherPort eventPublisher;
    private final PublishingPolicy policy;

    public CloudPublishingApplicationService(
            CloudPublishingRepository publishingRepo,
            DeviceRepository deviceRepo,
            TenantRepository tenantRepo,
            AuditApplicationService auditService,
            RealtimeEventPublisherPort eventPublisher,
            PublishingPolicy policy
    ) {
        this.publishingRepo = publishingRepo;
        this.deviceRepo = deviceRepo;
        this.tenantRepo = tenantRepo;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.policy = policy != null ? policy : PublishingPolicy.defaults();
    }

    public synchronized ArtifactPublishResult publishArtifact(
            String ownerAccountId,
            String tenantId,
            PublishArtifactCommand cmd
    ) {
        if (cmd == null || isBlank(cmd.title()) || cmd.contentBody() == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.artifact.invalid",
                    "title and contentBody are required"
            );
        }
        byte[] bodyBytes = cmd.contentBody().getBytes(StandardCharsets.UTF_8);
        if (bodyBytes.length > policy.maxArtifactBytes()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.artifact.too_large",
                    "Artifact content exceeds max allowed size of " + policy.maxArtifactBytes() + " bytes"
            );
        }
        String visibility = isBlank(cmd.visibility()) ? "unlisted" : cmd.visibility().trim().toLowerCase(Locale.ROOT);
        if (!VALID_VISIBILITY.contains(visibility)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.artifact.visibility_invalid",
                    "visibility must be public, unlisted, tenant, or private"
            );
        }
        String slug = isBlank(cmd.slug())
                ? "art-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)
                : cmd.slug().trim().toLowerCase(Locale.ROOT);
        if (!SLUG_RE.matcher(slug).matches()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.artifact.slug_invalid",
                    "slug must be 3-64 lowercase alphanumeric or hyphen characters"
            );
        }
        String contentType = isBlank(cmd.contentType()) ? "text/html" : cmd.contentType().trim();
        String contentSha = AuthApplicationService.sha256Hex(cmd.contentBody());
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        long now = Instant.now().toEpochMilli();

        Optional<CloudPublishedArtifact> existingOpt = publishingRepo.findArtifactBySlug(slug);
        if (existingOpt.isPresent()) {
            CloudPublishedArtifact existing = existingOpt.get();
            if (!ownerAccountId.equals(existing.ownerAccountId())) {
                throw new DomainException(
                        ErrorCode.CONFLICT,
                        "error.artifact.slug_taken",
                        "Artifact slug is already owned by another account"
                );
            }
            int nextRev = existing.currentRevision() + 1;
            String nextPasscodeHash = cmd.passcode() != null
                    ? (cmd.passcode().isBlank() ? null : AuthApplicationService.sha256Hex(cmd.passcode()))
                    : existing.passcodeHash();
            CloudPublishedArtifact updated = publishingRepo.saveArtifact(new CloudPublishedArtifact(
                    existing.id(),
                    existing.ownerAccountId(),
                    existing.tenantId(),
                    existing.slug(),
                    cmd.title().trim(),
                    trimToNull(cmd.summary()),
                    contentType,
                    visibility,
                    nextPasscodeHash,
                    nextRev,
                    contentSha,
                    cmd.contentBody(),
                    existing.viewCount(),
                    "published",
                    existing.createdAt(),
                    now
            ));
            saveRevision(updated.id(), nextRev, contentType, contentSha, cmd.contentBody(),
                    isBlank(cmd.changelog()) ? "Revision " + nextRev : cmd.changelog().trim(), ownerAccountId, now);
            recordAudit(ownerAccountId, effectiveTenant, "artifact.updated", updated.id(), "success",
                    "{\"slug\":\"" + escapeJson(slug) + "\",\"revision\":" + nextRev + "}");
            publishEvent(effectiveTenant, ownerAccountId, "artifact.published",
                    "{\"id\":\"" + escapeJson(updated.id()) + "\",\"slug\":\"" + escapeJson(slug) + "\",\"revision\":" + nextRev + "}");
            return new ArtifactPublishResult(toArtifactView(updated), policy.publicBaseUrl() + "/" + slug);
        }

        String id = "art_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String passcodeHash = isBlank(cmd.passcode()) ? null : AuthApplicationService.sha256Hex(cmd.passcode());
        CloudPublishedArtifact created = publishingRepo.saveArtifact(new CloudPublishedArtifact(
                id,
                ownerAccountId,
                effectiveTenant,
                slug,
                cmd.title().trim(),
                trimToNull(cmd.summary()),
                contentType,
                visibility,
                passcodeHash,
                1,
                contentSha,
                cmd.contentBody(),
                0L,
                "published",
                now,
                now
        ));
        saveRevision(created.id(), 1, contentType, contentSha, cmd.contentBody(),
                isBlank(cmd.changelog()) ? "Initial publish" : cmd.changelog().trim(), ownerAccountId, now);
        recordAudit(ownerAccountId, effectiveTenant, "artifact.published", created.id(), "success",
                "{\"slug\":\"" + escapeJson(slug) + "\",\"visibility\":\"" + visibility + "\"}");
        publishEvent(effectiveTenant, ownerAccountId, "artifact.published",
                "{\"id\":\"" + escapeJson(created.id()) + "\",\"slug\":\"" + escapeJson(slug) + "\",\"revision\":1}");
        return new ArtifactPublishResult(toArtifactView(created), policy.publicBaseUrl() + "/" + slug);
    }

    public synchronized ArtifactView rollbackArtifact(
            String ownerAccountId,
            String artifactId,
            int targetRevision
    ) {
        CloudPublishedArtifact existing = requireOwnedArtifact(ownerAccountId, artifactId);
        CloudArtifactRevision rev = publishingRepo.findRevision(existing.id(), targetRevision)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.artifact.revision_not_found",
                        "Revision not found: " + targetRevision
                ));
        int nextRev = existing.currentRevision() + 1;
        long now = Instant.now().toEpochMilli();
        CloudPublishedArtifact updated = publishingRepo.saveArtifact(new CloudPublishedArtifact(
                existing.id(),
                existing.ownerAccountId(),
                existing.tenantId(),
                existing.slug(),
                existing.title(),
                existing.summary(),
                rev.contentType(),
                existing.visibility(),
                existing.passcodeHash(),
                nextRev,
                rev.contentSha256(),
                rev.contentBody(),
                existing.viewCount(),
                "published",
                existing.createdAt(),
                now
        ));
        saveRevision(updated.id(), nextRev, rev.contentType(), rev.contentSha256(), rev.contentBody(),
                "Rollback to rev " + targetRevision, ownerAccountId, now);
        recordAudit(ownerAccountId, existing.tenantId(), "artifact.rollback", updated.id(), "success",
                "{\"fromRevision\":" + existing.currentRevision() + ",\"toRevision\":" + targetRevision + ",\"newRevision\":" + nextRev + "}");
        return toArtifactView(updated);
    }

    public ArtifactView unpublishArtifact(String ownerAccountId, String artifactId) {
        CloudPublishedArtifact existing = requireOwnedArtifact(ownerAccountId, artifactId);
        long now = Instant.now().toEpochMilli();
        CloudPublishedArtifact updated = publishingRepo.saveArtifact(new CloudPublishedArtifact(
                existing.id(), existing.ownerAccountId(), existing.tenantId(), existing.slug(),
                existing.title(), existing.summary(), existing.contentType(), existing.visibility(),
                existing.passcodeHash(), existing.currentRevision(), existing.contentSha256(),
                existing.contentBody(), existing.viewCount(), "unpublished", existing.createdAt(), now
        ));
        recordAudit(ownerAccountId, existing.tenantId(), "artifact.unpublished", updated.id(), "success", "{}");
        return toArtifactView(updated);
    }

    public List<ArtifactView> listOwnedArtifacts(String ownerAccountId) {
        return publishingRepo.findArtifactsByOwner(ownerAccountId).stream()
                .map(CloudPublishingApplicationService::toArtifactView)
                .toList();
    }

    public List<CloudArtifactRevision> listRevisions(String ownerAccountId, String artifactId) {
        requireOwnedArtifact(ownerAccountId, artifactId);
        return publishingRepo.findRevisionsByArtifactId(artifactId);
    }

    public synchronized ResolvedArtifactView resolvePublicArtifact(
            String slug,
            String requesterAccountIdOrNull,
            String suppliedPasscode
    ) {
        if (isBlank(slug)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.artifact.slug_required", "slug is required");
        }
        CloudPublishedArtifact artifact = publishingRepo.findArtifactBySlug(slug.trim().toLowerCase(Locale.ROOT))
                .filter(a -> "published".equalsIgnoreCase(a.status()))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.artifact.not_found",
                        "Published artifact not found"
                ));

        boolean isOwner = requesterAccountIdOrNull != null && requesterAccountIdOrNull.equals(artifact.ownerAccountId());
        if ("private".equalsIgnoreCase(artifact.visibility()) && !isOwner) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.artifact.forbidden", "This artifact is private");
        }
        if ("tenant".equalsIgnoreCase(artifact.visibility()) && !isOwner) {
            boolean isMember = requesterAccountIdOrNull != null
                    && tenantRepo != null
                    && tenantRepo.findMember(artifact.tenantId(), requesterAccountIdOrNull).isPresent();
            if (!isMember) {
                throw new DomainException(ErrorCode.FORBIDDEN, "error.artifact.forbidden", "Tenant membership required");
            }
        }
        if (!isOwner && artifact.passcodeHash() != null) {
            if (isBlank(suppliedPasscode)) {
                throw new DomainException(
                        ErrorCode.UNAUTHORIZED,
                        "error.artifact.passcode_required",
                        "Passcode is required to view this artifact"
                );
            }
            String suppliedHash = AuthApplicationService.sha256Hex(suppliedPasscode);
            boolean matched = MessageDigest.isEqual(
                    artifact.passcodeHash().getBytes(StandardCharsets.UTF_8),
                    suppliedHash.getBytes(StandardCharsets.UTF_8)
            );
            if (!matched) {
                throw new DomainException(
                        ErrorCode.UNAUTHORIZED,
                        "error.artifact.passcode_invalid",
                        "Invalid artifact passcode"
                );
            }
        }

        long nextViews = artifact.viewCount() + 1L;
        CloudPublishedArtifact updated = publishingRepo.saveArtifact(new CloudPublishedArtifact(
                artifact.id(), artifact.ownerAccountId(), artifact.tenantId(), artifact.slug(),
                artifact.title(), artifact.summary(), artifact.contentType(), artifact.visibility(),
                artifact.passcodeHash(), artifact.currentRevision(), artifact.contentSha256(),
                artifact.contentBody(), nextViews, artifact.status(), artifact.createdAt(), artifact.updatedAt()
        ));
        return new ResolvedArtifactView(
                updated.id(),
                updated.slug(),
                updated.title(),
                updated.summary(),
                updated.contentType(),
                updated.currentRevision(),
                updated.contentSha256(),
                updated.contentBody(),
                updated.viewCount(),
                updated.updatedAt()
        );
    }

    public RelaySessionTokenView openRelaySession(
            String ownerAccountId,
            String tenantId,
            OpenRelaySessionCommand cmd
    ) {
        if (cmd == null || isBlank(cmd.deviceId()) || isBlank(cmd.e2eeKeyFingerprint())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.relay.invalid",
                    "deviceId and e2eeKeyFingerprint are required"
            );
        }
        deviceRepo.findByIdAndAccountId(cmd.deviceId().trim(), ownerAccountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.relay.device_not_found",
                        "Owned device not found"
                ));

        int maxPeers = (cmd.maxPeers() == null || cmd.maxPeers() < 2) ? 4 : Math.min(cmd.maxPeers(), 64);
        long ttlSeconds = (cmd.ttlSeconds() != null && cmd.ttlSeconds() >= 60L)
                ? cmd.ttlSeconds()
                : policy.relayTokenTtlSeconds();
        long now = Instant.now().toEpochMilli();
        long expiresAt = now + ttlSeconds * 1000L;
        String id = "rly_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String roomId = "room_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();

        CollabRelaySession saved = publishingRepo.saveRelaySession(new CollabRelaySession(
                id,
                ownerAccountId,
                effectiveTenant,
                cmd.deviceId().trim(),
                roomId,
                policy.defaultRelayEndpoint(),
                cmd.e2eeKeyFingerprint().trim(),
                Boolean.TRUE.equals(cmd.allowGuests()),
                maxPeers,
                1,
                "active",
                expiresAt,
                now,
                now,
                now
        ));

        String token = issueRelayToken(roomId, ownerAccountId, "host", expiresAt);
        publishEvent(effectiveTenant, ownerAccountId, "collab.relay.opened",
                "{\"sessionId\":\"" + escapeJson(id) + "\",\"roomId\":\"" + escapeJson(roomId) + "\"}");
        return new RelaySessionTokenView(saved, token, "host");
    }

    public synchronized RelaySessionTokenView joinRelaySession(
            String requesterAccountIdOrNull,
            String roomId,
            JoinRelayCommand cmd
    ) {
        if (isBlank(roomId)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.relay.room_required", "roomId is required");
        }
        CollabRelaySession session = publishingRepo.findRelaySessionByRoomId(roomId.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.relay.not_found", "Relay room not found"));

        long now = Instant.now().toEpochMilli();
        if (!"active".equalsIgnoreCase(session.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.relay.closed", "Relay session is closed");
        }
        if (session.expiresAt() <= now) {
            publishingRepo.saveRelaySession(new CollabRelaySession(
                    session.id(), session.ownerAccountId(), session.tenantId(), session.deviceId(),
                    session.roomId(), session.relayEndpoint(), session.e2eeKeyFingerprint(),
                    session.allowGuests(), session.maxPeers(), 0, "expired",
                    session.expiresAt(), now, session.createdAt(), now
            ));
            throw new DomainException(ErrorCode.CONFLICT, "error.relay.expired", "Relay session has expired");
        }
        if (isBlank(requesterAccountIdOrNull) && !session.allowGuests()) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.relay.login_required", "Authentication required to join this relay room");
        }
        if (session.activePeers() >= session.maxPeers()) {
            throw new DomainException(ErrorCode.CONFLICT, "error.relay.full", "Relay room peer capacity reached");
        }

        boolean isOwner = requesterAccountIdOrNull != null && requesterAccountIdOrNull.equals(session.ownerAccountId());
        String role = isOwner ? "host" : "guest";
        String peerSubject = isBlank(requesterAccountIdOrNull) ? ("guest_" + UUID.randomUUID().toString().substring(0, 8)) : requesterAccountIdOrNull.trim();

        CollabRelaySession updated = publishingRepo.saveRelaySession(new CollabRelaySession(
                session.id(), session.ownerAccountId(), session.tenantId(), session.deviceId(),
                session.roomId(), session.relayEndpoint(), session.e2eeKeyFingerprint(),
                session.allowGuests(), session.maxPeers(), session.activePeers() + 1, session.status(),
                session.expiresAt(), now, session.createdAt(), now
        ));
        String token = issueRelayToken(updated.roomId(), peerSubject, role, updated.expiresAt());
        return new RelaySessionTokenView(updated, token, role);
    }

    public CollabRelaySession heartbeatRelaySession(String ownerAccountId, String sessionId, Integer activePeers) {
        CollabRelaySession session = requireOwnedRelaySession(ownerAccountId, sessionId);
        long now = Instant.now().toEpochMilli();
        int nextPeers = (activePeers == null || activePeers < 0)
                ? session.activePeers()
                : Math.min(activePeers, session.maxPeers());
        return publishingRepo.saveRelaySession(new CollabRelaySession(
                session.id(), session.ownerAccountId(), session.tenantId(), session.deviceId(),
                session.roomId(), session.relayEndpoint(), session.e2eeKeyFingerprint(),
                session.allowGuests(), session.maxPeers(), nextPeers, session.status(),
                session.expiresAt(), now, session.createdAt(), now
        ));
    }

    public CollabRelaySession closeRelaySession(String ownerAccountId, String sessionId) {
        CollabRelaySession session = requireOwnedRelaySession(ownerAccountId, sessionId);
        long now = Instant.now().toEpochMilli();
        CollabRelaySession closed = publishingRepo.saveRelaySession(new CollabRelaySession(
                session.id(), session.ownerAccountId(), session.tenantId(), session.deviceId(),
                session.roomId(), session.relayEndpoint(), session.e2eeKeyFingerprint(),
                session.allowGuests(), session.maxPeers(), 0, "closed",
                session.expiresAt(), now, session.createdAt(), now
        ));
        publishEvent(closed.tenantId(), ownerAccountId, "collab.relay.closed",
                "{\"sessionId\":\"" + escapeJson(closed.id()) + "\",\"roomId\":\"" + escapeJson(closed.roomId()) + "\"}");
        return closed;
    }

    public List<CollabRelaySession> listRelaySessions(String ownerAccountId) {
        return publishingRepo.findRelaySessionsByOwner(ownerAccountId);
    }

    private CloudPublishedArtifact requireOwnedArtifact(String ownerAccountId, String artifactId) {
        CloudPublishedArtifact artifact = publishingRepo.findArtifactById(artifactId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Artifact not found"));
        if (!ownerAccountId.equals(artifact.ownerAccountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        return artifact;
    }

    private CollabRelaySession requireOwnedRelaySession(String ownerAccountId, String sessionId) {
        CollabRelaySession session = publishingRepo.findRelaySessionById(sessionId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Relay session not found"));
        if (!ownerAccountId.equals(session.ownerAccountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        return session;
    }

    private void saveRevision(
            String artifactId,
            int revNumber,
            String contentType,
            String contentSha,
            String contentBody,
            String changelog,
            String publishedBy,
            long now
    ) {
        String revId = "arv_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        publishingRepo.saveRevision(new CloudArtifactRevision(
                revId, artifactId, revNumber, contentType, contentSha, contentBody, changelog, publishedBy, now
        ));
    }

    private String issueRelayToken(String roomId, String subject, String role, long expiresAt) {
        String payload = roomId + ":" + subject + ":" + role + ":" + expiresAt;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(policy.relaySigningSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String sig = HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
            return payload + "." + sig;
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to sign relay token", ex);
        }
    }

    private void recordAudit(String actorId, String tenantId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "artifact", resourceId, outcome, detailJson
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

    private static ArtifactView toArtifactView(CloudPublishedArtifact a) {
        return new ArtifactView(
                a.id(),
                a.ownerAccountId(),
                a.tenantId(),
                a.slug(),
                a.title(),
                a.summary(),
                a.contentType(),
                a.visibility(),
                a.passcodeHash() != null,
                a.currentRevision(),
                a.contentSha256(),
                a.viewCount(),
                a.status(),
                a.createdAt(),
                a.updatedAt()
        );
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
