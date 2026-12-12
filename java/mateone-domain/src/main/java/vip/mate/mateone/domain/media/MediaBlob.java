package vip.mate.mateone.domain.media;

public record MediaBlob(
        String id,
        String accountId,
        String mimeType,
        long byteSize,
        String storagePath,
        long createdAt
) {
}
