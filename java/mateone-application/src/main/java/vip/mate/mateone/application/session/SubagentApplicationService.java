package vip.mate.mateone.application.session;

import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.session.SubagentRun;
import vip.mate.mateone.domain.session.SubagentRunRepository;
import vip.mate.mateone.domain.session.SubagentTranscriptEntry;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public class SubagentApplicationService {

    public record StartSubagentRunCommand(
            String role,
            String harnessKind,
            String modelId,
            String prompt
    ) {
    }

    public record AppendTranscriptCommand(
            String role,
            String content,
            String toolName
    ) {
    }

    public record CompleteSubagentRunCommand(
            String status,
            String summary
    ) {
    }

    private final SubagentRunRepository subagentRepo;
    private final AgentSessionRepository sessionRepo;

    public SubagentApplicationService(
            SubagentRunRepository subagentRepo,
            AgentSessionRepository sessionRepo
    ) {
        this.subagentRepo = subagentRepo;
        this.sessionRepo = sessionRepo;
    }

    public SubagentRun startRun(String accountId, String sessionId, StartSubagentRunCommand cmd) {
        requireOwnedSession(accountId, sessionId);
        if (cmd == null || cmd.prompt() == null || cmd.prompt().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.subagent.prompt_required",
                    "Subagent prompt is required");
        }
        String role = (cmd.role() == null || cmd.role().isBlank()) ? "research" : cmd.role().trim();
        String harness = (cmd.harnessKind() == null || cmd.harnessKind().isBlank()) ? "agentscope" : cmd.harnessKind().trim();
        SubagentRun run = new SubagentRun(
                "srun_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                sessionId,
                accountId,
                role,
                harness,
                cmd.modelId(),
                cmd.prompt().trim(),
                "running",
                null,
                Instant.now().toEpochMilli(),
                null
        );
        return subagentRepo.saveRun(run);
    }

    public List<SubagentRun> listRuns(String accountId, String sessionId) {
        requireOwnedSession(accountId, sessionId);
        return subagentRepo.findRunsBySessionId(sessionId);
    }

    public SubagentTranscriptEntry appendTranscript(
            String accountId,
            String sessionId,
            String runId,
            AppendTranscriptCommand cmd
    ) {
        requireOwnedSession(accountId, sessionId);
        subagentRepo.findRunByIdAndSessionId(runId, sessionId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.subagent.run_not_found",
                        "Subagent run not found"));
        if (cmd == null || cmd.content() == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.subagent.transcript_required",
                    "Transcript content is required");
        }
        List<SubagentTranscriptEntry> existing = subagentRepo.findTranscriptByRunId(runId);
        int nextSeq = existing.size() + 1;
        String role = (cmd.role() == null || cmd.role().isBlank()) ? "assistant" : cmd.role().trim();
        SubagentTranscriptEntry entry = new SubagentTranscriptEntry(
                "sent_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                runId,
                nextSeq,
                role,
                cmd.content(),
                cmd.toolName(),
                Instant.now().toEpochMilli()
        );
        return subagentRepo.saveTranscriptEntry(entry);
    }

    public List<SubagentTranscriptEntry> getTranscript(String accountId, String sessionId, String runId) {
        requireOwnedSession(accountId, sessionId);
        subagentRepo.findRunByIdAndSessionId(runId, sessionId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.subagent.run_not_found",
                        "Subagent run not found"));
        return subagentRepo.findTranscriptByRunId(runId);
    }

    public SubagentRun completeRun(
            String accountId,
            String sessionId,
            String runId,
            CompleteSubagentRunCommand cmd
    ) {
        requireOwnedSession(accountId, sessionId);
        SubagentRun existing = subagentRepo.findRunByIdAndSessionId(runId, sessionId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.subagent.run_not_found",
                        "Subagent run not found"));
        String status = (cmd != null && cmd.status() != null && !cmd.status().isBlank())
                ? cmd.status().trim().toLowerCase()
                : "completed";
        String summary = cmd != null ? cmd.summary() : existing.summary();
        SubagentRun updated = new SubagentRun(
                existing.id(),
                existing.parentSessionId(),
                existing.accountId(),
                existing.role(),
                existing.harnessKind(),
                existing.modelId(),
                existing.prompt(),
                status,
                summary,
                existing.startedAt(),
                Instant.now().toEpochMilli()
        );
        return subagentRepo.saveRun(updated);
    }

    private void requireOwnedSession(String accountId, String sessionId) {
        sessionRepo.findByIdAndAccountId(sessionId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.session.not_found",
                        Map.of("sessionId", String.valueOf(sessionId)),
                        "Session not found"));
    }
}
