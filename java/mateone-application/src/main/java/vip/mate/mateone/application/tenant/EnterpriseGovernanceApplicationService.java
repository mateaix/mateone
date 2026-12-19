package vip.mate.mateone.application.tenant;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Org-wide FinOps + Outbound DLP governance policy baseline served by the Java Control Plane
 * so connected local Rust daemons can pull and enforce consistent enterprise rules in one click.
 */
public class EnterpriseGovernanceApplicationService {

    private static final Set<String> VALID_AUTOPILOT_MODES = Set.of(
            "balanced", "max_savings", "privacy_first", "max_quality"
    );
    private static final Set<String> VALID_HARD_ACTIONS = Set.of(
            "warn_only", "downgrade", "block_cloud"
    );
    private static final Set<String> VALID_DLP_ACTIONS = Set.of(
            "off", "audit_only", "redact", "route_local", "block"
    );

    public record AutopilotPolicy(
            boolean enabled,
            String mode,
            double monthlyBudgetUsd,
            double budgetWarningPct,
            String budgetHardAction,
            boolean preferLocalForSimple,
            boolean privacyPinLocal,
            boolean semanticCacheEnabled,
            String baselineModel
    ) {
    }

    public record DlpPolicy(
            boolean enabled,
            String action,
            boolean reversibleRedaction,
            boolean strictLocalOnly,
            boolean exemptLocalUpstreams,
            boolean detectApiKeys,
            boolean detectPrivateKeys,
            boolean detectCredentialsAndJwts,
            boolean detectPrivateIps,
            boolean detectPii,
            List<String> customTerms
    ) {
    }

    public record GovernancePolicySnapshot(
            String organizationName,
            int policyVersion,
            long updatedAtMs,
            AutopilotPolicy autopilot,
            DlpPolicy dlp
    ) {
    }

    public record UpdateGovernancePolicyCommand(
            String organizationName,
            AutopilotPolicy autopilot,
            DlpPolicy dlp
    ) {
    }

    private final AtomicReference<GovernancePolicySnapshot> currentPolicy;

    public EnterpriseGovernanceApplicationService() {
        this.currentPolicy = new AtomicReference<>(defaultBaseline());
    }

    public GovernancePolicySnapshot getPolicy() {
        return currentPolicy.get();
    }

    public GovernancePolicySnapshot updatePolicy(UpdateGovernancePolicyCommand cmd) {
        return currentPolicy.updateAndGet(prev -> {
            String orgName = (cmd.organizationName() == null || cmd.organizationName().isBlank())
                    ? prev.organizationName()
                    : cmd.organizationName().trim();
            AutopilotPolicy nextAp = sanitizeAutopilot(cmd.autopilot(), prev.autopilot());
            DlpPolicy nextDlp = sanitizeDlp(cmd.dlp(), prev.dlp());
            return new GovernancePolicySnapshot(
                    orgName,
                    prev.policyVersion() + 1,
                    System.currentTimeMillis(),
                    nextAp,
                    nextDlp
            );
        });
    }

    private static GovernancePolicySnapshot defaultBaseline() {
        return new GovernancePolicySnapshot(
                "MateOne Enterprise",
                1,
                System.currentTimeMillis(),
                new AutopilotPolicy(
                        true,
                        "balanced",
                        120.0,
                        80.0,
                        "downgrade",
                        true,
                        true,
                        true,
                        "claude-sonnet-5-5"
                ),
                new DlpPolicy(
                        true,
                        "redact",
                        true,
                        false,
                        true,
                        true,
                        true,
                        true,
                        true,
                        true,
                        List.of("CONFIDENTIAL", "INTERNAL-ONLY")
                )
        );
    }

    private static AutopilotPolicy sanitizeAutopilot(AutopilotPolicy input, AutopilotPolicy fallback) {
        if (input == null) {
            return fallback;
        }
        String mode = normalizeAllowlisted(input.mode(), VALID_AUTOPILOT_MODES, fallback.mode());
        String hardAction = normalizeAllowlisted(input.budgetHardAction(), VALID_HARD_ACTIONS, fallback.budgetHardAction());
        double budget = Double.isFinite(input.monthlyBudgetUsd()) && input.monthlyBudgetUsd() >= 0.0
                ? Math.min(1_000_000.0, Math.round(input.monthlyBudgetUsd() * 100.0) / 100.0)
                : fallback.monthlyBudgetUsd();
        double warnPct = Double.isFinite(input.budgetWarningPct())
                ? Math.max(10.0, Math.min(99.0, input.budgetWarningPct()))
                : fallback.budgetWarningPct();
        String baseline = (input.baselineModel() == null || input.baselineModel().isBlank())
                ? fallback.baselineModel()
                : input.baselineModel().trim();
        return new AutopilotPolicy(
                input.enabled(),
                mode,
                budget,
                warnPct,
                hardAction,
                input.preferLocalForSimple(),
                input.privacyPinLocal(),
                input.semanticCacheEnabled(),
                baseline
        );
    }

    private static DlpPolicy sanitizeDlp(DlpPolicy input, DlpPolicy fallback) {
        if (input == null) {
            return fallback;
        }
        String action = normalizeAllowlisted(input.action(), VALID_DLP_ACTIONS, fallback.action());
        List<String> terms = sanitizeTerms(input.customTerms(), fallback.customTerms());
        return new DlpPolicy(
                input.enabled(),
                action,
                input.reversibleRedaction(),
                input.strictLocalOnly(),
                input.exemptLocalUpstreams(),
                input.detectApiKeys(),
                input.detectPrivateKeys(),
                input.detectCredentialsAndJwts(),
                input.detectPrivateIps(),
                input.detectPii(),
                terms
        );
    }

    private static String normalizeAllowlisted(String raw, Set<String> allowed, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(lower) ? lower : fallback;
    }

    private static List<String> sanitizeTerms(List<String> raw, List<String> fallback) {
        if (raw == null) {
            return fallback;
        }
        Set<String> seen = new LinkedHashSet<>();
        List<String> cleaned = new ArrayList<>();
        for (String term : raw) {
            if (term == null) {
                continue;
            }
            String trimmed = term.trim();
            if (trimmed.length() < 2) {
                continue;
            }
            String key = trimmed.toLowerCase(Locale.ROOT);
            if (seen.add(key)) {
                cleaned.add(trimmed);
            }
        }
        return cleaned;
    }
}
