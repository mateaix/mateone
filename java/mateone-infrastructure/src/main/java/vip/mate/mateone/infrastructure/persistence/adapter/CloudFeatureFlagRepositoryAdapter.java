package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.release.CloudFeatureFlag;
import vip.mate.mateone.domain.release.CloudFeatureFlagRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudFeatureFlagMapper;
import vip.mate.mateone.infrastructure.persistence.po.CloudFeatureFlagPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CloudFeatureFlagRepositoryAdapter implements CloudFeatureFlagRepository {

    private final CloudFeatureFlagMapper mapper;

    public CloudFeatureFlagRepositoryAdapter(CloudFeatureFlagMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public CloudFeatureFlag save(CloudFeatureFlag flag) {
        CloudFeatureFlagPO po = toPO(flag);
        if (mapper.selectById(flag.flagKey()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return flag;
    }

    @Override
    public Optional<CloudFeatureFlag> findByKey(String flagKey) {
        if (flagKey == null || flagKey.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(mapper.selectById(flagKey.trim())).map(CloudFeatureFlagRepositoryAdapter::toDomain);
    }

    @Override
    public List<CloudFeatureFlag> findAll() {
        return mapper.selectList(new LambdaQueryWrapper<CloudFeatureFlagPO>()
                        .orderByAsc(CloudFeatureFlagPO::getFlagKey))
                .stream()
                .map(CloudFeatureFlagRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteByKey(String flagKey) {
        if (flagKey != null && !flagKey.isBlank()) {
            mapper.deleteById(flagKey.trim());
        }
    }

    private static CloudFeatureFlagPO toPO(CloudFeatureFlag f) {
        CloudFeatureFlagPO po = new CloudFeatureFlagPO();
        po.setFlagKey(f.flagKey());
        po.setEnabled(f.enabled());
        po.setRolloutPercent(f.rolloutPercent());
        po.setTargetRegion(f.targetRegion());
        po.setTargetTenantIds(f.targetTenantIds());
        po.setMinClientVersion(f.minClientVersion());
        po.setPayloadJson(f.payloadJson());
        po.setDescription(f.description());
        po.setUpdatedBy(f.updatedBy());
        po.setUpdatedAt(f.updatedAt());
        return po;
    }

    private static CloudFeatureFlag toDomain(CloudFeatureFlagPO po) {
        return new CloudFeatureFlag(
                po.getFlagKey(),
                po.isEnabled(),
                po.getRolloutPercent(),
                po.getTargetRegion(),
                po.getTargetTenantIds(),
                po.getMinClientVersion(),
                po.getPayloadJson(),
                po.getDescription(),
                po.getUpdatedBy(),
                po.getUpdatedAt()
        );
    }
}
