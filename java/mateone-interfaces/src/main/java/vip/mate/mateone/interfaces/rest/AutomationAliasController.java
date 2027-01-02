package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.SchedulerApplicationService;
import vip.mate.mateone.domain.automation.Schedule;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/automations")
public class AutomationAliasController {

    private final SchedulerApplicationService schedulerService;

    public AutomationAliasController(SchedulerApplicationService schedulerService) {
        this.schedulerService = schedulerService;
    }

    @GetMapping
    public ApiResponse<List<Schedule>> listAutomations() {
        return ApiResponse.ok(schedulerService.listSchedules(AuthContext.requireAccountId()));
    }
}
