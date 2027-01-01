package vip.mate.mateone.domain.publishing;

public record CloudPublishedArtifact(
        String id,
        String ownerAccountId,
        String tenantId,
        String slug,
        String title,
        String summary,
        String contentType,
        String visibility,
        String passcodeHash,
        int currentRevision,
        String contentSha256,
        String contentBody,
        long viewCount,
        String status,
        long createdAt,
        long updatedAt
) {
}
