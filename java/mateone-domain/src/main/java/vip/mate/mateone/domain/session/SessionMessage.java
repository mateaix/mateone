package vip.mate.mateone.domain.session;

public record SessionMessage(
        String id,
        String sessionId,
        int seq,
        String role,
        String harnessKind,
        String senderId,
        String senderName,
        String contentText,
        String blocksJson,
        String toolCallsJson,
        String usageJson,
        String prRefsJson,
        long createdAt
) {
}
