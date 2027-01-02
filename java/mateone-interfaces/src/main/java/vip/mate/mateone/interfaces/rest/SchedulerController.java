package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.SchedulerApplicationService;
import vip.mate.mateone.domain.automation.RoutineEventAdmission;
import vip.mate.mateone.domain.automation.Schedule;
import vip.mate.mateone.domain.automation.ScheduleRun;
import vip.mate.mateone.domain.automation.ScriptCapabilityPolicy;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/schedules")
public class SchedulerController {

    public record UpdateScheduleStatusRequest(String status) {
    }

    public record ValidateCapabilitiesRequest(List<String> capabilities) {
    }

    private final SchedulerApplicationService schedulerService;

    public SchedulerController(SchedulerApplicationService schedulerService) {
        this.schedulerService = schedulerService;
    }

    @GetMapping
    public ApiResponse<List<Schedule>> listSchedules() {
        return ApiResponse.ok(schedulerService.listSchedules(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<Schedule> createSchedule(
            @RequestBody SchedulerApplicationService.CreateScheduleCommand cmd
    ) {
        return ApiResponse.ok(schedulerService.createSchedule(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/{id}")
    public ApiResponse<Schedule> getSchedule(@PathVariable("id") String id) {
        return ApiResponse.ok(schedulerService.getSchedule(AuthContext.requireAccountId(), id));
    }

    @PutMapping("/{id}")
    public ApiResponse<Schedule> updateSchedule(
            @PathVariable("id") String id,
            @RequestBody SchedulerApplicationService.CreateScheduleCommand cmd
    ) {
        return ApiResponse.ok(schedulerService.updateSchedule(AuthContext.requireAccountId(), id, cmd));
    }

    @PatchMapping("/{id}/status")
    public ApiResponse<Schedule> updateStatus(
            @PathVariable("id") String id,
            @RequestBody UpdateScheduleStatusRequest req
    ) {
        return ApiResponse.ok(schedulerService.updateStatus(
                AuthContext.requireAccountId(), id, req != null ? req.status() : null
        ));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteSchedule(@PathVariable("id") String id) {
        schedulerService.deleteSchedule(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/trigger")
    public ApiResponse<ScheduleRun> triggerRun(
            @PathVariable("id") String id,
            @RequestBody(required = false) SchedulerApplicationService.TriggerRunCommand cmd
    ) {
        return ApiResponse.ok(schedulerService.triggerRun(AuthContext.requireAccountId(), id, cmd));
    }

    @GetMapping("/runs")
    public ApiResponse<List<ScheduleRun>> listAllRuns(
            @RequestParam(name = "limit", defaultValue = "200") int limit
    ) {
        return ApiResponse.ok(schedulerService.listAllRuns(AuthContext.requireAccountId(), limit));
    }

    @DeleteMapping("/runs/{runId}")
    public ApiResponse<Void> deleteRun(@PathVariable("runId") String runId) {
        schedulerService.deleteRun(AuthContext.requireAccountId(), runId);
        return ApiResponse.ok(null);
    }

    @PostMapping("/runs/{runId}/abort")
    public ApiResponse<ScheduleRun> abortRun(@PathVariable("runId") String runId) {
        return ApiResponse.ok(schedulerService.abortRun(AuthContext.requireAccountId(), runId));
    }

    @GetMapping("/{id}/runs")
    public ApiResponse<List<ScheduleRun>> listRuns(@PathVariable("id") String id) {
        return ApiResponse.ok(schedulerService.listRuns(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/{id}/validate-capabilities")
    public ApiResponse<ScriptCapabilityPolicy.CapabilityDecision> validateCapabilities(
            @PathVariable("id") String id,
            @RequestBody(required = false) ValidateCapabilitiesRequest req
    ) {
        List<String> caps = req != null ? req.capabilities() : List.of();
        return ApiResponse.ok(schedulerService.validateScriptCapabilities(AuthContext.requireAccountId(), id, caps));
    }

    @PostMapping("/admit-event")
    public ApiResponse<RoutineEventAdmission.AdmissionDecision> admitRoutineEvent(
            @RequestBody RoutineEventAdmission.AdmissionRequest req
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(schedulerService.admitRoutineEvent(req));
    }
}
