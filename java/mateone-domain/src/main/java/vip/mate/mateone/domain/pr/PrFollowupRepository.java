package vip.mate.mateone.domain.pr;

import java.util.List;
import java.util.Optional;

public interface PrFollowupRepository {

    SessionPrRef savePrRef(SessionPrRef ref);

    Optional<SessionPrRef> findPrRefById(String id);

    List<SessionPrRef> findPrRefsBySessionId(String sessionId);

    List<SessionPrRef> findPrRefsBySessionIds(List<String> sessionIds);

    GithubObservation saveObservation(GithubObservation observation);

    Optional<GithubObservation> findObservationByIdAndPrRefId(String id, String prRefId);

    List<GithubObservation> findObservationsByPrRefId(String prRefId);

    AutoReviewProjection saveAutoReviewProjection(AutoReviewProjection projection);

    Optional<AutoReviewProjection> findAutoReviewProjectionByPrRefId(String prRefId);
}
