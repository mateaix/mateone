package vip.mate.mateone.infrastructure.automation;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vip.mate.mateone.application.automation.GoalApplicationService;

import java.time.Instant;

@Component
@EnableScheduling
@ConditionalOnProperty(name = "mateone.goals.scheduler-enabled", havingValue = "true")
public class GoalSchedulerWorker {

    private final GoalApplicationService goalService;

    public GoalSchedulerWorker(GoalApplicationService goalService) {
        this.goalService = goalService;
    }

    @Scheduled(fixedDelayString = "${mateone.goals.poll-interval-ms:60000}")
    public void pollDueGoals() {
        goalService.evaluateDueGoals(Instant.now().toEpochMilli(), 300_000L);
    }
}
