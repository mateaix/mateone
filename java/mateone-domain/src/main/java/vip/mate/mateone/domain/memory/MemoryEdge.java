package vip.mate.mateone.domain.memory;

public record MemoryEdge(
        String id,
        String accountId,
        String sourceMemoryId,
        String targetMemoryId,
        String relation,
        double weight,
        long createdAt
) {
}
