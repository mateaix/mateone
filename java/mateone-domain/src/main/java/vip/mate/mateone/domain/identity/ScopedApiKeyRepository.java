package vip.mate.mateone.domain.identity;

import java.util.List;
import java.util.Optional;

public interface ScopedApiKeyRepository {

    ScopedApiKey save(ScopedApiKey key);

    Optional<ScopedApiKey> findByIdAndTenantId(String id, String tenantId);

    List<ScopedApiKey> findByTenantId(String tenantId);
}
