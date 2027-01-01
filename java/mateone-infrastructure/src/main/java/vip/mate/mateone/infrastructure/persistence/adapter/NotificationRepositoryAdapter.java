package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.notification.CloudNotification;
import vip.mate.mateone.domain.notification.DevicePushToken;
import vip.mate.mateone.domain.notification.NotificationRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudNotificationMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.DevicePushTokenMapper;
import vip.mate.mateone.infrastructure.persistence.po.CloudNotificationPO;
import vip.mate.mateone.infrastructure.persistence.po.DevicePushTokenPO;

import java.util.List;
import java.util.Optional;

@Repository
public class NotificationRepositoryAdapter implements NotificationRepository {

    private final DevicePushTokenMapper tokenMapper;
    private final CloudNotificationMapper notificationMapper;

    public NotificationRepositoryAdapter(
            DevicePushTokenMapper tokenMapper,
            CloudNotificationMapper notificationMapper
    ) {
        this.tokenMapper = tokenMapper;
        this.notificationMapper = notificationMapper;
    }

    @Override
    public DevicePushToken savePushToken(DevicePushToken token) {
        DevicePushTokenPO po = toTokenPO(token);
        if (tokenMapper.selectById(token.id()) == null) {
            tokenMapper.insert(po);
        } else {
            tokenMapper.updateById(po);
        }
        return token;
    }

    @Override
    public Optional<DevicePushToken> findPushToken(String accountId, String deviceId, String provider) {
        DevicePushTokenPO po = tokenMapper.selectOne(new LambdaQueryWrapper<DevicePushTokenPO>()
                .eq(DevicePushTokenPO::getAccountId, accountId)
                .eq(DevicePushTokenPO::getDeviceId, deviceId)
                .eq(DevicePushTokenPO::getProvider, provider)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(NotificationRepositoryAdapter::toTokenDomain);
    }

    @Override
    public List<DevicePushToken> findEnabledPushTokensByAccount(String accountId) {
        return tokenMapper.selectList(new LambdaQueryWrapper<DevicePushTokenPO>()
                        .eq(DevicePushTokenPO::getAccountId, accountId)
                        .eq(DevicePushTokenPO::isEnabled, true)
                        .orderByDesc(DevicePushTokenPO::getUpdatedAt))
                .stream()
                .map(NotificationRepositoryAdapter::toTokenDomain)
                .toList();
    }

    @Override
    public void deletePushToken(String accountId, String deviceId, String provider) {
        tokenMapper.delete(new LambdaQueryWrapper<DevicePushTokenPO>()
                .eq(DevicePushTokenPO::getAccountId, accountId)
                .eq(DevicePushTokenPO::getDeviceId, deviceId)
                .eq(DevicePushTokenPO::getProvider, provider));
    }

    @Override
    public CloudNotification saveNotification(CloudNotification notification) {
        CloudNotificationPO po = toNotifPO(notification);
        if (notificationMapper.selectById(notification.id()) == null) {
            notificationMapper.insert(po);
        } else {
            notificationMapper.updateById(po);
        }
        return notification;
    }

    @Override
    public Optional<CloudNotification> findNotificationById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(notificationMapper.selectById(id.trim())).map(NotificationRepositoryAdapter::toNotifDomain);
    }

    @Override
    public List<CloudNotification> findNotificationsByAccount(String accountId, boolean unreadOnly, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        var qw = new LambdaQueryWrapper<CloudNotificationPO>()
                .eq(CloudNotificationPO::getAccountId, accountId);
        if (unreadOnly) {
            qw.eq(CloudNotificationPO::isReadFlag, false);
        }
        qw.orderByDesc(CloudNotificationPO::getCreatedAt).last("LIMIT " + lim);
        return notificationMapper.selectList(qw)
                .stream()
                .map(NotificationRepositoryAdapter::toNotifDomain)
                .toList();
    }

    @Override
    public int markAllRead(String accountId, long readAt) {
        return notificationMapper.update(null, new LambdaUpdateWrapper<CloudNotificationPO>()
                .eq(CloudNotificationPO::getAccountId, accountId)
                .eq(CloudNotificationPO::isReadFlag, false)
                .set(CloudNotificationPO::isReadFlag, true)
                .set(CloudNotificationPO::getReadAt, readAt));
    }

    private static DevicePushTokenPO toTokenPO(DevicePushToken t) {
        DevicePushTokenPO po = new DevicePushTokenPO();
        po.setId(t.id());
        po.setAccountId(t.accountId());
        po.setDeviceId(t.deviceId());
        po.setPlatform(t.platform());
        po.setProvider(t.provider());
        po.setToken(t.token());
        po.setTokenEpoch(t.tokenEpoch());
        po.setEnabled(t.enabled());
        po.setCreatedAt(t.createdAt());
        po.setUpdatedAt(t.updatedAt());
        return po;
    }

    private static DevicePushToken toTokenDomain(DevicePushTokenPO po) {
        return new DevicePushToken(
                po.getId(), po.getAccountId(), po.getDeviceId(), po.getPlatform(),
                po.getProvider(), po.getToken(), po.getTokenEpoch(), po.isEnabled(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static CloudNotificationPO toNotifPO(CloudNotification n) {
        CloudNotificationPO po = new CloudNotificationPO();
        po.setId(n.id());
        po.setAccountId(n.accountId());
        po.setCategory(n.category());
        po.setTitle(n.title());
        po.setBody(n.body());
        po.setPayloadJson(n.payloadJson());
        po.setTargetDeviceId(n.targetDeviceId());
        po.setReadFlag(n.readFlag());
        po.setPushedCount(n.pushedCount());
        po.setCreatedAt(n.createdAt());
        po.setReadAt(n.readAt());
        return po;
    }

    private static CloudNotification toNotifDomain(CloudNotificationPO po) {
        return new CloudNotification(
                po.getId(), po.getAccountId(), po.getCategory(), po.getTitle(),
                po.getBody(), po.getPayloadJson(), po.getTargetDeviceId(), po.isReadFlag(),
                po.getPushedCount(), po.getCreatedAt(), po.getReadAt()
        );
    }
}
