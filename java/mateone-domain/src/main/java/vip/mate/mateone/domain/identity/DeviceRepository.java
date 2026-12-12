package vip.mate.mateone.domain.identity;

import java.util.List;
import java.util.Optional;

public interface DeviceRepository {
    Device save(Device device);

    List<Device> findByAccountId(String accountId);

    Optional<Device> findByIdAndAccountId(String id, String accountId);

    Optional<Device> findByPairingToken(String pairingToken);

    void deleteByIdAndAccountId(String id, String accountId);
}
