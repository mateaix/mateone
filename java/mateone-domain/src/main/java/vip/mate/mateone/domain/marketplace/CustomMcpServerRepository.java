package vip.mate.mateone.domain.marketplace;

import java.util.List;
import java.util.Optional;

public interface CustomMcpServerRepository {

    CustomMcpServer save(CustomMcpServer server);

    Optional<CustomMcpServer> findByIdAndAccountId(String id, String accountId);

    List<CustomMcpServer> findByAccountId(String accountId);

    void deleteByIdAndAccountId(String id, String accountId);
}
