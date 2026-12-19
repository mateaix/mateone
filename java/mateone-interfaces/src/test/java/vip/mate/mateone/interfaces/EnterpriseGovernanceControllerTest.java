package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EnterpriseGovernanceControllerTest {

    @Test
    void returnsBaselineAndSanitizesPolicyUpdates() {
        var service = new EnterpriseGovernanceApplicationService();
        var baseline = service.getPolicy();
        assertEquals(1, baseline.policyVersion());
        assertEquals("balanced", baseline.autopilot().mode());
        assertEquals("redact", baseline.dlp().action());
        assertTrue(baseline.dlp().detectApiKeys());

        var updated = service.updatePolicy(new EnterpriseGovernanceApplicationService.UpdateGovernancePolicyCommand(
                "  Acme Corp  ",
                new EnterpriseGovernanceApplicationService.AutopilotPolicy(
                        true,
                        "MAX_SAVINGS",
                        250.555,
                        150.0,
                        "block_cloud",
                        true,
                        true,
                        true,
                        "gpt-6.3-astra"
                ),
                new EnterpriseGovernanceApplicationService.DlpPolicy(
                        true,
                        "ROUTE_LOCAL",
                        true,
                        true,
                        true,
                        true,
                        true,
                        true,
                        true,
                        true,
                        List.of("  Project-Nebula  ", "project-nebula", "x", "Alpha")
                )
        ));

        assertEquals(2, updated.policyVersion());
        assertEquals("Acme Corp", updated.organizationName());
        assertEquals("max_savings", updated.autopilot().mode());
        assertEquals(250.56, updated.autopilot().monthlyBudgetUsd());
        assertEquals(99.0, updated.autopilot().budgetWarningPct());
        assertEquals("block_cloud", updated.autopilot().budgetHardAction());
        assertEquals("route_local", updated.dlp().action());
        assertEquals(List.of("Project-Nebula", "Alpha"), updated.dlp().customTerms());

        // Shared organization memories: baseline, publish dedup, delete
        assertTrue(service.listSharedMemories().size() >= 2);
        var m1 = service.publishSharedMemory(new EnterpriseGovernanceApplicationService.PublishSharedMemoryCommand(
                "org-acme",
                "project_rule",
                "ADR-001 Dual-Plane",
                "Keep Rust data plane zero-Java for local adoption.",
                List.of("adr"),
                9,
                true,
                "architect"
        ));
        var m2 = service.publishSharedMemory(new EnterpriseGovernanceApplicationService.PublishSharedMemoryCommand(
                "org-acme",
                "project_rule",
                "adr-001 dual-plane",
                "keep rust data plane zero-java for local adoption.",
                List.of("adr", "rust"),
                8,
                false,
                "architect"
        ));
        assertEquals(m1.id(), m2.id());
        assertTrue(service.deleteSharedMemory(m1.id()));

        // Null updatePolicy returns current policy safely without NPE
        var beforeNull = service.getPolicy();
        assertEquals(beforeNull.policyVersion(), service.updatePolicy(null).policyVersion());

        // Length cap on oversized shared memory title/content
        var oversized = service.publishSharedMemory(new EnterpriseGovernanceApplicationService.PublishSharedMemoryCommand(
                "org-acme",
                "project_rule",
                "T".repeat(300),
                "C".repeat(5000),
                List.of("cap"),
                8,
                true,
                "A".repeat(120)
        ));
        assertEquals(200, oversized.title().length());
        assertEquals(4000, oversized.content().length());
        assertEquals(80, oversized.authorName().length());
        assertTrue(service.deleteSharedMemory(oversized.id()));
    }
}
