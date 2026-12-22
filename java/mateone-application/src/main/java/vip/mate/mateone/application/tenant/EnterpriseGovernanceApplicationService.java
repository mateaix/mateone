package vip.mate.mateone.application.tenant;

import vip.mate.mateone.application.port.EnterpriseJsonCodecPort;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository.StoredGovernancePolicy;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository.StoredSharedMemory;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Org-wide FinOps + Outbound DLP governance policy baseline served by the Java Control Plane
 * so connected local Rust daemons can pull and enforce consistent enterprise rules in one click.
 * Persists per-tenant state to Flyway V6 tables when backed by {@link EnterpriseStateRepository}.
 */
public class EnterpriseGovernanceApplicationService {

    private static final String DEFAULT_TENANT_ID = EnterpriseTenantAccessGuard.DEFAULT_TENANT_ID;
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
    private final EnterpriseStateRepository repository;
    private final EnterpriseJsonCodecPort jsonCodec;
    private final RealtimeEventPublisherPort eventPublisher;
    private final ConcurrentHashMap<String, GovernancePolicySnapshot> policyCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<SharedMemoryItem>> memoryCache = new ConcurrentHashMap<>();

    public EnterpriseGovernanceApplicationService() {
        this(null, null, null);
    }

    public EnterpriseGovernanceApplicationService(
            EnterpriseStateRepository repository,
            EnterpriseJsonCodecPort jsonCodec
    ) {
        this(repository, jsonCodec, null);
    }

    public EnterpriseGovernanceApplicationService(
            EnterpriseStateRepository repository,
            EnterpriseJsonCodecPort jsonCodec,
            RealtimeEventPublisherPort eventPublisher
    ) {
        this.repository = repository;
        this.jsonCodec = jsonCodec;
        this.eventPublisher = eventPublisher;
    }

    public List<SharedMemoryItem> listSharedMemories() {
        return listSharedMemories(DEFAULT_TENANT_ID);
    }

    public List<SharedMemoryItem> listSharedMemories(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        if (repository != null && jsonCodec != null) {
            List<StoredSharedMemory> stored = repository.findSharedMemories(tenantId);
            if (stored.isEmpty() && DEFAULT_TENANT_ID.equals(tenantId)) {
                return List.copyOf(defaultSharedMemories());
            }
            return stored.stream()
                    .map(s -> new SharedMemoryItem(
                            s.id(), s.scopeId(), s.category(), s.title(), s.content(),
                            jsonCodec.readStringList(s.tagsJson()), s.importance(), s.pinned(),
                            s.authorName(), s.updatedAt()
                    ))
                    .toList();
        }
        return List.copyOf(memoriesFor(tenantId));
    }

    public SharedMemoryItem publishSharedMemory(PublishSharedMemoryCommand cmd) {
        return publishSharedMemory(DEFAULT_TENANT_ID, cmd);
    }

    public SharedMemoryItem publishSharedMemory(String rawTenantId, PublishSharedMemoryCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.content() == null || cmd.content().isBlank()) {
            throw new IllegalArgumentException("Shared memory title and content are required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        String scopeId = (cmd.scopeId() == null || cmd.scopeId().isBlank())
                ? tenantId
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
            if (repository != null && jsonCodec != null) {
                List<StoredSharedMemory> existingList = repository.findSharedMemories(tenantId);
                for (StoredSharedMemory existing : existingList) {
                    if (existing.title().equalsIgnoreCase(title) && existing.content().equalsIgnoreCase(content)) {
                        SharedMemoryItem refreshed = new SharedMemoryItem(
                                existing.id(), scopeId, category, title, content, tags,
                                Math.max(existing.importance(), importance),
                                existing.pinned() || pinned, author, now
                        );
                        repository.upsertSharedMemory(new StoredSharedMemory(
                                refreshed.id(), tenantId, refreshed.scopeId(), refreshed.category(),
                                refreshed.title(), refreshed.content(), jsonCodec.writeStringList(refreshed.tags()),
                                refreshed.importance(), refreshed.pinned(), refreshed.authorName(), refreshed.updatedAtMs()
                        ));
                        return refreshed;
                    }
                }
                SharedMemoryItem created = new SharedMemoryItem(
                        "orgmem_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                        scopeId, category, title, content, tags, importance, pinned, author, now
                );
                repository.upsertSharedMemory(new StoredSharedMemory(
                        created.id(), tenantId, created.scopeId(), created.category(),
                        created.title(), created.content(), jsonCodec.writeStringList(created.tags()),
                        created.importance(), created.pinned(), created.authorName(), created.updatedAtMs()
                ));
                publishGovernanceEvent(tenantId, "shared_memory_published", created.id());
                return created;
            }

            CopyOnWriteArrayList<SharedMemoryItem> sharedMemories = memoriesFor(tenantId);
            for (int i = 0; i < sharedMemories.size(); i++) {
                SharedMemoryItem existing = sharedMemories.get(i);
                if (existing.title().equalsIgnoreCase(title) && existing.content().equalsIgnoreCase(content)) {
                    SharedMemoryItem refreshed = new SharedMemoryItem(
                            existing.id(), scopeId, category, title, content, tags,
                            Math.max(existing.importance(), importance),
                            existing.pinned() || pinned, author, now
                    );
                    sharedMemories.set(i, refreshed);
                    return refreshed;
                }
            }

            SharedMemoryItem created = new SharedMemoryItem(
                    "orgmem_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                    scopeId, category, title, content, tags, importance, pinned, author, now
            );
            sharedMemories.add(0, created);
            while (sharedMemories.size() > MAX_SHARED_MEMORIES) {
                sharedMemories.remove(sharedMemories.size() - 1);
            }
            return created;
        }
    }

    public boolean deleteSharedMemory(String id) {
        return deleteSharedMemory(DEFAULT_TENANT_ID, id);
    }

    public boolean deleteSharedMemory(String rawTenantId, String id) {
        if (id == null || id.isBlank()) {
            return false;
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        boolean deleted;
        synchronized (lock) {
            if (repository != null) {
                deleted = repository.deleteSharedMemory(tenantId, id.trim());
            } else {
                deleted = memoriesFor(tenantId).removeIf(item -> item.id().equals(id.trim()));
            }
        }
        if (deleted) {
            publishGovernanceEvent(tenantId, "shared_memory_deleted", id.trim());
        }
        return deleted;
    }

    public GovernancePolicySnapshot getPolicy() {
        return getPolicy(DEFAULT_TENANT_ID);
    }

    public GovernancePolicySnapshot getPolicy(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        if (repository != null && jsonCodec != null) {
            return repository.findPolicy(tenantId)
                    .map(stored -> {
                        GovernancePolicySnapshot fallback = defaultBaseline();
                        AutopilotPolicy ap = jsonCodec.readObject(stored.autopilotJson(), AutopilotPolicy.class);
                        DlpPolicy dlp = jsonCodec.readObject(stored.dlpJson(), DlpPolicy.class);
                        return new GovernancePolicySnapshot(
                                stored.organizationName(),
                                stored.policyVersion(),
                                stored.updatedAt(),
                                ap != null ? ap : fallback.autopilot(),
                                dlp != null ? dlp : fallback.dlp()
                        );
                    })
                    .orElseGet(EnterpriseGovernanceApplicationService::defaultBaseline);
        }
        return policyCache.computeIfAbsent(tenantId, k -> defaultBaseline());
    }

    public GovernancePolicySnapshot updatePolicy(UpdateGovernancePolicyCommand cmd) {
        return updatePolicy(DEFAULT_TENANT_ID, cmd);
    }

    public GovernancePolicySnapshot updatePolicy(String rawTenantId, UpdateGovernancePolicyCommand cmd) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        if (cmd == null) {
            return getPolicy(tenantId);
        }
        synchronized (lock) {
            GovernancePolicySnapshot prev = getPolicy(tenantId);
            String orgName = (cmd.organizationName() == null || cmd.organizationName().isBlank())
                    ? prev.organizationName()
                    : truncate(cmd.organizationName().trim(), 120);
            AutopilotPolicy nextAp = sanitizeAutopilot(cmd.autopilot(), prev.autopilot());
            DlpPolicy nextDlp = sanitizeDlp(cmd.dlp(), prev.dlp());
            GovernancePolicySnapshot updated = new GovernancePolicySnapshot(
                    orgName,
                    prev.policyVersion() + 1,
                    System.currentTimeMillis(),
                    nextAp,
                    nextDlp
            );
            if (repository != null && jsonCodec != null) {
                repository.upsertPolicy(new StoredGovernancePolicy(
                        tenantId,
                        updated.organizationName(),
                        updated.policyVersion(),
                        jsonCodec.writeObject(updated.autopilot()),
                        jsonCodec.writeObject(updated.dlp()),
                        updated.updatedAtMs()
                ));
            } else {
                policyCache.put(tenantId, updated);
            }
            publishGovernanceEvent(tenantId, "policy_updated", String.valueOf(updated.policyVersion()));
            return updated;
        }
    }

    private void publishGovernanceEvent(String tenantId, String action, String entityId) {
        if (eventPublisher == null) {
            return;
        }
        String safeTenant = tenantId == null ? DEFAULT_TENANT_ID : tenantId.replace("\"", "");
        String safeAction = action == null ? "updated" : action.replace("\"", "");
        String safeEntity = entityId == null ? "" : entityId.replace("\"", "");
        String payload = "{\"tenantId\":\"" + safeTenant + "\",\"action\":\"" + safeAction
                + "\",\"entityId\":\"" + safeEntity + "\"}";
        eventPublisher.publishTenantEvent(tenantId, null, "enterprise.governance.updated", payload);
    }

    private CopyOnWriteArrayList<SharedMemoryItem> memoriesFor(String tenantId) {
        return memoryCache.computeIfAbsent(
                tenantId,
                k -> new CopyOnWriteArrayList<>(DEFAULT_TENANT_ID.equals(k) ? defaultSharedMemories() : List.of())
        );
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
                input.enabled(), mode, budget, warnPct, hardAction,
                input.preferLocalForSimple(), input.privacyPinLocal(),
                input.semanticCacheEnabled(), baseline
        );
    }

    private static DlpPolicy sanitizeDlp(DlpPolicy input, DlpPolicy fallback) {
        if (input == null) {
            return fallback;
        }
        String action = normalizeAllowlisted(input.action(), VALID_DLP_ACTIONS, fallback.action());
        List<String> terms = sanitizeTerms(input.customTerms(), fallback.customTerms());
        return new DlpPolicy(
                input.enabled(), action, input.reversibleRedaction(), input.strictLocalOnly(),
                input.exemptLocalUpstreams(), input.detectApiKeys(), input.detectPrivateKeys(),
                input.detectCredentialsAndJwts(), input.detectPrivateIps(), input.detectPii(), terms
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
