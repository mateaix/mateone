package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.ScopedApiKey;
import vip.mate.mateone.domain.identity.ScopedApiKeyRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.ScopedApiKeyMapper;
import vip.mate.mateone.infrastructure.persistence.po.ScopedApiKeyPO;

import java.util.List;
import java.util.Optional;

@Repository
public class ScopedApiKeyRepositoryAdapter implements ScopedApiKeyRepository {

    private final ScopedApiKeyMapper mapper;

    public ScopedApiKeyRepositoryAdapter(ScopedApiKeyMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public ScopedApiKey save(ScopedApiKey key) {
        ScopedApiKeyPO po = new ScopedApiKeyPO();
        po.setId(key.id());
        po.setTenantId(key.tenantId());
        po.setAccountId(key.accountId());
        po.setName(key.name());
        po.setKeyPrefix(key.keyPrefix());
        po.setKeyHash(key.keyHash());
        po.setScopesJson(key.scopesJson());
        po.setRevoked(key.revoked());
        po.setExpiresAt(key.expiresAt());
        po.setCreatedAt(key.createdAt());
        if (mapper.selectById(key.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return key;
    }

    @Override
    public Optional<ScopedApiKey> findByIdAndTenantId(String id, String tenantId) {
        ScopedApiKeyPO po = mapper.selectOne(new LambdaQueryWrapper<ScopedApiKeyPO>()
                .eq(ScopedApiKeyPO::getId, id)
                .eq(ScopedApiKeyPO::getTenantId, tenantId));
        return Optional.ofNullable(po).map(ScopedApiKeyRepositoryAdapter::toDomain);
    }

    @Override
    public List<ScopedApiKey> findByTenantId(String tenantId) {
        return mapper.selectList(new LambdaQueryWrapper<ScopedApiKeyPO>()
                        .eq(ScopedApiKeyPO::getTenantId, tenantId)
                        .orderByDesc(ScopedApiKeyPO::getCreatedAt))
                .stream()
                .map(ScopedApiKeyRepositoryAdapter::toDomain)
                .toList();
    }

    private static ScopedApiKey toDomain(ScopedApiKeyPO po) {
        return new ScopedApiKey(
                po.getId(),
                po.getTenantId(),
                po.getAccountId(),
                po.getName(),
                po.getKeyPrefix(),
                po.getKeyHash(),
                po.getScopesJson(),
                po.isRevoked(),
                po.getExpiresAt(),
                po.getCreatedAt()
        );
    }
}
