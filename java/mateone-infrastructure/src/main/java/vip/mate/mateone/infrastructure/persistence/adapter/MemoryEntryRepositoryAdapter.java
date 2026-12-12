package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.memory.MemoryEntry;
import vip.mate.mateone.domain.memory.MemoryEntryRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.MemoryEntryMapper;
import vip.mate.mateone.infrastructure.persistence.po.MemoryEntryPO;

import java.util.List;
import java.util.Optional;

@Repository
public class MemoryEntryRepositoryAdapter implements MemoryEntryRepository {

    private final MemoryEntryMapper mapper;

    public MemoryEntryRepositoryAdapter(MemoryEntryMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public MemoryEntry save(MemoryEntry m) {
        MemoryEntryPO po = toPO(m);
        if (mapper.selectById(m.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return m;
    }

    @Override
    public Optional<MemoryEntry> findByIdAndAccountId(String id, String accountId) {
        MemoryEntryPO po = mapper.selectOne(new LambdaQueryWrapper<MemoryEntryPO>()
                .eq(MemoryEntryPO::getId, id)
                .eq(MemoryEntryPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(MemoryEntryRepositoryAdapter::toDomain);
    }

    @Override
    public List<MemoryEntry> findByAccountId(String accountId, String scope, String scopeId) {
        LambdaQueryWrapper<MemoryEntryPO> wrapper = new LambdaQueryWrapper<MemoryEntryPO>()
                .eq(MemoryEntryPO::getAccountId, accountId);
        if (scope != null && !scope.isBlank() && !"all".equalsIgnoreCase(scope)) {
            wrapper.eq(MemoryEntryPO::getScope, scope.trim().toLowerCase());
        }
        if (scopeId != null && !scopeId.isBlank()) {
            wrapper.eq(MemoryEntryPO::getScopeId, scopeId.trim());
        }
        wrapper.orderByDesc(MemoryEntryPO::getUpdatedAt);
        return mapper.selectList(wrapper).stream()
                .map(MemoryEntryRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<MemoryEntryPO>()
                .eq(MemoryEntryPO::getId, id)
                .eq(MemoryEntryPO::getAccountId, accountId));
    }

    private static MemoryEntryPO toPO(MemoryEntry m) {
        MemoryEntryPO po = new MemoryEntryPO();
        po.setId(m.id());
        po.setAccountId(m.accountId());
        po.setScope(m.scope());
        po.setScopeId(m.scopeId());
        po.setTitle(m.title());
        po.setContent(m.content());
        po.setTagsJson(m.tagsJson());
        po.setImportance(m.importance());
        po.setEmbeddingJson(m.embeddingJson());
        po.setCreatedAt(m.createdAt());
        po.setUpdatedAt(m.updatedAt());
        return po;
    }

    private static MemoryEntry toDomain(MemoryEntryPO po) {
        return new MemoryEntry(
                po.getId(), po.getAccountId(), po.getScope(), po.getScopeId(),
                po.getTitle(), po.getContent(), po.getTagsJson(), po.getImportance(),
                po.getEmbeddingJson(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
