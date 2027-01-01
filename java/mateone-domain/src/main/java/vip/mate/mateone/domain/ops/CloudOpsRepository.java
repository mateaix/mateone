package vip.mate.mateone.domain.ops;

import java.util.List;
import java.util.Optional;

public interface CloudOpsRepository {

    ClientDiagnosticReport saveDiagnosticReport(ClientDiagnosticReport report);

    Optional<ClientDiagnosticReport> findDiagnosticReportById(String id);

    List<ClientDiagnosticReport> findDiagnosticReportsByAccount(String accountId, int limit);

    List<ClientDiagnosticReport> findDiagnosticReportsByStatus(String status, int limit);

    CloudTelemetryEvent saveTelemetryEvent(CloudTelemetryEvent event);

    List<CloudTelemetryEvent> findTelemetryEventsSince(String tenantId, long sinceEpochMs, int limit);

    CloudToolUsageLog saveToolUsage(CloudToolUsageLog log);

    Optional<CloudToolUsageLog> findToolUsageByIdempotencyKey(String accountId, String idempotencyKey);

    List<CloudToolUsageLog> findToolUsageSince(String accountId, String toolName, long sinceEpochMs);

    List<CloudToolUsageLog> findToolUsageByAccount(String accountId, int limit);
}
