package vip.mate.mateone.domain.modelaccess;

import java.util.List;
import java.util.Optional;

public interface CustomProviderRepository {
    CustomProvider save(CustomProvider provider);
    List<CustomProvider> findByAccountId(String accountId);
    List<CustomProvider> findSharedEnabled();
    Optional<CustomProvider> findById(String id);
    Optional<CustomProvider> findByIdAndAccountId(String id, String accountId);
    void deleteByIdAndAccountId(String id, String accountId);
}
