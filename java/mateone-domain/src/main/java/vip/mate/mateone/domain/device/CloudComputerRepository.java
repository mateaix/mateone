package vip.mate.mateone.domain.device;

import java.util.List;
import java.util.Optional;

public interface CloudComputerRepository {
    CloudComputer save(CloudComputer computer);

    List<CloudComputer> findByAccountId(String accountId);

    Optional<CloudComputer> findByIdAndAccountId(String id, String accountId);

    void deleteByIdAndAccountId(String id, String accountId);
}
