package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.ops.ClientDiagnosticReport;
import vip.mate.mateone.domain.ops.CloudOpsRepository;
import vip.mate.mateone.domain.ops.CloudTelemetryEvent;
import vip.mate.mateone.domain.ops.CloudToolUsageLog;
import vip.mate.mateone.infrastructure.persistence.mapper.ClientDiagnosticReportMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudTelemetryEventMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudToolUsageLogMapper;
import vip.mate.mateone.infrastructure.persistence.po.ClientDiagnosticReportPO;
import vip.mate.mateone.infrastructure.persistence.po.CloudTelemetryEventPO;
import vip.mate.mateone.infrastructure.persistence.po.CloudToolUsageLogPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CloudOpsRepositoryAdapter implements CloudOpsRepository {

    private final ClientDiagnosticReportMapper reportMapper;
    private final CloudTelemetryEventMapper telemetryMapper;
    private final CloudToolUsageLogMapper toolUsageMapper;

    public CloudOpsRepositoryAdapter(
            ClientDiagnosticReportMapper reportMapper,
            CloudTelemetryEventMapper telemetryMapper,
            CloudToolUsageLogMapper toolUsageMapper
    ) {
        this.reportMapper = reportMapper;
        this.telemetryMapper = telemetryMapper;
        this.toolUsageMapper = toolUsageMapper;
    }

    @Override
    public ClientDiagnosticReport saveDiagnosticReport(ClientDiagnosticReport report) {
        ClientDiagnosticReportPO po = toReportPO(report);
        if (reportMapper.selectById(report.id()) == null) {
            reportMapper.insert(po);
        } else {
            reportMapper.updateById(po);
        }
        return report;
    }

    @Override
    public Optional<ClientDiagnosticReport> findDiagnosticReportById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(reportMapper.selectById(id.trim()))
                .map(CloudOpsRepositoryAdapter::toReportDomain);
    }

    @Override
    public List<ClientDiagnosticReport> findDiagnosticReportsByAccount(String accountId, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        return reportMapper.selectList(new LambdaQueryWrapper<ClientDiagnosticReportPO>()
                        .eq(ClientDiagnosticReportPO::getAccountId, accountId)
                        .orderByDesc(ClientDiagnosticReportPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(CloudOpsRepositoryAdapter::toReportDomain)
                .toList();
    }

    @Override
    public List<ClientDiagnosticReport> findDiagnosticReportsByStatus(String status, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        return reportMapper.selectList(new LambdaQueryWrapper<ClientDiagnosticReportPO>()
                        .eq(ClientDiagnosticReportPO::getStatus, status)
                        .orderByDesc(ClientDiagnosticReportPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(CloudOpsRepositoryAdapter::toReportDomain)
                .toList();
    }

    @Override
    public CloudTelemetryEvent saveTelemetryEvent(CloudTelemetryEvent event) {
        CloudTelemetryEventPO po = toTelemetryPO(event);
        telemetryMapper.insert(po);
        return event;
    }

    @Override
    public List<CloudTelemetryEvent> findTelemetryEventsSince(String tenantId, long sinceEpochMs, int limit) {
        int lim = Math.max(1, Math.min(limit, 5000));
        return telemetryMapper.selectList(new LambdaQueryWrapper<CloudTelemetryEventPO>()
                        .eq(CloudTelemetryEventPO::getTenantId, tenantId)
                        .ge(CloudTelemetryEventPO::getCreatedAt, sinceEpochMs)
                        .orderByDesc(CloudTelemetryEventPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(CloudOpsRepositoryAdapter::toTelemetryDomain)
                .toList();
    }

    @Override
    public CloudToolUsageLog saveToolUsage(CloudToolUsageLog log) {
        CloudToolUsageLogPO po = toToolUsagePO(log);
        if (toolUsageMapper.selectById(log.id()) == null) {
            toolUsageMapper.insert(po);
        } else {
            toolUsageMapper.updateById(po);
        }
        return log;
    }

    @Override
    public Optional<CloudToolUsageLog> findToolUsageByIdempotencyKey(String accountId, String idempotencyKey) {
        if (accountId == null || idempotencyKey == null || idempotencyKey.isBlank()) {
            return Optional.empty();
        }
        CloudToolUsageLogPO po = toolUsageMapper.selectOne(new LambdaQueryWrapper<CloudToolUsageLogPO>()
                .eq(CloudToolUsageLogPO::getAccountId, accountId)
                .eq(CloudToolUsageLogPO::getIdempotencyKey, idempotencyKey.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(CloudOpsRepositoryAdapter::toToolUsageDomain);
    }

    @Override
    public List<CloudToolUsageLog> findToolUsageSince(String accountId, String toolName, long sinceEpochMs) {
        return toolUsageMapper.selectList(new LambdaQueryWrapper<CloudToolUsageLogPO>()
                        .eq(CloudToolUsageLogPO::getAccountId, accountId)
                        .eq(CloudToolUsageLogPO::getToolName, toolName)
                        .ge(CloudToolUsageLogPO::getCreatedAt, sinceEpochMs))
                .stream()
                .map(CloudOpsRepositoryAdapter::toToolUsageDomain)
                .toList();
    }

    @Override
    public List<CloudToolUsageLog> findToolUsageByAccount(String accountId, int limit) {
        int lim = Math.max(1, Math.min(limit, 500));
        return toolUsageMapper.selectList(new LambdaQueryWrapper<CloudToolUsageLogPO>()
                        .eq(CloudToolUsageLogPO::getAccountId, accountId)
                        .orderByDesc(CloudToolUsageLogPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(CloudOpsRepositoryAdapter::toToolUsageDomain)
                .toList();
    }

    private static ClientDiagnosticReportPO toReportPO(ClientDiagnosticReport r) {
        ClientDiagnosticReportPO po = new ClientDiagnosticReportPO();
        po.setId(r.id());
        po.setAccountId(r.accountId());
        po.setTenantId(r.tenantId());
        po.setCategory(r.category());
        po.setSeverity(r.severity());
        po.setAppVersion(r.appVersion());
        po.setPlatform(r.platform());
        po.setTitle(r.title());
        po.setDescription(r.description());
        po.setDiagnosticsJson(r.diagnosticsJson());
        po.setStatus(r.status());
        po.setResolutionNote(r.resolutionNote());
        po.setCreatedAt(r.createdAt());
        po.setUpdatedAt(r.updatedAt());
        return po;
    }

    private static ClientDiagnosticReport toReportDomain(ClientDiagnosticReportPO po) {
        return new ClientDiagnosticReport(
                po.getId(), po.getAccountId(), po.getTenantId(), po.getCategory(), po.getSeverity(),
                po.getAppVersion(), po.getPlatform(), po.getTitle(), po.getDescription(),
                po.getDiagnosticsJson(), po.getStatus(), po.getResolutionNote(), po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }

    private static CloudTelemetryEventPO toTelemetryPO(CloudTelemetryEvent e) {
        CloudTelemetryEventPO po = new CloudTelemetryEventPO();
        po.setId(e.id());
        po.setAccountId(e.accountId());
        po.setTenantId(e.tenantId());
        po.setDeviceId(e.deviceId());
        po.setAppVersion(e.appVersion());
        po.setPlatform(e.platform());
        po.setEventName(e.eventName());
        po.setSuccess(e.success());
        po.setLatencyMs(e.latencyMs());
        po.setMetadataJson(e.metadataJson());
        po.setCreatedAt(e.createdAt());
        return po;
    }

    private static CloudTelemetryEvent toTelemetryDomain(CloudTelemetryEventPO po) {
        return new CloudTelemetryEvent(
                po.getId(), po.getAccountId(), po.getTenantId(), po.getDeviceId(), po.getAppVersion(),
                po.getPlatform(), po.getEventName(), po.isSuccess(), po.getLatencyMs(),
                po.getMetadataJson(), po.getCreatedAt()
        );
    }

    private static CloudToolUsageLogPO toToolUsagePO(CloudToolUsageLog l) {
        CloudToolUsageLogPO po = new CloudToolUsageLogPO();
        po.setId(l.id());
        po.setAccountId(l.accountId());
        po.setTenantId(l.tenantId());
        po.setToolName(l.toolName());
        po.setIdempotencyKey(l.idempotencyKey());
        po.setUnits(l.units());
        po.setBillableCostUsdMicros(l.billableCostUsdMicros());
        po.setFreeTierUsed(l.freeTierUsed());
        po.setStatus(l.status());
        po.setCreatedAt(l.createdAt());
        return po;
    }

    private static CloudToolUsageLog toToolUsageDomain(CloudToolUsageLogPO po) {
        return new CloudToolUsageLog(
                po.getId(), po.getAccountId(), po.getTenantId(), po.getToolName(), po.getIdempotencyKey(),
                po.getUnits(), po.getBillableCostUsdMicros(), po.isFreeTierUsed(), po.getStatus(),
                po.getCreatedAt()
        );
    }
}
