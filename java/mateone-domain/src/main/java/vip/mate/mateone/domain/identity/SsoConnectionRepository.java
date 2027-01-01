package vip.mate.mateone.domain.identity;

import java.util.List;
import java.util.Optional;

public interface SsoConnectionRepository {
    SsoConnection save(SsoConnection connection);

    Optional<SsoConnection> findById(String id);

    Optional<SsoConnection> findByOrgSlug(String orgSlug);

    List<SsoConnection> findEnabledByEmailDomain(String emailDomain);

    List<SsoConnection> findAll();

    void deleteById(String id);
}
