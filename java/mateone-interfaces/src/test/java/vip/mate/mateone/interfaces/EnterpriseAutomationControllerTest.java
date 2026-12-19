package vip.mate.mateone.interfaces;

import java.util.NoSuchElementException;
import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.interfaces.web.GlobalExceptionHandler;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class EnterpriseAutomationControllerTest {

    @Test
    void triggersPipelinesAndTransitionsApprovalCardsAtomically() {
        var service = new EnterpriseAutomationApplicationService();
        assertEquals(3, service.listPipelines().size());

        // High-risk PR review -> awaiting_approval + pending card -> approve
        var prRun = service.triggerPipeline(
                "pr-auto-review",
                new EnterpriseAutomationApplicationService.TriggerPipelineCommand(
                        "github_pr", "PR #128: upgrade DLP redactor", "ci-bot", "feishu"
                )
        );
        assertEquals("awaiting_approval", prRun.status());
        assertNotNull(prRun.approvalId());

        var approved = service.decideApproval(
                prRun.approvalId(),
                new EnterpriseAutomationApplicationService.DecideApprovalCommand("approve", "tech-lead", "LGTM")
        );
        assertEquals("approved", approved.status());
        assertEquals("approved_executed", service.listRuns().get(0).status());

        // Incident alert -> pending card -> reject
        var incRun = service.triggerPipeline(
                "incident-auto-triage",
                new EnterpriseAutomationApplicationService.TriggerPipelineCommand(
                        "sentry_alert", "Spike in 502 errors", "sentry", "wecom"
                )
        );
        var rejected = service.decideApproval(
                incRun.approvalId(),
                new EnterpriseAutomationApplicationService.DecideApprovalCommand("reject", "oncall", "False positive")
        );
        assertEquals("rejected", rejected.status());
        assertEquals("rejected_cancelled", service.listRuns().get(0).status());

        // Read-only digest -> completed immediately without approval
        var digest = service.triggerPipeline(
                "nightly-cost-quality-digest",
                new EnterpriseAutomationApplicationService.TriggerPipelineCommand(
                        "cron_digest", "Morning FinOps digest", "scheduler", "slack"
                )
        );
        assertEquals("completed", digest.status());
        assertNull(digest.approvalId());

        // Blank/unknown validation and GlobalExceptionHandler HTTP 400/404 mapping
        var iae1 = assertThrows(IllegalArgumentException.class, () -> service.triggerPipeline(" ", null));
        var iae2 = assertThrows(IllegalArgumentException.class, () -> service.decideApproval(" ", new EnterpriseAutomationApplicationService.DecideApprovalCommand("approve", "lead", "")));
        var nse1 = assertThrows(NoSuchElementException.class, () -> service.triggerPipeline("does-not-exist", null));
        var nse2 = assertThrows(NoSuchElementException.class, () -> service.decideApproval("appr_missing", new EnterpriseAutomationApplicationService.DecideApprovalCommand("approve", "lead", "")));
        assertNotNull(iae2);
        assertNotNull(nse2);

        var handler = new GlobalExceptionHandler();
        assertEquals(400, handler.handleIllegalArgument(iae1).getStatusCode().value());
        assertEquals(404, handler.handleNotFound(nse1).getStatusCode().value());
    }
}
