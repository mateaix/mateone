package vip.mate.mateone.application.automation;

import vip.mate.mateone.domain.automation.GoalVerdict;
import vip.mate.mateone.domain.automation.SessionGoal;
import vip.mate.mateone.domain.automation.SessionGoalRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public class GoalApplicationService {

    public record CreateGoalCommand(
            String sessionId,
            String title,
            String objective,
            String acceptanceCriteria,
            Integer maxTurns,
            Long budgetTokens,
            Integer noProgressLimit,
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
        if (cmd == null || cmd.objective() == null || cmd.objective().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.goal.fields_required", "title and objective are required");
        }
        String objective = cmd.objective().trim();
        String title = (cmd.title() == null || cmd.title().isBlank())
                ? objective.substring(0, Math.min(60, objective.length()))
                : cmd.title().trim();
        String acceptance = (cmd.acceptanceCriteria() == null || cmd.acceptanceCriteria().isBlank())
                ? objective
                : cmd.acceptanceCriteria().trim();
        String sessionId = (cmd.sessionId() == null || cmd.sessionId().isBlank())
                ? "sess_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)
                : cmd.sessionId().trim();
        if (cmd.sessionId() != null && !cmd.sessionId().isBlank()) {
            goalRepo.deleteByAccountIdAndSessionId(accountId, sessionId);
        }
        Integer maxTurns = normalizePositiveInt(cmd.maxTurns());
        Long budgetTokens = normalizePositiveLong(cmd.budgetTokens());
        Integer noProgressLimit = normalizePositiveInt(cmd.noProgressLimit());
        Long checkIntervalMs = normalizePositiveLong(cmd.checkIntervalMs());
        long now = Instant.now().toEpochMilli();
        long interval = checkIntervalMs != null ? checkIntervalMs : 300_000L;
        SessionGoal goal = new SessionGoal(
                "goal_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                sessionId,
                accountId,
                title,
                objective,
                acceptance,
                "active",
                0,
                maxTurns,
                budgetTokens,
                noProgressLimit,
                0,
                0L,
                0,
                null,
                null,
                null,
                null,
                0,
                checkIntervalMs,
                null,
                "[]",
                now + interval,
                now,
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

    public SessionGoal updateGoal(String accountId, String goalId, Map<String, Object> patch) {
        SessionGoal existing = requireOwnedGoal(accountId, goalId);
        if (patch == null || patch.isEmpty()) {
            return existing;
        }
        String objective = existing.objective();
        if (patch.containsKey("objective")) {
            String next = asNonBlankString(patch.get("objective"));
            if (next != null) {
                objective = next;
            }
        }
        String title = existing.title();
        if (patch.containsKey("title")) {
            String next = asNonBlankString(patch.get("title"));
            if (next != null) {
                title = next;
            }
        } else if (patch.containsKey("objective") && asNonBlankString(patch.get("objective")) != null) {
            title = objective.substring(0, Math.min(60, objective.length()));
        }
        String acceptanceCriteria = existing.acceptanceCriteria();
        if (patch.containsKey("acceptanceCriteria")) {
            String next = asNonBlankString(patch.get("acceptanceCriteria"));
            if (next != null) {
                acceptanceCriteria = next;
            }
        }
        String status = existing.status();
        if (patch.containsKey("status")) {
            String next = asNonBlankString(patch.get("status"));
            if (next != null) {
                status = next;
            }
        }
        int progressPct = existing.progressPct();
        if (patch.containsKey("progressPct")) {
            Integer next = asNullableInt(patch.get("progressPct"));
            if (next != null) {
                progressPct = Math.max(0, Math.min(100, next));
            }
        }
        Integer maxTurns = patch.containsKey("maxTurns")
                ? normalizePositiveInt(asNullableInt(patch.get("maxTurns")))
                : existing.maxTurns();
        Long budgetTokens = patch.containsKey("budgetTokens")
                ? normalizePositiveLong(asNullableLong(patch.get("budgetTokens")))
                : existing.budgetTokens();
        Integer noProgressLimit = patch.containsKey("noProgressLimit")
                ? normalizePositiveInt(asNullableInt(patch.get("noProgressLimit")))
                : existing.noProgressLimit();
        int turnsUsed = existing.turnsUsed();
        if (patch.containsKey("turnsUsed")) {
            Integer next = asNullableInt(patch.get("turnsUsed"));
            if (next != null) {
                turnsUsed = Math.max(0, next);
            }
        }
        long tokensUsed = existing.tokensUsed();
        if (patch.containsKey("tokensUsed")) {
            Long next = asNullableLong(patch.get("tokensUsed"));
            if (next != null) {
                tokensUsed = Math.max(0L, next);
            }
        }
        int noProgressStreak = existing.noProgressStreak();
        if (patch.containsKey("noProgressStreak")) {
            Integer next = asNullableInt(patch.get("noProgressStreak"));
            if (next != null) {
                noProgressStreak = Math.max(0, next);
            }
        }
        String lastReason = patch.containsKey("lastReason")
                ? asNullableString(patch.get("lastReason"))
                : existing.lastReason();
        Long waitingSince = patch.containsKey("waitingSince")
                ? asNullableLong(patch.get("waitingSince"))
                : existing.waitingSince();
        Long usageResetAt = patch.containsKey("usageResetAt")
                ? asNullableLong(patch.get("usageResetAt"))
                : existing.usageResetAt();
        Long networkFirstFailedAt = patch.containsKey("networkFirstFailedAt")
                ? asNullableLong(patch.get("networkFirstFailedAt"))
                : existing.networkFirstFailedAt();
        int networkOnlineAttempts = existing.networkOnlineAttempts();
        if (patch.containsKey("networkOnlineAttempts")) {
            Integer next = asNullableInt(patch.get("networkOnlineAttempts"));
            if (next != null) {
                networkOnlineAttempts = Math.max(0, next);
            }
        }
        Long checkIntervalMs = patch.containsKey("checkIntervalMs")
                ? normalizePositiveLong(asNullableLong(patch.get("checkIntervalMs")))
                : existing.checkIntervalMs();

        long now = Instant.now().toEpochMilli();
        boolean terminal = "complete".equals(status)
                || "achieved".equals(status)
                || "cancelled".equals(status)
                || "paused".equals(status);
        Long nextCheckAt = terminal
                ? null
                : (existing.nextCheckAt() != null
                        ? existing.nextCheckAt()
                        : now + (checkIntervalMs != null ? checkIntervalMs : 300_000L));

        return goalRepo.save(new SessionGoal(
                existing.id(),
                existing.sessionId(),
                existing.accountId(),
                title,
                objective,
                acceptanceCriteria,
                status,
                progressPct,
                maxTurns,
                budgetTokens,
                noProgressLimit,
                turnsUsed,
                tokensUsed,
                noProgressStreak,
                lastReason,
                waitingSince,
                usageResetAt,
                networkFirstFailedAt,
                networkOnlineAttempts,
                checkIntervalMs,
                existing.verdictJson(),
                existing.checkpointsJson(),
                nextCheckAt,
                existing.startedAt(),
                existing.createdAt(),
                now
        ));
    }

    public boolean deleteGoal(String accountId, String goalId) {
        requireOwnedGoal(accountId, goalId);
        return goalRepo.deleteByIdAndAccountId(goalId, accountId);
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
                nextPct, existing.maxTurns(), existing.budgetTokens(), existing.noProgressLimit(),
                existing.turnsUsed(), existing.tokensUsed(), existing.noProgressStreak(),
                existing.lastReason(), existing.waitingSince(), existing.usageResetAt(),
                existing.networkFirstFailedAt(), existing.networkOnlineAttempts(),
                existing.checkIntervalMs(), existing.verdictJson(), updatedCheckpoints,
                existing.nextCheckAt(), existing.startedAt(), existing.createdAt(), now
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
                pct, existing.maxTurns(), existing.budgetTokens(), existing.noProgressLimit(),
                existing.turnsUsed(), existing.tokensUsed(), existing.noProgressStreak(),
                existing.lastReason(), existing.waitingSince(), existing.usageResetAt(),
                existing.networkFirstFailedAt(), existing.networkOnlineAttempts(),
                existing.checkIntervalMs(), verdict.toJson(), existing.checkpointsJson(),
                nextCheck, existing.startedAt(), existing.createdAt(), now
        ));
    }

    public SessionGoal cancelGoal(String accountId, String goalId) {
        SessionGoal existing = requireOwnedGoal(accountId, goalId);
        long now = Instant.now().toEpochMilli();
        return goalRepo.save(new SessionGoal(
                existing.id(), existing.sessionId(), existing.accountId(), existing.title(),
                existing.objective(), existing.acceptanceCriteria(), "cancelled",
                existing.progressPct(), existing.maxTurns(), existing.budgetTokens(),
                existing.noProgressLimit(), existing.turnsUsed(), existing.tokensUsed(),
                existing.noProgressStreak(), existing.lastReason(), existing.waitingSince(),
                existing.usageResetAt(), existing.networkFirstFailedAt(),
                existing.networkOnlineAttempts(), existing.checkIntervalMs(),
                existing.verdictJson(), existing.checkpointsJson(), null,
                existing.startedAt(), existing.createdAt(), now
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
                    existing.progressPct(), existing.maxTurns(), existing.budgetTokens(),
                    existing.noProgressLimit(), existing.turnsUsed(), existing.tokensUsed(),
                    existing.noProgressStreak(), existing.lastReason(), existing.waitingSince(),
                    existing.usageResetAt(), existing.networkFirstFailedAt(),
                    existing.networkOnlineAttempts(), existing.checkIntervalMs(),
                    existing.verdictJson(), updatedCheckpoints, nowEpochMillis + interval,
                    existing.startedAt(), existing.createdAt(), nowEpochMillis
            ));
        }).toList();
    }

    private SessionGoal requireOwnedGoal(String accountId, String goalId) {
        return goalRepo.findByIdAndAccountId(goalId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.goal.not_found", "Goal not found"));
    }

    private static Integer normalizePositiveInt(Integer v) {
        return (v != null && v > 0) ? v : null;
    }

    private static Long normalizePositiveLong(Long v) {
        return (v != null && v > 0L) ? v : null;
    }

    private static String asNonBlankString(Object v) {
        if (v == null) return null;
        String s = v.toString().trim();
        return s.isEmpty() ? null : s;
    }

    private static String asNullableString(Object v) {
        if (v == null) return null;
        String s = v.toString();
        return s.isBlank() ? null : s;
    }

    private static Integer asNullableInt(Object v) {
        if (v == null) return null;
        if (v instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(v.toString().trim());
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private static Long asNullableLong(Object v) {
        if (v == null) return null;
        if (v instanceof Number n) return n.longValue();
        try {
            return Long.parseLong(v.toString().trim());
        } catch (NumberFormatException ignored) {
            return null;
        }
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
