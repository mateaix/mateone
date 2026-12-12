package vip.mate.mateone.domain.memory;

import java.util.List;
import java.util.Optional;

public interface MemoryEntryRepository {

    MemoryEntry save(MemoryEntry entry);

    Optional<MemoryEntry> findByIdAndAccountId(String id, String accountId);

    List<MemoryEntry> findByAccountId(String accountId, String scope, String scopeId);

    void deleteByIdAndAccountId(String id, String accountId);
}
