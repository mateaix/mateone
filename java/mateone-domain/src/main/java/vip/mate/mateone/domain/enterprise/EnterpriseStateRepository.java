package vip.mate.mateone.domain.enterprise;

import java.util.List;
import java.util.Optional;

/**
 * Pure domain persistence port for enterprise governance, shared memories,
 * automation pipeline runs, IM approval cards, and compute offload jobs.
 */
public interface EnterpriseStateRepository {

    record StoredGovernancePolicy(
            String tenantId,
            String organizationName,
            int policyVersion,
            String autopilotJson,
            String dlpJson,
            long updatedAt
    ) {
    }

    record StoredSharedMemory(
            String id,
            String tenantId,
            String scopeId,
            String category,
            String title,
            String content,
            String tagsJson,
            int importance,
            boolean pinned,
            String authorName,
            long updatedAt
    ) {
    }

    record StoredPipelineRun(
            String id,
            String tenantId,
            String pipelineId,
            String pipelineName,
            String eventSource,
            String summary,
            String status,
            String riskLevel,
            String approvalId,
            String outputPreview,
            long createdAt,
            long updatedAt
    ) {
    }

    record StoredApprovalCard(
            String id,
            String tenantId,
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
            long createdAt,
            Long decidedAt
    ) {
    }

    record StoredOffloadJob(
            String id,
            String tenantId,
            String title,
            String targetType,
            String targetId,
            String targetLabel,
            String commandOrPrompt,
            String status,
            int progressPct,
            String stdoutPreview,
            long createdAt,
            long updatedAt
    ) {
    }

    record StoredRoiTelemetry(
            String id,
            String tenantId,
            String accountId,
            String department,
            String periodYm,
            double actualSpendUsd,
            double baselineSpendUsd,
            double savedUsd,
            double cacheHitRatePct,
            long dlpProtectedEvents,
            long dlpBlockedEvents,
            int aiAcceptedSuggestions,
            int aiTotalSuggestions,
            long updatedAt
    ) {
    }

    Optional<StoredGovernancePolicy> findPolicy(String tenantId);

    void upsertPolicy(StoredGovernancePolicy policy);

    List<StoredSharedMemory> findSharedMemories(String tenantId);

    void upsertSharedMemory(StoredSharedMemory memory);

    boolean deleteSharedMemory(String tenantId, String id);

    List<StoredPipelineRun> findPipelineRuns(String tenantId);

    void upsertPipelineRun(StoredPipelineRun run);

    void deletePipelineRuns(String tenantId);

    List<StoredApprovalCard> findApprovalCards(String tenantId);

    void upsertApprovalCard(StoredApprovalCard card);

    void deleteApprovalCards(String tenantId);

    List<StoredOffloadJob> findOffloadJobs(String tenantId);

    void upsertOffloadJob(StoredOffloadJob job);

    void deleteOffloadJobs(String tenantId);

    default void upsertRoiTelemetry(StoredRoiTelemetry row) {
    }

    default List<StoredRoiTelemetry> findRoiTelemetry(String tenantId, String periodYm) {
        return List.of();
    }
}
