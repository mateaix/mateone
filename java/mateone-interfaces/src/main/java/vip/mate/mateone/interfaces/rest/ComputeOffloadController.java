package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.device.ComputeOffloadApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise/offload")
public class ComputeOffloadController {

    private final ComputeOffloadApplicationService offloadService;
    private final EnterpriseTenantAccessGuard accessGuard;

    public ComputeOffloadController(
            ComputeOffloadApplicationService offloadService,
            EnterpriseTenantAccessGuard accessGuard
    ) {
        this.offloadService = offloadService;
        this.accessGuard = accessGuard;
    }

    private String authorize(String headerTenantId, String paramTenantId, WorkspaceRole.Permission permission) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, permission);
        return tenantId;
    }

    @GetMapping("/jobs")
    public ApiResponse<List<ComputeOffloadApplicationService.OffloadJobRecord>> listJobs(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(offloadService.listJobs(tenantId));
    }

    @PostMapping("/jobs")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> dispatchJob(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestBody ComputeOffloadApplicationService.DispatchOffloadCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(offloadService.dispatchJob(tenantId, principal.accountId(), cmd));
    }

    @PostMapping("/jobs/{id}/complete")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> completeJob(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @PathVariable("id") String id
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(offloadService.completeJob(tenantId, id));
    }

    @PostMapping("/jobs/{id}/cancel")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> cancelJob(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @PathVariable("id") String id
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(offloadService.cancelJob(tenantId, id));
    }

    @PostMapping("/jobs/reset")
    public ApiResponse<Map<String, Boolean>> resetJobs(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.MEMBER_MANAGE);
        offloadService.resetJobs(tenantId);
        return ApiResponse.ok(Map.of("reset", true));
    }
}
