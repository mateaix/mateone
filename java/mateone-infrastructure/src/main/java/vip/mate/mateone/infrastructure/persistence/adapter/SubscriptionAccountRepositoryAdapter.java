package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccount;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccountRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SubscriptionAccountMapper;
import vip.mate.mateone.infrastructure.persistence.po.SubscriptionAccountPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SubscriptionAccountRepositoryAdapter implements SubscriptionAccountRepository {

    private final SubscriptionAccountMapper mapper;

    public SubscriptionAccountRepositoryAdapter(SubscriptionAccountMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SubscriptionAccount save(SubscriptionAccount s) {
        SubscriptionAccountPO po = toPO(s);
        if (mapper.selectById(s.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return s;
    }

    @Override
    public List<SubscriptionAccount> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<SubscriptionAccountPO>()
                        .eq(SubscriptionAccountPO::getAccountId, accountId)
                        .orderByAsc(SubscriptionAccountPO::getPriority)
                        .orderByAsc(SubscriptionAccountPO::getCreatedAt))
                .stream()
                .map(SubscriptionAccountRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<SubscriptionAccount> findByIdAndAccountId(String id, String accountId) {
        SubscriptionAccountPO po = mapper.selectOne(new LambdaQueryWrapper<SubscriptionAccountPO>()
                .eq(SubscriptionAccountPO::getId, id)
                .eq(SubscriptionAccountPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(SubscriptionAccountRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<SubscriptionAccountPO>()
                .eq(SubscriptionAccountPO::getId, id)
                .eq(SubscriptionAccountPO::getAccountId, accountId));
    }

    private static SubscriptionAccountPO toPO(SubscriptionAccount s) {
        SubscriptionAccountPO po = new SubscriptionAccountPO();
        po.setId(s.id());
        po.setAccountId(s.accountId());
        po.setProviderType(s.providerType());
        po.setLabel(s.label());
        po.setCredentialsEncrypted(s.credentialsEncrypted());
        po.setPlanTier(s.planTier());
        po.setQuotaRemainingPct(s.quotaRemainingPct());
        po.setCooldownUntil(s.cooldownUntil());
        po.setPriority(s.priority());
        po.setEnabled(s.enabled());
        po.setCreatedAt(s.createdAt());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static SubscriptionAccount toDomain(SubscriptionAccountPO po) {
        return new SubscriptionAccount(
                po.getId(), po.getAccountId(), po.getProviderType(), po.getLabel(),
                po.getCredentialsEncrypted(), po.getPlanTier(), po.getQuotaRemainingPct(),
                po.getCooldownUntil(), po.getPriority(), po.isEnabled(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
