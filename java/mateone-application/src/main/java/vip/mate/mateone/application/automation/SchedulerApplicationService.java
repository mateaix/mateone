package vip.mate.mateone.application.automation;

import vip.mate.mateone.domain.automation.ConcurrencySlotManager;
import vip.mate.mateone.domain.automation.CronEvaluator;
import vip.mate.mateone.domain.automation.RoutineEventAdmission;
import vip.mate.mateone.domain.automation.Schedule;
import vip.mate.mateone.domain.automation.ScheduleRepository;
import vip.mate.mateone.domain.automation.ScheduleRun;
import vip.mate.mateone.domain.automation.ScriptCapabilityPolicy;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class SchedulerApplicationService {

    public record CreateScheduleCommand(
            String name,
            String cronExpr,
            String agentKind,
            String executionMode,
            String workspaceKind,
            String workingDir,
            String promptOrCommand,
            String notifyConfigJson
    ) {
    }

    public record TriggerRunCommand(
            String fireSource,
            Boolean precheckPassed,
            Boolean worktreeHibernated,
            String outputSummary
    ) {
    }

    private final ScheduleRepository scheduleRepo;
    private final ConcurrencySlotManager slotManager;

    public SchedulerApplicationService(ScheduleRepository scheduleRepo) {
        this.scheduleRepo = scheduleRepo;
        this.slotManager = new ConcurrencySlotManager(8);
    }

    public Schedule createSchedule(String accountId, CreateScheduleCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.cronExpr() == null || cmd.cronExpr().isBlank()
                || cmd.promptOrCommand() == null || cmd.promptOrCommand().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "name, cronExpr, and promptOrCommand are required");
        }
        long now = Instant.now().toEpochMilli();
        long nextRunAt = CronEvaluator.nextRunEpochMillis(cmd.cronExpr().trim(), now);
        String agentKind = defaultStr(cmd.agentKind(), "pi");
        String execMode = defaultStr(cmd.executionMode(), "agent");
        String wsKind = defaultStr(cmd.workspaceKind(), "project");

        Schedule schedule = new Schedule(
                "sch_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                accountId,
                cmd.name().trim(),
                cmd.cronExpr().trim(),
                agentKind,
                execMode,
                wsKind,
                cmd.workingDir(),
                cmd.promptOrCommand().trim(),
                cmd.notifyConfigJson(),
                "whk_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20),
                "active",
                nextRunAt,
                now,
                now
        );
        return scheduleRepo.saveSchedule(schedule);
    }

    public List<Schedule> listSchedules(String accountId) {
        return scheduleRepo.findSchedulesByAccountId(accountId);
    }

    public Schedule getSchedule(String accountId, String scheduleId) {
        return requireOwnedSchedule(accountId, scheduleId);
    }

    public Schedule updateStatus(String accountId, String scheduleId, String status) {
        if (status == null || status.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "status is required");
        }
        Schedule s = requireOwnedSchedule(accountId, scheduleId);
        long now = Instant.now().toEpochMilli();
        return scheduleRepo.saveSchedule(new Schedule(
                s.id(), s.accountId(), s.name(), s.cronExpr(), s.agentKind(),
                s.executionMode(), s.workspaceKind(), s.workingDir(), s.promptOrCommand(),
                s.notifyConfigJson(), s.webhookToken(), status.trim().toLowerCase(),
                s.nextRunAt(), s.createdAt(), now
        ));
    }

    public void deleteSchedule(String accountId, String scheduleId) {
        requireOwnedSchedule(accountId, scheduleId);
        scheduleRepo.deleteScheduleByIdAndAccountId(scheduleId, accountId);
    }

    public ScheduleRun triggerRun(String accountId, String scheduleId, TriggerRunCommand cmd) {
        Schedule schedule = requireOwnedSchedule(accountId, scheduleId);
        return executeRunInternal(schedule, cmd);
    }

    public ScheduleRun triggerByWebhookToken(String webhookToken, String sourceHint, String payloadSummary) {
        if (webhookToken == null || webhookToken.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Webhook token is required");
        }
        Schedule schedule = scheduleRepo.findScheduleByWebhookToken(webhookToken.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Unknown webhook token"));
        if (!"active".equalsIgnoreCase(schedule.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "Schedule is paused: " + schedule.id());
        }
        String src = defaultStr(sourceHint, "webhook");
        String summary = (payloadSummary == null || payloadSummary.isBlank())
                ? "Triggered by inbound webhook (" + src + ")"
                : "[" + src + "] " + payloadSummary.trim();
        return executeRunInternal(schedule, new TriggerRunCommand("webhook", Boolean.TRUE, Boolean.FALSE, summary));
    }

    protected ScheduleRun executeRunInternal(Schedule schedule, TriggerRunCommand cmd) {
        long startedAt = Instant.now().toEpochMilli();
        String runId = "srun_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String fireSource = cmd != null ? defaultStr(cmd.fireSource(), "manual") : "manual";

        if (cmd != null && Boolean.FALSE.equals(cmd.precheckPassed())) {
            return scheduleRepo.saveRun(new ScheduleRun(
                    runId, schedule.id(), fireSource, "skipped", "precheck",
                    defaultStr(cmd.outputSummary(), "Precheck gate returned skip"), startedAt, startedAt
            ));
        }

        if (cmd != null && Boolean.TRUE.equals(cmd.worktreeHibernated())) {
            return scheduleRepo.saveRun(new ScheduleRun(
                    runId, schedule.id(), fireSource, "deferred", "worktree_hibernation_fence",
                    "Deferred by worktree hibernation fence", startedAt, startedAt
            ));
        }

        if (!slotManager.tryAcquire(schedule.id(), runId)) {
            return scheduleRepo.saveRun(new ScheduleRun(
                    runId, schedule.id(), fireSource, "deferred", "concurrency_limit",
                    "Deferred because concurrency slots are saturated", startedAt, startedAt
            ));
        }

        try {
            long finishedAt = Instant.now().toEpochMilli();
            long nextRun = CronEvaluator.nextRunEpochMillis(schedule.cronExpr(), finishedAt);
            scheduleRepo.saveSchedule(new Schedule(
                    schedule.id(), schedule.accountId(), schedule.name(), schedule.cronExpr(),
                    schedule.agentKind(), schedule.executionMode(), schedule.workspaceKind(),
                    schedule.workingDir(), schedule.promptOrCommand(), schedule.notifyConfigJson(),
                    schedule.webhookToken(), schedule.status(), nextRun, schedule.createdAt(), finishedAt
            ));
            String summary = cmd != null && cmd.outputSummary() != null && !cmd.outputSummary().isBlank()
                    ? cmd.outputSummary()
                    : "Executed " + schedule.executionMode() + " job via " + schedule.agentKind();
            return scheduleRepo.saveRun(new ScheduleRun(
                    runId, schedule.id(), fireSource, "completed", "executed",
                    summary, startedAt, finishedAt
            ));
        } finally {
            slotManager.release(runId);
        }
    }

    public List<ScheduleRun> listRuns(String accountId, String scheduleId) {
        requireOwnedSchedule(accountId, scheduleId);
        return scheduleRepo.findRunsByScheduleId(scheduleId);
    }

    public ScriptCapabilityPolicy.CapabilityDecision validateScriptCapabilities(
            String accountId,
            String scheduleId,
            List<String> capabilities
    ) {
        requireOwnedSchedule(accountId, scheduleId);
        return ScriptCapabilityPolicy.evaluate(capabilities);
    }

    public RoutineEventAdmission.AdmissionDecision admitRoutineEvent(
            RoutineEventAdmission.AdmissionRequest request
    ) {
        return RoutineEventAdmission.evaluate(request);
    }

    protected Schedule requireOwnedSchedule(String accountId, String scheduleId) {
        return scheduleRepo.findScheduleByIdAndAccountId(scheduleId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Schedule not found"));
    }

    private static String defaultStr(String val, String fallback) {
        return (val == null || val.isBlank()) ? fallback : val.trim();
    }
}
