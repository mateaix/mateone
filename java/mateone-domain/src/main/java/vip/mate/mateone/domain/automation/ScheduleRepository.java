package vip.mate.mateone.domain.automation;

import java.util.List;
import java.util.Optional;

public interface ScheduleRepository {

    Schedule saveSchedule(Schedule schedule);

    Optional<Schedule> findScheduleByIdAndAccountId(String id, String accountId);

    Optional<Schedule> findScheduleByWebhookToken(String webhookToken);

    List<Schedule> findSchedulesByAccountId(String accountId);

    default List<Schedule> findDueActiveSchedules(long nowEpochMillis) {
        return List.of();
    }

    void deleteScheduleByIdAndAccountId(String id, String accountId);

    ScheduleRun saveRun(ScheduleRun run);

    List<ScheduleRun> findRunsByScheduleId(String scheduleId);
}
