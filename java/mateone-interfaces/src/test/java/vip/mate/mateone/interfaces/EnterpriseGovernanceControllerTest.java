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
    }
}
