package vip.mate.mateone.domain.session;

public record SubagentTranscriptEntry(
        String id,
        String runId,
        int seq,
        String role,
        String content,
        String toolName,
        long createdAt
) {
}
