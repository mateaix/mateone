package vip.mate.mateone.domain.session;

import java.util.List;

public interface SessionMessageRepository {
    SessionMessage save(SessionMessage message);

    List<SessionMessage> findBySessionId(String sessionId);

    int nextSequenceForSession(String sessionId);

    int deleteBySessionIdAndSeqGreaterThanEqual(String sessionId, int fromSeq);

    List<SessionMessage> searchByAccountAndText(String accountId, String query, int limit);
}
