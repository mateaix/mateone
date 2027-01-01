package vip.mate.mateone.domain.identity;

public record AuthVerificationCode(
        String id,
        String channel,
        String target,
        String purpose,
        String codeHash,
        int attempts,
        int maxAttempts,
        boolean consumed,
        long expiresAt,
        long createdAt
) {
}
