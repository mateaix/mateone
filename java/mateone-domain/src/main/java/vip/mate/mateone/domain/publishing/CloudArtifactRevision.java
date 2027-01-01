package vip.mate.mateone.domain.publishing;

public record CloudArtifactRevision(
        String id,
        String artifactId,
        int revisionNumber,
        String contentType,
        String contentSha256,
        String contentBody,
        String changelog,
        String publishedBy,
        long createdAt
) {
}
