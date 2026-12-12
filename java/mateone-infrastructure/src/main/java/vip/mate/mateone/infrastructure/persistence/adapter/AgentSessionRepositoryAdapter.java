package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.AgentSession;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionMapper;
import vip.mate.mateone.infrastructure.persistence.po.SessionPO;

import java.util.List;
import java.util.Optional;

@Repository
public class AgentSessionRepositoryAdapter implements AgentSessionRepository {

    private final SessionMapper mapper;

    public AgentSessionRepositoryAdapter(SessionMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public AgentSession save(AgentSession s) {
        SessionPO po = toPO(s);
        if (mapper.selectById(s.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return s;
    }

    @Override
    public Optional<AgentSession> findByIdAndAccountId(String id, String accountId) {
        SessionPO po = mapper.selectOne(new LambdaQueryWrapper<SessionPO>()
                .eq(SessionPO::getId, id)
                .eq(SessionPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(AgentSessionRepositoryAdapter::toDomain);
    }

    @Override
    public List<AgentSession> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<SessionPO>()
                        .eq(SessionPO::getAccountId, accountId)
                        .orderByDesc(SessionPO::getUpdatedAt))
                .stream()
                .map(AgentSessionRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<SessionPO>()
                .eq(SessionPO::getId, id)
                .eq(SessionPO::getAccountId, accountId));
    }

    @Override
    public boolean markInboxHandledConditionally(
            String id,
            String accountId,
            String expectedLastActivityAt,
            String handledAtIso,
            long updatedAt
    ) {
        LambdaUpdateWrapper<SessionPO> uw = new LambdaUpdateWrapper<SessionPO>()
                .eq(SessionPO::getId, id)
                .eq(SessionPO::getAccountId, accountId)
                .set(SessionPO::getInboxHandledAt, handledAtIso)
                .set(SessionPO::isUnread, false)
                .set(SessionPO::getUpdatedAt, updatedAt);
        if (expectedLastActivityAt == null) {
            uw.isNull(SessionPO::getLastActivityAt);
        } else {
            uw.eq(SessionPO::getLastActivityAt, expectedLastActivityAt);
        }
        return mapper.update(null, uw) > 0;
    }

    private static SessionPO toPO(AgentSession s) {
        SessionPO po = new SessionPO();
        po.setId(s.id());
        po.setAccountId(s.accountId());
        po.setDeviceId(s.deviceId());
        po.setTitle(s.title());
        po.setHarnessKind(s.harnessKind());
        po.setModelId(s.modelId());
        po.setProviderId(s.providerId());
        po.setWorkingDir(s.workingDir());
        po.setProjectDir(s.projectDir());
        po.setWorktreePath(s.worktreePath());
        po.setStatus(s.status());
        po.setSource(s.source());
        po.setCompanionBotId(s.companionBotId());
        po.setPinnedAt(s.pinnedAt());
        po.setSnoozedUntil(s.snoozedUntil());
        po.setSnoozedAt(s.snoozedAt());
        po.setUserSendAt(s.userSendAt());
        po.setLastActivityAt(s.lastActivityAt());
        po.setInboxHandledAt(s.inboxHandledAt());
        po.setImInboxBound(s.imInboxBound());
        po.setWaitingForInput(s.waitingForInput());
        po.setUnread(s.unread());
        po.setRunning(s.running());
        po.setQuietRun(s.quietRun());
        po.setFollowing(s.following());
        po.setProjectMuted(s.projectMuted());
        po.setTurnInboxPolicy(s.turnInboxPolicy());
        po.setContextWindowUsed(s.contextWindowUsed());
        po.setContextWindowLimit(s.contextWindowLimit());
        po.setMetadataJson(s.metadataJson());
        po.setCreatedAt(s.createdAt());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static AgentSession toDomain(SessionPO po) {
        return new AgentSession(
                po.getId(), po.getAccountId(), po.getDeviceId(), po.getTitle(),
                po.getHarnessKind(), po.getModelId(), po.getProviderId(),
                po.getWorkingDir(), po.getProjectDir(), po.getWorktreePath(),
                po.getStatus(), po.getSource(), po.getCompanionBotId(),
                po.getPinnedAt(), po.getSnoozedUntil(), po.getSnoozedAt(),
                po.getUserSendAt(), po.getLastActivityAt(), po.getInboxHandledAt(),
                po.isImInboxBound(), po.isWaitingForInput(), po.isUnread(),
                po.isRunning(), po.isQuietRun(), po.isFollowing(), po.isProjectMuted(),
                po.getTurnInboxPolicy(), po.getContextWindowUsed(), po.getContextWindowLimit(),
                po.getMetadataJson(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
