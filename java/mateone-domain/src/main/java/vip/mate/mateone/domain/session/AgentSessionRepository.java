package vip.mate.mateone.domain.session;

import java.util.List;
import java.util.Optional;

public interface AgentSessionRepository {
    AgentSession save(AgentSession session);

    Optional<AgentSession> findByIdAndAccountId(String id, String accountId);

    List<AgentSession> findByAccountId(String accountId);

    void deleteByIdAndAccountId(String id, String accountId);

    /**
     * Cindy-parity atomic conditional update: marks `inbox_handled_at` ONLY when
     * `last_activity_at` matches `expectedLastActivityAt` (preventing stale UI completion
     * from swallowing a newer incoming turn).
     */
    boolean markInboxHandledConditionally(
            String id,
            String accountId,
            String expectedLastActivityAt,
            String handledAtIso,
            long updatedAt
    );
}
