package vip.mate.mateone.infrastructure.automation;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vip.mate.mateone.application.automation.SchedulerApplicationService;

import java.time.Instant;

/**
 * Autonomous background cron ticker polling due active automation schedules and executing them.
 */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "mateone.scheduler.enabled", havingValue = "true")
public class ScheduleTickerWorker {

    private final SchedulerApplicationService schedulerService;

    public ScheduleTickerWorker(SchedulerApplicationService schedulerService) {
        this.schedulerService = schedulerService;
    }

    @Scheduled(fixedDelayString = "${mateone.scheduler.poll-interval-ms:15000}")
    public void pollDueSchedules() {
        schedulerService.pollDueSchedules(Instant.now().toEpochMilli());
    }
}
