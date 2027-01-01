package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.ops.CloudOpsApplicationService;
import vip.mate.mateone.domain.ops.ClientDiagnosticReport;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class CloudOpsController {

    public record TelemetryBatchRequest(List<CloudOpsApplicationService.TelemetryEventItem> events) {
    }

    private final CloudOpsApplicationService opsService;

    public CloudOpsController(CloudOpsApplicationService opsService) {
        this.opsService = opsService;
    }

    @PostMapping("/feedback/reports")
    public ApiResponse<ClientDiagnosticReport> submitDiagnosticReport(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody CloudOpsApplicationService.SubmitReportCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(opsService.submitDiagnosticReport(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                cmd
        ));
    }

    @GetMapping("/feedback/reports")
    public ApiResponse<List<ClientDiagnosticReport>> listMyReports(
            @RequestParam(value = "limit", defaultValue = "50") int limit
    ) {
        return ApiResponse.ok(opsService.listMyReports(AuthContext.requireAccountId(), limit));
    }

    @PostMapping("/feedback/reports/{id}/triage")
    public ApiResponse<ClientDiagnosticReport> triageReport(
            @PathVariable("id") String id,
            @RequestBody CloudOpsApplicationService.TriageReportCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        if (!principal.isAdmin()) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Admin privileges required");
        }
        return ApiResponse.ok(opsService.triageReport(principal.accountId(), id, cmd));
    }

    @PostMapping("/telemetry/events")
    public ApiResponse<CloudOpsApplicationService.TelemetryIngestResult> ingestTelemetryBatch(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody TelemetryBatchRequest req
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(opsService.ingestTelemetryBatch(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                req != null ? req.events() : List.of()
        ));
    }

    @GetMapping("/telemetry/summary")
    public ApiResponse<CloudOpsApplicationService.TelemetrySummaryView> summarizeTelemetry(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "lookbackHours", defaultValue = "24") int lookbackHours
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(opsService.summarizeTelemetry(
                principal.effectiveTenantId(headerTenantId),
                lookbackHours
        ));
    }

    @PostMapping("/cloud-tools/meter")
    public ApiResponse<CloudOpsApplicationService.ToolMeterResult> meterCloudTool(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CloudOpsApplicationService.MeterToolCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(opsService.meterCloudTool(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                idempotencyKey,
                cmd
        ));
    }

    @GetMapping("/cloud-tools/usage")
    public ApiResponse<CloudOpsApplicationService.ToolUsageSummaryView> getToolUsageSummary() {
        return ApiResponse.ok(opsService.getToolUsageSummary(AuthContext.requireAccountId()));
    }
}
