package vip.mate.mateone.domain.modelaccess;

import java.util.List;
import java.util.Optional;

public interface ModelFavoriteRepository {
    ModelFavorite save(ModelFavorite favorite);
    List<ModelFavorite> findByAccountId(String accountId);
    Optional<ModelFavorite> findByAccountAndModel(String accountId, String providerId, String modelId);
    void deleteById(String id);
}
