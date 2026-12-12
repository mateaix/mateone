package vip.mate.mateone.domain.memory;

import java.util.List;

public interface MemoryEdgeRepository {

    MemoryEdge save(MemoryEdge edge);

    List<MemoryEdge> findByAccountId(String accountId);
}
