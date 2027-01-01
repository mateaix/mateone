package vip.mate.mateone.application.release;

import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.domain.release.ClientRelease;
import vip.mate.mateone.domain.release.ClientReleaseRepository;
import vip.mate.mateone.domain.release.CloudFeatureFlag;
import vip.mate.mateone.domain.release.CloudFeatureFlagRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public class ClientReleaseControlApplicationService {

    public record UpsertFeatureFlagCommand(
            Boolean enabled,
            Integer rolloutPercent,
            String targetRegion,
            String targetTenantIds,
            String minClientVersion,
            String payloadJson,
            String description
    ) {
    }

    public record EvaluatedFlagsBundle(
            Map<String, Boolean> flags,
            Map<String, String> payloads,
            String digest
    ) {
    }

    public record PublishClientReleaseCommand(
            String id,
            String version,
            String channel,
            String targetOs,
            String targetArch,
            String downloadUrl,
            String signature,
            String sha256,
            String releaseNotes,
            String minSupportedVersion,
            Boolean mandatory,
            Integer rolloutPercent,
            Boolean published
    ) {
    }

    /**
     * Manifest shape directly compatible with Tauri v2 Updater plugin.
     */
    public record TauriUpdateManifest(
            String version,
            String notes,
            String pub_date,
            String url,
            String signature,
            String sha256,
            boolean mandatory,
            String minSupportedVersion
    ) {
    }

    private final CloudFeatureFlagRepository flagRepository;
    private final ClientReleaseRepository releaseRepository;
    private final AuditApplicationService auditService;

    public ClientReleaseControlApplicationService(
            CloudFeatureFlagRepository flagRepository,
            ClientReleaseRepository releaseRepository,
            AuditApplicationService auditService
    ) {
        this.flagRepository = flagRepository;
        this.releaseRepository = releaseRepository;
        this.auditService = auditService;
    }

    public CloudFeatureFlag upsertFlag(String actorAccountId, String flagKey, UpsertFeatureFlagCommand cmd) {
        if (flagKey == null || flagKey.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.flag.key_required", "flagKey is required");
        }
        if (cmd == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.flag.invalid", "flag payload is required");
        }
        String key = flagKey.trim();
        int rollout = cmd.rolloutPercent() == null ? 100 : cmd.rolloutPercent();
        if (rollout < 0 || rollout > 100) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.flag.rollout", "rolloutPercent must be between 0 and 100");
        }
        long now = Instant.now().toEpochMilli();
        CloudFeatureFlag saved = flagRepository.save(new CloudFeatureFlag(
                key,
                Boolean.TRUE.equals(cmd.enabled()),
                rollout,
                trimToNull(cmd.targetRegion()),
                trimToNull(cmd.targetTenantIds()),
                trimToNull(cmd.minClientVersion()),
                trimToNull(cmd.payloadJson()),
                trimToNull(cmd.description()),
                actorAccountId,
                now
        ));
        recordAudit(actorAccountId, "release.flag_upsert", key, "ok");
        return saved;
    }

    public List<CloudFeatureFlag> listFlags() {
        return flagRepository.findAll();
    }

    public void deleteFlag(String actorAccountId, String flagKey) {
        if (flagKey == null || flagKey.isBlank()) {
            return;
        }
        flagRepository.deleteByKey(flagKey.trim());
        recordAudit(actorAccountId, "release.flag_delete", flagKey.trim(), "ok");
    }

    public EvaluatedFlagsBundle evaluateFlags(String accountId, String tenantId, String region, String clientVersion) {
        Map<String, Boolean> flags = new LinkedHashMap<>();
        Map<String, String> payloads = new LinkedHashMap<>();
        StringBuilder digestIn = new StringBuilder();
        String effRegion = region == null ? "" : region.trim().toLowerCase(Locale.ROOT);
        String effTenant = tenantId == null ? "" : tenantId.trim();
        String effVer = clientVersion == null ? "" : clientVersion.trim();

        for (CloudFeatureFlag f : flagRepository.findAll()) {
            boolean active = f.enabled();
            if (active && f.targetRegion() != null && !f.targetRegion().isBlank()) {
                active = f.targetRegion().trim().equalsIgnoreCase(effRegion);
            }
            if (active && f.targetTenantIds() != null && !f.targetTenantIds().isBlank()) {
                active = containsCsv(f.targetTenantIds(), effTenant);
            }
            if (active && f.minClientVersion() != null && !f.minClientVersion().isBlank() && !effVer.isEmpty()) {
                active = compareSemver(effVer, f.minClientVersion()) >= 0;
            }
            if (active && f.rolloutPercent() < 100) {
                if (f.rolloutPercent() <= 0) {
                    active = false;
                } else {
                    String seed = (accountId == null ? "anon" : accountId) + ":" + f.flagKey();
                    active = bucketPercent(seed) < f.rolloutPercent();
                }
            }
            flags.put(f.flagKey(), active);
            if (active && f.payloadJson() != null && !f.payloadJson().isBlank()) {
                payloads.put(f.flagKey(), f.payloadJson());
            }
            digestIn.append(f.flagKey()).append('=').append(active).append('|');
            if (active && f.payloadJson() != null) {
                digestIn.append(f.payloadJson()).append('|');
            }
        }
        String digest = AuthApplicationService.sha256Hex(digestIn.toString()).substring(0, 12);
        return new EvaluatedFlagsBundle(flags, payloads, digest);
    }

    public ClientRelease publishRelease(String actorAccountId, PublishClientReleaseCommand cmd) {
        if (cmd == null
                || isBlank(cmd.version())
                || isBlank(cmd.targetOs())
                || isBlank(cmd.targetArch())
                || isBlank(cmd.downloadUrl())
                || isBlank(cmd.signature())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.release.invalid",
                    "version, targetOs, targetArch, downloadUrl, and signature are required"
            );
        }
        int rollout = cmd.rolloutPercent() == null ? 100 : cmd.rolloutPercent();
        if (rollout < 0 || rollout > 100) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.release.rollout", "rolloutPercent must be between 0 and 100");
        }
        long now = Instant.now().toEpochMilli();
        String channel = isBlank(cmd.channel()) ? "stable" : cmd.channel().trim().toLowerCase(Locale.ROOT);
        String os = cmd.targetOs().trim().toLowerCase(Locale.ROOT);
        String arch = cmd.targetArch().trim().toLowerCase(Locale.ROOT);
        String version = cmd.version().trim();
        boolean published = cmd.published() == null || cmd.published();

        String id;
        long createdAt = now;
        if (!isBlank(cmd.id())) {
            id = cmd.id().trim();
        } else {
            Optional<ClientRelease> existingOpt = releaseRepository.findByChannel(channel).stream()
                    .filter(r -> r.targetOs().equalsIgnoreCase(os)
                            && r.targetArch().equalsIgnoreCase(arch)
                            && r.version().equals(version))
                    .findFirst();
            if (existingOpt.isPresent()) {
                id = existingOpt.get().id();
                createdAt = existingOpt.get().createdAt();
            } else {
                id = "rel_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            }
        }

        ClientRelease saved = releaseRepository.save(new ClientRelease(
                id,
                version,
                channel,
                os,
                arch,
                cmd.downloadUrl().trim(),
                cmd.signature().trim(),
                trimToNull(cmd.sha256()),
                cmd.releaseNotes() == null ? "" : cmd.releaseNotes().trim(),
                trimToNull(cmd.minSupportedVersion()),
                Boolean.TRUE.equals(cmd.mandatory()),
                rollout,
                published,
                now,
                createdAt
        ));
        recordAudit(actorAccountId, "release.publish", saved.id(), "ok");
        return saved;
    }

    public List<ClientRelease> listReleases(String channel) {
        if (isBlank(channel)) {
            return releaseRepository.findAll();
        }
        return releaseRepository.findByChannel(channel.trim().toLowerCase(Locale.ROOT));
    }

    public void deleteRelease(String actorAccountId, String id) {
        if (isBlank(id)) {
            return;
        }
        releaseRepository.deleteById(id.trim());
        recordAudit(actorAccountId, "release.delete", id.trim(), "ok");
    }

    public Optional<TauriUpdateManifest> checkUpdate(
            String channel,
            String targetOs,
            String targetArch,
            String currentVersion,
            String bucketKey
    ) {
        String ch = isBlank(channel) ? "stable" : channel.trim().toLowerCase(Locale.ROOT);
        String os = targetOs == null ? "" : targetOs.trim().toLowerCase(Locale.ROOT);
        String arch = targetArch == null ? "" : targetArch.trim().toLowerCase(Locale.ROOT);
        String cur = currentVersion == null ? "0.0.0" : currentVersion.trim();
        String seedPrefix = isBlank(bucketKey) ? "anonymous" : bucketKey.trim();

        return releaseRepository.findPublishedByTarget(ch, os, arch).stream()
                .filter(rel -> compareSemver(rel.version(), cur) > 0)
                .filter(rel -> rel.rolloutPercent() >= 100
                        || (rel.rolloutPercent() > 0 && bucketPercent(seedPrefix + ":" + rel.version()) < rel.rolloutPercent()))
                .max(Comparator.comparing(ClientRelease::version, ClientReleaseControlApplicationService::compareSemver))
                .map(rel -> new TauriUpdateManifest(
                        rel.version(),
                        rel.releaseNotes() == null ? "" : rel.releaseNotes(),
                        Instant.ofEpochMilli(rel.publishedAt()).toString(),
                        rel.downloadUrl(),
                        rel.signature(),
                        rel.sha256(),
                        rel.mandatory(),
                        rel.minSupportedVersion()
                ));
    }

    public static int compareSemver(String rawA, String rawB) {
        Semver a = parseSemver(rawA);
        Semver b = parseSemver(rawB);
        if (a.major != b.major) return Integer.compare(a.major, b.major);
        if (a.minor != b.minor) return Integer.compare(a.minor, b.minor);
        if (a.patch != b.patch) return Integer.compare(a.patch, b.patch);
        // Release without pre-release tag is higher than pre-release (e.g. 0.3.4 > 0.3.4-SNAPSHOT)
        if (a.pre.isEmpty() && b.pre.isEmpty()) return 0;
        if (a.pre.isEmpty()) return 1;
        if (b.pre.isEmpty()) return -1;
        return a.pre.compareToIgnoreCase(b.pre);
    }

    private record Semver(int major, int minor, int patch, String pre) {
    }

    private static Semver parseSemver(String raw) {
        String s = raw == null ? "0.0.0" : raw.trim();
        if (s.startsWith("v") || s.startsWith("V")) {
            s = s.substring(1);
        }
        String pre = "";
        int dash = s.indexOf('-');
        if (dash >= 0) {
            pre = s.substring(dash + 1);
            s = s.substring(0, dash);
        }
        int plus = s.indexOf('+');
        if (plus >= 0) {
            s = s.substring(0, plus);
        }
        String[] parts = s.split("\\.");
        int major = parseIntSafe(parts, 0);
        int minor = parseIntSafe(parts, 1);
        int patch = parseIntSafe(parts, 2);
        return new Semver(major, minor, patch, pre);
    }

    private static int parseIntSafe(String[] parts, int idx) {
        if (idx >= parts.length) return 0;
        try {
            return Integer.parseInt(parts[idx].trim());
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    static int bucketPercent(String seed) {
        String hex = AuthApplicationService.sha256Hex(seed);
        long v = Long.parseUnsignedLong(hex.substring(0, 8), 16);
        return (int) (v % 100L);
    }

    private static boolean containsCsv(String csv, String target) {
        if (target == null || target.isBlank()) return false;
        for (String part : csv.split(",")) {
            if (part.trim().equalsIgnoreCase(target)) {
                return true;
            }
        }
        return false;
    }

    private void recordAudit(String actorId, String action, String resourceId, String outcome) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    "org-default", action, "release_control", resourceId, outcome, "{}"
            ));
        } catch (Exception ignored) {
            // Non-blocking audit
        }
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
