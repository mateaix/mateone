package vip.mate.mateone.domain.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;

public final class AuditHashChain {

    public static final String GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

    private AuditHashChain() {
    }

    public static String computeEntryHash(
            String tenantId,
            String accountId,
            String action,
            String resourceType,
            String resourceId,
            String outcome,
            String detailJson,
            String prevHash,
            long createdAt
    ) {
        String canonical = String.join("|",
                safe(tenantId),
                safe(accountId),
                safe(action),
                safe(resourceType),
                safe(resourceId),
                safe(outcome),
                safe(detailJson),
                safe(prevHash),
                Long.toString(createdAt)
        );
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(canonical.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    public static boolean verifyChain(List<SecurityAuditLog> logs) {
        String expectedPrev = GENESIS_HASH;
        for (SecurityAuditLog log : logs) {
            if (!expectedPrev.equals(log.prevHash())) {
                return false;
            }
            String expectedHash = computeEntryHash(
                    log.tenantId(),
                    log.accountId(),
                    log.action(),
                    log.resourceType(),
                    log.resourceId(),
                    log.outcome(),
                    log.detailJson(),
                    log.prevHash(),
                    log.createdAt()
            );
            if (!expectedHash.equals(log.entryHash())) {
                return false;
            }
            expectedPrev = log.entryHash();
        }
        return true;
    }

    private static String safe(String v) {
        return v == null ? "" : v;
    }
}
