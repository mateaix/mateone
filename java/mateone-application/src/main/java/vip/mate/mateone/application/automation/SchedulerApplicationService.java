package vip.mate.mateone.application.automation;

import vip.mate.mateone.application.port.WorkspaceFilePort;
import vip.mate.mateone.application.session.SessionApplicationService;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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
    private final SessionApplicationService sessionService;
    private final WorkspaceFilePort workspaceFilePort;

    public SchedulerApplicationService(ScheduleRepository scheduleRepo) {
        this(scheduleRepo, null, null);
    }

    public SchedulerApplicationService(
            ScheduleRepository scheduleRepo,
            SessionApplicationService sessionService,
            WorkspaceFilePort workspaceFilePort
    ) {
        this.scheduleRepo = scheduleRepo;
        this.slotManager = new ConcurrencySlotManager(8);
        this.sessionService = sessionService;
        this.workspaceFilePort = workspaceFilePort;
    }

    public Schedule createSchedule(String accountId, CreateScheduleCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.cronExpr() == null || cmd.cronExpr().isBlank()
                || cmd.promptOrCommand() == null || cmd.promptOrCommand().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.scheduler.fields_required", "name, cronExpr, and promptOrCommand are required");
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

    public Schedule updateSchedule(String accountId, String scheduleId, CreateScheduleCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.cronExpr() == null || cmd.cronExpr().isBlank()
                || cmd.promptOrCommand() == null || cmd.promptOrCommand().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.scheduler.fields_required", "name, cronExpr, and promptOrCommand are required");
        }
        Schedule s = requireOwnedSchedule(accountId, scheduleId);
        long now = Instant.now().toEpochMilli();
        String cron = cmd.cronExpr().trim();
        long nextRunAt = CronEvaluator.nextRunEpochMillis(cron, now);
        Schedule updated = new Schedule(
                s.id(),
                s.accountId(),
                cmd.name().trim(),
                cron,
                defaultStr(cmd.agentKind(), s.agentKind()),
                defaultStr(cmd.executionMode(), s.executionMode()),
                defaultStr(cmd.workspaceKind(), s.workspaceKind()),
                cmd.workingDir() != null ? cmd.workingDir().trim() : s.workingDir(),
                cmd.promptOrCommand().trim(),
                cmd.notifyConfigJson() != null ? cmd.notifyConfigJson() : s.notifyConfigJson(),
                s.webhookToken(),
                s.status(),
                nextRunAt,
                s.createdAt(),
                now
        );
        return scheduleRepo.saveSchedule(updated);
    }

    public List<ScheduleRun> pollDueSchedules(long nowEpochMillis) {
        List<Schedule> due = scheduleRepo.findDueActiveSchedules(nowEpochMillis);
        if (due == null || due.isEmpty()) {
            return List.of();
        }
        List<ScheduleRun> recorded = new ArrayList<>();
        for (Schedule s : due) {
            try {
                recorded.add(executeRunInternal(
                        s,
                        new TriggerRunCommand("cron", Boolean.TRUE, Boolean.FALSE, null)
                ));
            } catch (Exception ex) {
                long now = Instant.now().toEpochMilli();
                recorded.add(scheduleRepo.saveRun(new ScheduleRun(
                        "srun_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                        s.id(),
                        "cron",
                        "failed",
                        "error",
                        "Cron tick failed: " + truncateStr(ex.getMessage(), 320),
                        now,
                        now
                )));
            }
        }
        return recorded;
    }

    public Schedule updateStatus(String accountId, String scheduleId, String status) {
        if (status == null || status.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.scheduler.status_required", "status is required");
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
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.scheduler.webhook_token_required", "Webhook token is required");
        }
        Schedule schedule = scheduleRepo.findScheduleByWebhookToken(webhookToken.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.scheduler.webhook_unknown", "Unknown webhook token"));
        if (!"active".equalsIgnoreCase(schedule.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.scheduler.paused", Map.of("scheduleId", schedule.id()), "Schedule is paused: " + schedule.id());
        }
        // Pass null outputSummary so executeRunInternal actually runs the configured script/agent
        // instead of short-circuiting with a placeholder summary.
        return executeRunInternal(schedule, new TriggerRunCommand("webhook", Boolean.TRUE, Boolean.FALSE, null));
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
            String runStatus = "completed";
            String runPhase = "executed";
            String summary;
            if (cmd != null && cmd.outputSummary() != null && !cmd.outputSummary().isBlank()) {
                summary = cmd.outputSummary();
            } else if ("script".equalsIgnoreCase(schedule.executionMode()) && workspaceFilePort != null) {
                String cwd = (schedule.workingDir() == null || schedule.workingDir().isBlank())
                        ? "."
                        : schedule.workingDir().trim();
                WorkspaceFilePort.ShellExecResult shellRes = workspaceFilePort.execCommand(
                        cwd, schedule.promptOrCommand(), 15
                );
                if (shellRes.blocked()) {
                    runStatus = "failed";
                    runPhase = "sandbox_blocked";
                    summary = "Blocked by sandbox policy: "
                            + defaultStr(shellRes.blockedReason(), shellRes.stderr());
                } else {
                    runStatus = shellRes.exitCode() == 0 ? "completed" : "failed";
                    String rawOut = (shellRes.stdout() != null && !shellRes.stdout().isBlank())
                            ? shellRes.stdout().trim()
                            : (shellRes.stderr() != null ? shellRes.stderr().trim() : "(no output)");
                    summary = "exit=" + shellRes.exitCode() + " (" + shellRes.durationMs() + "ms): "
                            + truncateStr(rawOut, 480);
                }
            } else if ("agent".equalsIgnoreCase(schedule.executionMode()) && sessionService != null) {
                String cwd = (schedule.workingDir() == null || schedule.workingDir().isBlank())
                        ? "."
                        : schedule.workingDir().trim();
                var created = sessionService.createSession(
                        schedule.accountId(),
                        new SessionApplicationService.CreateSessionCommand(
                                "[Auto] " + schedule.name(),
                                schedule.agentKind(),
                                null,
                                null,
                                cwd,
                                cwd,
                                null,
                                "automation",
                                null,
                                Boolean.TRUE
                        )
                );
                var turn = sessionService.executeTurn(
                        schedule.accountId(),
                        created.session().id(),
                        schedule.promptOrCommand(),
                        null,
                        null
                );
                String reply = turn.assistantMessage() != null
                        ? truncateStr(turn.assistantMessage().contentText(), 360)
                        : "Agent turn completed";
                summary = "[session:" + created.session().id() + "] " + reply;
            } else {
                summary = "Executed " + schedule.executionMode() + " job via " + schedule.agentKind();
            }

            long finishedAt = Instant.now().toEpochMilli();
            long nextRun = CronEvaluator.nextRunEpochMillis(schedule.cronExpr(), finishedAt);
            scheduleRepo.saveSchedule(new Schedule(
                    schedule.id(), schedule.accountId(), schedule.name(), schedule.cronExpr(),
                    schedule.agentKind(), schedule.executionMode(), schedule.workspaceKind(),
                    schedule.workingDir(), schedule.promptOrCommand(), schedule.notifyConfigJson(),
                    schedule.webhookToken(), schedule.status(), nextRun, schedule.createdAt(), finishedAt
            ));
            return scheduleRepo.saveRun(new ScheduleRun(
                    runId, schedule.id(), fireSource, runStatus, runPhase,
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

    public List<ScheduleRun> listAllRuns(String accountId, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 500));
        return scheduleRepo.findRecentRunsByAccountId(accountId, safeLimit);
    }

    public ScheduleRun abortRun(String accountId, String runId) {
        var owner = scheduleRepo.findRunScheduleOwnerAccountId(runId);
        if (owner.isEmpty() || !owner.get().equals(accountId)) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.scheduler.run_not_found", "Schedule run not found");
        }
        ScheduleRun existing = scheduleRepo.findRunById(runId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.scheduler.run_not_found", "Schedule run not found"));
        String summary = (existing.outputSummary() != null && !existing.outputSummary().isBlank())
                ? existing.outputSummary()
                : "Aborted by user";
        Long finishedAt = existing.finishedAt() != null
                ? existing.finishedAt()
                : Instant.now().toEpochMilli();
        return scheduleRepo.saveRun(new ScheduleRun(
                existing.id(),
                existing.scheduleId(),
                existing.fireSource(),
                "aborted",
                "aborted",
                summary,
                existing.startedAt(),
                finishedAt
        ));
    }

    public void deleteRun(String accountId, String runId) {
        var owner = scheduleRepo.findRunScheduleOwnerAccountId(runId);
        if (owner.isPresent() && !owner.get().equals(accountId)) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.scheduler.run_not_found", "Schedule run not found");
        }
        scheduleRepo.deleteRunById(runId);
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
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.scheduler.not_found", "Schedule not found"));
    }

    private static String defaultStr(String val, String fallback) {
        return (val == null || val.isBlank()) ? fallback : val.trim();
    }

    private static String truncateStr(String val, int maxLen) {
        if (val == null) return "";
        String clean = val.trim();
        return clean.length() <= maxLen ? clean : clean.substring(0, maxLen) + "...";
    }
}
