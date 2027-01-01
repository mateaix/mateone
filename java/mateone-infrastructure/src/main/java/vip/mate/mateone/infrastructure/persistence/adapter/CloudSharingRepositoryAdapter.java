package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.sharing.BotDeviceBinding;
import vip.mate.mateone.domain.sharing.CloudShareGrant;
import vip.mate.mateone.domain.sharing.CloudSharingRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.BotDeviceBindingMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudShareGrantMapper;
import vip.mate.mateone.infrastructure.persistence.po.BotDeviceBindingPO;
import vip.mate.mateone.infrastructure.persistence.po.CloudShareGrantPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CloudSharingRepositoryAdapter implements CloudSharingRepository {

    private final CloudShareGrantMapper grantMapper;
    private final BotDeviceBindingMapper botBindingMapper;

    public CloudSharingRepositoryAdapter(
            CloudShareGrantMapper grantMapper,
            BotDeviceBindingMapper botBindingMapper
    ) {
        this.grantMapper = grantMapper;
        this.botBindingMapper = botBindingMapper;
    }

    @Override
    public CloudShareGrant saveGrant(CloudShareGrant grant) {
        CloudShareGrantPO po = toGrantPO(grant);
        if (grantMapper.selectById(grant.id()) == null) {
            grantMapper.insert(po);
        } else {
            grantMapper.updateById(po);
        }
        return grant;
    }

    @Override
    public Optional<CloudShareGrant> findGrantById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(grantMapper.selectById(id.trim()))
                .map(CloudSharingRepositoryAdapter::toGrantDomain);
    }

    @Override
    public Optional<CloudShareGrant> findGrantByTokenHash(String tokenHash) {
        if (tokenHash == null || tokenHash.isBlank()) return Optional.empty();
        CloudShareGrantPO po = grantMapper.selectOne(new LambdaQueryWrapper<CloudShareGrantPO>()
                .eq(CloudShareGrantPO::getInviteTokenHash, tokenHash.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(CloudSharingRepositoryAdapter::toGrantDomain);
    }

    @Override
    public List<CloudShareGrant> findGrantsByOwner(String ownerAccountId) {
        return grantMapper.selectList(new LambdaQueryWrapper<CloudShareGrantPO>()
                        .eq(CloudShareGrantPO::getOwnerAccountId, ownerAccountId)
                        .orderByDesc(CloudShareGrantPO::getCreatedAt))
                .stream()
                .map(CloudSharingRepositoryAdapter::toGrantDomain)
                .toList();
    }

    @Override
    public List<CloudShareGrant> findGrantsByGrantee(String granteeAccountId) {
        return grantMapper.selectList(new LambdaQueryWrapper<CloudShareGrantPO>()
                        .eq(CloudShareGrantPO::getGranteeAccountId, granteeAccountId)
                        .orderByDesc(CloudShareGrantPO::getUpdatedAt))
                .stream()
                .map(CloudSharingRepositoryAdapter::toGrantDomain)
                .toList();
    }

    @Override
    public List<CloudShareGrant> findActiveGrantsForGranteeAndResource(
            String granteeAccountId,
            String grantType,
            String resourceId
    ) {
        return grantMapper.selectList(new LambdaQueryWrapper<CloudShareGrantPO>()
                        .eq(CloudShareGrantPO::getGranteeAccountId, granteeAccountId)
                        .eq(CloudShareGrantPO::getGrantType, grantType)
                        .eq(CloudShareGrantPO::getResourceId, resourceId)
                        .ne(CloudShareGrantPO::getStatus, "revoked")
                        .orderByDesc(CloudShareGrantPO::getUpdatedAt))
                .stream()
                .map(CloudSharingRepositoryAdapter::toGrantDomain)
                .toList();
    }

    @Override
    public BotDeviceBinding saveBotBinding(BotDeviceBinding binding) {
        BotDeviceBindingPO po = toBotPO(binding);
        if (botBindingMapper.selectById(binding.botId()) == null) {
            botBindingMapper.insert(po);
        } else {
            botBindingMapper.updateById(po);
        }
        return binding;
    }

    @Override
    public Optional<BotDeviceBinding> findBotBinding(String botId) {
        if (botId == null || botId.isBlank()) return Optional.empty();
        return Optional.ofNullable(botBindingMapper.selectById(botId.trim()))
                .map(CloudSharingRepositoryAdapter::toBotDomain);
    }

    @Override
    public List<BotDeviceBinding> findBotBindingsByOwner(String ownerAccountId) {
        return botBindingMapper.selectList(new LambdaQueryWrapper<BotDeviceBindingPO>()
                        .eq(BotDeviceBindingPO::getOwnerAccountId, ownerAccountId)
                        .orderByDesc(BotDeviceBindingPO::getUpdatedAt))
                .stream()
                .map(CloudSharingRepositoryAdapter::toBotDomain)
                .toList();
    }

    private static CloudShareGrantPO toGrantPO(CloudShareGrant g) {
        CloudShareGrantPO po = new CloudShareGrantPO();
        po.setId(g.id());
        po.setGrantType(g.grantType());
        po.setOwnerAccountId(g.ownerAccountId());
        po.setTenantId(g.tenantId());
        po.setResourceId(g.resourceId());
        po.setResourceName(g.resourceName());
        po.setInviteTokenHash(g.inviteTokenHash());
        po.setInvitePreview(g.invitePreview());
        po.setGranteeAccountId(g.granteeAccountId());
        po.setGuestAllowed(g.guestAllowed());
        po.setPermissionsJson(g.permissionsJson());
        po.setQuotaLimitUsdMicros(g.quotaLimitUsdMicros());
        po.setQuotaUsedUsdMicros(g.quotaUsedUsdMicros());
        po.setMaxUses(g.maxUses());
        po.setUsedCount(g.usedCount());
        po.setStatus(g.status());
        po.setExpiresAt(g.expiresAt());
        po.setCreatedAt(g.createdAt());
        po.setUpdatedAt(g.updatedAt());
        return po;
    }

    private static CloudShareGrant toGrantDomain(CloudShareGrantPO po) {
        return new CloudShareGrant(
                po.getId(),
                po.getGrantType(),
                po.getOwnerAccountId(),
                po.getTenantId(),
                po.getResourceId(),
                po.getResourceName(),
                po.getInviteTokenHash(),
                po.getInvitePreview(),
                po.getGranteeAccountId(),
                po.isGuestAllowed(),
                po.getPermissionsJson(),
                po.getQuotaLimitUsdMicros(),
                po.getQuotaUsedUsdMicros(),
                po.getMaxUses(),
                po.getUsedCount(),
                po.getStatus(),
                po.getExpiresAt(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }

    private static BotDeviceBindingPO toBotPO(BotDeviceBinding b) {
        BotDeviceBindingPO po = new BotDeviceBindingPO();
        po.setBotId(b.botId());
        po.setOwnerAccountId(b.ownerAccountId());
        po.setDeviceId(b.deviceId());
        po.setMigrationEpoch(b.migrationEpoch());
        po.setPreviousDeviceId(b.previousDeviceId());
        po.setStatus(b.status());
        po.setCreatedAt(b.createdAt());
        po.setUpdatedAt(b.updatedAt());
        return po;
    }

    private static BotDeviceBinding toBotDomain(BotDeviceBindingPO po) {
        return new BotDeviceBinding(
                po.getBotId(),
                po.getOwnerAccountId(),
                po.getDeviceId(),
                po.getMigrationEpoch(),
                po.getPreviousDeviceId(),
                po.getStatus(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
