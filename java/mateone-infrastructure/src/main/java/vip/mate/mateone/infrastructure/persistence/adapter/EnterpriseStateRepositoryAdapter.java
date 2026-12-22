package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterpriseApprovalCardMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterpriseGovernancePolicyMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterpriseOffloadJobMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterprisePipelineRunMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterpriseRoiTelemetryMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.EnterpriseSharedMemoryMapper;
import vip.mate.mateone.infrastructure.persistence.po.EnterpriseApprovalCardPO;
import vip.mate.mateone.infrastructure.persistence.po.EnterpriseGovernancePolicyPO;
import vip.mate.mateone.infrastructure.persistence.po.EnterpriseOffloadJobPO;
import vip.mate.mateone.infrastructure.persistence.po.EnterprisePipelineRunPO;
import vip.mate.mateone.infrastructure.persistence.po.EnterpriseRoiTelemetryPO;
import vip.mate.mateone.infrastructure.persistence.po.EnterpriseSharedMemoryPO;

import java.util.List;
import java.util.Optional;

@Repository
public class EnterpriseStateRepositoryAdapter implements EnterpriseStateRepository {

    private final EnterpriseGovernancePolicyMapper policyMapper;
    private final EnterpriseSharedMemoryMapper memoryMapper;
    private final EnterprisePipelineRunMapper runMapper;
    private final EnterpriseApprovalCardMapper approvalMapper;
    private final EnterpriseOffloadJobMapper offloadMapper;
    private final EnterpriseRoiTelemetryMapper roiTelemetryMapper;

    public EnterpriseStateRepositoryAdapter(
            EnterpriseGovernancePolicyMapper policyMapper,
            EnterpriseSharedMemoryMapper memoryMapper,
            EnterprisePipelineRunMapper runMapper,
            EnterpriseApprovalCardMapper approvalMapper,
            EnterpriseOffloadJobMapper offloadMapper,
            EnterpriseRoiTelemetryMapper roiTelemetryMapper
    ) {
        this.policyMapper = policyMapper;
        this.memoryMapper = memoryMapper;
        this.runMapper = runMapper;
        this.approvalMapper = approvalMapper;
        this.offloadMapper = offloadMapper;
        this.roiTelemetryMapper = roiTelemetryMapper;
    }

    @Override
    public Optional<StoredGovernancePolicy> findPolicy(String tenantId) {
        EnterpriseGovernancePolicyPO po = policyMapper.selectById(tenantId);
        if (po == null) {
            return Optional.empty();
        }
        return Optional.of(new StoredGovernancePolicy(
                po.getTenantId(),
                po.getOrganizationName(),
                po.getPolicyVersion(),
                po.getAutopilotJson(),
                po.getDlpJson(),
                po.getUpdatedAt()
        ));
    }

    @Override
    public void upsertPolicy(StoredGovernancePolicy policy) {
        EnterpriseGovernancePolicyPO po = new EnterpriseGovernancePolicyPO();
        po.setTenantId(policy.tenantId());
        po.setOrganizationName(policy.organizationName());
        po.setPolicyVersion(policy.policyVersion());
        po.setAutopilotJson(policy.autopilotJson());
        po.setDlpJson(policy.dlpJson());
        po.setUpdatedAt(policy.updatedAt());
        if (policyMapper.selectById(policy.tenantId()) == null) {
            policyMapper.insert(po);
        } else {
            policyMapper.updateById(po);
        }
    }

    @Override
    public List<StoredSharedMemory> findSharedMemories(String tenantId) {
        return memoryMapper.selectList(new LambdaQueryWrapper<EnterpriseSharedMemoryPO>()
                        .eq(EnterpriseSharedMemoryPO::getTenantId, tenantId)
                        .orderByDesc(EnterpriseSharedMemoryPO::getUpdatedAt))
                .stream()
                .map(po -> new StoredSharedMemory(
                        po.getId(), po.getTenantId(), po.getScopeId(), po.getCategory(),
                        po.getTitle(), po.getContent(), po.getTagsJson(), po.getImportance(),
                        po.isPinned(), po.getAuthorName(), po.getUpdatedAt()
                ))
                .toList();
    }

    @Override
    public void upsertSharedMemory(StoredSharedMemory memory) {
        EnterpriseSharedMemoryPO po = new EnterpriseSharedMemoryPO();
        po.setId(memory.id());
        po.setTenantId(memory.tenantId());
        po.setScopeId(memory.scopeId());
        po.setCategory(memory.category());
        po.setTitle(memory.title());
        po.setContent(memory.content());
        po.setTagsJson(memory.tagsJson());
        po.setImportance(memory.importance());
        po.setPinned(memory.pinned());
        po.setAuthorName(memory.authorName());
        po.setUpdatedAt(memory.updatedAt());
        EnterpriseSharedMemoryPO existing = memoryMapper.selectById(memory.id());
        if (existing == null) {
            memoryMapper.insert(po);
        } else if (memory.tenantId().equals(existing.getTenantId())) {
            memoryMapper.updateById(po);
        } else {
            throw new IllegalStateException("Cross-tenant shared memory update rejected");
        }
    }

    @Override
    public boolean deleteSharedMemory(String tenantId, String id) {
        int rows = memoryMapper.delete(new LambdaQueryWrapper<EnterpriseSharedMemoryPO>()
                .eq(EnterpriseSharedMemoryPO::getTenantId, tenantId)
                .eq(EnterpriseSharedMemoryPO::getId, id));
        return rows > 0;
    }

    @Override
    public List<StoredPipelineRun> findPipelineRuns(String tenantId) {
        return runMapper.selectList(new LambdaQueryWrapper<EnterprisePipelineRunPO>()
                        .eq(EnterprisePipelineRunPO::getTenantId, tenantId)
                        .orderByDesc(EnterprisePipelineRunPO::getCreatedAt))
                .stream()
                .map(po -> new StoredPipelineRun(
                        po.getId(), po.getTenantId(), po.getPipelineId(), po.getPipelineName(),
                        po.getEventSource(), po.getSummary(), po.getStatus(), po.getRiskLevel(),
                        po.getApprovalId(), po.getOutputPreview(), po.getCreatedAt(), po.getUpdatedAt()
                ))
                .toList();
    }

    @Override
    public void upsertPipelineRun(StoredPipelineRun run) {
        EnterprisePipelineRunPO po = new EnterprisePipelineRunPO();
        po.setId(run.id());
        po.setTenantId(run.tenantId());
        po.setPipelineId(run.pipelineId());
        po.setPipelineName(run.pipelineName());
        po.setEventSource(run.eventSource());
        po.setSummary(run.summary());
        po.setStatus(run.status());
        po.setRiskLevel(run.riskLevel());
        po.setApprovalId(run.approvalId());
        po.setOutputPreview(run.outputPreview());
        po.setCreatedAt(run.createdAt());
        po.setUpdatedAt(run.updatedAt());
        EnterprisePipelineRunPO existing = runMapper.selectById(run.id());
        if (existing == null) {
            runMapper.insert(po);
        } else if (run.tenantId().equals(existing.getTenantId())) {
            runMapper.updateById(po);
        } else {
            throw new IllegalStateException("Cross-tenant pipeline run update rejected");
        }
    }

    @Override
    public void deletePipelineRuns(String tenantId) {
        runMapper.delete(new LambdaQueryWrapper<EnterprisePipelineRunPO>()
                .eq(EnterprisePipelineRunPO::getTenantId, tenantId));
    }

    @Override
    public List<StoredApprovalCard> findApprovalCards(String tenantId) {
        return approvalMapper.selectList(new LambdaQueryWrapper<EnterpriseApprovalCardPO>()
                        .eq(EnterpriseApprovalCardPO::getTenantId, tenantId)
                        .orderByDesc(EnterpriseApprovalCardPO::getCreatedAt))
                .stream()
                .map(po -> new StoredApprovalCard(
                        po.getId(), po.getTenantId(), po.getTitle(), po.getSummary(),
                        po.getChannel(), po.getRiskLevel(), po.getRequestedBy(),
                        po.getPipelineRunId(), po.getCommandPreview(), po.getStatus(),
                        po.getDecidedBy(), po.getDecisionNote(), po.getCreatedAt(), po.getDecidedAt()
                ))
                .toList();
    }

    @Override
    public void upsertApprovalCard(StoredApprovalCard card) {
        EnterpriseApprovalCardPO po = new EnterpriseApprovalCardPO();
        po.setId(card.id());
        po.setTenantId(card.tenantId());
        po.setTitle(card.title());
        po.setSummary(card.summary());
        po.setChannel(card.channel());
        po.setRiskLevel(card.riskLevel());
        po.setRequestedBy(card.requestedBy());
        po.setPipelineRunId(card.pipelineRunId());
        po.setCommandPreview(card.commandPreview());
        po.setStatus(card.status());
        po.setDecidedBy(card.decidedBy());
        po.setDecisionNote(card.decisionNote());
        po.setCreatedAt(card.createdAt());
        po.setDecidedAt(card.decidedAt());
        EnterpriseApprovalCardPO existing = approvalMapper.selectById(card.id());
        if (existing == null) {
            approvalMapper.insert(po);
        } else if (card.tenantId().equals(existing.getTenantId())) {
            approvalMapper.updateById(po);
        } else {
            throw new IllegalStateException("Cross-tenant approval card update rejected");
        }
    }

    @Override
    public void deleteApprovalCards(String tenantId) {
        approvalMapper.delete(new LambdaQueryWrapper<EnterpriseApprovalCardPO>()
                .eq(EnterpriseApprovalCardPO::getTenantId, tenantId));
    }

    @Override
    public List<StoredOffloadJob> findOffloadJobs(String tenantId) {
        return offloadMapper.selectList(new LambdaQueryWrapper<EnterpriseOffloadJobPO>()
                        .eq(EnterpriseOffloadJobPO::getTenantId, tenantId)
                        .orderByDesc(EnterpriseOffloadJobPO::getCreatedAt))
                .stream()
                .map(po -> new StoredOffloadJob(
                        po.getId(), po.getTenantId(), po.getTitle(), po.getTargetType(),
                        po.getTargetId(), po.getTargetLabel(), po.getCommandOrPrompt(),
                        po.getStatus(), po.getProgressPct(), po.getStdoutPreview(),
                        po.getCreatedAt(), po.getUpdatedAt()
                ))
                .toList();
    }

    @Override
    public void upsertOffloadJob(StoredOffloadJob job) {
        EnterpriseOffloadJobPO po = new EnterpriseOffloadJobPO();
        po.setId(job.id());
        po.setTenantId(job.tenantId());
        po.setTitle(job.title());
        po.setTargetType(job.targetType());
        po.setTargetId(job.targetId());
        po.setTargetLabel(job.targetLabel());
        po.setCommandOrPrompt(job.commandOrPrompt());
        po.setStatus(job.status());
        po.setProgressPct(job.progressPct());
        po.setStdoutPreview(job.stdoutPreview());
        po.setCreatedAt(job.createdAt());
        po.setUpdatedAt(job.updatedAt());
        EnterpriseOffloadJobPO existing = offloadMapper.selectById(job.id());
        if (existing == null) {
            offloadMapper.insert(po);
        } else if (job.tenantId().equals(existing.getTenantId())) {
            offloadMapper.updateById(po);
        } else {
            throw new IllegalStateException("Cross-tenant offload job update rejected");
        }
    }

    @Override
    public void deleteOffloadJobs(String tenantId) {
        offloadMapper.delete(new LambdaQueryWrapper<EnterpriseOffloadJobPO>()
                .eq(EnterpriseOffloadJobPO::getTenantId, tenantId));
    }

    @Override
    public void upsertRoiTelemetry(StoredRoiTelemetry row) {
        EnterpriseRoiTelemetryPO existing = roiTelemetryMapper.selectOne(
                new LambdaQueryWrapper<EnterpriseRoiTelemetryPO>()
                        .eq(EnterpriseRoiTelemetryPO::getTenantId, row.tenantId())
                        .eq(EnterpriseRoiTelemetryPO::getPeriodYm, row.periodYm())
                        .eq(EnterpriseRoiTelemetryPO::getAccountId, row.accountId())
        );
        EnterpriseRoiTelemetryPO po = new EnterpriseRoiTelemetryPO();
        po.setId(existing != null ? existing.getId() : row.id());
        po.setTenantId(row.tenantId());
        po.setAccountId(row.accountId());
        po.setDepartment(row.department());
        po.setPeriodYm(row.periodYm());
        po.setActualSpendUsd(row.actualSpendUsd());
        po.setBaselineSpendUsd(row.baselineSpendUsd());
        po.setSavedUsd(row.savedUsd());
        po.setCacheHitRatePct(row.cacheHitRatePct());
        po.setDlpProtectedEvents(row.dlpProtectedEvents());
        po.setDlpBlockedEvents(row.dlpBlockedEvents());
        po.setAiAcceptedSuggestions(row.aiAcceptedSuggestions());
        po.setAiTotalSuggestions(row.aiTotalSuggestions());
        po.setUpdatedAt(row.updatedAt());
        if (existing == null) {
            roiTelemetryMapper.insert(po);
        } else {
            roiTelemetryMapper.updateById(po);
        }
    }

    @Override
    public List<StoredRoiTelemetry> findRoiTelemetry(String tenantId, String periodYm) {
        return roiTelemetryMapper.selectList(new LambdaQueryWrapper<EnterpriseRoiTelemetryPO>()
                        .eq(EnterpriseRoiTelemetryPO::getTenantId, tenantId)
                        .eq(EnterpriseRoiTelemetryPO::getPeriodYm, periodYm)
                        .orderByDesc(EnterpriseRoiTelemetryPO::getUpdatedAt))
                .stream()
                .map(po -> new StoredRoiTelemetry(
                        po.getId(),
                        po.getTenantId(),
                        po.getAccountId(),
                        po.getDepartment(),
                        po.getPeriodYm(),
                        po.getActualSpendUsd(),
                        po.getBaselineSpendUsd(),
                        po.getSavedUsd(),
                        po.getCacheHitRatePct(),
                        po.getDlpProtectedEvents(),
                        po.getDlpBlockedEvents(),
                        po.getAiAcceptedSuggestions(),
                        po.getAiTotalSuggestions(),
                        po.getUpdatedAt()
                ))
                .toList();
    }
}
