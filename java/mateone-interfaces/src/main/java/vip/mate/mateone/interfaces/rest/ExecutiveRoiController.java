package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.application.tenant.ExecutiveRoiApplicationService;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

@RestController
@RequestMapping("/api/v1/enterprise/roi")
public class ExecutiveRoiController {

    private final ExecutiveRoiApplicationService roiService;
    private final EnterpriseTenantAccessGuard accessGuard;

    public ExecutiveRoiController(
            ExecutiveRoiApplicationService roiService,
            EnterpriseTenantAccessGuard accessGuard
    ) {
        this.roiService = roiService;
        this.accessGuard = accessGuard;
    }

    @GetMapping("/summary")
    public ApiResponse<ExecutiveRoiApplicationService.ExecutiveRoiSnapshot> getSummary(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestParam(value = "actualUsd", required = false) Double actualUsd,
            @RequestParam(value = "baselineUsd", required = false) Double baselineUsd,
            @RequestParam(value = "savedUsd", required = false) Double savedUsd,
            @RequestParam(value = "cacheHitRatePct", required = false) Double cacheHitRatePct,
            @RequestParam(value = "dlpHits", required = false) Long dlpHits,
            @RequestParam(value = "dlpBlocked", required = false) Long dlpBlocked
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.READ_ONLY);
        var inputs = ExecutiveRoiApplicationService.LiveFinOpsInputs.safe(
                actualUsd, baselineUsd, savedUsd, cacheHitRatePct, dlpHits, dlpBlocked
        );
        return ApiResponse.ok(roiService.buildSnapshot(tenantId, inputs));
    }

    @GetMapping("/report")
    public ApiResponse<ExecutiveRoiApplicationService.MarkdownReportExport> exportReport(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestParam(value = "actualUsd", required = false) Double actualUsd,
            @RequestParam(value = "baselineUsd", required = false) Double baselineUsd,
            @RequestParam(value = "savedUsd", required = false) Double savedUsd,
            @RequestParam(value = "cacheHitRatePct", required = false) Double cacheHitRatePct,
            @RequestParam(value = "dlpHits", required = false) Long dlpHits,
            @RequestParam(value = "dlpBlocked", required = false) Long dlpBlocked
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.READ_ONLY);
        var inputs = ExecutiveRoiApplicationService.LiveFinOpsInputs.safe(
                actualUsd, baselineUsd, savedUsd, cacheHitRatePct, dlpHits, dlpBlocked
        );
        return ApiResponse.ok(roiService.exportMarkdownReport(tenantId, inputs));
    }

    @PostMapping("/telemetry")
    public ApiResponse<ExecutiveRoiApplicationService.RoiTelemetryReceipt> reportTelemetry(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestBody(required = false) ExecutiveRoiApplicationService.ReportRoiTelemetryCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.SESSION_RUN);
        return ApiResponse.ok(roiService.reportTelemetry(tenantId, principal.accountId(), cmd));
    }
}
