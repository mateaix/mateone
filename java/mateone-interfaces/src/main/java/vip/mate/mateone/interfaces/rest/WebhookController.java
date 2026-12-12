package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.SchedulerApplicationService;
import vip.mate.mateone.domain.automation.ScheduleRun;
import vip.mate.mateone.interfaces.web.ApiResponse;

@RestController
@RequestMapping("/api/v1/webhooks")
public class WebhookController {

    public record InboundWebhookPayload(
            String source,
            String summary
    ) {
    }

    private final SchedulerApplicationService schedulerService;

    public WebhookController(SchedulerApplicationService schedulerService) {
        this.schedulerService = schedulerService;
    }

    @PostMapping("/{token}")
    public ApiResponse<ScheduleRun> ingestWebhook(
            @PathVariable("token") String token,
            @RequestBody(required = false) InboundWebhookPayload payload
    ) {
        String source = payload != null ? payload.source() : null;
        String summary = payload != null ? payload.summary() : null;
        return ApiResponse.ok(schedulerService.triggerByWebhookToken(token, source, summary));
    }
}
