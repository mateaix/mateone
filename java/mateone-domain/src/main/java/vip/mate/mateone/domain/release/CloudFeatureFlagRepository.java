package vip.mate.mateone.domain.release;

import java.util.List;
import java.util.Optional;

public interface CloudFeatureFlagRepository {
    CloudFeatureFlag save(CloudFeatureFlag flag);

    Optional<CloudFeatureFlag> findByKey(String flagKey);

    List<CloudFeatureFlag> findAll();

    void deleteByKey(String flagKey);
}
