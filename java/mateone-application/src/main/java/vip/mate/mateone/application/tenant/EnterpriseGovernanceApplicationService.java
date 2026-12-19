package vip.mate.mateone.application.tenant;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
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

    public record SharedMemoryItem(
            String id,
            String scopeId,
            String category,
            String title,
            String content,
            List<String> tags,
            int importance,
            boolean pinned,
            String authorName,
            long updatedAtMs
    ) {
    }

    public record PublishSharedMemoryCommand(
            String scopeId,
            String category,
            String title,
            String content,
            List<String> tags,
            Integer importance,
            Boolean pinned,
            String authorName
    ) {
    }

    private static final int MAX_SHARED_MEMORIES = 200;
    private final Object lock = new Object();
    private final AtomicReference<GovernancePolicySnapshot> currentPolicy;
    private final CopyOnWriteArrayList<SharedMemoryItem> sharedMemories;

    public EnterpriseGovernanceApplicationService() {
        this.currentPolicy = new AtomicReference<>(defaultBaseline());
        this.sharedMemories = new CopyOnWriteArrayList<>(defaultSharedMemories());
    }

    public List<SharedMemoryItem> listSharedMemories() {
        return List.copyOf(sharedMemories);
    }

    public SharedMemoryItem publishSharedMemory(PublishSharedMemoryCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.content() == null || cmd.content().isBlank()) {
            throw new IllegalArgumentException("Shared memory title and content are required.");
        }
        String scopeId = (cmd.scopeId() == null || cmd.scopeId().isBlank())
                ? "org-default"
                : cmd.scopeId().trim();
        String category = (cmd.category() == null || cmd.category().isBlank())
                ? "project_rule"
                : cmd.category().trim();
        String title = truncate(cmd.title().trim(), 200);
        String content = truncate(cmd.content().trim(), 4000);
        List<String> tags = sanitizeTerms(cmd.tags(), List.of("shared-org"));
        if (tags.stream().noneMatch(t -> t.equalsIgnoreCase("shared-org"))) {
            List<String> withOrg = new ArrayList<>(tags);
            withOrg.add("shared-org");
            tags = withOrg;
        }
        int importance = cmd.importance() != null ? Math.max(1, Math.min(10, cmd.importance())) : 8;
        boolean pinned = cmd.pinned() == null || cmd.pinned();
        String author = (cmd.authorName() == null || cmd.authorName().isBlank())
                ? "enterprise-admin"
                : truncate(cmd.authorName().trim(), 80);
        long now = System.currentTimeMillis();

        synchronized (lock) {
            for (int i = 0; i < sharedMemories.size(); i++) {
                SharedMemoryItem existing = sharedMemories.get(i);
                if (existing.title().equalsIgnoreCase(title) && existing.content().equalsIgnoreCase(content)) {
                    SharedMemoryItem refreshed = new SharedMemoryItem(
                            existing.id(),
                            scopeId,
                            category,
                            title,
                            content,
                            tags,
                            Math.max(existing.importance(), importance),
                            existing.pinned() || pinned,
                            author,
                            now
                    );
                    sharedMemories.set(i, refreshed);
                    return refreshed;
                }
            }

            SharedMemoryItem created = new SharedMemoryItem(
                    "orgmem_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                    scopeId,
                    category,
                    title,
                    content,
                    tags,
                    importance,
                    pinned,
                    author,
                    now
            );
            sharedMemories.add(0, created);
            while (sharedMemories.size() > MAX_SHARED_MEMORIES) {
                sharedMemories.remove(sharedMemories.size() - 1);
            }
            return created;
        }
    }

    public boolean deleteSharedMemory(String id) {
        if (id == null || id.isBlank()) {
            return false;
        }
        synchronized (lock) {
            return sharedMemories.removeIf(item -> item.id().equals(id.trim()));
        }
    }

    private static List<SharedMemoryItem> defaultSharedMemories() {
        long now = System.currentTimeMillis();
        return List.of(
                new SharedMemoryItem(
                        "orgmem_baseline_dlp",
                        "org-default",
                        "project_rule",
                        "Architecture & DLP Security Baseline",
                        "All outbound cloud LLM calls must route through MateOne llm-bridge with DLP redaction enabled. Never commit raw API keys, PEM keys, or production DB URLs.",
                        List.of("architecture", "security", "dlp", "shared-org"),
                        10,
                        true,
                        "platform-security",
                        now
                ),
                new SharedMemoryItem(
                        "orgmem_baseline_sre",
                        "org-default",
                        "reference",
                        "Production Incident Triage & Hotfix Runbook",
                        "For P1 alerts, create an isolated Git worktree, reproduce with a failing unit test, draft a minimal hotfix PR, and request IM approval before merging.",
                        List.of("sre", "incident", "runbook", "shared-org"),
                        9,
                        true,
                        "sre-lead",
                        now
                )
        );
    }

    public GovernancePolicySnapshot getPolicy() {
        return currentPolicy.get();
    }

    public GovernancePolicySnapshot updatePolicy(UpdateGovernancePolicyCommand cmd) {
        if (cmd == null) {
            return getPolicy();
        }
        return currentPolicy.updateAndGet(prev -> {
            String orgName = (cmd.organizationName() == null || cmd.organizationName().isBlank())
                    ? prev.organizationName()
                    : truncate(cmd.organizationName().trim(), 120);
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

    private static String truncate(String s, int maxLen) {
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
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
