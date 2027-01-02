package vip.mate.mateone.domain.im;

public record ImAccountDefaults(
        String accountId,
        String defaultBotId,
        String defaultWorkingDir,
        String groupPolicy,
        boolean autoChunk,
        long updatedAt
) {
    public static ImAccountDefaults defaultFor(String accountId, long now) {
        return new ImAccountDefaults(accountId, null, null, "mention_only", true, now);
    }
}
