package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.memory.MemoryEdge;
import vip.mate.mateone.domain.memory.MemoryEdgeRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.MemoryEdgeMapper;
import vip.mate.mateone.infrastructure.persistence.po.MemoryEdgePO;

import java.util.List;

@Repository
public class MemoryEdgeRepositoryAdapter implements MemoryEdgeRepository {

    private final MemoryEdgeMapper mapper;

    public MemoryEdgeRepositoryAdapter(MemoryEdgeMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public MemoryEdge save(MemoryEdge edge) {
        MemoryEdgePO po = new MemoryEdgePO();
        po.setId(edge.id());
        po.setAccountId(edge.accountId());
        po.setSourceMemoryId(edge.sourceMemoryId());
        po.setTargetMemoryId(edge.targetMemoryId());
        po.setRelation(edge.relation());
        po.setWeight(edge.weight());
        po.setCreatedAt(edge.createdAt());
        mapper.insert(po);
        return edge;
    }

    @Override
    public List<MemoryEdge> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<MemoryEdgePO>()
                        .eq(MemoryEdgePO::getAccountId, accountId)
                        .orderByAsc(MemoryEdgePO::getCreatedAt))
                .stream()
                .map(po -> new MemoryEdge(
                        po.getId(),
                        po.getAccountId(),
                        po.getSourceMemoryId(),
                        po.getTargetMemoryId(),
                        po.getRelation(),
                        po.getWeight(),
                        po.getCreatedAt()
                ))
                .toList();
    }
}
