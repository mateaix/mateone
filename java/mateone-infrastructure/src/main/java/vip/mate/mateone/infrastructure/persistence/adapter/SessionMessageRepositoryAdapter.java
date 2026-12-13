package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.domain.session.SessionMessageRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.MessageMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionMapper;
import vip.mate.mateone.infrastructure.persistence.po.MessagePO;
import vip.mate.mateone.infrastructure.persistence.po.SessionPO;

import java.util.List;

@Repository
public class SessionMessageRepositoryAdapter implements SessionMessageRepository {

    private final MessageMapper mapper;
    private final SessionMapper sessionMapper;

    public SessionMessageRepositoryAdapter(MessageMapper mapper, SessionMapper sessionMapper) {
        this.mapper = mapper;
        this.sessionMapper = sessionMapper;
    }

    @Override
    public SessionMessage save(SessionMessage m) {
        MessagePO po = toPO(m);
        if (mapper.selectById(m.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return m;
    }

    @Override
    public List<SessionMessage> findBySessionId(String sessionId) {
        return mapper.selectList(new LambdaQueryWrapper<MessagePO>()
                        .eq(MessagePO::getSessionId, sessionId)
                        .orderByAsc(MessagePO::getSeq))
                .stream()
                .map(SessionMessageRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public int nextSequenceForSession(String sessionId) {
        MessagePO last = mapper.selectOne(new LambdaQueryWrapper<MessagePO>()
                .eq(MessagePO::getSessionId, sessionId)
                .orderByDesc(MessagePO::getSeq)
                .last("LIMIT 1"));
        return last == null ? 1 : last.getSeq() + 1;
    }

    @Override
    public int deleteBySessionIdAndSeqGreaterThanEqual(String sessionId, int fromSeq) {
        return mapper.delete(new LambdaQueryWrapper<MessagePO>()
                .eq(MessagePO::getSessionId, sessionId)
                .ge(MessagePO::getSeq, fromSeq));
    }

    @Override
    public List<SessionMessage> searchByAccountAndText(String accountId, String query, int limit) {
        List<String> sessionIds = sessionMapper.selectList(new LambdaQueryWrapper<SessionPO>()
                        .eq(SessionPO::getAccountId, accountId))
                .stream()
                .map(SessionPO::getId)
                .toList();
        if (sessionIds.isEmpty() || query == null || query.isBlank()) {
            return List.of();
        }
        return mapper.selectList(new LambdaQueryWrapper<MessagePO>()
                        .in(MessagePO::getSessionId, sessionIds)
                        .like(MessagePO::getContentText, query.trim())
                        .orderByDesc(MessagePO::getCreatedAt)
                        .last("LIMIT " + Math.max(1, Math.min(limit, 100))))
                .stream()
                .map(SessionMessageRepositoryAdapter::toDomain)
                .toList();
    }

    private static MessagePO toPO(SessionMessage m) {
        MessagePO po = new MessagePO();
        po.setId(m.id());
        po.setSessionId(m.sessionId());
        po.setSeq(m.seq());
        po.setRole(m.role());
        po.setHarnessKind(m.harnessKind());
        po.setSenderId(m.senderId());
        po.setSenderName(m.senderName());
        po.setContentText(m.contentText());
        po.setBlocksJson(m.blocksJson());
        po.setToolCallsJson(m.toolCallsJson());
        po.setUsageJson(m.usageJson());
        po.setPrRefsJson(m.prRefsJson());
        po.setCreatedAt(m.createdAt());
        return po;
    }

    private static SessionMessage toDomain(MessagePO po) {
        return new SessionMessage(
                po.getId(), po.getSessionId(), po.getSeq(), po.getRole(),
                po.getHarnessKind(), po.getSenderId(), po.getSenderName(),
                po.getContentText(), po.getBlocksJson(), po.getToolCallsJson(),
                po.getUsageJson(), po.getPrRefsJson(), po.getCreatedAt()
        );
    }
}
