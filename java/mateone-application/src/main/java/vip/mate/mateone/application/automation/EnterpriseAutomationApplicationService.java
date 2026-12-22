package vip.mate.mateone.application.automation;

import vip.mate.mateone.application.im.ImGatewayApplicationService;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository.StoredApprovalCard;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository.StoredPipelineRun;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Event-driven enterprise headless pipelines paired with human-in-the-loop IM approval cards.
 * Persists per-tenant state to Flyway V6 tables when backed by {@link EnterpriseStateRepository}.
 */
public class EnterpriseAutomationApplicationService {

    private static final String DEFAULT_TENANT_ID = EnterpriseTenantAccessGuard.DEFAULT_TENANT_ID;
    private static final int MAX_RECORDS = 50;

    public record PipelineTemplate(
            String id,
            String name,
            String triggerType,
            String riskLevel,
            boolean requiresApproval,
            String defaultChannel,
            String webhookPath,
            String description,
            String promptTemplate
    ) {
    }

    public record PipelineRunRecord(
            String id,
            String pipelineId,
            String pipelineName,
            String eventSource,
            String summary,
            String status,
            String riskLevel,
            String approvalId,
            String outputPreview,
            long createdAtMs,
            long updatedAtMs
    ) {
    }

    public record ImApprovalCard(
            String id,
            String title,
            String summary,
            String channel,
            String riskLevel,
            String requestedBy,
            String pipelineRunId,
            String commandPreview,
            String status,
            String decidedBy,
            String decisionNote,
            long createdAtMs,
            Long decidedAtMs
    ) {
    }

    public record TriggerPipelineCommand(
            String eventSource,
            String summary,
            String requestedBy,
            String channel
    ) {
    }

    public record CreateApprovalCommand(
            String title,
            String summary,
            String channel,
            String riskLevel,
            String requestedBy,
            String commandPreview
    ) {
    }

    public record DecideApprovalCommand(
            String decision,
            String decidedBy,
            String note
    ) {
    }

    private final List<PipelineTemplate> templates = List.of(
            new PipelineTemplate(
                    "pr-auto-review",
                    "PR Auto-Review & Patch Draft",
                    "github_pr",
                    "high",
                    true,
                    "feishu",
                    "/api/v1/webhooks/pipeline/pr-auto-review",
                    "Inspects incoming PR diff in an isolated worktree, runs tests, and posts a review patch gated by IM approval.",
                    "Review PR diff against repository architecture guards and draft minimal test-backed patch."
            ),
            new PipelineTemplate(
                    "incident-auto-triage",
                    "Incident Root-Cause Triage & Hotfix PR",
                    "sentry_alert",
                    "high",
                    true,
                    "wecom",
                    "/api/v1/webhooks/pipeline/incident-auto-triage",
                    "Correlates alert stack trace with recent commits, reproduces failure in sandbox, and awaits IM approval before opening hotfix.",
                    "Triage alert root cause, add failing regression test, and prepare draft hotfix PR."
            ),
            new PipelineTemplate(
                    "nightly-cost-quality-digest",
                    "Daily FinOps & Quality Briefing",
                    "cron_digest",
                    "low",
                    false,
                    "slack",
                    "/api/v1/webhooks/pipeline/nightly-cost-quality-digest",
                    "Publishes a read-only summary of token savings, DLP interceptions, and PR cycle time every morning.",
                    "Summarize daily FinOps savings, cache hit rate, DLP hits, and open PR blockers."
            )
    );

    private final Object lock = new Object();
    private final EnterpriseStateRepository repository;
    private final ImGatewayApplicationService imGatewayService;
    private final RealtimeEventPublisherPort eventPublisher;
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<PipelineRunRecord>> runsByTenant = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<ImApprovalCard>> approvalsByTenant = new ConcurrentHashMap<>();

    public EnterpriseAutomationApplicationService() {
        this(null, null, null);
    }

    public EnterpriseAutomationApplicationService(EnterpriseStateRepository repository) {
        this(repository, null, null);
    }

    public EnterpriseAutomationApplicationService(
            EnterpriseStateRepository repository,
            ImGatewayApplicationService imGatewayService,
            RealtimeEventPublisherPort eventPublisher
    ) {
        this.repository = repository;
        this.imGatewayService = imGatewayService;
        this.eventPublisher = eventPublisher;
    }

    public List<PipelineTemplate> listPipelines() {
        return templates;
    }

    public List<PipelineRunRecord> listRuns() {
        return listRuns(DEFAULT_TENANT_ID);
    }

    public List<PipelineRunRecord> listRuns(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        if (repository != null) {
            return repository.findPipelineRuns(tenantId).stream()
                    .map(r -> new PipelineRunRecord(
                            r.id(), r.pipelineId(), r.pipelineName(), r.eventSource(),
                            r.summary(), r.status(), r.riskLevel(), r.approvalId(),
                            r.outputPreview(), r.createdAt(), r.updatedAt()
                    ))
                    .toList();
        }
        return List.copyOf(runsFor(tenantId));
    }

    public List<ImApprovalCard> listApprovals(String statusFilter) {
        return listApprovals(DEFAULT_TENANT_ID, statusFilter);
    }

    public List<ImApprovalCard> listApprovals(String rawTenantId, String statusFilter) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        List<ImApprovalCard> all = repository != null
                ? repository.findApprovalCards(tenantId).stream()
                .map(c -> new ImApprovalCard(
                        c.id(), c.title(), c.summary(), c.channel(), c.riskLevel(),
                        c.requestedBy(), c.pipelineRunId(), c.commandPreview(), c.status(),
                        c.decidedBy(), c.decisionNote(), c.createdAt(), c.decidedAt()
                ))
                .toList()
                : List.copyOf(approvalsFor(tenantId));

        if (statusFilter == null || statusFilter.isBlank() || statusFilter.equalsIgnoreCase("all")) {
            return all;
        }
        String norm = statusFilter.trim().toLowerCase(Locale.ROOT);
        List<ImApprovalCard> filtered = new ArrayList<>();
        for (ImApprovalCard card : all) {
            if (norm.equals("resolved")) {
                if (!"pending".equals(card.status())) {
                    filtered.add(card);
                }
            } else if (card.status().equalsIgnoreCase(norm)) {
                filtered.add(card);
            }
        }
        return filtered;
    }

    public PipelineRunRecord triggerPipeline(String pipelineId, TriggerPipelineCommand cmd) {
        return triggerPipeline(DEFAULT_TENANT_ID, null, pipelineId, cmd);
    }

    public PipelineRunRecord triggerPipeline(String rawTenantId, String pipelineId, TriggerPipelineCommand cmd) {
        return triggerPipeline(rawTenantId, null, pipelineId, cmd);
    }

    public PipelineRunRecord triggerPipeline(
            String rawTenantId,
            String actorAccountId,
            String pipelineId,
            TriggerPipelineCommand cmd
    ) {
        if (pipelineId == null || pipelineId.isBlank()) {
            throw new IllegalArgumentException("Pipeline id is required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        PipelineTemplate tpl = templates.stream()
                .filter(t -> t.id().equals(pipelineId))
                .findFirst()
                .orElseThrow(() -> new NoSuchElementException("Unknown pipeline template: " + pipelineId));

        long now = System.currentTimeMillis();
        String runId = "run_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String source = (cmd != null && cmd.eventSource() != null && !cmd.eventSource().isBlank())
                ? truncate(cmd.eventSource().trim(), 120)
                : tpl.triggerType();
        String summary = (cmd != null && cmd.summary() != null && !cmd.summary().isBlank())
                ? truncate(cmd.summary().trim(), 1000)
                : "Triggered " + tpl.name();
        String requestedBy = (cmd != null && cmd.requestedBy() != null && !cmd.requestedBy().isBlank())
                ? truncate(cmd.requestedBy().trim(), 120)
                : source;
        String channel = (cmd != null && cmd.channel() != null && !cmd.channel().isBlank())
                ? truncate(cmd.channel().trim().toLowerCase(Locale.ROOT), 40)
                : tpl.defaultChannel();

        String approvalId = null;
        String status = "completed";
        String outputPreview = "Digest generated and delivered to " + channel + " (read-only, zero approval required).";
        ImApprovalCard dispatchedCard = null;
        PipelineRunRecord result;

        synchronized (lock) {
            if (tpl.requiresApproval()) {
                approvalId = "appr_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                status = "awaiting_approval";
                outputPreview = "Draft patch prepared in isolated worktree. Waiting for " + channel + " approval card.";
                ImApprovalCard card = new ImApprovalCard(
                        approvalId, tpl.name(), summary, channel, tpl.riskLevel(),
                        requestedBy, runId, tpl.promptTemplate(), "pending",
                        null, null, now, null
                );
                dispatchedCard = card;
                if (repository != null) {
                    repository.upsertApprovalCard(toStoredCard(tenantId, card));
                } else {
                    CopyOnWriteArrayList<ImApprovalCard> approvals = approvalsFor(tenantId);
                    approvals.add(0, card);
                    trimToLimit(approvals);
                }
            }

            result = new PipelineRunRecord(
                    runId, tpl.id(), tpl.name(), source, summary, status,
                    tpl.riskLevel(), approvalId, outputPreview, now, now
            );
            if (repository != null) {
                repository.upsertPipelineRun(toStoredRun(tenantId, result));
            } else {
                CopyOnWriteArrayList<PipelineRunRecord> runs = runsFor(tenantId);
                runs.add(0, result);
                trimToLimit(runs);
            }
        }

        if (dispatchedCard != null) {
            var receipt = dispatchApprovalNotification(actorAccountId, dispatchedCard);
            if (receipt != null) {
                String enrichedPreview = outputPreview + " [im:" + receipt.status() + "]";
                PipelineRunRecord enriched = new PipelineRunRecord(
                        result.id(), result.pipelineId(), result.pipelineName(), result.eventSource(),
                        result.summary(), result.status(), result.riskLevel(), result.approvalId(),
                        enrichedPreview, result.createdAtMs(), System.currentTimeMillis()
                );
                synchronized (lock) {
                    replaceRun(tenantId, enriched);
                }
                result = enriched;
            }
        }

        publishApprovalEvent(tenantId, actorAccountId, "pipeline_triggered", result.id());
        return result;
    }

    public ImApprovalCard createApproval(CreateApprovalCommand cmd) {
        return createApproval(DEFAULT_TENANT_ID, null, cmd);
    }

    public ImApprovalCard createApproval(String rawTenantId, CreateApprovalCommand cmd) {
        return createApproval(rawTenantId, null, cmd);
    }

    public ImApprovalCard createApproval(
            String rawTenantId,
            String actorAccountId,
            CreateApprovalCommand cmd
    ) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()) {
            throw new IllegalArgumentException("Approval title is required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        long now = System.currentTimeMillis();
        String id = "appr_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String channel = (cmd.channel() == null || cmd.channel().isBlank())
                ? "feishu"
                : truncate(cmd.channel().trim().toLowerCase(Locale.ROOT), 40);
        String risk = (cmd.riskLevel() == null || cmd.riskLevel().isBlank())
                ? "high"
                : truncate(cmd.riskLevel().trim().toLowerCase(Locale.ROOT), 24);
        ImApprovalCard card = new ImApprovalCard(
                id, truncate(cmd.title().trim(), 200),
                cmd.summary() != null ? truncate(cmd.summary().trim(), 1000) : "",
                channel, risk,
                (cmd.requestedBy() == null || cmd.requestedBy().isBlank()) ? "agent-runtime" : truncate(cmd.requestedBy().trim(), 120),
                null,
                cmd.commandPreview() != null ? truncate(cmd.commandPreview().trim(), 2000) : "",
                "pending", null, null, now, null
        );
        synchronized (lock) {
            if (repository != null) {
                repository.upsertApprovalCard(toStoredCard(tenantId, card));
            } else {
                CopyOnWriteArrayList<ImApprovalCard> approvals = approvalsFor(tenantId);
                approvals.add(0, card);
                trimToLimit(approvals);
            }
        }
        dispatchApprovalNotification(actorAccountId, card);
        publishApprovalEvent(tenantId, actorAccountId, "approval_created", card.id());
        return card;
    }

    public ImApprovalCard decideApproval(String approvalId, DecideApprovalCommand cmd) {
        return decideApproval(DEFAULT_TENANT_ID, null, approvalId, cmd);
    }

    public ImApprovalCard decideApproval(String rawTenantId, String approvalId, DecideApprovalCommand cmd) {
        return decideApproval(rawTenantId, null, approvalId, cmd);
    }

    public ImApprovalCard decideApproval(
            String rawTenantId,
            String actorAccountId,
            String approvalId,
            DecideApprovalCommand cmd
    ) {
        if (approvalId == null || approvalId.isBlank()) {
            throw new IllegalArgumentException("Approval id is required.");
        }
        if (cmd == null || cmd.decision() == null) {
            throw new IllegalArgumentException("Decision ('approve' or 'reject') is required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        String normDecision = cmd.decision().trim().toLowerCase(Locale.ROOT);
        boolean approved;
        if (normDecision.equals("approve") || normDecision.equals("approved")) {
            approved = true;
        } else if (normDecision.equals("reject") || normDecision.equals("rejected")) {
            approved = false;
        } else {
            throw new IllegalArgumentException("Unsupported decision: " + cmd.decision());
        }

        long now = System.currentTimeMillis();
        String decidedBy = (cmd.decidedBy() == null || cmd.decidedBy().isBlank())
                ? "reviewer"
                : truncate(cmd.decidedBy().trim(), 120);
        String note = cmd.note() != null ? truncate(cmd.note().trim(), 500) : "";

        ImApprovalCard updatedCard = null;
        synchronized (lock) {
            List<ImApprovalCard> list = listApprovals(tenantId, "all");
            for (int i = 0; i < list.size(); i++) {
                ImApprovalCard existing = list.get(i);
                if (!existing.id().equals(approvalId)) {
                    continue;
                }
                if (!"pending".equals(existing.status())) {
                    return existing;
                }
                String nextStatus = approved ? "approved" : "rejected";
                ImApprovalCard updated = new ImApprovalCard(
                        existing.id(), existing.title(), existing.summary(),
                        existing.channel(), existing.riskLevel(), existing.requestedBy(),
                        existing.pipelineRunId(), existing.commandPreview(), nextStatus,
                        decidedBy, note, existing.createdAtMs(), now
                );
                if (repository != null) {
                    repository.upsertApprovalCard(toStoredCard(tenantId, updated));
                } else {
                    approvalsFor(tenantId).set(i, updated);
                }

                if (existing.pipelineRunId() != null) {
                    updateLinkedRun(tenantId, existing.pipelineRunId(), approved, decidedBy, now);
                }
                updatedCard = updated;
                break;
            }
        }
        if (updatedCard == null) {
            throw new NoSuchElementException("Approval card not found: " + approvalId);
        }
        dispatchDecisionNotification(actorAccountId, updatedCard);
        publishApprovalEvent(tenantId, actorAccountId, "approval_decided", updatedCard.id());
        return updatedCard;
    }

    public void resetHistory() {
        resetHistory(DEFAULT_TENANT_ID);
    }

    public void resetHistory(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        synchronized (lock) {
            if (repository != null) {
                repository.deletePipelineRuns(tenantId);
                repository.deleteApprovalCards(tenantId);
            } else {
                runsFor(tenantId).clear();
                approvalsFor(tenantId).clear();
            }
        }
        publishApprovalEvent(tenantId, null, "history_reset", tenantId);
    }

    private ImGatewayApplicationService.ChannelNotificationReceipt dispatchApprovalNotification(
            String actorAccountId,
            ImApprovalCard card
    ) {
        if (imGatewayService == null || actorAccountId == null || actorAccountId.isBlank()) {
            return null;
        }
        String text = "[MateOne Approval Required]\n"
                + "Title: " + card.title() + "\n"
                + "Risk: " + card.riskLevel() + "\n"
                + "Summary: " + card.summary() + "\n"
                + (card.commandPreview() != null && !card.commandPreview().isBlank()
                ? "Command: " + card.commandPreview() + "\n" : "")
                + "Approval ID: " + card.id();
        return imGatewayService.dispatchNotificationForChannel(actorAccountId, card.channel(), text);
    }

    private void dispatchDecisionNotification(String actorAccountId, ImApprovalCard card) {
        if (imGatewayService == null || actorAccountId == null || actorAccountId.isBlank()) {
            return;
        }
        String text = "[MateOne Approval " + card.status().toUpperCase(Locale.ROOT) + "]\n"
                + "Title: " + card.title() + "\n"
                + "Decided By: " + card.decidedBy() + "\n"
                + (card.decisionNote() != null && !card.decisionNote().isBlank()
                ? "Note: " + card.decisionNote() + "\n" : "")
                + "Approval ID: " + card.id();
        imGatewayService.dispatchNotificationForChannel(actorAccountId, card.channel(), text);
    }

    private void replaceRun(String tenantId, PipelineRunRecord updated) {
        if (repository != null) {
            repository.upsertPipelineRun(toStoredRun(tenantId, updated));
            return;
        }
        CopyOnWriteArrayList<PipelineRunRecord> runs = runsFor(tenantId);
        for (int i = 0; i < runs.size(); i++) {
            if (runs.get(i).id().equals(updated.id())) {
                runs.set(i, updated);
                return;
            }
        }
    }

    private void publishApprovalEvent(String tenantId, String actorAccountId, String action, String entityId) {
        if (eventPublisher == null) {
            return;
        }
        String safeAction = action == null ? "updated" : action.replace("\"", "");
        String safeEntity = entityId == null ? "" : entityId.replace("\"", "");
        String safeTenant = tenantId == null ? DEFAULT_TENANT_ID : tenantId.replace("\"", "");
        String payload = "{\"tenantId\":\"" + safeTenant + "\",\"action\":\"" + safeAction
                + "\",\"entityId\":\"" + safeEntity + "\"}";
        eventPublisher.publishTenantEvent(tenantId, actorAccountId, "enterprise.approval.updated", payload);
    }

    private void updateLinkedRun(String tenantId, String runId, boolean approved, String decidedBy, long now) {
        List<PipelineRunRecord> list = listRuns(tenantId);
        for (int i = 0; i < list.size(); i++) {
            PipelineRunRecord run = list.get(i);
            if (!run.id().equals(runId)) {
                continue;
            }
            String nextStatus = approved ? "approved_executed" : "rejected_cancelled";
            String nextOutput = approved
                    ? "Approved by " + decidedBy + "; patch/action executed cleanly."
                    : "Rejected by " + decidedBy + "; pipeline halted safely.";
            PipelineRunRecord updated = new PipelineRunRecord(
                    run.id(), run.pipelineId(), run.pipelineName(), run.eventSource(),
                    run.summary(), nextStatus, run.riskLevel(), run.approvalId(),
                    nextOutput, run.createdAtMs(), now
            );
            if (repository != null) {
                repository.upsertPipelineRun(toStoredRun(tenantId, updated));
            } else {
                runsFor(tenantId).set(i, updated);
            }
            return;
        }
    }

    private CopyOnWriteArrayList<PipelineRunRecord> runsFor(String tenantId) {
        return runsByTenant.computeIfAbsent(tenantId, k -> new CopyOnWriteArrayList<>());
    }

    private CopyOnWriteArrayList<ImApprovalCard> approvalsFor(String tenantId) {
        return approvalsByTenant.computeIfAbsent(tenantId, k -> new CopyOnWriteArrayList<>());
    }

    private static StoredPipelineRun toStoredRun(String tenantId, PipelineRunRecord r) {
        return new StoredPipelineRun(
                r.id(), tenantId, r.pipelineId(), r.pipelineName(), r.eventSource(),
                r.summary(), r.status(), r.riskLevel(), r.approvalId(), r.outputPreview(),
                r.createdAtMs(), r.updatedAtMs()
        );
    }

    private static StoredApprovalCard toStoredCard(String tenantId, ImApprovalCard c) {
        return new StoredApprovalCard(
                c.id(), tenantId, c.title(), c.summary(), c.channel(), c.riskLevel(),
                c.requestedBy(), c.pipelineRunId(), c.commandPreview(), c.status(),
                c.decidedBy(), c.decisionNote(), c.createdAtMs(), c.decidedAtMs()
        );
    }

    private static String truncate(String s, int maxLen) {
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }

    private static <T> void trimToLimit(CopyOnWriteArrayList<T> list) {
        while (list.size() > MAX_RECORDS) {
            list.remove(list.size() - 1);
        }
    }
}
