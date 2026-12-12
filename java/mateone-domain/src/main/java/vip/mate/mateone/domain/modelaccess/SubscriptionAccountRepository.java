package vip.mate.mateone.domain.modelaccess;

import java.util.List;
import java.util.Optional;

public interface SubscriptionAccountRepository {
    SubscriptionAccount save(SubscriptionAccount account);
    List<SubscriptionAccount> findByAccountId(String accountId);
    Optional<SubscriptionAccount> findByIdAndAccountId(String id, String accountId);
    void deleteByIdAndAccountId(String id, String accountId);
}
