package vip.mate.mateone.domain.session;

import java.time.Instant;
import java.time.format.DateTimeParseException;

public final class LiveTaskPriority {

    public static final int RANK_WAITING = 0;
    public static final int RANK_UNREAD = 1;
    public static final int RANK_RUNNING = 2;
    public static final int RANK_REST = 3;
    public static final String INDEFINITE_SNOOZE_UNTIL = "9999-12-31T23:59:59.999Z";

    private LiveTaskPriority() {
    }

    public record PrioritySignals(boolean waiting, boolean unread, boolean running) {
    }

    public record TaskInboxState(
            String pinnedAt,
            String status,
            String snoozedUntil,
            String snoozedAt,
            String userSendAt,
            String lastActivityAt,
            String inboxHandledAt,
            Boolean imInboxBound
    ) {
        public static TaskInboxState empty() {
            return new TaskInboxState(null, null, null, null, null, null, null, null);
        }
    }

    public record TaskInboxSignals(
            boolean waiting,
            boolean running,
            boolean unread,
            boolean following,
            boolean quietRun,
            boolean teammate,
            boolean projectMuted,
            String turnInboxPolicy
    ) {
        public static TaskInboxSignals none() {
            return new TaskInboxSignals(false, false, false, false, false, false, false, null);
        }
    }

    public static int liveTaskPriorityRank(PrioritySignals signals) {
        if (signals.waiting()) return RANK_WAITING;
        if (signals.unread() && !signals.running()) return RANK_UNREAD;
        if (signals.running()) return RANK_RUNNING;
        return RANK_REST;
    }

    private static Long parseIsoMs(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toEpochMilli();
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    public static boolean taskInboxHandled(TaskInboxState task) {
        if (task.inboxHandledAt() == null) return false;
        Long handled = parseIsoMs(task.inboxHandledAt());
        if (handled == null) return false;
        Long shown = parseIsoMs(task.lastActivityAt());
        if (shown == null) shown = parseIsoMs(task.userSendAt());
        return shown == null || handled >= shown;
    }

    public static boolean isHandledImTask(TaskInboxState task) {
        return "active".equals(task.status())
                && Boolean.TRUE.equals(task.imInboxBound())
                && task.inboxHandledAt() != null
                && !task.inboxHandledAt().isBlank()
                && taskInboxHandled(task);
    }

    public static Long taskSnoozeUntil(TaskInboxState task) {
        Long at = parseIsoMs(task.snoozedAt());
        Long sent = parseIsoMs(task.userSendAt());
        if (at != null && sent != null && sent > at) return null;
        if (INDEFINITE_SNOOZE_UNTIL.equals(task.snoozedUntil())) return Long.MAX_VALUE;
        return parseIsoMs(task.snoozedUntil());
    }

    public static TaskInboxSection taskInboxSection(TaskInboxState task, TaskInboxSignals signals, long nowMs) {
        if ("archived".equals(task.status())) return TaskInboxSection.ARCHIVED;
        Long snoozeUntil = taskSnoozeUntil(task);
        if (snoozeUntil != null && snoozeUntil > nowMs) return TaskInboxSection.SNOOZED;
        if (signals.waiting()) return TaskInboxSection.INBOX;
        if (signals.running()) return TaskInboxSection.WORKING;
        if (signals.teammate()
                || "silent".equals(signals.turnInboxPolicy())
                || (signals.projectMuted() && !"notify".equals(signals.turnInboxPolicy()))) {
            return null;
        }
        if (signals.unread()) return TaskInboxSection.INBOX;
        if (isHandledImTask(task)) return TaskInboxSection.ARCHIVED;
        if (signals.quietRun()) return TaskInboxSection.WORKING;
        if (signals.following()) return taskInboxHandled(task) ? TaskInboxSection.WORKING : TaskInboxSection.INBOX;
        if (task.pinnedAt() != null && !task.pinnedAt().isBlank()) {
            return taskInboxHandled(task) ? null : TaskInboxSection.INBOX;
        }
        return TaskInboxSection.INBOX;
    }
}
