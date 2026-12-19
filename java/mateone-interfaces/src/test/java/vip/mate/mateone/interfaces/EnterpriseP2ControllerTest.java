package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.application.device.ComputeOffloadApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.application.tenant.ExecutiveRoiApplicationService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EnterpriseP2ControllerTest {

    @Test
    void offloadsJobsAggregatesExecutiveRoiAndExportsMarkdown() {
        var gov = new EnterpriseGovernanceApplicationService();
        var auto = new EnterpriseAutomationApplicationService();
        var offload = new ComputeOffloadApplicationService();
        var roi = new ExecutiveRoiApplicationService(gov, auto, offload);

        var job = offload.dispatchJob(new ComputeOffloadApplicationService.DispatchOffloadCommand(
                "Nightly full cargo test suite",
                "cloud_sandbox",
                "sandbox-8c32g",
                "Managed Cloud Sandbox",
                "cargo test --workspace"
        ));
        assertEquals("running", job.status());
        assertEquals(35, job.progressPct());

        var completed = offload.completeJob(job.id());
        assertEquals("completed", completed.status());
        assertEquals(100, completed.progressPct());

        var job2 = offload.dispatchJob(new ComputeOffloadApplicationService.DispatchOffloadCommand(
                "Linux ARM build",
                "ssh_host",
                "build-01",
                "Corp SSH Build",
                "cargo build --release"
        ));
        assertEquals("cancelled", offload.cancelJob(job2.id()).status());

        var run = auto.triggerPipeline("pr-auto-review", null);
        auto.decideApproval(run.approvalId(), new EnterpriseAutomationApplicationService.DecideApprovalCommand("approve", "lead", "ok"));

        var inputs = ExecutiveRoiApplicationService.LiveFinOpsInputs.safe(12.5, 40.0, 27.5, 45.0, 8L, 2L);
        var snap = roi.buildSnapshot(inputs);
        assertEquals(68.8, snap.savingsPct());
        assertEquals(330.0, snap.estimatedAnnualSavingsUsd());
        assertEquals(2, snap.offloadedComputeJobs());
        assertEquals(1, snap.approvedHighRiskCards());
        assertTrue(snap.sharedOrgMemoriesCount() >= 2);
        assertEquals(4, snap.departments().size());
        assertEquals(4, snap.modelLeaderboard().size());

        var report = roi.exportMarkdownReport(inputs);
        assertTrue(report.filename().endsWith(".md"));
        assertTrue(report.markdown().contains("# MateOne Executive AI ROI Report"));
        assertTrue(report.markdown().contains("68.8%"));
    }
}
