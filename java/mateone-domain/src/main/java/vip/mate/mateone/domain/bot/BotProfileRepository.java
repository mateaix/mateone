package vip.mate.mateone.domain.bot;

import java.util.List;
import java.util.Optional;

public interface BotProfileRepository {
    BotProfile save(BotProfile profile);

    List<BotProfile> findByAccountId(String accountId);

    Optional<BotProfile> findByIdAndAccountId(String id, String accountId);

    void deleteByIdAndAccountId(String id, String accountId);
}
