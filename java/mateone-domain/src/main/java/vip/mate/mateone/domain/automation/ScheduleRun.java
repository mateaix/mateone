package vip.mate.mateone.domain.automation;

public record ScheduleRun(
        String id,
        String scheduleId,
        String fireSource,
        String status,
        String phase,
        String outputSummary,
        long startedAt,
        Long finishedAt
) {
}
