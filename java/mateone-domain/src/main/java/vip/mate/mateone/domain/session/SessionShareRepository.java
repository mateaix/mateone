package vip.mate.mateone.domain.session;

import java.util.List;
import java.util.Optional;

public interface SessionShareRepository {
    SessionShare save(SessionShare share);

    Optional<SessionShare> findByShareToken(String shareToken);

    List<SessionShare> findBySessionId(String sessionId);
}
