package vip.mate.mateone.interfaces.rest;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.application.automation.SchedulerApplicationService;
import vip.mate.mateone.domain.automation.ScheduleRun;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.interfaces.web.ApiResponse;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@RestController
@RequestMapping("/api/v1/webhooks")
public class WebhookController {

    public record InboundWebhookPayload(
            String source,
            String summary
    ) {
    }

    private final SchedulerApplicationService schedulerService;
    private final EnterpriseAutomationApplicationService automationService;
    private final String webhookSecret;

    public WebhookController(
            SchedulerApplicationService schedulerService,
            EnterpriseAutomationApplicationService automationService
    ) {
        this(schedulerService, automationService, "");
    }

    @Autowired
    public WebhookController(
            SchedulerApplicationService schedulerService,
            EnterpriseAutomationApplicationService automationService,
            @Value("${mateone.webhook.secret:}") String webhookSecret
    ) {
        this.schedulerService = schedulerService;
        this.automationService = automationService;
        this.webhookSecret = webhookSecret != null ? webhookSecret.trim() : "";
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

    @PostMapping("/pipeline/{pipelineId}")
    public ApiResponse<EnterpriseAutomationApplicationService.PipelineRunRecord> ingestPipelineWebhook(
            @PathVariable("pipelineId") String pipelineId,
            @RequestHeader(value = "X-MateOne-Webhook-Secret", required = false) String providedSecret,
            @RequestBody(required = false) InboundWebhookPayload payload
    ) {
        if (!webhookSecret.isEmpty()) {
            byte[] expected = webhookSecret.getBytes(StandardCharsets.UTF_8);
            byte[] actual = (providedSecret != null ? providedSecret.trim() : "").getBytes(StandardCharsets.UTF_8);
            if (!MessageDigest.isEqual(expected, actual)) {
                throw new DomainException(ErrorCode.UNAUTHORIZED, "auth.unauthorized", "Invalid webhook secret");
            }
        }
        String source = payload != null ? payload.source() : "webhook";
        String summary = payload != null ? payload.summary() : null;
        return ApiResponse.ok(automationService.triggerPipeline(
                pipelineId,
                new EnterpriseAutomationApplicationService.TriggerPipelineCommand(source, summary, source, null)
        ));
    }
}
