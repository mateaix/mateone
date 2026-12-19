package vip.mate.mateone.application.automation;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Event-driven enterprise headless pipelines (PR auto-review, incident triage, FinOps digest)
 * paired with human-in-the-loop IM approval cards (Feishu / WeCom / DingTalk / Slack).
 */
public class EnterpriseAutomationApplicationService {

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
    private final CopyOnWriteArrayList<PipelineRunRecord> runs = new CopyOnWriteArrayList<>();
    private final CopyOnWriteArrayList<ImApprovalCard> approvals = new CopyOnWriteArrayList<>();

    public List<PipelineTemplate> listPipelines() {
        return templates;
    }

    public List<PipelineRunRecord> listRuns() {
        return List.copyOf(runs);
    }

    public List<ImApprovalCard> listApprovals(String statusFilter) {
        if (statusFilter == null || statusFilter.isBlank() || statusFilter.equalsIgnoreCase("all")) {
            return List.copyOf(approvals);
        }
        String norm = statusFilter.trim().toLowerCase(Locale.ROOT);
        List<ImApprovalCard> filtered = new ArrayList<>();
        for (ImApprovalCard card : approvals) {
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
        if (pipelineId == null || pipelineId.isBlank()) {
            throw new IllegalArgumentException("Pipeline id is required.");
        }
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

        synchronized (lock) {
            if (tpl.requiresApproval()) {
                approvalId = "appr_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                status = "awaiting_approval";
                outputPreview = "Draft patch prepared in isolated worktree. Waiting for " + channel + " approval card.";
                ImApprovalCard card = new ImApprovalCard(
                        approvalId,
                        tpl.name(),
                        summary,
                        channel,
                        tpl.riskLevel(),
                        requestedBy,
                        runId,
                        tpl.promptTemplate(),
                        "pending",
                        null,
                        null,
                        now,
                        null
                );
                approvals.add(0, card);
                trimToLimit(approvals);
            }

            PipelineRunRecord record = new PipelineRunRecord(
                    runId,
                    tpl.id(),
                    tpl.name(),
                    source,
                    summary,
                    status,
                    tpl.riskLevel(),
                    approvalId,
                    outputPreview,
                    now,
                    now
            );
            runs.add(0, record);
            trimToLimit(runs);
            return record;
        }
    }

    public ImApprovalCard createApproval(CreateApprovalCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()) {
            throw new IllegalArgumentException("Approval title is required.");
        }
        long now = System.currentTimeMillis();
        String id = "appr_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String channel = (cmd.channel() == null || cmd.channel().isBlank())
                ? "feishu"
                : truncate(cmd.channel().trim().toLowerCase(Locale.ROOT), 40);
        String risk = (cmd.riskLevel() == null || cmd.riskLevel().isBlank())
                ? "high"
                : truncate(cmd.riskLevel().trim().toLowerCase(Locale.ROOT), 24);
        ImApprovalCard card = new ImApprovalCard(
                id,
                truncate(cmd.title().trim(), 200),
                cmd.summary() != null ? truncate(cmd.summary().trim(), 1000) : "",
                channel,
                risk,
                (cmd.requestedBy() == null || cmd.requestedBy().isBlank()) ? "agent-runtime" : truncate(cmd.requestedBy().trim(), 120),
                null,
                cmd.commandPreview() != null ? truncate(cmd.commandPreview().trim(), 2000) : "",
                "pending",
                null,
                null,
                now,
                null
        );
        synchronized (lock) {
            approvals.add(0, card);
            trimToLimit(approvals);
        }
        return card;
    }

    public ImApprovalCard decideApproval(String approvalId, DecideApprovalCommand cmd) {
        if (approvalId == null || approvalId.isBlank()) {
            throw new IllegalArgumentException("Approval id is required.");
        }
        if (cmd == null || cmd.decision() == null) {
            throw new IllegalArgumentException("Decision ('approve' or 'reject') is required.");
        }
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

        synchronized (lock) {
            for (int i = 0; i < approvals.size(); i++) {
                ImApprovalCard existing = approvals.get(i);
                if (!existing.id().equals(approvalId)) {
                    continue;
                }
                if (!"pending".equals(existing.status())) {
                    return existing;
                }
                String nextStatus = approved ? "approved" : "rejected";
                ImApprovalCard updated = new ImApprovalCard(
                        existing.id(),
                        existing.title(),
                        existing.summary(),
                        existing.channel(),
                        existing.riskLevel(),
                        existing.requestedBy(),
                        existing.pipelineRunId(),
                        existing.commandPreview(),
                        nextStatus,
                        decidedBy,
                        note,
                        existing.createdAtMs(),
                        now
                );
                approvals.set(i, updated);

                if (existing.pipelineRunId() != null) {
                    updateLinkedRun(existing.pipelineRunId(), approved, decidedBy, now);
                }
                return updated;
            }
        }
        throw new NoSuchElementException("Approval card not found: " + approvalId);
    }

    private void updateLinkedRun(String runId, boolean approved, String decidedBy, long now) {
        for (int i = 0; i < runs.size(); i++) {
            PipelineRunRecord run = runs.get(i);
            if (!run.id().equals(runId)) {
                continue;
            }
            String nextStatus = approved ? "approved_executed" : "rejected_cancelled";
            String nextOutput = approved
                    ? "Approved by " + decidedBy + "; patch/action executed cleanly."
                    : "Rejected by " + decidedBy + "; pipeline halted safely.";
            runs.set(i, new PipelineRunRecord(
                    run.id(),
                    run.pipelineId(),
                    run.pipelineName(),
                    run.eventSource(),
                    run.summary(),
                    nextStatus,
                    run.riskLevel(),
                    run.approvalId(),
                    nextOutput,
                    run.createdAtMs(),
                    now
            ));
            return;
        }
    }

    public void resetHistory() {
        synchronized (lock) {
            runs.clear();
            approvals.clear();
        }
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
