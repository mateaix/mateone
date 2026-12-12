package vip.mate.mateone.domain.identity;

import java.util.Optional;

public interface AccountRepository {
    Account save(Account account);
    Optional<Account> findById(String id);
    Optional<Account> findByUsername(String username);
    Optional<Account> findFirstLocalSkip();
    boolean existsByUsername(String username);
    boolean existsByEmail(String email);
}
