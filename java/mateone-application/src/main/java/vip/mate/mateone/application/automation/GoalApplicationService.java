package vip.mate.mateone.application.automation;

import vip.mate.mateone.domain.automation.GoalVerdict;
import vip.mate.mateone.domain.automation.SessionGoal;
import vip.mate.mateone.domain.automation.SessionGoalRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class GoalApplicationService {

    public record CreateGoalCommand(
            String sessionId,
            String title,
            String objective,
            String acceptanceCriteria,
            Long checkIntervalMs
    ) {
    }

    public record RecordCheckpointCommand(
            String note,
            Integer progressPct
    ) {
    }

    public record RecordVerdictCommand(
            String outcome,
            Integer progressPct,
            String rationale
    ) {
    }

    private final SessionGoalRepository goalRepo;

    public GoalApplicationService(SessionGoalRepository goalRepo) {
        this.goalRepo = goalRepo;
    }

    public SessionGoal createGoal(String accountId, CreateGoalCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.objective() == null || cmd.objective().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.goal.fields_required", "title and objective are required");
        }
        String acceptance = (cmd.acceptanceCriteria() == null || cmd.acceptanceCriteria().isBlank())
                ? cmd.objective().trim()
                : cmd.acceptanceCriteria().trim();
        String sessionId = (cmd.sessionId() == null || cmd.sessionId().isBlank())
                ? "sess_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)
                : cmd.sessionId().trim();
        long now = Instant.now().toEpochMilli();
        long interval = (cmd.checkIntervalMs() != null && cmd.checkIntervalMs() > 0)
                ? cmd.checkIntervalMs()
                : 300_000L;
        SessionGoal goal = new SessionGoal(
                "goal_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                sessionId,
                accountId,
                cmd.title().trim(),
                cmd.objective().trim(),
                acceptance,
                "active",
                0,
                null,
                "[]",
                now + interval,
                now,
                now
        );
        return goalRepo.save(goal);
    }

    public List<SessionGoal> listGoals(String accountId, String sessionId) {
        return goalRepo.findByAccountId(accountId, sessionId);
    }

    public SessionGoal getGoal(String accountId, String goalId) {
        return requireOwnedGoal(accountId, goalId);
    }

    public SessionGoal recordCheckpoint(String accountId, String goalId, RecordCheckpointCommand cmd) {
        SessionGoal existing = requireOwnedGoal(accountId, goalId);
        if (cmd == null || cmd.note() == null || cmd.note().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.goal.checkpoint_note_required", "Checkpoint note is required");
        }
        long now = Instant.now().toEpochMilli();
        int nextPct = cmd.progressPct() != null
                ? Math.max(0, Math.min(100, cmd.progressPct()))
                : existing.progressPct();
        String safeNote = cmd.note().trim().replace("\"", "'");
        String entryJson = "{\"note\":\"" + safeNote + "\",\"progressPct\":" + nextPct + ",\"at\":" + now + "}";
        String updatedCheckpoints = appendJsonArrayItem(existing.checkpointsJson(), entryJson);

        return goalRepo.save(new SessionGoal(
                existing.id(), existing.sessionId(), existing.accountId(), existing.title(),
                existing.objective(), existing.acceptanceCriteria(), existing.status(),
                nextPct, existing.verdictJson(), updatedCheckpoints, existing.nextCheckAt(),
                existing.createdAt(), now
        ));
    }

    public SessionGoal recordVerdict(String accountId, String goalId, RecordVerdictCommand cmd) {
        SessionGoal existing = requireOwnedGoal(accountId, goalId);
        if (cmd == null || cmd.outcome() == null || cmd.outcome().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.goal.verdict_outcome_required", "Verdict outcome is required");
        }
        String outcome = cmd.outcome().trim().toLowerCase();
        int pct = cmd.progressPct() != null
                ? Math.max(0, Math.min(100, cmd.progressPct()))
                : ("achieved".equals(outcome) ? 100 : existing.progressPct());
        long now = Instant.now().toEpochMilli();
        GoalVerdict verdict = new GoalVerdict(outcome, pct, cmd.rationale(), now);
        String nextStatus = verdict.isTerminal() ? outcome : existing.status();
        Long nextCheck = verdict.isTerminal() ? null : existing.nextCheckAt();

        return goalRepo.save(new SessionGoal(
                existing.id(), existing.sessionId(), existing.accountId(), existing.title(),
                existing.objective(), existing.acceptanceCriteria(), nextStatus,
                pct, verdict.toJson(), existing.checkpointsJson(), nextCheck,
                existing.createdAt(), now
        ));
    }

    public SessionGoal cancelGoal(String accountId, String goalId) {
        SessionGoal existing = requireOwnedGoal(accountId, goalId);
        long now = Instant.now().toEpochMilli();
        return goalRepo.save(new SessionGoal(
                existing.id(), existing.sessionId(), existing.accountId(), existing.title(),
                existing.objective(), existing.acceptanceCriteria(), "cancelled",
                existing.progressPct(), existing.verdictJson(), existing.checkpointsJson(), null,
                existing.createdAt(), now
        ));
    }

    public List<SessionGoal> evaluateDueGoals(long nowEpochMillis, long nextIntervalMs) {
        long interval = nextIntervalMs > 0 ? nextIntervalMs : 300_000L;
        List<SessionGoal> due = goalRepo.findDueActiveGoals(nowEpochMillis);
        return due.stream().map(existing -> {
            String entryJson = "{\"note\":\"Periodic autonomous checkpoint\",\"progressPct\":"
                    + existing.progressPct() + ",\"at\":" + nowEpochMillis + "}";
            String updatedCheckpoints = appendJsonArrayItem(existing.checkpointsJson(), entryJson);
            return goalRepo.save(new SessionGoal(
                    existing.id(), existing.sessionId(), existing.accountId(), existing.title(),
                    existing.objective(), existing.acceptanceCriteria(), existing.status(),
                    existing.progressPct(), existing.verdictJson(), updatedCheckpoints,
                    nowEpochMillis + interval, existing.createdAt(), nowEpochMillis
            ));
        }).toList();
    }

    private SessionGoal requireOwnedGoal(String accountId, String goalId) {
        return goalRepo.findByIdAndAccountId(goalId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.goal.not_found", "Goal not found"));
    }

    protected static String appendJsonArrayItem(String existingArrayJson, String itemJson) {
        String base = (existingArrayJson == null || existingArrayJson.isBlank()) ? "[]" : existingArrayJson.trim();
        if ("[]".equals(base)) {
            return "[" + itemJson + "]";
        }
        if (base.endsWith("]")) {
            return base.substring(0, base.length() - 1) + "," + itemJson + "]";
        }
        return "[" + itemJson + "]";
    }
}
