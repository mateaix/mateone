package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.marketplace.GhostCard;
import vip.mate.mateone.domain.marketplace.GhostCardRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.GhostCardMapper;
import vip.mate.mateone.infrastructure.persistence.po.GhostCardPO;

import java.util.List;
import java.util.Optional;

@Repository
public class GhostCardRepositoryAdapter implements GhostCardRepository {

    private final GhostCardMapper mapper;

    public GhostCardRepositoryAdapter(GhostCardMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public GhostCard save(GhostCard card) {
        GhostCardPO po = toPO(card);
        if (mapper.selectById(card.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return card;
    }

    @Override
    public Optional<GhostCard> findById(String id) {
        return Optional.ofNullable(mapper.selectById(id)).map(GhostCardRepositoryAdapter::toDomain);
    }

    @Override
    public List<GhostCard> findBySessionId(String sessionId) {
        return mapper.selectList(new LambdaQueryWrapper<GhostCardPO>()
                        .eq(GhostCardPO::getSessionId, sessionId)
                        .orderByAsc(GhostCardPO::getCreatedAt))
                .stream()
                .map(GhostCardRepositoryAdapter::toDomain)
                .toList();
    }

    private static GhostCardPO toPO(GhostCard c) {
        GhostCardPO po = new GhostCardPO();
        po.setId(c.id());
        po.setSessionId(c.sessionId());
        po.setPluginId(c.pluginId());
        po.setCardJson(c.cardJson());
        po.setStatus(c.status());
        po.setCreatedAt(c.createdAt());
        return po;
    }

    private static GhostCard toDomain(GhostCardPO po) {
        return new GhostCard(
                po.getId(),
                po.getSessionId(),
                po.getPluginId(),
                po.getCardJson(),
                po.getStatus(),
                po.getCreatedAt()
        );
    }
}
