package vip.mate.mateone.domain.modelaccess;

import java.util.List;
import java.util.Optional;

public interface DailyModelUsageRepository {
    DailyModelUsage save(DailyModelUsage usage);
    List<DailyModelUsage> findByAccountId(String accountId);
    Optional<DailyModelUsage> findBucket(
            String accountId, String usageDate, String providerId, String modelId, String harnessKind);
}
