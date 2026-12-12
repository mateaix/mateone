package vip.mate.mateone.domain.orca;

import java.util.List;
import java.util.Optional;

public interface OrcaRepository {
    OrcaTeam saveTeam(OrcaTeam team);

    Optional<OrcaTeam> findTeamByIdAndAccountId(String teamId, String accountId);

    List<OrcaTeam> findTeamsByAccountId(String accountId, String sessionId);

    OrcaWorker saveWorker(OrcaWorker worker);

    Optional<OrcaWorker> findWorkerByIdAndTeamId(String workerId, String teamId);

    List<OrcaWorker> findWorkersByTeamId(String teamId);

    ReviewStartReceipt saveReviewStartReceipt(ReviewStartReceipt receipt);

    List<ReviewStartReceipt> findReviewStartReceiptsBySessionId(String sessionId);
}
