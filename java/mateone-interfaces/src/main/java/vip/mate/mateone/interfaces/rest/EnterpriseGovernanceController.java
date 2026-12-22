package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise")
public class EnterpriseGovernanceController {

    private final EnterpriseGovernanceApplicationService governanceService;
    private final EnterpriseTenantAccessGuard accessGuard;

    public EnterpriseGovernanceController(
            EnterpriseGovernanceApplicationService governanceService,
            EnterpriseTenantAccessGuard accessGuard
    ) {
        this.governanceService = governanceService;
        this.accessGuard = accessGuard;
    }

    private String authorize(String headerTenantId, String paramTenantId, WorkspaceRole.Permission permission) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, permission);
        return tenantId;
    }

    @GetMapping("/governance-policy")
    public ApiResponse<EnterpriseGovernanceApplicationService.GovernancePolicySnapshot> getGovernancePolicy(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(governanceService.getPolicy(tenantId));
    }

    @PutMapping("/governance-policy")
    public ApiResponse<EnterpriseGovernanceApplicationService.GovernancePolicySnapshot> updateGovernancePolicy(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestBody EnterpriseGovernanceApplicationService.UpdateGovernancePolicyCommand cmd
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.MEMBER_MANAGE);
        return ApiResponse.ok(governanceService.updatePolicy(tenantId, cmd));
    }

    @GetMapping("/shared-memories")
    public ApiResponse<List<EnterpriseGovernanceApplicationService.SharedMemoryItem>> listSharedMemories(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(governanceService.listSharedMemories(tenantId));
    }

    @PostMapping("/shared-memories")
    public ApiResponse<EnterpriseGovernanceApplicationService.SharedMemoryItem> publishSharedMemory(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestBody EnterpriseGovernanceApplicationService.PublishSharedMemoryCommand cmd
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(governanceService.publishSharedMemory(tenantId, cmd));
    }

    @DeleteMapping("/shared-memories/{id}")
    public ApiResponse<Map<String, Object>> deleteSharedMemory(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @PathVariable("id") String id
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.MEMBER_MANAGE);
        boolean deleted = governanceService.deleteSharedMemory(tenantId, id);
        return ApiResponse.ok(Map.of("deleted", deleted, "id", id));
    }
}
