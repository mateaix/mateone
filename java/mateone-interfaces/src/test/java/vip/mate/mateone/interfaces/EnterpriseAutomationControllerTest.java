package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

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
    }
}
