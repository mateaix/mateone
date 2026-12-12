package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.DeviceMapper;
import vip.mate.mateone.infrastructure.persistence.po.DevicePO;

import java.util.List;
import java.util.Optional;

@Repository
public class DeviceRepositoryAdapter implements DeviceRepository {

    private final DeviceMapper mapper;

    public DeviceRepositoryAdapter(DeviceMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Device save(Device d) {
        DevicePO po = toPO(d);
        if (mapper.selectById(d.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return d;
    }

    @Override
    public List<Device> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<DevicePO>()
                        .eq(DevicePO::getAccountId, accountId)
                        .orderByDesc(DevicePO::getLastSeenAt))
                .stream()
                .map(DeviceRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<Device> findByIdAndAccountId(String id, String accountId) {
        DevicePO po = mapper.selectOne(new LambdaQueryWrapper<DevicePO>()
                .eq(DevicePO::getId, id)
                .eq(DevicePO::getAccountId, accountId));
        return Optional.ofNullable(po).map(DeviceRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<Device> findByPairingToken(String pairingToken) {
        DevicePO po = mapper.selectOne(new LambdaQueryWrapper<DevicePO>()
                .eq(DevicePO::getPairingToken, pairingToken));
        return Optional.ofNullable(po).map(DeviceRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<DevicePO>()
                .eq(DevicePO::getId, id)
                .eq(DevicePO::getAccountId, accountId));
    }

    private static DevicePO toPO(Device d) {
        DevicePO po = new DevicePO();
        po.setId(d.id());
        po.setAccountId(d.accountId());
        po.setDeviceName(d.deviceName());
        po.setPlatform(d.platform());
        po.setAppVersion(d.appVersion());
        po.setDeviceInfoJson(d.deviceInfoJson());
        po.setRemoteControlEnabled(d.remoteControlEnabled());
        po.setRemoteDesktopEnabled(d.remoteDesktopEnabled());
        po.setOnline(d.online());
        po.setBusy(d.busy());
        po.setLastSeenAt(d.lastSeenAt());
        po.setPairingToken(d.pairingToken());
        po.setCreatedAt(d.createdAt());
        return po;
    }

    private static Device toDomain(DevicePO po) {
        return new Device(
                po.getId(), po.getAccountId(), po.getDeviceName(), po.getPlatform(),
                po.getAppVersion(), po.getDeviceInfoJson(), po.isRemoteControlEnabled(),
                po.isRemoteDesktopEnabled(), po.isOnline(), po.isBusy(),
                po.getLastSeenAt(), po.getPairingToken(), po.getCreatedAt()
        );
    }
}
