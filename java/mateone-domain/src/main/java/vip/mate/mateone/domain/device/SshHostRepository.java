package vip.mate.mateone.domain.device;

import java.util.List;
import java.util.Optional;

public interface SshHostRepository {
    SshHost save(SshHost host);

    List<SshHost> findByAccountId(String accountId);

    Optional<SshHost> findByIdAndAccountId(String id, String accountId);

    void deleteByIdAndAccountId(String id, String accountId);
}
