package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.modelaccess.CustomProvider;
import vip.mate.mateone.domain.modelaccess.CustomProviderRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.CustomProviderMapper;
import vip.mate.mateone.infrastructure.persistence.po.CustomProviderPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CustomProviderRepositoryAdapter implements CustomProviderRepository {

    private final CustomProviderMapper mapper;

    public CustomProviderRepositoryAdapter(CustomProviderMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public CustomProvider save(CustomProvider p) {
        CustomProviderPO po = toPO(p);
        if (mapper.selectById(p.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return p;
    }

    @Override
    public List<CustomProvider> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<CustomProviderPO>()
                        .eq(CustomProviderPO::getAccountId, accountId)
                        .orderByDesc(CustomProviderPO::getCreatedAt))
                .stream()
                .map(CustomProviderRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<CustomProvider> findSharedEnabled() {
        return mapper.selectList(new LambdaQueryWrapper<CustomProviderPO>()
                        .eq(CustomProviderPO::isShareEnabled, true)
                        .eq(CustomProviderPO::isEnabled, true))
                .stream()
                .map(CustomProviderRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<CustomProvider> findById(String id) {
        return Optional.ofNullable(mapper.selectById(id)).map(CustomProviderRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<CustomProvider> findByIdAndAccountId(String id, String accountId) {
        CustomProviderPO po = mapper.selectOne(new LambdaQueryWrapper<CustomProviderPO>()
                .eq(CustomProviderPO::getId, id)
                .eq(CustomProviderPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(CustomProviderRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<CustomProviderPO>()
                .eq(CustomProviderPO::getId, id)
                .eq(CustomProviderPO::getAccountId, accountId));
    }

    private static CustomProviderPO toPO(CustomProvider p) {
        CustomProviderPO po = new CustomProviderPO();
        po.setId(p.id());
        po.setAccountId(p.accountId());
        po.setName(p.name());
        po.setProtocolType(p.protocolType());
        po.setBaseUrl(p.baseUrl());
        po.setApiKeyEncrypted(p.apiKeyEncrypted());
        po.setModelsJson(p.modelsJson());
        po.setShareEnabled(p.shareEnabled());
        po.setEnabled(p.enabled());
        po.setCreatedAt(p.createdAt());
        po.setUpdatedAt(p.updatedAt());
        return po;
    }

    private static CustomProvider toDomain(CustomProviderPO po) {
        return new CustomProvider(
                po.getId(), po.getAccountId(), po.getName(), po.getProtocolType(),
                po.getBaseUrl(), po.getApiKeyEncrypted(), po.getModelsJson(),
                po.isShareEnabled(), po.isEnabled(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
