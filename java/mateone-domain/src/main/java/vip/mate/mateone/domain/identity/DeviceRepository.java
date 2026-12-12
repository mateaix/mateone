package vip.mate.mateone.domain.identity;

import java.util.List;

public interface DeviceRepository {
    Device save(Device device);
    List<Device> findByAccountId(String accountId);
}
