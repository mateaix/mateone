package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.DailyModelUsageMapper;
import vip.mate.mateone.infrastructure.persistence.po.DailyModelUsagePO;

import java.util.List;
import java.util.Optional;

@Repository
public class DailyModelUsageRepositoryAdapter implements DailyModelUsageRepository {

    private final DailyModelUsageMapper mapper;

    public DailyModelUsageRepositoryAdapter(DailyModelUsageMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public DailyModelUsage save(DailyModelUsage u) {
        DailyModelUsagePO po = new DailyModelUsagePO();
        po.setId(u.id());
        po.setAccountId(u.accountId());
        po.setUsageDate(u.usageDate());
        po.setProviderId(u.providerId());
        po.setModelId(u.modelId());
        po.setHarnessKind(u.harnessKind());
        po.setInputTokens(u.inputTokens());
        po.setOutputTokens(u.outputTokens());
        po.setCacheReadTokens(u.cacheReadTokens());
        po.setCacheWriteTokens(u.cacheWriteTokens());
        po.setCostUsdMicros(u.costUsdMicros());
        po.setRequestCount(u.requestCount());
        if (mapper.selectById(u.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return u;
    }

    @Override
    public List<DailyModelUsage> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<DailyModelUsagePO>()
                        .eq(DailyModelUsagePO::getAccountId, accountId)
                        .orderByDesc(DailyModelUsagePO::getUsageDate))
                .stream()
                .map(DailyModelUsageRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<DailyModelUsage> findBucket(
            String accountId, String usageDate, String providerId, String modelId, String harnessKind) {
        DailyModelUsagePO po = mapper.selectOne(new LambdaQueryWrapper<DailyModelUsagePO>()
                .eq(DailyModelUsagePO::getAccountId, accountId)
                .eq(DailyModelUsagePO::getUsageDate, usageDate)
                .eq(DailyModelUsagePO::getProviderId, providerId)
                .eq(DailyModelUsagePO::getModelId, modelId)
                .eq(DailyModelUsagePO::getHarnessKind, harnessKind));
        return Optional.ofNullable(po).map(DailyModelUsageRepositoryAdapter::toDomain);
    }

    private static DailyModelUsage toDomain(DailyModelUsagePO po) {
        return new DailyModelUsage(
                po.getId(), po.getAccountId(), po.getUsageDate(), po.getProviderId(),
                po.getModelId(), po.getHarnessKind(), po.getInputTokens(), po.getOutputTokens(),
                po.getCacheReadTokens(), po.getCacheWriteTokens(), po.getCostUsdMicros(), po.getRequestCount()
        );
    }
}
