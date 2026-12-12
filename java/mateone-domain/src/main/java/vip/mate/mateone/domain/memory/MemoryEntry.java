package vip.mate.mateone.domain.memory;

public record MemoryEntry(
        String id,
        String accountId,
        String scope,
        String scopeId,
        String title,
        String content,
        String tagsJson,
        int importance,
        String embeddingJson,
        long createdAt,
        long updatedAt
) {
}
