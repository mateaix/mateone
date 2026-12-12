package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.AgentHandoff;
import vip.mate.mateone.domain.session.AgentHandoffRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.AgentHandoffMapper;
import vip.mate.mateone.infrastructure.persistence.po.AgentHandoffPO;

import java.util.List;

@Repository
public class AgentHandoffRepositoryAdapter implements AgentHandoffRepository {

    private final AgentHandoffMapper mapper;

    public AgentHandoffRepositoryAdapter(AgentHandoffMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public AgentHandoff save(AgentHandoff h) {
        AgentHandoffPO po = new AgentHandoffPO();
        po.setId(h.id());
        po.setSessionId(h.sessionId());
        po.setFromHarness(h.fromHarness());
        po.setToHarness(h.toHarness());
        po.setSummaryText(h.summaryText());
        po.setContextSnapshotJson(h.contextSnapshotJson());
        po.setStatus(h.status());
        po.setCreatedAt(h.createdAt());
        if (mapper.selectById(h.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return h;
    }

    @Override
    public List<AgentHandoff> findBySessionId(String sessionId) {
        return mapper.selectList(new LambdaQueryWrapper<AgentHandoffPO>()
                        .eq(AgentHandoffPO::getSessionId, sessionId)
                        .orderByDesc(AgentHandoffPO::getCreatedAt))
                .stream()
                .map(po -> new AgentHandoff(
                        po.getId(), po.getSessionId(), po.getFromHarness(), po.getToHarness(),
                        po.getSummaryText(), po.getContextSnapshotJson(), po.getStatus(), po.getCreatedAt()
                ))
                .toList();
    }
}
