package vip.mate.mateone.domain.session;

import java.util.List;
import java.util.Optional;

public interface SubagentRunRepository {

    SubagentRun saveRun(SubagentRun run);

    Optional<SubagentRun> findRunByIdAndSessionId(String runId, String parentSessionId);

    List<SubagentRun> findRunsBySessionId(String parentSessionId);

    SubagentTranscriptEntry saveTranscriptEntry(SubagentTranscriptEntry entry);

    List<SubagentTranscriptEntry> findTranscriptByRunId(String runId);
}
