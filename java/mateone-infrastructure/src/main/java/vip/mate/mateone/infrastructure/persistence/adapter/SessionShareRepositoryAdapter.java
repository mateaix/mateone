package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.SessionShare;
import vip.mate.mateone.domain.session.SessionShareRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionShareMapper;
import vip.mate.mateone.infrastructure.persistence.po.SessionSharePO;

import java.util.List;
import java.util.Optional;

@Repository
public class SessionShareRepositoryAdapter implements SessionShareRepository {

    private final SessionShareMapper mapper;

    public SessionShareRepositoryAdapter(SessionShareMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SessionShare save(SessionShare s) {
        SessionSharePO po = new SessionSharePO();
        po.setId(s.id());
        po.setSessionId(s.sessionId());
        po.setOwnerAccountId(s.ownerAccountId());
        po.setShareToken(s.shareToken());
        po.setVisibility(s.visibility());
        po.setExpiresAt(s.expiresAt());
        po.setCreatedAt(s.createdAt());
        if (mapper.selectById(s.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return s;
    }

    @Override
    public Optional<SessionShare> findByShareToken(String shareToken) {
        SessionSharePO po = mapper.selectOne(new LambdaQueryWrapper<SessionSharePO>()
                .eq(SessionSharePO::getShareToken, shareToken));
        return Optional.ofNullable(po).map(SessionShareRepositoryAdapter::toDomain);
    }

    @Override
    public List<SessionShare> findBySessionId(String sessionId) {
        return mapper.selectList(new LambdaQueryWrapper<SessionSharePO>()
                        .eq(SessionSharePO::getSessionId, sessionId)
                        .orderByDesc(SessionSharePO::getCreatedAt))
                .stream()
                .map(SessionShareRepositoryAdapter::toDomain)
                .toList();
    }

    private static SessionShare toDomain(SessionSharePO po) {
        return new SessionShare(
                po.getId(), po.getSessionId(), po.getOwnerAccountId(),
                po.getShareToken(), po.getVisibility(), po.getExpiresAt(), po.getCreatedAt()
        );
    }
}
