package vip.mate.mateone.domain.automation;

import java.util.List;
import java.util.Optional;

public interface SessionGoalRepository {

    SessionGoal save(SessionGoal goal);

    Optional<SessionGoal> findByIdAndAccountId(String id, String accountId);

    List<SessionGoal> findByAccountId(String accountId, String sessionId);

    List<SessionGoal> findDueActiveGoals(long nowEpochMillis);
}
