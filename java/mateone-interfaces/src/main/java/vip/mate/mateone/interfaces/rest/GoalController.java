package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.GoalApplicationService;
import vip.mate.mateone.domain.automation.SessionGoal;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/goals")
public class GoalController {

    public record EvaluateDueRequest(Long nowEpochMillis, Long nextIntervalMs) {
    }

    private final GoalApplicationService goalService;

    public GoalController(GoalApplicationService goalService) {
        this.goalService = goalService;
    }

    @GetMapping
    public ApiResponse<List<SessionGoal>> listGoals(
            @RequestParam(value = "sessionId", required = false) String sessionId
    ) {
        return ApiResponse.ok(goalService.listGoals(AuthContext.requireAccountId(), sessionId));
    }

    @PostMapping
    public ApiResponse<SessionGoal> createGoal(@RequestBody GoalApplicationService.CreateGoalCommand cmd) {
        return ApiResponse.ok(goalService.createGoal(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/{id}")
    public ApiResponse<SessionGoal> getGoal(@PathVariable("id") String id) {
        return ApiResponse.ok(goalService.getGoal(AuthContext.requireAccountId(), id));
    }

    @PatchMapping("/{id}")
    public ApiResponse<SessionGoal> updateGoal(
            @PathVariable("id") String id,
            @RequestBody Map<String, Object> patch
    ) {
        return ApiResponse.ok(goalService.updateGoal(AuthContext.requireAccountId(), id, patch));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Map<String, Object>> deleteGoal(@PathVariable("id") String id) {
        goalService.deleteGoal(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(Map.of("deleted", true));
    }

    @PostMapping("/{id}/checkpoint")
    public ApiResponse<SessionGoal> recordCheckpoint(
            @PathVariable("id") String id,
            @RequestBody GoalApplicationService.RecordCheckpointCommand cmd
    ) {
        return ApiResponse.ok(goalService.recordCheckpoint(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/verdict")
    public ApiResponse<SessionGoal> recordVerdict(
            @PathVariable("id") String id,
            @RequestBody GoalApplicationService.RecordVerdictCommand cmd
    ) {
        return ApiResponse.ok(goalService.recordVerdict(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/cancel")
    public ApiResponse<SessionGoal> cancelGoal(@PathVariable("id") String id) {
        return ApiResponse.ok(goalService.cancelGoal(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/evaluate-due")
    public ApiResponse<List<SessionGoal>> evaluateDue(
            @RequestBody(required = false) EvaluateDueRequest req
    ) {
        long now = (req != null && req.nowEpochMillis() != null)
                ? req.nowEpochMillis()
                : Instant.now().toEpochMilli();
        long interval = (req != null && req.nextIntervalMs() != null)
                ? req.nextIntervalMs()
                : 300_000L;
        return ApiResponse.ok(goalService.evaluateDueGoals(now, interval));
    }
}
