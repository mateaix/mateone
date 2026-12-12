package vip.mate.mateone.domain.marketplace;

import java.util.List;
import java.util.Optional;

public interface GhostCardRepository {

    GhostCard save(GhostCard card);

    Optional<GhostCard> findById(String id);

    List<GhostCard> findBySessionId(String sessionId);
}
