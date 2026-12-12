package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.marketplace.McpAppViewState;
import vip.mate.mateone.domain.marketplace.McpAppViewStateRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.McpAppViewStateMapper;
import vip.mate.mateone.infrastructure.persistence.po.McpAppViewStatePO;

import java.util.List;
import java.util.Optional;

@Repository
public class McpAppViewStateRepositoryAdapter implements McpAppViewStateRepository {

    private final McpAppViewStateMapper mapper;

    public McpAppViewStateRepositoryAdapter(McpAppViewStateMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public McpAppViewState save(McpAppViewState state) {
        McpAppViewStatePO po = toPO(state);
        if (mapper.selectById(state.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return state;
    }

    @Override
    public Optional<McpAppViewState> findBySessionPluginView(String sessionId, String pluginId, String viewKey) {
        McpAppViewStatePO po = mapper.selectOne(new LambdaQueryWrapper<McpAppViewStatePO>()
                .eq(McpAppViewStatePO::getSessionId, sessionId)
                .eq(McpAppViewStatePO::getPluginId, pluginId)
                .eq(McpAppViewStatePO::getViewKey, viewKey));
        return Optional.ofNullable(po).map(McpAppViewStateRepositoryAdapter::toDomain);
    }

    @Override
    public List<McpAppViewState> findBySessionId(String sessionId) {
        return mapper.selectList(new LambdaQueryWrapper<McpAppViewStatePO>()
                        .eq(McpAppViewStatePO::getSessionId, sessionId)
                        .orderByDesc(McpAppViewStatePO::getUpdatedAt))
                .stream()
                .map(McpAppViewStateRepositoryAdapter::toDomain)
                .toList();
    }

    private static McpAppViewStatePO toPO(McpAppViewState s) {
        McpAppViewStatePO po = new McpAppViewStatePO();
        po.setId(s.id());
        po.setSessionId(s.sessionId());
        po.setPluginId(s.pluginId());
        po.setViewKey(s.viewKey());
        po.setStateJson(s.stateJson());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static McpAppViewState toDomain(McpAppViewStatePO po) {
        return new McpAppViewState(
                po.getId(),
                po.getSessionId(),
                po.getPluginId(),
                po.getViewKey(),
                po.getStateJson(),
                po.getUpdatedAt()
        );
    }
}
