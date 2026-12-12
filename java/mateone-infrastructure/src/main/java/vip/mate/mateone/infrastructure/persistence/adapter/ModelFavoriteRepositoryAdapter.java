package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.modelaccess.ModelFavorite;
import vip.mate.mateone.domain.modelaccess.ModelFavoriteRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.ModelFavoriteMapper;
import vip.mate.mateone.infrastructure.persistence.po.ModelFavoritePO;

import java.util.List;
import java.util.Optional;

@Repository
public class ModelFavoriteRepositoryAdapter implements ModelFavoriteRepository {

    private final ModelFavoriteMapper mapper;

    public ModelFavoriteRepositoryAdapter(ModelFavoriteMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public ModelFavorite save(ModelFavorite f) {
        ModelFavoritePO po = new ModelFavoritePO();
        po.setId(f.id());
        po.setAccountId(f.accountId());
        po.setProviderId(f.providerId());
        po.setModelId(f.modelId());
        po.setCreatedAt(f.createdAt());
        mapper.insert(po);
        return f;
    }

    @Override
    public List<ModelFavorite> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<ModelFavoritePO>()
                        .eq(ModelFavoritePO::getAccountId, accountId)
                        .orderByDesc(ModelFavoritePO::getCreatedAt))
                .stream()
                .map(po -> new ModelFavorite(
                        po.getId(), po.getAccountId(), po.getProviderId(), po.getModelId(), po.getCreatedAt()))
                .toList();
    }

    @Override
    public Optional<ModelFavorite> findByAccountAndModel(String accountId, String providerId, String modelId) {
        ModelFavoritePO po = mapper.selectOne(new LambdaQueryWrapper<ModelFavoritePO>()
                .eq(ModelFavoritePO::getAccountId, accountId)
                .eq(ModelFavoritePO::getProviderId, providerId)
                .eq(ModelFavoritePO::getModelId, modelId));
        return Optional.ofNullable(po)
                .map(x -> new ModelFavorite(x.getId(), x.getAccountId(), x.getProviderId(), x.getModelId(), x.getCreatedAt()));
    }

    @Override
    public void deleteById(String id) {
        mapper.deleteById(id);
    }
}
