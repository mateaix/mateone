package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.DeviceMapper;
import vip.mate.mateone.infrastructure.persistence.po.DevicePO;

import java.util.List;

@Repository
public class DeviceRepositoryAdapter implements DeviceRepository {

    private final DeviceMapper mapper;

    public DeviceRepositoryAdapter(DeviceMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Device save(Device d) {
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
                .map(po -> new Device(
                        po.getId(), po.getAccountId(), po.getDeviceName(), po.getPlatform(),
                        po.getAppVersion(), po.getDeviceInfoJson(), po.isRemoteControlEnabled(),
                        po.isRemoteDesktopEnabled(), po.isOnline(), po.isBusy(),
                        po.getLastSeenAt(), po.getPairingToken(), po.getCreatedAt()
                ))
                .toList();
    }
}
