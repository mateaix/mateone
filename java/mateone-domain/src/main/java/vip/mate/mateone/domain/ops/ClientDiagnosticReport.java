package vip.mate.mateone.domain.ops;

public record ClientDiagnosticReport(
        String id,
        String accountId,
        String tenantId,
        String category,
        String severity,
        String appVersion,
        String platform,
        String title,
        String description,
        String diagnosticsJson,
        String status,
        String resolutionNote,
        long createdAt,
        long updatedAt
) {
}
