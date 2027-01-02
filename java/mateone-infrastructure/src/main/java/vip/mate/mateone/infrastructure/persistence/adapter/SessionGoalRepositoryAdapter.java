package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.automation.SessionGoal;
import vip.mate.mateone.domain.automation.SessionGoalRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionGoalMapper;
import vip.mate.mateone.infrastructure.persistence.po.SessionGoalPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SessionGoalRepositoryAdapter implements SessionGoalRepository {

    private final SessionGoalMapper mapper;

    public SessionGoalRepositoryAdapter(SessionGoalMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SessionGoal save(SessionGoal g) {
        SessionGoalPO po = toPO(g);
        if (mapper.selectById(g.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return g;
    }

    @Override
    public Optional<SessionGoal> findByIdAndAccountId(String id, String accountId) {
        SessionGoalPO po = mapper.selectOne(new LambdaQueryWrapper<SessionGoalPO>()
                .eq(SessionGoalPO::getId, id)
                .eq(SessionGoalPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(SessionGoalRepositoryAdapter::toDomain);
    }

    @Override
    public List<SessionGoal> findByAccountId(String accountId, String sessionId) {
        LambdaQueryWrapper<SessionGoalPO> wrapper = new LambdaQueryWrapper<SessionGoalPO>()
                .eq(SessionGoalPO::getAccountId, accountId);
        if (sessionId != null && !sessionId.isBlank()) {
            wrapper.eq(SessionGoalPO::getSessionId, sessionId);
        }
        wrapper.orderByDesc(SessionGoalPO::getUpdatedAt);
        return mapper.selectList(wrapper).stream()
                .map(SessionGoalRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<SessionGoal> findDueActiveGoals(long nowEpochMillis) {
        return mapper.selectList(new LambdaQueryWrapper<SessionGoalPO>()
                        .eq(SessionGoalPO::getStatus, "active")
                        .isNotNull(SessionGoalPO::getNextCheckAt)
                        .le(SessionGoalPO::getNextCheckAt, nowEpochMillis))
                .stream()
                .map(SessionGoalRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public boolean deleteByIdAndAccountId(String id, String accountId) {
        return mapper.delete(new LambdaQueryWrapper<SessionGoalPO>()
                .eq(SessionGoalPO::getId, id)
                .eq(SessionGoalPO::getAccountId, accountId)) > 0;
    }

    @Override
    public int deleteByAccountIdAndSessionId(String accountId, String sessionId) {
        return mapper.delete(new LambdaQueryWrapper<SessionGoalPO>()
                .eq(SessionGoalPO::getAccountId, accountId)
                .eq(SessionGoalPO::getSessionId, sessionId));
    }

    private static SessionGoalPO toPO(SessionGoal g) {
        SessionGoalPO po = new SessionGoalPO();
        po.setId(g.id());
        po.setSessionId(g.sessionId());
        po.setAccountId(g.accountId());
        po.setTitle(g.title());
        po.setObjective(g.objective());
        po.setAcceptanceCriteria(g.acceptanceCriteria());
        po.setStatus(g.status());
        po.setProgressPct(g.progressPct());
        po.setMaxTurns(g.maxTurns());
        po.setBudgetTokens(g.budgetTokens());
        po.setNoProgressLimit(g.noProgressLimit());
        po.setTurnsUsed(g.turnsUsed());
        po.setTokensUsed(g.tokensUsed());
        po.setNoProgressStreak(g.noProgressStreak());
        po.setLastReason(g.lastReason());
        po.setWaitingSince(g.waitingSince());
        po.setUsageResetAt(g.usageResetAt());
        po.setNetworkFirstFailedAt(g.networkFirstFailedAt());
        po.setNetworkOnlineAttempts(g.networkOnlineAttempts());
        po.setCheckIntervalMs(g.checkIntervalMs());
        po.setVerdictJson(g.verdictJson());
        po.setCheckpointsJson(g.checkpointsJson());
        po.setNextCheckAt(g.nextCheckAt());
        po.setStartedAt(g.startedAt());
        po.setCreatedAt(g.createdAt());
        po.setUpdatedAt(g.updatedAt());
        return po;
    }

    private static SessionGoal toDomain(SessionGoalPO po) {
        long startedAt = po.getStartedAt() != null && po.getStartedAt() > 0
                ? po.getStartedAt()
                : po.getCreatedAt();
        return new SessionGoal(
                po.getId(),
                po.getSessionId(),
                po.getAccountId(),
                po.getTitle(),
                po.getObjective(),
                po.getAcceptanceCriteria(),
                po.getStatus(),
                po.getProgressPct(),
                po.getMaxTurns(),
                po.getBudgetTokens(),
                po.getNoProgressLimit(),
                po.getTurnsUsed(),
                po.getTokensUsed(),
                po.getNoProgressStreak(),
                po.getLastReason(),
                po.getWaitingSince(),
                po.getUsageResetAt(),
                po.getNetworkFirstFailedAt(),
                po.getNetworkOnlineAttempts(),
                po.getCheckIntervalMs(),
                po.getVerdictJson(),
                po.getCheckpointsJson(),
                po.getNextCheckAt(),
                startedAt,
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
